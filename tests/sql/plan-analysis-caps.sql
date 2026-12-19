-- Disposable warehouse quota fixture.
begin;
grant usage on schema auth to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000001',true);
do $$ declare
 project constant uuid := '00000000-0000-4000-8000-000000000010';
 caps record;
begin
 select * into strict caps from public.sbuild_get_plan_analysis_caps();
 assert (caps.deployment_cap,caps.actor_cap,caps.deployment_reserved,caps.actor_reserved)=(30,3,0::bigint,0::bigint);
 assert public.sbuild_claim_plan_analysis(project);
 select * into strict caps from public.sbuild_set_plan_analysis_caps(1,3);
 assert caps.deployment_reserved=1 and caps.actor_reserved=1;
 assert not public.sbuild_claim_plan_analysis(project);
 perform public.sbuild_set_plan_analysis_caps(30,1);
 assert not public.sbuild_claim_plan_analysis(project);
 perform public.sbuild_set_plan_analysis_caps(0,0);
 assert not public.sbuild_claim_plan_analysis(project);
 begin
   perform public.sbuild_set_plan_analysis_caps(31,3);
   raise exception 'Deployment maximum increased';
 exception when invalid_parameter_value then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000002',true);
do $$ begin
 assert not public.sbuild_claim_plan_analysis('00000000-0000-4000-8000-000000000010');
 begin
   perform public.sbuild_get_plan_analysis_caps();
   raise exception 'Foreman saw quota statistics';
 exception when insufficient_privilege then null; end;
 begin
   perform public.sbuild_set_plan_analysis_caps(30,3);
   raise exception 'Foreman altered deployment caps';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
do $$ begin assert (select count(*) from sbuild_private.plan_analysis_calls)=1; end $$;
rollback;
