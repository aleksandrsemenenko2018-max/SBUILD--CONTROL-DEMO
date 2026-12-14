-- Isolated database containing private photo evidence and the published PNG sanitizer.
begin;
insert into public.sbuild_projects(id,name,status) values ('00000000-0000-4000-8000-000000009500','Archive project','active'),('00000000-0000-4000-8000-000000009501','Other project','active');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000009502','Owner','owner',true),
 ('00000000-0000-4000-8000-000000009503','Client','client',true),
 ('00000000-0000-4000-8000-000000009504','Other client','client',true);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000009500','00000000-0000-4000-8000-000000009503'),
 ('00000000-0000-4000-8000-000000009501','00000000-0000-4000-8000-000000009504');
insert into public.sbuild_work_reports(id,project_id,worker_id,status,work_date,description,quantity,unit,worker_rate)
values ('00000000-0000-4000-8000-000000009505','00000000-0000-4000-8000-000000009500','00000000-0000-4000-8000-000000009502','submitted','2026-01-01','Fixture',1,'m²',1);
insert into public.sbuild_work_photos(id,project_id,report_id,stage,storage_path) values
 ('00000000-0000-4000-8000-000000009506','00000000-0000-4000-8000-000000009500','00000000-0000-4000-8000-000000009505','hidden_before_close','private/path');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009502',true);
do $$ declare
  photo uuid := '00000000-0000-4000-8000-000000009506';
  image text := 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC';
begin
  begin
    perform public.sbuild_grant_customer_hidden_work_photo(photo,'00000000-0000-4000-8000-000000009504',image);
    raise exception 'Foreign client accepted';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_grant_customer_hidden_work_photo(photo,'00000000-0000-4000-8000-000000009503',repeat('A',80));
    raise exception 'Non-PNG accepted';
  exception when invalid_parameter_value then null; end;
  perform public.sbuild_grant_customer_hidden_work_photo(photo,'00000000-0000-4000-8000-000000009503',image);
  perform public.sbuild_grant_customer_hidden_work_photo(photo,'00000000-0000-4000-8000-000000009503',image);
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009503',true);
do $$ declare result record; begin
  select * into strict result from public.sbuild_customer_hidden_work_archive('00000000-0000-4000-8000-000000009500');
  assert (select count(*) from public.sbuild_customer_hidden_work_projects()) = 1;
  assert result.image_base64 like 'iVBORw0KGgo%';
  assert not(to_jsonb(result) ?| array['storage_path','photo_id','customer_id']);
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009504',true);
do $$ begin
  assert not exists(select 1 from public.sbuild_customer_hidden_work_projects());
  assert not exists(select 1 from public.sbuild_customer_hidden_work_archive('00000000-0000-4000-8000-000000009500'));
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009502',true);
select public.sbuild_revoke_customer_hidden_work_photo('00000000-0000-4000-8000-000000009506','00000000-0000-4000-8000-000000009503');
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000009503',true);
do $$ begin
  assert not exists(select 1 from public.sbuild_customer_hidden_work_projects());
  assert not exists(select 1 from public.sbuild_customer_hidden_work_archive('00000000-0000-4000-8000-000000009500'));
end $$;
rollback;
