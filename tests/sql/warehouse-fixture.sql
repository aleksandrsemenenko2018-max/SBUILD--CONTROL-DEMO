\set ON_ERROR_STOP on
do $$ begin
    if current_database() <> 'sbuild_warehouse_test' or to_regnamespace('auth') is not null then
        raise exception 'Use a new disposable database named sbuild_warehouse_test';
    end if;
    if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create schema sbuild_private;
create function auth.uid() returns uuid language sql stable as $$
    select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function sbuild_private.is_owner() returns boolean language sql stable as $$
    select auth.uid() = '00000000-0000-4000-8000-000000000001'::uuid
$$;
create function sbuild_private.can_manage_project(p uuid) returns boolean language sql stable as $$
    select coalesce((select sbuild_private.is_owner()) or
        (auth.uid() = '00000000-0000-4000-8000-000000000002'::uuid and
         p = '00000000-0000-4000-8000-000000000010'::uuid), false)
$$;
create table public.sbuild_audit_log (
    actor_id uuid, entity_table text, entity_id uuid, action text, details jsonb
);
\ir warehouse-tables-fixture.sql
insert into public.sbuild_material_requests(id, project_id, zone_id, status) values (
    '00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-000000000010',
    '00000000-0000-4000-8000-000000000040', 'requested'
);
