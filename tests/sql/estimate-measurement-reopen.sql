-- A separate database connection has neither the previous session nor its role.
begin;
set local role authenticated;
do $$
declare
  p constant uuid := '00000000-0000-4000-8000-000000020001';
  d constant uuid := '00000000-0000-4000-8000-000000020021';
  op constant uuid := '00000000-0000-4000-8000-000000020022';
  actor constant text := '00000000-0000-4000-8000-000000020010';
  v2 jsonb;
  v3 jsonb;
  bad jsonb;
  ring_row jsonb;
  approval uuid := gen_random_uuid();
begin
  if auth.uid() is not null then raise exception 'Expected a fresh login'; end if;
  begin
    perform public.sbuild_get_estimate_import(p,d,2);
    raise exception 'Missing JWT accepted';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub',actor,true);
  v2 := public.sbuild_get_estimate_import(p,d,2)->'rows';
  assert jsonb_array_length(v2)=2 and (v2->0)=(public.sbuild_get_estimate_import(p,d,1)#>'{rows,0}');
  assert v2#>>'{1,measurement,pdfSha256}'='ef15d807d1e095ab79d0d63a4703b5232a0772d42b5caf1d1e179a0175011271';
  assert v2#>'{1,measurement,points}'='[[40,160],[160,160]]'::jsonb;
  assert v2#>'{1,measurement,scale}'='{"metres":5,"points":[[40,200],[140,200]]}'::jsonb;
  assert v2#>>'{1,measurement,document,roomId}'='00000000-0000-4000-8000-000000020004';
  assert v2#>'{1,measurement,verified}'='true'::jsonb;
  assert public.sbuild_save_estimate_import(p,d,op,1,'Measured',v2)->>'version'='2';
  assert jsonb_array_length(public.sbuild_list_estimate_import_versions(p,d))=2;
  begin
    perform public.sbuild_save_estimate_import(p,d,op,1,'Changed',v2);
    raise exception 'Retry with changed input accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_save_estimate_import(p,d,gen_random_uuid(),1,'Stale',v2);
    raise exception 'Stale save accepted';
  exception when serialization_failure then null; end;
  perform public.sbuild_approve_estimate_import_version(approval,p,d,2);
  raise notice 'Fresh login, exact PDF evidence, lost-response replay, stale conflict, immutable v2 approval OK';

  v3 := jsonb_set(v2,'{1,measurement,binding,version}','3');
  for bad in select * from (values
    (v2),
    (jsonb_set(v3,'{1,measurement,binding,row}','1')),
    (jsonb_set(v3,'{1,measurement,binding,projectId}',to_jsonb(gen_random_uuid()))),
    (jsonb_set(v3,'{1,measurement,binding,importId}',to_jsonb(gen_random_uuid()))),
    (jsonb_set(v3,'{1,measurement,pdfSha256}','"invalid"')),
    (jsonb_set(v3,'{1,measurement,pdfSha256}',to_jsonb(repeat('a',64)))),
    (jsonb_set(v3,'{1,measurement,document,roomId}','null')),
    (jsonb_set(v3,'{1,measurement,document,pdfId}','"00000000-0000-4000-8000-000000020006"')),
    (jsonb_set(v3,'{1,measurement,page}','2')),
    (jsonb_set(v3,'{1,measurement,verified}','false')),
    (jsonb_set(v3,'{1,measurement,points}','[[0,0],[0,"x"]]')),
    (jsonb_set(v3,'{1,measurement,scale,points}','[[0,0],[0,0]]')),
    (jsonb_set(v3,'{1,measurement,scale,scanCheck}','{"points":[[1,0],[101,0]],"metres":5}')),
    (jsonb_set(v3,'{1,measurement,scale,scanCheck}','{"points":[[0,0],[0,100]],"metres":10}')),
    (jsonb_set(v3,'{1,quantity}','10')),
    (jsonb_set(v3,'{1,measurement,unexpected}','1')),
    (v3 || jsonb_set(v3->1,'{measurement,binding,row}','3'))
  ) cases(payload) loop
    begin
      perform public.sbuild_save_estimate_import(p,d,gen_random_uuid(),2,'Invalid',bad);
      raise exception 'Invalid measurement accepted: %',bad;
    exception when invalid_parameter_value or check_violation or insufficient_privilege then null; end;
  end loop;
  assert jsonb_array_length(public.sbuild_list_estimate_import_versions(p,d))=2;
  raise notice '17 invalid measurements rolled back with no additional history';

  ring_row := '{"label":"B","kind":"work","unit":"м³","quantity":6,"page":2,
    "measurement":{
      "schema":1,"id":"M2.1","page":2,"unit":"м³","verified":true,
      "pdfSha256":"ef15d807d1e095ab79d0d63a4703b5232a0772d42b5caf1d1e179a0175011271",
      "points":[[40,40],[160,40],[160,120],[40,120]],
      "rings":[{"type":"hole","points":[[50,50],[70,50],[70,60],[50,60]]},
               {"type":"area","points":[[180,50],[200,50],[200,60],[180,60]]}],
      "scale":{"points":[[40,200],[140,200]],"metres":5,"scanCheck":{"points":[[0,0],[0,100]],"metres":5}},
      "depthMetres":0.25,"review":{"label":"B","kind":"work","unit":"м³","quantity":6},
      "binding":{"projectId":"00000000-0000-4000-8000-000000020001","importId":"00000000-0000-4000-8000-000000020021","version":3,"row":3}
    }
  }'::jsonb;
  v3 := v3||ring_row;
  perform public.sbuild_save_estimate_import(p,d,gen_random_uuid(),2,'New geometry',v3);
  assert public.sbuild_get_estimate_import(p,d)->'rows'=v3;
  assert public.sbuild_get_estimate_import(p,d,2)->'rows'=v2;
  assert public.sbuild_approve_estimate_import_version(approval,p,d,2)=approval;
  assert public.sbuild_save_estimate_import(p,d,op,1,'Measured',v2)->>'version'='2';
  assert public.sbuild_list_estimate_import_versions(p,d)#>>'{0,version}'='3';
  assert jsonb_array_length(public.sbuild_list_estimate_import_versions(p,d))=3;
  assert public.sbuild_get_estimate_import('00000000-0000-4000-8000-000000020002',d,2) is null;
  begin
    update sbuild_private.estimate_import_versions set title='Changed' where import_id=d;
    raise exception 'Client updated protected history';
  exception when insufficient_privilege then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000020012',true);
  begin
    perform public.sbuild_save_estimate_import(p,d,op,1,'Measured',v2);
    raise exception 'Another owner replayed the operation';
  exception when invalid_parameter_value then null; end;
  perform set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000020011',true);
  begin
    perform public.sbuild_list_estimate_import_versions(p,d);
    raise exception 'Project member read estimate history';
  exception when insufficient_privilege then null; end;
  begin
    perform public.sbuild_save_estimate_import(p,d,gen_random_uuid(),2,'Write',v3);
    raise exception 'Project member saved an estimate';
  exception when insufficient_privilege then null; end;
  raise notice 'Rich v3 restored; earlier retry stable; cross-project, actor and role guards OK';
end $$;
reset role;
update public.sbuild_profiles set active=false where user_id='00000000-0000-4000-8000-000000020010';
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000020010',true);
do $$ begin
  perform public.sbuild_get_estimate_import('00000000-0000-4000-8000-000000020001','00000000-0000-4000-8000-000000020021',2);
  raise exception 'Inactive owner retained access';
exception when insufficient_privilege then raise notice 'Access revocation OK'; end $$;
reset role;
do $$ begin
  assert (select count(*)=1 from sbuild_private.estimate_pdf_fingerprints);
  begin
    delete from sbuild_private.estimate_import_versions where version=2;
    raise exception 'Measured snapshot deleted';
  exception when check_violation then null; end;
end $$;
rollback;
