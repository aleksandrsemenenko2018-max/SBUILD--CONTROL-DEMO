-- Part of the disposable pricing transaction. Install after receipts, issues,
-- estimate enforcement, history, and the ordinary report approval rules.
do $$ begin
 if not exists(select from pg_trigger where tgrelid='public.sbuild_work_reports'::regclass
   and tgname='enforce_work_report_final_delegation' and tgenabled in ('O','A'))
 or not exists(select from pg_class where oid='public.sbuild_work_reports'::regclass and relrowsecurity)
 or has_column_privilege('authenticated','public.sbuild_work_reports','client_rate','SELECT')
 or to_regprocedure('public.sbuild_review_weekly_payroll(uuid,uuid,date,integer,text,text)') is null
 or to_regprocedure('public.sbuild_register_submitted_report_issue(uuid,uuid,jsonb)') is null
 or not exists(select from pg_trigger where tgrelid='public.sbuild_work_reports'::regclass
   and tgname='zz_enforce_work_report_estimate_item' and tgenabled in ('O','A'))
 or not exists(select from pg_trigger where tgrelid='public.sbuild_work_reports'::regclass
   and tgname='capture_work_report_receipt' and tgenabled in ('O','A'))
 or not exists(select from pg_trigger where tgrelid='public.sbuild_work_reports'::regclass
   and tgname='record_work_report_history' and tgenabled in ('O','A'))
 then raise exception 'Missing finance prerequisites'; end if;
end $$;

create function sbuild_private.log_volume() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into sbuild_private.volume_events(actor,request_id,revision,changed_by,action,payload,decisions)
 values(new.actor,new.request_id,new.revision,auth.uid(),
 case when tg_op='INSERT' then 'created' when new.reason is null then 'resubmitted' else 'returned' end,
 to_jsonb(new),(select jsonb_agg(d) from sbuild_private.price_decisions d where d.line_id=any(new.volume_ids)));
 return new;
end $$;
create trigger log_volume after insert or update on sbuild_private.price_queue
 for each row execute function sbuild_private.log_volume();

create function public.sbuild_volume_queue(p_project uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare a uuid:=auth.uid(); boss boolean:=sbuild_private.is_owner();
begin
 if a is null or sbuild_private.can_access_project(p_project) is not true or not exists(
 select from public.sbuild_profiles where user_id=a and active and role in ('worker','brigadier','foreman','owner'))
 then raise insufficient_privilege; end if;
 return coalesce((select jsonb_agg(row_data order by work_date,line_id) from (
 select q.work_date,v.id line_id,jsonb_build_object('id',v.id,'request',q.request_id,'author',q.actor,
 'name',(select full_name from public.sbuild_profiles where user_id=q.actor),
 'zone',(select name from public.sbuild_zones where id=q.zone_id and project_id=p_project),
 'date',q.work_date,'description',v.description,'quantity',v.quantity,'unit',v.unit,'reason',q.reason,
 'revision',q.revision,'ready',v.worker_rate is not null and v.client_rate is not null,
 'canReturn',q.actor<>a and sbuild_private.can_manage_project(p_project)) ||
 case when boss then jsonb_build_object('worker',v.worker_rate,'client',v.client_rate,
 'suggested_worker',m->>'worker_rate','suggested_client',m->>'client_rate') else '{}'::jsonb end row_data
 from sbuild_private.volume_price_state v join sbuild_private.price_queue q using(actor,request_id)
 cross join lateral (select q.measures->(array_position(q.volume_ids,v.id)-1) m) x
 where q.project_id=p_project and (q.actor=a or sbuild_private.can_manage_project(p_project))
 union all
 select r.work_date,r.id,jsonb_build_object('id',r.id,'date',r.work_date,
 'name',(select full_name from public.sbuild_profiles where user_id=r.worker_id),
 'zone',(select name from public.sbuild_zones where id=r.zone_id and project_id=p_project),'description',r.description,
 'quantity',r.quantity,'unit',r.unit,'worker',f.worker_rate,'client',f.client_rate,
 'suggested_worker',r.worker_rate,'suggested_client',r.client_rate,'revision',0)
 from public.sbuild_work_reports r join sbuild_private.final_work_prices f using(id)
 where boss and r.project_id=p_project and (f.worker_rate is null or f.client_rate is null)
 ) rows),'[]'::jsonb);
end $$;

create table sbuild_private.retired_prices(
 decision_id uuid primary key, evidence jsonb not null, changed_by uuid, retired_at timestamptz default clock_timestamp()
);
alter table sbuild_private.retired_prices enable row level security;
revoke all on sbuild_private.retired_prices from public,anon,authenticated,service_role;

create function public.sbuild_confirm_price(p_decision uuid,p_project uuid,p_line uuid,p_side text,
 p_price numeric,p_zero boolean,p_revision integer) returns uuid
language plpgsql security definer set search_path='' as $$
declare q sbuild_private.price_queue%rowtype;
begin
 if auth.uid() is null or sbuild_private.is_owner() is not true or sbuild_private.can_access_project(p_project) is not true
 then raise insufficient_privilege; end if;
 if exists(select from sbuild_private.retired_prices where decision_id=p_decision) then raise serialization_failure; end if;
 if p_price is null or p_zero is distinct from (p_price=0) then raise invalid_parameter_value; end if;
 select * into q from sbuild_private.price_queue where project_id=p_project and p_line=any(volume_ids) for update;
 if found then
   if q.reason is not null or q.revision is distinct from p_revision then raise serialization_failure; end if;
 else
   if exists(select from sbuild_private.price_decisions where decision_id=p_decision and actor=auth.uid()
     and project_id=p_project and line_id=p_line and side=p_side and price=p_price) then return p_decision; end if;
   perform from public.sbuild_work_reports where project_id=p_project and id=p_line for update;
   if not found or p_revision is distinct from 0 then raise serialization_failure; end if;
 end if;
 return sbuild_private.confirm_work_price(p_decision,p_project,p_line,p_side,p_price);
end $$;

create function public.sbuild_review_volume(p_project uuid,p_line uuid,p_revision integer,
 p_reason text,p_description text,p_quantity numeric) returns integer
language plpgsql security definer set search_path='' as $$
declare q sbuild_private.price_queue%rowtype; idx integer;
begin
 if auth.uid() is null or sbuild_private.can_access_project(p_project) is not true
 or not exists(select from public.sbuild_profiles where user_id=auth.uid() and active
   and role in ('owner','foreman','brigadier','worker')) then raise insufficient_privilege; end if;
 select * into q from sbuild_private.price_queue where project_id=p_project and p_line=any(volume_ids) for update;
 if not found or p_revision is distinct from q.revision then raise serialization_failure; end if;
 if p_reason is not null then
   if sbuild_private.can_manage_project(p_project) is not true or auth.uid()=q.actor then raise insufficient_privilege; end if;
   if q.reason is not null or length(btrim(p_reason)) not between 1 and 1000 then raise invalid_parameter_value; end if;
   update sbuild_private.price_queue set reason=btrim(p_reason),revision=revision+1
    where actor=q.actor and request_id=q.request_id;
   -- The event above freezes both decisions before invalidating the batch.
   with retired as (delete from sbuild_private.price_decisions where line_id=any(q.volume_ids) and project_id=p_project returning *)
   insert into sbuild_private.retired_prices(decision_id,evidence,changed_by)
   select decision_id,to_jsonb(retired),auth.uid() from retired;
 else
   if auth.uid()<>q.actor or q.reason is null then raise insufficient_privilege; end if;
   if (length(btrim(p_description)) between 1 and 150 and p_quantity>0 and p_quantity<1000000000
      and p_quantity=round(p_quantity,3)) is not true then raise invalid_parameter_value; end if;
   idx:=array_position(q.volume_ids,p_line)-1;
   update sbuild_private.price_queue set reason=null,revision=revision+1,
    measures=jsonb_set(measures,array[idx::text],(measures->idx)||jsonb_build_object('description',btrim(p_description),'quantity',p_quantity))
    where actor=q.actor and request_id=q.request_id;
 end if;
 return q.revision+1;
end $$;

-- Author retains INSERT RLS. Supply approved prices inside a trigger so the
-- author needs neither SELECT on the client price nor access to private rows.
create function sbuild_private.fill_volume_report() returns trigger language plpgsql security definer set search_path='' as $$
declare q sbuild_private.price_queue%rowtype; m jsonb;
begin
 -- Never allow an unrelated INSERT to consume a pending price decision.
 if exists(select from sbuild_private.price_queue where new.id=any(volume_ids)
   and (actor,request_id) is distinct from (new.worker_id,new.submission_id))
 or exists(select from sbuild_private.volume_events where action='transferred'
   and actor=new.worker_id and request_id=new.submission_id)
 then raise check_violation; end if;
 if new.submission_id is null then return new; end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:work-report-submission:'||new.worker_id||':'||new.submission_id,0));
 select * into q from sbuild_private.price_queue where actor=new.worker_id and request_id=new.submission_id for update;
 if not found then return new; end if;
 if q.zone_id is not null and not exists(select from public.sbuild_zones
    where id=q.zone_id and project_id=q.project_id for share) then raise check_violation; end if;
 if not exists(select from public.sbuild_profiles where user_id=q.actor and active
    and role in ('owner','worker','brigadier','foreman') for share) then raise insufficient_privilege; end if;
 if auth.uid() is distinct from q.actor or new.project_id is distinct from q.project_id or q.reason is not null
 or new.id is distinct from q.volume_ids[new.submission_position] or new.status is distinct from 'submitted'
 or sbuild_private.can_access_project(q.project_id) is not true then raise insufficient_privilege; end if;
 m:=q.measures->(new.submission_position-1);
 new.zone_id:=q.zone_id; new.work_date:=q.work_date; new.description:=btrim(m->>'description');
 new.unit:=m->>'unit'; new.quantity:=(m->>'quantity')::numeric;
 new.estimate_item_id:=(m->>'estimate_item_id')::uuid; new.catalog_id:=(m->>'catalog_id')::uuid;
 select worker_rate,client_rate into new.worker_rate,new.client_rate from sbuild_private.volume_price_state where id=new.id;
 if new.worker_rate is null or new.client_rate is null then raise check_violation; end if;
 return new;
end $$;
create trigger a_fill_volume_report before insert on public.sbuild_work_reports
 for each row execute function sbuild_private.fill_volume_report();

create function sbuild_private.finish_volume_reports() returns trigger language plpgsql security definer set search_path='' as $$
declare q sbuild_private.price_queue%rowtype;
begin
 for q in select v.* from sbuild_private.price_queue v where exists(select from added r
   where r.worker_id=v.actor and r.submission_id=v.request_id) for update loop
   if (select array_agg(r.id order by r.submission_position) from added r
       join sbuild_private.volume_price_state s on s.id=r.id
       where r.worker_id=q.actor and r.submission_id=q.request_id and r.status='submitted'
       and r.quantity=s.quantity and r.worker_rate=s.worker_rate and r.client_rate=s.client_rate)
      is distinct from q.volume_ids then raise check_violation using message='Incomplete volume transfer'; end if;
   if q.issue is not null then perform public.sbuild_register_submitted_report_issue(q.project_id,q.request_id,q.issue); end if;
   insert into sbuild_private.volume_events(actor,request_id,revision,changed_by,action,payload)
    values(q.actor,q.request_id,q.revision+1,auth.uid(),'transferred',to_jsonb(q));
   delete from sbuild_private.price_queue where actor=q.actor and request_id=q.request_id;
 end loop;
 return null;
end $$;
create trigger finish_volume_reports after insert on public.sbuild_work_reports
 referencing new table as added for each statement execute function sbuild_private.finish_volume_reports();

-- A correction after transfer keeps the report ID and attachments. Only
-- evidence for the old content is retired, never the recorded rates.
create function sbuild_private.retire_prices() returns trigger language plpgsql security definer set search_path='' as $$
begin
 with retired as (delete from sbuild_private.price_decisions where project_id=old.project_id and line_id=old.id returning *)
 insert into sbuild_private.retired_prices(decision_id,evidence,changed_by)
 select decision_id,to_jsonb(retired),auth.uid() from retired;
 return new;
end $$;
revoke all on function sbuild_private.retire_prices() from public,anon,authenticated,service_role;
create trigger retire_prices after update on public.sbuild_work_reports for each row
 when ((old.quantity,old.description,old.unit,old.worker_rate,old.client_rate)
 is distinct from (new.quantity,new.description,new.unit,new.worker_rate,new.client_rate))
 execute function sbuild_private.retire_prices();

create function sbuild_private.volume_transfer_ids(p_project uuid,p_request uuid,p_revision integer)
returns table(ids uuid[],done boolean) language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid();
begin
 if a is null or sbuild_private.can_access_project(p_project) is not true or not exists(
  select from public.sbuild_profiles where user_id=a and active and role in ('worker','brigadier','foreman','owner'))
 then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:work-report-submission:'||a||':'||p_request,0));
 return query select volume_ids,false from sbuild_private.price_queue where actor=a and request_id=p_request
   and project_id=p_project and revision=p_revision and reason is null for update;
 if found then return; end if;
 return query select array(select jsonb_array_elements_text(payload->'volume_ids')::uuid),true
 from sbuild_private.volume_events where actor=a and request_id=p_request and action='transferred'
 and revision=p_revision+1 and payload->>'project_id'=p_project::text;
 if not found then raise serialization_failure; end if;
end $$;

create function public.sbuild_transfer_volumes(p_project uuid,p_request uuid,p_revision integer)
returns uuid[] language plpgsql security invoker set search_path='' as $$
declare batch record; n integer;
begin
 select * into strict batch from sbuild_private.volume_transfer_ids(p_project,p_request,p_revision);
 if not batch.done then
   insert into public.sbuild_work_reports(id,project_id,worker_id,status,submission_id,submission_position)
    select line,p_project,auth.uid(),'submitted',p_request,pos from unnest(batch.ids) with ordinality x(line,pos);
   get diagnostics n=row_count;
   if n<>cardinality(batch.ids) then raise check_violation; end if;
 end if;
 return batch.ids;
end $$;

revoke all on sbuild_private.price_queue,sbuild_private.volume_price_state,sbuild_private.final_work_prices,
 sbuild_private.price_decisions,sbuild_private.volume_events from public,anon,authenticated,service_role;
revoke all on function sbuild_private.log_volume(),sbuild_private.fill_volume_report(),sbuild_private.finish_volume_reports(),
 sbuild_private.confirm_work_price(uuid,uuid,uuid,text,numeric) from public,anon,authenticated,service_role;
do $$ declare fn regprocedure;
begin
 foreach fn in array array[
 'public.sbuild_volume_queue(uuid)'::regprocedure,
 'public.sbuild_review_volume(uuid,uuid,integer,text,text,numeric)'::regprocedure,
 'public.sbuild_confirm_price(uuid,uuid,uuid,text,numeric,boolean,integer)'::regprocedure,
 'public.sbuild_transfer_volumes(uuid,uuid,integer)'::regprocedure,
 'sbuild_private.volume_transfer_ids(uuid,uuid,integer)'::regprocedure,
 'sbuild_private.volume_reserved(uuid)'::regprocedure,
 'public.sbuild_submit_work_volumes_once(uuid,uuid,uuid,date,jsonb,jsonb)'::regprocedure,
 'public.sbuild_client_price_review(uuid,date,date)'::regprocedure] loop
 execute format('revoke all on function %s from public,anon,service_role',fn);
 execute format('grant execute on function %s to authenticated',fn);
 end loop;
end $$;
