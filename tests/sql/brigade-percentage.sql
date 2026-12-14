begin;

insert into public.sbuild_projects(id) values ('00000000-0000-4000-8000-000000005801');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000005810','Owner','owner',true),
 ('00000000-0000-4000-8000-000000005811','Lead','brigadier',true),
 ('00000000-0000-4000-8000-000000005812','Member','worker',true),
 ('00000000-0000-4000-8000-000000005813','Outsider','worker',true),
 ('00000000-0000-4000-8000-000000005814','Member 3','worker',true),
 ('00000000-0000-4000-8000-000000005815','Member 4','worker',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000005801','00000000-0000-4000-8000-000000005811'),
 ('00000000-0000-4000-8000-000000005801','00000000-0000-4000-8000-000000005812'),
 ('00000000-0000-4000-8000-000000005801','00000000-0000-4000-8000-000000005814'),
 ('00000000-0000-4000-8000-000000005801','00000000-0000-4000-8000-000000005815');
insert into public.sbuild_work_reports (id,project_id,worker_id,status,work_date,quantity,worker_rate,unit) values
 ('00000000-0000-4000-8000-000000005820','00000000-0000-4000-8000-000000005801',
  '00000000-0000-4000-8000-000000005811','owner_approved','2025-06-09',400,0.25,'m²'),
 ('00000000-0000-4000-8000-000000005821','00000000-0000-4000-8000-000000005801',
  '00000000-0000-4000-8000-000000005811','owner_approved','2025-06-11',1,0.01,'шт'),
 ('00000000-0000-4000-8000-000000005822','00000000-0000-4000-8000-000000005801',
  '00000000-0000-4000-8000-000000005812','owner_approved','2025-06-11',9,10,'шт');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000005810',true);
select set_config('test.percentage.team',public.sbuild_create_brigade_team(
 '00000000-0000-4000-8000-000000005801','00000000-0000-4000-8000-000000005811','Test brigade',
 array['00000000-0000-4000-8000-000000005812','00000000-0000-4000-8000-000000005814','00000000-0000-4000-8000-000000005815']::uuid[])::text,true);
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000005811',true);
do $$
declare
  pid constant uuid := '00000000-0000-4000-8000-000000005801';
  tid uuid := current_setting('test.percentage.team')::uuid;
  fractions jsonb := '{"00000000-0000-4000-8000-000000005811":2500,"00000000-0000-4000-8000-000000005812":2500,"00000000-0000-4000-8000-000000005814":2500,"00000000-0000-4000-8000-000000005815":2500}';
begin
  begin
    perform public.sbuild_save_brigade_percentage(tid,'2025-06-09',fractions,true);
    raise exception 'Lead approved brigade percentages';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_save_brigade_percentage(tid,'2025-06-09',
      jsonb_set(fractions,'{00000000-0000-4000-8000-000000005811}','2499'),false);
    raise exception 'Accepted a split below 100 percent';
  exception when check_violation then null; end;
  perform public.sbuild_save_brigade_percentage(tid,'2025-06-09',fractions,false);
  assert public.sbuild_brigade_pay_context(pid,'2025-06-09')->0->'percentage_basis_points' = fractions;
  assert public.sbuild_brigade_pay_context(pid,'2025-06-09')->0->'allocations' =
    '{"00000000-0000-4000-8000-000000005811":2501,"00000000-0000-4000-8000-000000005812":2500,"00000000-0000-4000-8000-000000005814":2500,"00000000-0000-4000-8000-000000005815":2500}';
  assert not exists (select 1 from public.sbuild_my_brigade_percentage(pid,'2025-06-09'));
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000005810',true);
select public.sbuild_save_brigade_percentage(current_setting('test.percentage.team')::uuid,'2025-06-09',
 '{"00000000-0000-4000-8000-000000005811":4000,"00000000-0000-4000-8000-000000005812":3000,"00000000-0000-4000-8000-000000005814":1500,"00000000-0000-4000-8000-000000005815":1500}',true);
do $$
declare
  split jsonb := public.sbuild_brigade_pay_context('00000000-0000-4000-8000-000000005801','2025-06-09')->0;
begin
  assert (select sum(value::numeric) from jsonb_each_text(split->'allocations')) = 10001;
  assert (select array_agg((entry.value->0->>'quantity')::numeric order by entry.key)
    from jsonb_each(split->'production_allocations') entry) = array[160,120,60,60]::numeric[];
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000005812',true);
do $$
declare
  own record;
begin
  select * into strict own from public.sbuild_my_brigade_percentage('00000000-0000-4000-8000-000000005801','2025-06-09');
  assert own.basis_points = 3000 and own.volumes = '[{"unit":"m²","quantity":120},{"unit":"шт","quantity":0.3}]';
end
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000005813',true);
do $$
begin
  assert not exists (select 1 from public.sbuild_my_brigade_percentage(
    '00000000-0000-4000-8000-000000005801','2025-06-09'));
end
$$;
rollback;
