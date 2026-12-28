begin;
do $$
begin
 if not exists(select from pg_proc where oid='sbuild_private.can_access_project(uuid)'::regprocedure and prosecdef and proowner=current_user::regrole)
 or exists(select from pg_class where oid in ('storage.objects'::regclass,'public.sbuild_projects'::regclass,'public.sbuild_project_members'::regclass,'public.sbuild_profiles'::regclass) and not relrowsecurity)
 then raise exception 'Review helper ownership/security and RLS before proceeding'; end if;
end $$;
create schema sbuild_admission;
revoke all on schema sbuild_admission from public,anon,authenticated,service_role;
alter default privileges in schema sbuild_admission revoke execute on functions from public;
create table sbuild_admission.requests (
 id uuid primary key default gen_random_uuid(), project_id uuid not null references public.sbuild_projects,
 issuer uuid not null, claim_hash bytea unique, code_hash bytea unique,
 valid_until timestamptz not null, ends_at timestamptz,
 applicant uuid, requested_name text, decision_by uuid, decided_at timestamptz,
 state text not null default 'issued' check(state in ('issued','pending','approved','rejected','revoked')),
 revoked_at timestamptz, revoked_by uuid
);
create unique index one_pending on sbuild_admission.requests(applicant) where state='pending';
create unique index one_grant on sbuild_admission.requests(applicant,project_id) where state='approved';
create function sbuild_admission.removed() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update sbuild_admission.requests set state='revoked', revoked_at=clock_timestamp(), revoked_by=auth.uid()
 where applicant=old.user_id and project_id=old.project_id and state='approved';
 return old;
end $$;
create trigger admission_removed after delete on public.sbuild_project_members for each row execute function sbuild_admission.removed();

-- Only narrow existing permissions. Track a managed worker after removal as well.
create function sbuild_private.admission_scope(p text) returns boolean language sql volatile security definer set search_path='' as $$
 select auth.uid() is not null and (
 not exists(select from sbuild_admission.requests r where r.applicant=auth.uid() and r.state in ('approved','revoked'))
 or exists(select from public.sbuild_project_members m join public.sbuild_profiles u on u.user_id=m.user_id
 left join sbuild_admission.requests r on r.applicant=m.user_id and r.project_id=m.project_id and r.state='approved'
 where m.user_id=auth.uid() and u.active and (p is null or m.project_id::text=p)
 and (r.ends_at is null or r.ends_at>clock_timestamp())
 and (r.id is not null or not exists(select from sbuild_admission.requests x where x.applicant=m.user_id and x.project_id=m.project_id and x.state='revoked'))))
$$;
revoke all on function sbuild_private.admission_scope(text) from public,anon;
grant execute on function sbuild_private.admission_scope(text) to authenticated;
-- Preserve OID, argument name, and original body for both dependent policies and rollback.
create table sbuild_admission.original(def text);
do $$
declare f regprocedure:='sbuild_private.can_access_project(uuid)'::regprocedure; src text:=pg_get_functiondef(f);
begin
 insert into sbuild_admission.original values(src);
 execute replace(src,'FUNCTION sbuild_private.can_access_project(','FUNCTION sbuild_admission.prior_access(');
 execute format('create or replace function sbuild_private.can_access_project(%s) returns boolean language sql volatile security definer set search_path='''' as %L',
 pg_get_function_arguments(f),'select $1 is not null and sbuild_private.admission_scope($1::text) and sbuild_admission.prior_access($1)');
end $$;
-- Supplement existing RLS. Do not add any permissive read policy.
do $$
declare t record;
begin
 for t in select c.oid::regclass rel,case when c.relname='sbuild_projects' then 'id' else 'project_id' end col
 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and starts_with(c.relname,'sbuild_')
 and c.relkind='r' and c.relrowsecurity and (c.relname='sbuild_projects' or exists(select from pg_attribute a where a.attrelid=c.oid and a.attname='project_id' and not a.attisdropped))
 loop
 execute format('create policy admission_no_anon on %s as restrictive for all to anon using (false)',t.rel);
 execute format('create policy admission_boundary on %s as restrictive for all to authenticated using (sbuild_private.admission_scope(coalesce(%I::text,'''')))',t.rel,t.col);
 end loop;
end $$;
create policy admission_no_anon on storage.objects as restrictive for all to anon using (bucket_id not in ('sbuild-project-pdfs','sbuild-work-photos'));
create policy admission_profile_only on public.sbuild_profiles as restrictive for select to authenticated using (
 user_id=auth.uid() or sbuild_private.admission_scope(null));
create policy admission_no_anon on public.sbuild_profiles as restrictive for all to anon using (false);
create policy admission_boundary on storage.objects as restrictive for all to authenticated using (
 sbuild_private.admission_scope(case when bucket_id in ('sbuild-project-pdfs','sbuild-work-photos') and strpos(name,'/')>1 then split_part(name,'/',1) else '' end));
-- Identity and membership changes require a trusted server path.
do $$
declare rel regclass;
begin
 foreach rel in array array['public.sbuild_profiles'::regclass,'public.sbuild_project_members'::regclass] loop
  if not (select relrowsecurity from pg_class where oid=rel) then raise exception 'RLS required'; end if;
  execute format('create policy admission_insert on %s as restrictive for insert to authenticated,anon with check (false)',rel);
  execute format('create policy admission_update on %s as restrictive for update to authenticated,anon using (false)',rel);
  execute format('create policy admission_delete on %s as restrictive for delete to authenticated,anon using (false)',rel);
 end loop;
end $$;

-- PostgREST pre-request hook, activated separately after checking any existing hook.
-- Managed users may call only audited project-aware RPCs.
create table sbuild_admission.reviewed_rpc(path text primary key);
create function public.sbuild_admission_pre_request() returns void language plpgsql security definer set search_path='' as $$
declare route text:=current_setting('request.path',true);
begin
 if auth.uid() is null then return; end if;
 if route='/sbuild_profiles' then return; end if;
 if route='/rpc/sbuild_access_request' then
  perform set_config('sbuild.admission_checked',txid_current()::text,true);
  return;
 end if;
 if exists(select from sbuild_admission.requests where applicant=auth.uid() and (state='revoked' or (state='approved' and ends_at is not null))) then
  if not sbuild_private.admission_scope(null) or route is null or
     (not exists(select from sbuild_admission.reviewed_rpc x where x.path=route)
      and not exists(select from pg_class c join pg_namespace n on n.oid=c.relnamespace
       where n.nspname='public' and c.relkind='r' and c.relrowsecurity and route='/'||c.relname
       and exists(select from pg_policy pol where pol.polrelid=c.oid and pol.polname='admission_boundary')))
  then raise insufficient_privilege; end if;
 end if;
end $$;
revoke all on function public.sbuild_admission_pre_request() from public;
grant execute on function public.sbuild_admission_pre_request() to anon,authenticated,service_role;

create function public.sbuild_access_request(body jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare actor uuid:=auth.uid(); a text:=body->>'action'; p uuid; deadline timestamptz; token text; code text;
 r sbuild_admission.requests; result jsonb; nm text:=btrim(body->>'name');
begin
 if actor is null or coalesce((auth.jwt()->>'is_anonymous')::boolean,false) or jsonb_typeof(body) is distinct from 'object' then raise insufficient_privilege; end if;
 if octet_length(body::text)>4096 then raise insufficient_privilege; end if;
 if a='redeem' then
  if jsonb_typeof(body->'name') is distinct from 'string' or body-array['action','token','code','name'] <> '{}'::jsonb or (body?'token')=(body?'code') or coalesce(length(nm),0) not between 1 and 120 then raise insufficient_privilege; end if;
  select * into r from sbuild_admission.requests where
   claim_hash=sha256(convert_to(body->>'token','UTF8')) or code_hash=sha256(convert_to(body->>'code','UTF8')) for update;
  if not found or r.state<>'issued' or r.issuer=actor or r.valid_until<=clock_timestamp() or r.ends_at<=clock_timestamp() then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text,0));
  if exists(select from public.sbuild_profiles where user_id=actor and (role is distinct from 'worker' or active is not true)) then raise insufficient_privilege; end if;
  -- A pending request must never become a shortcut around later removal.
  if exists(select from public.sbuild_project_members m where m.user_id=actor and m.project_id=r.project_id
    and not exists(select from sbuild_admission.requests prev where prev.applicant=actor and prev.project_id=m.project_id
      and prev.state='approved' and prev.ends_at<=clock_timestamp())) then raise insufficient_privilege; end if;
  update sbuild_admission.requests set state='rejected',decided_at=clock_timestamp() where applicant=actor and state='pending' and valid_until<=clock_timestamp();
  if r.valid_until<=clock_timestamp() then raise insufficient_privilege; end if;
  update sbuild_admission.requests set applicant=actor,requested_name=nm,state='pending',claim_hash=null,code_hash=null where id=r.id;
  return '{"status":"pending"}';
 end if;
 perform from public.sbuild_profiles where user_id=actor and role='owner' and active for share;
 if not found or sbuild_private.is_owner() is not true then raise insufficient_privilege; end if;
 if a='create' then
  if body->>'role' is distinct from 'worker' or body-array['action','role','project_id','ends_at'] <> '{}'::jsonb then raise insufficient_privilege; end if;
  p:=(body->>'project_id')::uuid;
  if p is null or sbuild_private.can_access_project(p) is not true then raise insufficient_privilege; end if;
  if body?'ends_at' and coalesce(body->>'ends_at','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}(:[0-9]{2}(\.[0-9]+)?)?Z$' then raise insufficient_privilege; end if;
  deadline:=(body->>'ends_at')::timestamptz;
  if deadline<=clock_timestamp() then raise insufficient_privilege; end if;
  token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
  code:=replace(gen_random_uuid()::text,'-','');
  insert into sbuild_admission.requests(project_id,issuer,claim_hash,code_hash,valid_until,ends_at)
  values(p,actor,sha256(convert_to(token,'UTF8')),sha256(convert_to(code,'UTF8')),least(clock_timestamp()+interval '48 hours',deadline),deadline);
  return jsonb_build_object('token',token,'code',code);
 elsif a in ('list','history') then
  select jsonb_agg(jsonb_build_object('request_id',id,'user_id',applicant,'requested_name',requested_name,'requested_role','worker','project_id',project_id,'ends_at',ends_at,'valid_until',valid_until,'status',case when (state='approved' and ends_at<=clock_timestamp()) or (state in ('pending','issued') and valid_until<=clock_timestamp()) then 'expired' else state end,'decided_at',decided_at,'revoked_at',revoked_at) order by valid_until,id) into result
  from sbuild_admission.requests where sbuild_private.can_access_project(project_id) and (a='history' or (state='pending' and valid_until>clock_timestamp()));
  return jsonb_build_object('requests',coalesce(result,'[]'));
 elsif a in ('approve','reject','cancel') then
  select * into r from sbuild_admission.requests where id=(body->>'request_id')::uuid for update;
  if not found or sbuild_private.can_access_project(r.project_id) is not true or body-array['action','request_id','user_id'] <> '{}'::jsonb then raise insufficient_privilege; end if;
  if a='cancel' and r.state in ('issued','pending') then
   update sbuild_admission.requests set state='rejected',decision_by=actor,decided_at=clock_timestamp(),claim_hash=null,code_hash=null where id=r.id;
   return '{"status":"rejected"}';
  end if;
  if a='cancel' or r.applicant is null or r.applicant is distinct from (body->>'user_id')::uuid or r.applicant=actor then raise insufficient_privilege; end if;
  if r.state='approved' and a='approve' and (r.ends_at is null or r.ends_at>clock_timestamp()) then return '{"status":"approved"}'; end if;
  if r.state<>'pending' or r.valid_until<=clock_timestamp() then raise insufficient_privilege; end if;
  if a='approve' then
   if current_setting('sbuild.admission_checked',true) is distinct from txid_current()::text or not exists(select from pg_roles where rolname='authenticator' and 'pgrst.db_pre_request=public.sbuild_admission_pre_request'=any(rolconfig)) then raise insufficient_privilege; end if;
   perform pg_advisory_xact_lock(hashtextextended(r.applicant::text,0));
   if not exists(select from public.sbuild_profiles where user_id=r.issuer and active and role='owner') then raise insufficient_privilege; end if;
   insert into public.sbuild_profiles(user_id,role,active,full_name) values(r.applicant,'worker',true,r.requested_name) on conflict(user_id) do nothing;
   perform from public.sbuild_profiles where user_id=r.applicant and active and role='worker' for update;
   if not found then raise insufficient_privilege; end if;
   -- Replace only an expired managed membership on explicit fresh approval.
   delete from public.sbuild_project_members m where m.project_id=r.project_id and m.user_id=r.applicant and exists(
    select from sbuild_admission.requests old where old.project_id=m.project_id and old.applicant=m.user_id and old.state='approved' and old.ends_at<=clock_timestamp());
   insert into public.sbuild_project_members(project_id,user_id) values(r.project_id,r.applicant);
  end if;
  if r.valid_until<=clock_timestamp() then raise insufficient_privilege; end if;
  update sbuild_admission.requests set state=case when a='approve' then 'approved' else 'rejected' end,decision_by=actor,decided_at=clock_timestamp() where id=r.id returning state into a;
  return jsonb_build_object('status',a);
 end if;
 raise insufficient_privilege;
end $$;
revoke all on function public.sbuild_access_request(jsonb) from public,anon,service_role;
grant execute on function public.sbuild_access_request(jsonb) to authenticated;
revoke all on all tables in schema sbuild_admission from public,anon,authenticated,service_role;
revoke all on all functions in schema sbuild_admission from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
