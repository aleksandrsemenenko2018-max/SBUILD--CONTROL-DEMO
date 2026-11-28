-- Assertions for the disposable client-report fixture database.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
insert into public.sbuild_project_cost_plans(project_id,planned_cents)
values ('00000000-0000-4000-8000-000000000901',10000);
insert into public.sbuild_project_cost_plans(project_id,planned_cents)
values ('00000000-0000-4000-8000-000000000901',12000);

do $$
begin
  if (select count(*) from public.sbuild_project_cost_plans) <> 2 then
    raise exception 'The cost plan must retain revisions';
  end if;
  if (select planned_cents from public.sbuild_project_cost_plans
      order by recorded_at desc, id desc limit 1) <> 12000 then
    raise exception 'Current plan does not match the latest revision';
  end if;
  begin
    update public.sbuild_project_cost_plans set planned_cents = 0;
    raise exception 'Owner unexpectedly rewrote a recorded plan';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$
begin
  if (select count(*) from public.sbuild_project_cost_plans) <> 0 then
    raise exception 'Worker unexpectedly read cost plans';
  end if;
  begin
    insert into public.sbuild_project_cost_plans(project_id,planned_cents)
    values ('00000000-0000-4000-8000-000000000901',300);
    raise exception 'Worker unexpectedly recorded a cost plan';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000913',true);
do $$
begin
  if (select count(*) from public.sbuild_project_cost_plans) <> 0 then
    raise exception 'Inactive owner unexpectedly read cost plans';
  end if;
end;
$$;
rollback;
