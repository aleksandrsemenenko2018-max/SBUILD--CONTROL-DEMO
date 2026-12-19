-- Only the supported estimate-item/report chain is covered. No rate is inherited or converted.
begin;
create table public.sbuild_estimate_fixed_worker_rates (
 estimate_item_id uuid primary key references public.sbuild_estimate_items(id),
 project_id uuid not null references public.sbuild_projects(id),
 operation_id uuid not null unique,
 worker_rate numeric not null check(worker_rate between 0 and 100000000000 and worker_rate=round(worker_rate,2)),
 reason text not null check(char_length(reason) between 1 and 1000),
 configured_by uuid not null references public.sbuild_profiles(user_id),
 configured_at timestamptz not null default statement_timestamp()
);
alter table public.sbuild_estimate_fixed_worker_rates enable row level security;
revoke all on public.sbuild_estimate_fixed_worker_rates from public,anon,authenticated,service_role;
grant select on public.sbuild_estimate_fixed_worker_rates to authenticated;
create policy estimate_fixed_worker_rates_owner_read on public.sbuild_estimate_fixed_worker_rates
 for select to authenticated using ((select sbuild_private.is_owner()) and sbuild_private.can_access_project(project_id));

create function public.sbuild_set_estimate_fixed_worker_rate(
 p_operation_id uuid,p_project_id uuid,p_estimate_item_id uuid,p_worker_rate numeric,p_reason text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 saved public.sbuild_estimate_fixed_worker_rates%rowtype;
 note text := btrim(p_reason,E' \r\n\t');
begin
 if actor is null or sbuild_private.is_owner() is distinct from true
   or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 perform 1 from public.sbuild_estimate_items item where item.id=p_estimate_item_id
   and item.project_id=p_project_id and item.status::text='approved' for update;
 if not found then raise check_violation using message='Select an approved estimate item on this project'; end if;
 insert into public.sbuild_estimate_fixed_worker_rates(estimate_item_id,project_id,operation_id,worker_rate,reason,configured_by)
 values(p_estimate_item_id,p_project_id,p_operation_id,p_worker_rate,note,actor) on conflict do nothing;
 select * into saved from public.sbuild_estimate_fixed_worker_rates where estimate_item_id=p_estimate_item_id;
 if not found or (saved.project_id,saved.operation_id,saved.worker_rate,saved.reason,saved.configured_by)
   is distinct from (p_project_id,p_operation_id,p_worker_rate,note,actor) then
   raise unique_violation using message='The item rate or operation ID is already fixed';
 end if;
 return saved.operation_id;
end;
$$;

create function public.sbuild_get_estimate_fixed_worker_rate(p_project_id uuid,p_estimate_item_id uuid)
returns numeric language sql stable security definer set search_path = '' as $$
 select fixed.worker_rate from public.sbuild_estimate_fixed_worker_rates fixed
 join public.sbuild_estimate_items item on item.id=fixed.estimate_item_id and item.project_id=fixed.project_id
 where fixed.project_id=p_project_id and fixed.estimate_item_id=p_estimate_item_id and item.status::text='approved'
   and sbuild_private.can_access_project(p_project_id) is true
   and exists(select 1 from public.sbuild_profiles p where p.user_id=(select auth.uid()) and p.active
       and p.role in ('owner','foreman','technical_director','brigadier','worker'))
$$;

create function sbuild_private.enforce_estimate_fixed_worker_rate()
returns trigger language plpgsql security definer set search_path = '' as $$
declare fixed numeric;
begin
 if new.estimate_item_id is null then return new; end if;
 perform 1 from public.sbuild_estimate_items item where item.id=new.estimate_item_id and item.project_id=new.project_id for share;
 select rule.worker_rate into fixed from public.sbuild_estimate_fixed_worker_rates rule
 where rule.estimate_item_id=new.estimate_item_id and rule.project_id=new.project_id;
 if found and new.worker_rate is distinct from fixed then
   raise check_violation using message='The submitted worker rate must match the fixed estimate item rate';
 end if;
 return new;
end;
$$;
revoke execute on function sbuild_private.enforce_estimate_fixed_worker_rate() from public,anon,authenticated,service_role;
create trigger zzz_enforce_estimate_fixed_worker_rate before insert on public.sbuild_work_reports
 for each row execute function sbuild_private.enforce_estimate_fixed_worker_rate();

revoke execute on function public.sbuild_set_estimate_fixed_worker_rate(uuid,uuid,uuid,numeric,text),
 public.sbuild_get_estimate_fixed_worker_rate(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_set_estimate_fixed_worker_rate(uuid,uuid,uuid,numeric,text),
 public.sbuild_get_estimate_fixed_worker_rate(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
