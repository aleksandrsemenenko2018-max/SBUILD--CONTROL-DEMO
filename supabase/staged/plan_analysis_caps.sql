-- Apply after the existing quota migration. These are reservations, not billing.
begin;
create table sbuild_private.plan_analysis_caps (
 singleton boolean primary key default true check(singleton),
 deployment_cap integer not null check(deployment_cap between 0 and 30),
 actor_cap integer not null check(actor_cap between 0 and 3)
);
alter table sbuild_private.plan_analysis_caps enable row level security;
revoke all on sbuild_private.plan_analysis_caps from public,anon,authenticated,service_role;

create function public.sbuild_get_plan_analysis_caps()
returns table(deployment_cap integer,actor_cap integer,deployment_reserved bigint,actor_reserved bigint)
language plpgsql stable security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
 if actor is null or sbuild_private.is_owner() is distinct from true then raise insufficient_privilege; end if;
 return query select
   coalesce((select c.deployment_cap from sbuild_private.plan_analysis_caps c),30),
   coalesce((select c.actor_cap from sbuild_private.plan_analysis_caps c),3),
   count(*),count(*) filter(where reservation.actor_id=actor)
 from sbuild_private.plan_analysis_calls reservation where reservation.created_at>=statement_timestamp()-interval '1 day';
end;
$$;

create function public.sbuild_set_plan_analysis_caps(p_deployment_cap integer,p_actor_cap integer)
returns table(deployment_cap integer,actor_cap integer,deployment_reserved bigint,actor_reserved bigint)
language plpgsql security definer set search_path = '' as $$
begin
 if (select auth.uid()) is null or sbuild_private.is_owner() is distinct from true then raise insufficient_privilege; end if;
 if p_deployment_cap is null or p_deployment_cap not between 0 and 30
    or p_actor_cap is null or p_actor_cap not between 0 and 3 then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended('sbuild:plan-analysis-quota',0));
 insert into sbuild_private.plan_analysis_caps(singleton,deployment_cap,actor_cap)
 values(true,p_deployment_cap,p_actor_cap) on conflict(singleton) do update
 set deployment_cap=excluded.deployment_cap,actor_cap=excluded.actor_cap;
 return query select * from public.sbuild_get_plan_analysis_caps();
end;
$$;

create or replace function public.sbuild_claim_plan_analysis(p_project_id uuid)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
    actor uuid := auth.uid();
    checked_at timestamptz;
    deployment_limit integer;
    actor_limit integer;
begin
    if actor is null or p_project_id is null
        or not coalesce(sbuild_private.can_manage_project(p_project_id), false) then
        raise exception using errcode = '42501', message = 'No permission for this project';
    end if;
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('sbuild:plan-analysis-quota', 0));
    checked_at := clock_timestamp();
    delete from sbuild_private.plan_analysis_calls
        where created_at < checked_at - interval '2 days';
    select coalesce(max(cap.deployment_cap),30),coalesce(max(cap.actor_cap),3)
      into deployment_limit,actor_limit from sbuild_private.plan_analysis_caps cap;
    if (select count(*) from sbuild_private.plan_analysis_calls
        where created_at >= checked_at - interval '1 day') >= deployment_limit or
       (select count(*) from sbuild_private.plan_analysis_calls
        where actor_id = actor and created_at >= checked_at - interval '1 day') >= actor_limit then
        return false;
    end if;
    insert into sbuild_private.plan_analysis_calls(actor_id, project_id, created_at)
        values (actor, p_project_id, checked_at);
    return true;
end;
$$;

revoke execute on function public.sbuild_get_plan_analysis_caps(),public.sbuild_set_plan_analysis_caps(integer,integer)
 from public,anon,authenticated,service_role;
grant execute on function public.sbuild_get_plan_analysis_caps(),public.sbuild_set_plan_analysis_caps(integer,integer)
 to authenticated;
notify pgrst,'reload schema';
commit;
