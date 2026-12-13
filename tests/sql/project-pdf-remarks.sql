-- Run in the isolated catalog suite after project_pdf_catalog.sql and project_pdf_remarks.sql.
begin;
insert into public.sbuild_projects(id) values
 ('00000000-0000-4000-8000-000000008980'), ('00000000-0000-4000-8000-000000008981');
insert into public.sbuild_profiles values
 ('00000000-0000-4000-8000-000000008982','Owner','owner',true),
 ('00000000-0000-4000-8000-000000008983','Foreman','foreman',true),
 ('00000000-0000-4000-8000-000000008984','Project worker','worker',true),
 ('00000000-0000-4000-8000-000000008985','Other project worker','worker',true),
 ('00000000-0000-4000-8000-000000008986','Project client','client',true),
 ('00000000-0000-4000-8000-000000008987','Inactive worker','worker',false);
insert into public.sbuild_project_members values
 ('00000000-0000-4000-8000-000000008980','00000000-0000-4000-8000-000000008983'),
 ('00000000-0000-4000-8000-000000008980','00000000-0000-4000-8000-000000008984'),
 ('00000000-0000-4000-8000-000000008981','00000000-0000-4000-8000-000000008985'),
 ('00000000-0000-4000-8000-000000008980','00000000-0000-4000-8000-000000008986'),
 ('00000000-0000-4000-8000-000000008980','00000000-0000-4000-8000-000000008987');

set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008982',true);
insert into public.sbuild_zones(id,project_id,name,kind) values
 ('00000000-0000-4000-8000-000000008988','00000000-0000-4000-8000-000000008980','First zone','floor'),
 ('00000000-0000-4000-8000-000000008989','00000000-0000-4000-8000-000000008981','Other floor','floor');
insert into storage.objects(bucket_id,name,owner_id,metadata) values
 ('sbuild-project-pdfs','00000000-0000-4000-8000-000000008980/project/00000000-0000-4000-8000-000000008990.pdf',
  auth.uid()::text,'{"mimetype":"application/pdf","size":222}'),
 ('sbuild-project-pdfs','00000000-0000-4000-8000-000000008981/project/00000000-0000-4000-8000-000000008991.pdf',
  auth.uid()::text,'{"mimetype":"application/pdf","size":444}');
select set_config('test.remark.pdf_a',public.sbuild_register_project_pdf(
 '00000000-0000-4000-8000-000000008980',null,
 '00000000-0000-4000-8000-000000008980/project/00000000-0000-4000-8000-000000008990.pdf','First drawing')::text,true);
select set_config('test.remark.pdf_b',public.sbuild_register_project_pdf(
 '00000000-0000-4000-8000-000000008981',null,
 '00000000-0000-4000-8000-000000008981/project/00000000-0000-4000-8000-000000008991.pdf','Foreign drawing')::text,true);

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008983',true);
do $$
declare
  pdf constant uuid := current_setting('test.remark.pdf_a')::uuid;
  foreign_pdf constant uuid := current_setting('test.remark.pdf_b')::uuid;
  point constant uuid := '00000000-0000-4000-8000-000000008992';
  shape constant uuid := '00000000-0000-4000-8000-000000008993';
  zone constant uuid := '00000000-0000-4000-8000-000000008988';
  stamp timestamptz;
begin
  assert public.sbuild_add_project_pdf_remark(point,pdf,1,0.25,0.30,'  Verify adjoining edge  ') = point;
  select created_at into strict stamp from public.sbuild_project_pdf_remarks where id = point;
  assert public.sbuild_add_project_pdf_remark(point,pdf,1,0.25,0.30,'Verify adjoining edge') = point;
  assert (select created_at from public.sbuild_project_pdf_remarks where id = point) = stamp;
  assert public.sbuild_add_project_pdf_remark(shape,pdf,2,0.5,0.6,E'<b>Inspect joint</b>\nBefore cover',0.2,0.1,zone) = shape;
  assert exists (select 1 from public.sbuild_project_pdf_remarks where id = shape and pdf_id = pdf
    and page_number = 2 and x = 0.5 and y = 0.6 and width = 0.2 and height = 0.1
    and zone_id = zone and note = E'<b>Inspect joint</b>\nBefore cover' and created_by = auth.uid());

  begin
    perform public.sbuild_add_project_pdf_remark(point,pdf,2,0.25,0.30,'Changed page');
    raise exception 'An exact retry overwrote its existing remark';
  exception when unique_violation then null; end;
  begin
    perform public.sbuild_add_project_pdf_remark(gen_random_uuid(),pdf,0,0.25,0.30,'Page zero');
    raise exception 'Page zero was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_add_project_pdf_remark(gen_random_uuid(),pdf,1,0.8,0.3,'Off page',0.3,0.2);
    raise exception 'Off-page rectangle was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_add_project_pdf_remark(gen_random_uuid(),pdf,1,0.25,0.3,'One dimension',0.2,null);
    raise exception 'Incomplete rectangle was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_add_project_pdf_remark(gen_random_uuid(),pdf,1,'NaN',0.3,'Nonfinite x');
    raise exception 'Nonfinite x was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_add_project_pdf_remark(gen_random_uuid(),pdf,1,0.25,0.3,E' \r\n \t');
    raise exception 'Whitespace-only note was accepted';
  exception when invalid_parameter_value then null; end;
  begin
    perform public.sbuild_add_project_pdf_remark(gen_random_uuid(),pdf,1,0.25,0.3,'Other zone',
      p_zone_id => '00000000-0000-4000-8000-000000008989');
    raise exception 'A foreign zone was accepted';
  exception when check_violation then null; end;
  begin
    perform public.sbuild_add_project_pdf_remark(gen_random_uuid(),foreign_pdf,1,0.25,0.3,'Other drawing');
    raise exception 'A scoped foreman annotated a foreign PDF';
  exception when insufficient_privilege then null; end;
  begin
    update public.sbuild_project_pdf_remarks set note = 'Changed' where id = point;
    raise exception 'Direct write changed an issued remark';
  exception when insufficient_privilege then null; end;
end $$;

select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000008984',true);
do $$ begin
  assert (select count(*) from public.sbuild_project_pdf_remarks) = 2;
  begin
    perform public.sbuild_add_project_pdf_remark(gen_random_uuid(),
      current_setting('test.remark.pdf_a')::uuid,1,0.25,0.3,'Worker write');
    raise exception 'A worker wrote a manager remark';
  exception when insufficient_privilege then null; end;
end $$;

do $$
declare
  disallowed uuid;
begin
  foreach disallowed in array array['00000000-0000-4000-8000-000000008985',
    '00000000-0000-4000-8000-000000008986','00000000-0000-4000-8000-000000008987']::uuid[] loop
    perform set_config('request.jwt.claim.sub',disallowed::text,true);
    assert not exists (select 1 from public.sbuild_project_pdf_remarks);
  end loop;
end $$;

reset role;
do $$ begin
  assert not has_table_privilege('anon','public.sbuild_project_pdf_remarks','SELECT');
  assert not has_function_privilege('anon','public.sbuild_add_project_pdf_remark(uuid,uuid,integer,numeric,numeric,text,numeric,numeric,uuid)','EXECUTE');
  assert (select count(*) from storage.objects where bucket_id = 'sbuild-project-pdfs') = 2;
  assert (select sum((metadata ->> 'size')::int) from storage.objects where bucket_id = 'sbuild-project-pdfs') = 666;
end $$;
rollback;
