-- Owner-only, auditable rate negotiation before final report approval.
begin;
create table sbuild_private.work_report_individual_rate_decisions (
 operation_id uuid primary key,
 project_id uuid not null references public.sbuild_projects(id),
 report_id uuid not null references public.sbuild_work_reports(id),
 changed_by uuid not null references public.sbuild_profiles(user_id),
 previous_rate numeric,
 worker_rate numeric not null,
 reason text not null check(char_length(reason) between 1 and 500),
 changed_at timestamptz not null default clock_timestamp()
);
alter table sbuild_private.work_report_individual_rate_decisions enable row level security;
revoke all on sbuild_private.work_report_individual_rate_decisions from public,anon,authenticated,service_role;

create function public.sbuild_set_preapproval_worker_report_rate(p_project_id uuid,p_report_id uuid,p_operation_id uuid,
 p_expected_rate numeric,p_worker_rate numeric,p_reason text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 line uuid;
 target public.sbuild_work_reports%rowtype;
 existing sbuild_private.work_report_individual_rate_decisions%rowtype;
 fixed numeric;
 note text := btrim(p_reason,E' \n\t\r');
begin
 if actor is null or sbuild_private.is_owner() is distinct from true or
    sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 if p_operation_id is null or p_worker_rate is null or p_worker_rate not between 0 and 9999999999.99
    or p_worker_rate is distinct from trunc(p_worker_rate,2) or note is null
    or char_length(note) not between 1 and 500 then raise invalid_parameter_value; end if;
 select estimate_item_id into line from public.sbuild_work_reports r where r.id=p_report_id and r.project_id=p_project_id;
 if not found then raise insufficient_privilege; end if;
 if line is not null then perform sbuild_private.lock_work_estimate_item(line); end if;
 select * into target from public.sbuild_work_reports r where r.id=p_report_id and r.project_id=p_project_id for update;
 if not found then raise insufficient_privilege; end if;
 if target.estimate_item_id is distinct from line then raise serialization_failure; end if;
 select * into existing from sbuild_private.work_report_individual_rate_decisions x where x.operation_id=p_operation_id;
 if found then
   if (existing.project_id,existing.report_id,existing.changed_by,existing.previous_rate,existing.worker_rate,existing.reason)
     is distinct from (p_project_id,p_report_id,actor,p_expected_rate,p_worker_rate,note) then
     raise unique_violation;
   end if;
   return p_operation_id;
 end if;
 if target.status not in ('submitted','foreman_approved') or target.worker_id=actor then raise check_violation; end if;
 if target.worker_rate is distinct from p_expected_rate then raise serialization_failure; end if;
 select rate.worker_rate into fixed from public.sbuild_estimate_fixed_worker_rates rate
 where rate.estimate_item_id=line and rate.project_id=p_project_id for share;
 if found and fixed is distinct from p_worker_rate then raise check_violation using message='The approved estimate has a fixed rate'; end if;
 insert into sbuild_private.work_report_individual_rate_decisions
  (operation_id,project_id,report_id,changed_by,previous_rate,worker_rate,reason)
 values(p_operation_id,p_project_id,p_report_id,actor,p_expected_rate,p_worker_rate,note);
 update public.sbuild_work_reports set worker_rate=p_worker_rate where id=p_report_id and project_id=p_project_id;
 return p_operation_id;
end $$;
revoke all on function public.sbuild_set_preapproval_worker_report_rate(uuid,uuid,uuid,numeric,numeric,text)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_set_preapproval_worker_report_rate(uuid,uuid,uuid,numeric,numeric,text)
 to authenticated;
notify pgrst,'reload schema';
commit;
