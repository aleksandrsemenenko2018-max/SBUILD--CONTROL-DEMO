-- Increment after up.sql. Install while requests are drained, before enable.sql.
begin;
do $$
declare rel regclass;
begin
 if exists(select from sbuild_admission.reviewed_rpc) then raise exception 'Review existing exceptions first'; end if;
 foreach rel in array array['public.sbuild_projects'::regclass,'public.sbuild_profiles'::regclass,
  'public.sbuild_project_members'::regclass,'public.sbuild_work_assignments'::regclass,
  'public.sbuild_work_assignment_acknowledgements'::regclass,'public.sbuild_work_assignment_events'::regclass,
  'public.sbuild_work_reports'::regclass,'public.sbuild_questions'::regclass,'public.sbuild_question_messages'::regclass,
  'public.sbuild_zones'::regclass,'public.sbuild_issues'::regclass,'storage.objects'::regclass] loop
  if not (select relrowsecurity from pg_class where oid=rel) then raise exception 'Missing RLS on %',rel; end if;
  if exists(select from pg_attribute where attrelid=rel and attname='project_id' and not attisdropped)
    and not exists(select from pg_policy where polrelid=rel and polname='admission_boundary' and not polpermissive)
  then raise exception 'Install dependencies before up.sql: %',rel; end if;
 end loop;
 if (select count(*) from storage.buckets where id in ('sbuild-project-pdfs','sbuild-receipts','sbuild-work-photos','sbuild-question-media') and not public)<>4
 then raise exception 'Require four private buckets'; end if;
end $$;

-- Source fingerprints from the reviewed staged definitions, not from the target.
create table sbuild_admission.routines(
 routine regprocedure primary key, source_digest text not null, worker_route boolean not null
);
revoke all on sbuild_admission.routines from public,anon,authenticated,service_role;
insert into sbuild_admission.routines values
 ('public.sbuild_worker_report_issues(uuid)','b84ef262881e991abbd9723ab9fccd8fbde9ef81702eeb7b085ce91079de2064',true),
 ('public.sbuild_worker_resolve_report_issue(uuid,uuid,text)','44ef5ded607c54b8631da01eb988296d56c0ac76313b17756e8fa6eb78c784a5',true),
 ('public.sbuild_set_project_staff_title(uuid,uuid,uuid,text,text)','1d07c35d131b925b9170adf74ded5d57b8521fa996b7d723d79416f065947e22',false),
 ('public.sbuild_set_staff_active(uuid,uuid,boolean,text)','02dd0b0e2c5146d1a605afccda4f26f532c1d89bb6247b9ef703177bbf61784b',false),
 ('public.sbuild_add_project_staff_by_nickname(uuid,text,uuid)','6c901488e283acbe2f485a82920c765e85608fd32991fdf1c887943f3ebe63ec',false),
 ('public.sbuild_revoke_project_membership(uuid,uuid,uuid,text)','cac80aa38694c643e632ab68fcbf84d994c29ce63381290a18423975fde31c98',false)
;
create function sbuild_admission.verified(f oid) returns boolean language sql stable set search_path='' as $$
 select exists(select from sbuild_admission.routines r join pg_proc p on p.oid=r.routine
  where r.routine=f and p.prosecdef and p.prokind='f' and p.pronamespace='public'::regnamespace
  and (not r.worker_route or case p.proname
   when 'sbuild_worker_report_issues' then p.proargnames[1]='p_project_id'
   when 'sbuild_worker_resolve_report_issue' then p.proargnames=array['p_project_id','p_issue_id','p_resolution']
   else false end)
  and p.proowner=current_user::regrole and p.proconfig @> array['search_path=""']
  and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex')=r.source_digest
  and has_function_privilege('authenticated',p.oid,'EXECUTE') and not has_function_privilege('anon',p.oid,'EXECUTE')
  and not exists(select from pg_proc other where other.pronamespace=p.pronamespace and other.proname=p.proname and other.oid<>p.oid))
$$;
revoke all on function sbuild_admission.verified(oid) from public,anon,authenticated,service_role;
do $$
declare r record;
begin
 for r in select * from sbuild_admission.routines loop
  if not sbuild_admission.verified(r.routine) then raise exception 'Unverified routine %',r.routine; end if;
 end loop;
end $$;
insert into sbuild_admission.reviewed_rpc
 select '/rpc/'||p.proname from sbuild_admission.routines r join pg_proc p on p.oid=r.routine where r.worker_route;

-- Keep all earlier gates. Check signatures again on RPC access, including after a schema reload.
do $$
declare src text:=pg_get_functiondef('public.sbuild_admission_pre_request()'::regprocedure);
 needle text:='select from sbuild_admission.reviewed_rpc x where x.path=route';
begin
 if strpos(src,needle)=0 then raise exception 'Unexpected pre-request function'; end if;
 -- foreground-access.js needs a successful empty page to clear revoked objects.
 if strpos(src,$a$if route='/sbuild_profiles' then$a$)=0 or not exists(
   select from pg_policy where polrelid='public.sbuild_projects'::regclass and polname='admission_boundary' and not polpermissive)
 then raise exception 'Project read gate missing'; end if;
 src:=replace(src,$a$if route='/sbuild_profiles' then$a$,
  $b$if route='/sbuild_profiles' or (route='/sbuild_projects' and current_setting('request.method',true) in ('GET','HEAD')) then$b$);
 execute replace(src,needle,$fragment$select from sbuild_admission.reviewed_rpc x
  join pg_proc p on x.path='/rpc/'||p.proname
  join sbuild_admission.routines r on r.routine=p.oid and r.worker_route
  where x.path=route and sbuild_admission.verified(p.oid)$fragment$);
end $$;

-- Rows without project_id inherit visibility through their RLS-filtered parent.
do $$
declare child regclass;
begin
 foreach child in array array['public.sbuild_work_assignment_acknowledgements'::regclass,'public.sbuild_work_assignment_events'::regclass] loop
  execute format('create policy admission_boundary on %s as restrictive for all to authenticated using (
    exists(select from public.sbuild_work_assignments a where a.id=assignment_id and sbuild_private.admission_scope(a.project_id::text)))',child);
 end loop;
end $$;
create policy admission_boundary on public.sbuild_question_messages as restrictive for all to authenticated using (
 exists(select from public.sbuild_questions q where q.id=question_id and sbuild_private.admission_scope(q.project_id::text)));

-- Storage calls do not pass through the PostgREST hook. Keep business RLS in force.
create function sbuild_private.admission_file(bucket text, path text, writing boolean)
returns boolean language plpgsql volatile security invoker set search_path='' as $$
declare parts text[]:=string_to_array(path,'/');
begin
 if sbuild_private.admission_scope('') then return true; end if;
 if path is null or path ~ '(^|/)([.]{1,2})?(/|$)' then return false; end if;
 if bucket in ('sbuild-work-photos','sbuild-project-pdfs') then
  return cardinality(parts)>=2 and sbuild_private.admission_scope(parts[1]);
 elsif bucket='sbuild-question-media' and cardinality(parts)=3 then
  return exists(select from public.sbuild_questions q where q.id::text=parts[2] and q.created_by::text=parts[1]
   and sbuild_private.admission_scope(q.project_id::text)
   and ((writing and q.created_by=auth.uid() and q.status='draft')
     or (not writing and exists(select from public.sbuild_question_messages m where m.question_id=q.id and m.media_path=path))));
 end if;
 -- Receipts have no worker route. New buckets require a separate review.
 return false;
end $$;
revoke all on function sbuild_private.admission_file(text,text,boolean) from public,anon;
grant execute on function sbuild_private.admission_file(text,text,boolean) to authenticated;
alter policy admission_no_anon on storage.objects using (bucket_id not in ('sbuild-work-photos','sbuild-project-pdfs','sbuild-question-media','sbuild-receipts'));
alter policy admission_boundary on storage.objects using (sbuild_private.admission_file(bucket_id,name,false))
 with check (sbuild_private.admission_file(bucket_id,name,true));
notify pgrst,'reload schema';
commit;
