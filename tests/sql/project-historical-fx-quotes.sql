-- Use the disposable work-assignment and client snapshot fixtures.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000911',true);
do $$ declare
 p constant uuid := '00000000-0000-4000-8000-000000000901';
 op constant uuid := '00000000-0000-4000-8000-000000009996';
 day constant date := '2026-01-05';
 rec record;
begin
 assert public.sbuild_record_project_fx_quote(op,p,'USD',day,0,41.12345678,'Verified source')=1;
 assert public.sbuild_record_project_fx_quote(op,p,'USD',day,0,41.12345678,'Verified source')=1;
 assert public.sbuild_record_project_fx_quote(gen_random_uuid(),p,'USD',day,1,42.1,'Corrected source')=2;
 assert public.sbuild_record_project_fx_quote(gen_random_uuid(),p,'EUR',day,0,44.1,'Verified source')=1;
 select * into strict rec from public.sbuild_project_fx_quote_history(p,'USD',day,1);
 assert rec.revision=2 and rec.uah_per_unit='42.1' and rec.quote_currency='UAH';
 select * into strict rec from public.sbuild_project_fx_quote_history(p,'USD',day,1,rec.revision);
 assert rec.revision=1 and rec.uah_per_unit='41.12345678';
 assert not exists(select 1 from public.sbuild_project_fx_quote_history('00000000-0000-4000-8000-000000000902','USD',day));
 begin
  perform public.sbuild_record_project_fx_quote(gen_random_uuid(),p,'USD',day,1,43,'Stale');
  raise exception 'Stale quote accepted';
 exception when serialization_failure then null; end;
 begin
  perform public.sbuild_record_project_fx_quote(gen_random_uuid(),p,'USD',day,2,1.123456789,'Excess scale');
  raise exception 'Excess precision accepted';
 exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000912',true);
do $$ begin
 begin
  perform public.sbuild_project_fx_quote_history('00000000-0000-4000-8000-000000000901','USD','2026-01-05');
  raise exception 'Worker saw owner quote history';
 exception when insufficient_privilege then null; end;
end $$;
rollback;
