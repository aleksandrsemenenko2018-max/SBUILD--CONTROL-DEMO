-- Run after work-assignments-fixture.sql and estimate_review_drafts.sql on disposable PostgreSQL.
begin;

insert into public.sbuild_profiles (user_id, full_name, role, active) values
  ('00000000-0000-4000-8000-000000000701', 'Owner', 'owner', true),
  ('00000000-0000-4000-8000-000000000702', 'Other owner', 'owner', true),
  ('00000000-0000-4000-8000-000000000703', 'Foreman', 'foreman', true),
  ('00000000-0000-4000-8000-000000000704', 'Worker', 'worker', true),
  ('00000000-0000-4000-8000-000000000705', 'Inactive owner', 'owner', false);

insert into public.sbuild_projects (id) values
  ('00000000-0000-4000-8000-000000000711'),
  ('00000000-0000-4000-8000-000000000712');

insert into public.sbuild_project_members (project_id, user_id) values
  ('00000000-0000-4000-8000-000000000711', '00000000-0000-4000-8000-000000000703'),
  ('00000000-0000-4000-8000-000000000711', '00000000-0000-4000-8000-000000000704');

set local role authenticated;
do $$
declare
  owner_id constant uuid := '00000000-0000-4000-8000-000000000701';
  other_owner constant uuid := '00000000-0000-4000-8000-000000000702';
  foreman_id constant uuid := '00000000-0000-4000-8000-000000000703';
  worker_id constant uuid := '00000000-0000-4000-8000-000000000704';
  inactive_owner constant uuid := '00000000-0000-4000-8000-000000000705';
  first_project constant uuid := '00000000-0000-4000-8000-000000000711';
  other_project constant uuid := '00000000-0000-4000-8000-000000000712';
  first_request constant uuid := '00000000-0000-4000-8000-000000000721';
  next_request constant uuid := '00000000-0000-4000-8000-000000000722';
  other_request constant uuid := '00000000-0000-4000-8000-000000000723';
  row_data constant jsonb := '{"label":"Штукатурка","unit":"м²","quantity":12.5,"kind":"work","page":null,"source":"XLSX row 3"}';
  first_rows constant jsonb := jsonb_build_array(row_data);
  next_rows constant jsonb := jsonb_build_array(
    row_data || '{"quantity":15,"kind":"material","page":2,"source":"PDF page 2"}');
  denied_actor uuid;
  invalid_row jsonb;
begin
  perform set_config('request.jwt.claim.sub', owner_id::text, true);
  if public.sbuild_save_estimate_review_draft(first_project, 0, first_request, first_rows) <> 1 then
    raise exception 'Initial save did not return revision 1';
  end if;
  if public.sbuild_save_estimate_review_draft(first_project, 1, next_request, next_rows) <> 2 then
    raise exception 'Second save did not return revision 2';
  end if;
  if public.sbuild_save_estimate_review_draft(first_project, 0, first_request, first_rows) <> 1 then
    raise exception 'Delayed retry did not return the original revision';
  end if;
  if (select count(revision) from public.sbuild_estimate_review_drafts where project_id = first_project) <> 2
     or (select rows from public.sbuild_estimate_review_drafts where project_id = first_project and revision = 1)
        is distinct from first_rows
     or (select rows from public.sbuild_estimate_review_drafts where project_id = first_project order by revision desc limit 1)
        is distinct from next_rows then
    raise exception 'Old revision or latest reviewed rows were lost';
  end if;

  begin
    perform public.sbuild_save_estimate_review_draft(first_project, 1, other_request, next_rows);
    raise exception 'Stale save succeeded';
  exception when serialization_failure then null;
  end;
  begin
    perform public.sbuild_save_estimate_review_draft(first_project, 1, first_request, first_rows);
    raise exception 'Different expected revision reused request ID';
  exception when unique_violation then null;
  end;
  begin
    perform public.sbuild_save_estimate_review_draft(first_project, 0, first_request, next_rows);
    raise exception 'Different rows reused request ID';
  exception when unique_violation then null;
  end;
  begin
    perform public.sbuild_save_estimate_review_draft(other_project, 0, first_request, first_rows);
    raise exception 'Different project reused request ID';
  exception when unique_violation then null;
  end;

  for invalid_row in select value from jsonb_array_elements(jsonb_build_array(
    row_data || '{"rate":40}',
    row_data || '{"approved":true}',
    row_data || '{"quantity":0}',
    row_data || '{"quantity":"12.5"}',
    row_data || '{"page":2.5}',
    row_data || '{"kind":"unclassified"}',
    row_data - 'source',
    'null'::jsonb
  ))
  loop
    begin
      perform public.sbuild_save_estimate_review_draft(first_project, 2, other_request, jsonb_build_array(invalid_row));
      raise exception 'An unsupported row was accepted';
    exception when invalid_parameter_value then null;
    end;
  end loop;

  if has_table_privilege('public.sbuild_estimate_review_drafts', 'INSERT')
     or has_table_privilege('public.sbuild_estimate_review_drafts', 'UPDATE')
     or has_table_privilege('public.sbuild_estimate_review_drafts', 'DELETE')
     or has_column_privilege('public.sbuild_estimate_review_drafts', 'actor_id', 'SELECT')
     or has_column_privilege('public.sbuild_estimate_review_drafts', 'request_id', 'SELECT') then
    raise exception 'Authenticated has direct write access or access to internal request columns';
  end if;

  perform set_config('request.jwt.claim.sub', other_owner::text, true);
  begin
    perform public.sbuild_save_estimate_review_draft(first_project, 0, first_request, first_rows);
    raise exception 'Different actor reused request ID';
  exception when unique_violation then null;
  end;
  if public.sbuild_save_estimate_review_draft(other_project, 0, other_request, first_rows) <> 1 then
    raise exception 'Independent project did not start at revision 1';
  end if;

  perform set_config('request.jwt.claim.sub', foreman_id::text, true);
  if (select count(revision) from public.sbuild_estimate_review_drafts) <> 2
     or exists (select project_id from public.sbuild_estimate_review_drafts where project_id = other_project) then
    raise exception 'Foreman did not see exactly the assigned project history';
  end if;
  begin
    perform public.sbuild_save_estimate_review_draft(other_project, 0, other_request, first_rows);
    raise exception 'Foreman could write to an unassigned project';
  exception when insufficient_privilege then null;
  end;
  if public.sbuild_save_estimate_review_draft(first_project, 2, gen_random_uuid(), first_rows) <> 3 then
    raise exception 'Assigned foreman could not save their project draft';
  end if;

  foreach denied_actor in array array[worker_id, inactive_owner]
  loop
    perform set_config('request.jwt.claim.sub', denied_actor::text, true);
    if exists (select project_id from public.sbuild_estimate_review_drafts) then
      raise exception 'Unauthorized account could see draft history';
    end if;
    begin
      perform public.sbuild_save_estimate_review_draft(first_project, 3, gen_random_uuid(), first_rows);
      raise exception 'Unauthorized account could save a review draft';
    exception when insufficient_privilege then null;
    end;
  end loop;
end;
$$;

set local role anon;
do $$
begin
  if has_column_privilege('public.sbuild_estimate_review_drafts', 'rows', 'SELECT')
     or has_function_privilege('public.sbuild_save_estimate_review_draft(uuid,integer,uuid,jsonb)', 'EXECUTE') then
    raise exception 'Anonymous has draft read or save access';
  end if;
end;
$$;

\if :{?retain_fixture_for_restore}
  commit;
\else
  rollback;
\endif
