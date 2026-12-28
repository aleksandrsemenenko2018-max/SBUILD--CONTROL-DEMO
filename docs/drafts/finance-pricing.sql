-- LOCAL CONTRACT ONLY. No deployment, backfill, grants or trigger changes.
do $$ begin
 if current_database() <> 'sbuild_pricing_test' then raise exception 'Disposable pricing database only'; end if;
end $$;

-- A whole submission is held together. Nothing here is a report, issue or payout.
create table sbuild_private.price_queue (
 actor uuid not null, request_id uuid not null, project_id uuid not null references public.sbuild_projects(id),
 zone_id uuid, work_date date not null, measures jsonb not null, issue jsonb,
 volume_ids uuid[] not null, revision integer not null default 1, reason text, primary key(actor,request_id)
);
alter table sbuild_private.price_queue enable row level security;
create table sbuild_private.volume_events(
 actor uuid not null, request_id uuid not null, revision integer not null,
 changed_by uuid not null, happened_at timestamptz default clock_timestamp(),
 action text not null, payload jsonb not null, decisions jsonb,
 primary key(actor,request_id,revision)
);
alter table sbuild_private.volume_events enable row level security;
create table sbuild_private.price_decisions (
 decision_id uuid primary key, actor uuid not null, project_id uuid not null,
 line_id uuid not null, side text not null check(side in ('worker','client')),
 price numeric not null check(price>=0 and price<10000000000 and price=round(price,2)),
 decided_at timestamptz not null default statement_timestamp(),
 unique(project_id,line_id,side)
);
alter table sbuild_private.price_decisions enable row level security;

-- For new financial documents, work approval alone does not prove a price.
-- Frozen documents and booked payments are never recalculated here.
create view sbuild_private.final_work_prices as
 select r.id,r.project_id,r.worker_id,r.work_date,r.zone_id,r.quantity,r.unit,r.description,
 case when r.worker_rate>=0 and r.worker_rate<'Infinity'::numeric and
   w.price=r.worker_rate then r.worker_rate end worker_rate,
 case when r.client_rate>=0 and r.client_rate<'Infinity'::numeric and
   c.price=r.client_rate then r.client_rate end client_rate
 from public.sbuild_work_reports r
 left join sbuild_private.price_decisions w on (w.project_id,w.line_id,w.side)=(r.project_id,r.id,'worker')
 left join sbuild_private.price_decisions c on (c.project_id,c.line_id,c.side)=(r.project_id,r.id,'client')
 where r.status='owner_approved';

-- Invoker only. No new right to write a rate. A confirmation cannot overwrite
-- a previous one, or change either legacy price. Pending work requires a
-- separately authorized conversion to a real report before it can be paid.
create function sbuild_private.confirm_work_price(p_decision uuid,p_project uuid,p_line uuid,p_side text,p_price numeric)
returns uuid language plpgsql security invoker set search_path='' as $$
declare actor_id uuid:=auth.uid(); existing sbuild_private.price_decisions%rowtype;
begin
 if actor_id is null or sbuild_private.is_owner() is not true or sbuild_private.can_access_project(p_project) is not true
 then raise insufficient_privilege; end if;
 if p_price is null or p_side not in ('worker','client') or p_side is null then raise invalid_parameter_value; end if;
 if not exists(select from public.sbuild_work_reports r where r.project_id=p_project and r.id=p_line
     and r.status='owner_approved' and (case p_side when 'worker' then r.worker_rate else r.client_rate end)=p_price)
    and not exists(select from sbuild_private.price_queue where project_id=p_project and p_line=any(volume_ids))
 then raise check_violation using message='Unknown line or rate change requires separate authority'; end if;
 insert into sbuild_private.price_decisions(decision_id,actor,project_id,line_id,side,price)
 values(p_decision,actor_id,p_project,p_line,p_side,p_price) on conflict do nothing;
 select * into existing from sbuild_private.price_decisions where decision_id=p_decision;
 if not found or (existing.actor,existing.project_id,existing.line_id,existing.side,existing.price)
  is distinct from (actor_id,p_project,p_line,p_side,p_price) then raise serialization_failure; end if;
 return p_decision;
end $$;

create function public.sbuild_submit_work_volumes_once(p_project_id uuid,p_submission_id uuid,p_zone_id uuid,
 p_work_date date,p_measures jsonb,p_issue jsonb default null)
returns uuid[] language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); q sbuild_private.price_queue%rowtype; ids uuid[]; m jsonb; item record;
begin
 if a is null or sbuild_private.can_access_project(p_project_id) is not true or not exists
 (select from public.sbuild_profiles where user_id=a and active and role in ('owner','foreman','brigadier','worker'))
 then raise insufficient_privilege; end if;
 if p_submission_id is null or p_project_id is null or p_work_date is null or not isfinite(p_work_date)
 or jsonb_typeof(p_measures) is distinct from 'array' or jsonb_array_length(p_measures) not between 1 and 50
 or (p_issue is not null and (jsonb_typeof(p_issue)<>'object' or length(p_issue::text)>5000
      or (p_issue-array['title','description'])<>'{}'::jsonb or jsonb_typeof(p_issue->'title') is distinct from 'string'
      or jsonb_typeof(p_issue->'description') is distinct from 'string'
      or length(btrim(p_issue->>'title',E' \n\t\r')) not between 3 and 120 or length(p_issue->>'description')>2000
      or not exists(select from public.sbuild_profiles where user_id=a and role='worker')))
 or not exists(select from jsonb_array_elements(p_measures) x where x->>'worker_rate' is null or x->>'client_rate' is null)
 then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:work-report-submission:'||a::text||':'||p_submission_id::text,0));
 select * into q from jsonb_populate_record(null::sbuild_private.price_queue,
   (select payload from sbuild_private.volume_events where actor=a and request_id=p_submission_id and revision=1));
 if q.actor is null then
   select * into q from sbuild_private.price_queue where actor=a and request_id=p_submission_id;
 end if;
 if q.actor is not null then
   if (q.project_id,q.zone_id,q.work_date,q.measures,q.issue) is distinct from
      (p_project_id,p_zone_id,p_work_date,p_measures,p_issue) then raise invalid_parameter_value; end if;
   return q.volume_ids;
 end if;
 if exists(select from sbuild_private.work_report_receipts where actor_id=a and submission_id=p_submission_id)
 then raise invalid_parameter_value; end if;
 if p_zone_id is not null and not exists(select from public.sbuild_zones where id=p_zone_id and project_id=p_project_id)
 then raise insufficient_privilege; end if;
 for m in select value from jsonb_array_elements(p_measures) loop
   if jsonb_typeof(m)<>'object' or (m-array['description','unit','quantity','worker_rate','client_rate','estimate_item_id','catalog_id'])<>'{}'::jsonb
   then raise invalid_parameter_value; end if;
   select * into item from jsonb_to_record(m) as x(description text,unit text,quantity numeric,
      worker_rate numeric,client_rate numeric,estimate_item_id uuid,catalog_id uuid);
   if (length(btrim(item.description)) between 1 and 150 and length(btrim(item.unit)) between 1 and 30
       and item.quantity>0 and item.quantity<1000000000 and round(item.quantity,3)=item.quantity) is not true
      or exists(select from unnest(array[item.worker_rate,item.client_rate]) n
        where n<0 or n>=10000000000 or n<>round(n,2)) then raise invalid_parameter_value; end if;
   ids:=array_append(ids,gen_random_uuid());
 end loop;
 insert into sbuild_private.price_queue values(a,p_submission_id,p_project_id,p_zone_id,p_work_date,p_measures,p_issue,ids);
 return ids;
end $$;

create view sbuild_private.unfinished_work as
 select q.project_id,q.actor,q.work_date,q.zone_id,q.volume_ids[x.n] id,
 x.m->>'description' description,(x.m->>'quantity')::numeric quantity,x.m->>'unit' unit
 from sbuild_private.price_queue q cross join lateral jsonb_array_elements(q.measures) with ordinality x(m,n)
 union all
 select project_id,worker_id,work_date,zone_id,id,description,quantity,unit
 from public.sbuild_work_reports where status in ('submitted','foreman_approved','returned');
revoke all on sbuild_private.unfinished_work from public,anon,authenticated,service_role;

-- Only the existing project owner may request the draft projection. No worker
-- prices, actor IDs or private issue text appear in the response.
create function public.sbuild_client_price_review(p_project uuid,p_start date,p_end date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or sbuild_private.is_owner() is not true or sbuild_private.can_access_project(p_project) is not true
 then raise insufficient_privilege; end if;
 if p_project is null or p_start is null or p_end is null or p_start>p_end then raise invalid_parameter_value; end if;
 return jsonb_build_object('reviewedPrices',coalesce((select jsonb_agg(jsonb_build_object('id',id,'rate',client_rate,'quantity',quantity)) from sbuild_private.final_work_prices
 where project_id=p_project and work_date between p_start and p_end),'[]'),
 'pending',coalesce((select jsonb_agg(jsonb_build_object('id',q.id,'work_date',q.work_date,
 'zone_id',q.zone_id,'quantity',q.quantity,'unit',q.unit,'description',q.description))
 from sbuild_private.unfinished_work q
 where q.project_id=p_project and q.work_date between p_start and p_end),'[]'));
end $$;

create view sbuild_private.volume_price_state as
 select q.project_id,q.actor,q.request_id,q.work_date,q.volume_ids[x.n] id,x.m->>'description' description,
 (x.m->>'quantity')::numeric quantity,x.m->>'unit' unit,
 w.price worker_rate,c.price client_rate,
 case when w.price is not null then 'approved' when x.m->>'worker_rate' is null then 'undefined' else 'proposed' end worker_price_status,
 case when c.price is not null then 'approved' when x.m->>'client_rate' is null then 'undefined' else 'proposed' end client_price_status
 from sbuild_private.price_queue q cross join lateral jsonb_array_elements(q.measures) with ordinality x(m,n)
 left join sbuild_private.price_decisions w on (w.project_id,w.line_id,w.side)=(q.project_id,q.volume_ids[x.n],'worker')
 left join sbuild_private.price_decisions c on (c.project_id,c.line_id,c.side)=(q.project_id,q.volume_ids[x.n],'client');

create function sbuild_private.volume_reserved(request uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select from sbuild_private.price_queue where actor=auth.uid() and request_id=request)
$$;
