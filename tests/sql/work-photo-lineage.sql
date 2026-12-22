\set ON_ERROR_STOP on
-- Run only on an empty local disposable database named sbuild_photo_lineage_test.
do $$ begin
 if current_database() <> 'sbuild_photo_lineage_test' or
    current_setting('listen_addresses') <> '' or inet_client_addr() is not null then
   raise exception 'Refusing to run outside the socket-only disposable test database';
 end if;
 create role anon;
 create role authenticated;
 create role service_role;
end $$;
create schema sbuild_private;
create schema storage;
create table public.sbuild_work_photos (id uuid primary key, project_id uuid not null, report_id uuid not null, storage_path text not null);
create table storage.buckets (id text primary key, public boolean not null, versioning_status text);
create table storage.objects (id uuid primary key, bucket_id text not null references storage.buckets(id), name text not null, version text, archived_at timestamptz, is_delete_marker boolean, is_versioned boolean, unique(bucket_id,name));
\ir ../../supabase/staged/work_photo_lineage.sql
create function public.qa_id(n integer) returns uuid language sql immutable as
$$ select lpad(n::text,32,'0')::uuid $$;
insert into public.sbuild_work_photos values
 (qa_id(1),qa_id(11),qa_id(12),'source.png'),
 (qa_id(2),qa_id(11),qa_id(12),'copy.png'),
 (qa_id(3),qa_id(13),qa_id(14),'foreign.png');
insert into storage.buckets values ('sbuild-work-photos', false, 'ENABLED');
insert into storage.objects (id,bucket_id,name,version,is_delete_marker,is_versioned) values
 (qa_id(21),'sbuild-work-photos','source.png','v1',false,true),
 (qa_id(22),'sbuild-work-photos','copy.png','v2',false,true),
 (qa_id(23),'sbuild-work-photos','foreign.png','v3',false,true);
do $$ begin
 if exists(select 1 from sbuild_private.work_photo_lineage) then raise exception 'historical rows classified'; end if;
 begin
   if has_table_privilege('anon','sbuild_private.work_photo_lineage','INSERT') or
      has_table_privilege('authenticated','sbuild_private.work_photo_lineage','INSERT') or
      has_table_privilege('service_role','sbuild_private.work_photo_lineage','INSERT') then
     raise exception 'unexpected grant';
   end if;
 end;
 begin
   insert into sbuild_private.work_photo_lineage values
     (qa_id(31),qa_id(11),qa_id(12),qa_id(1),qa_id(3),qa_id(21),qa_id(23),'v1','v3',repeat('a',64),repeat('b',64),'synthetic only');
   raise exception 'cross-scope acceptance';
 exception when check_violation then null; end;
 begin
   insert into sbuild_private.work_photo_lineage values
     (qa_id(31),qa_id(11),qa_id(12),qa_id(1),qa_id(2),qa_id(21),qa_id(22),'v1','stale',repeat('a',64),repeat('b',64),'synthetic only');
   raise exception 'stale storage version accepted';
 exception when check_violation then null; end;
 update storage.buckets set versioning_status='DISABLED';
 begin
   insert into sbuild_private.work_photo_lineage values (qa_id(31),qa_id(11),qa_id(12),qa_id(1),qa_id(2),qa_id(21),qa_id(22),'v1','v2',repeat('a',64),repeat('b',64),'synthetic only');
   raise exception 'disabled version accepted';
 exception when check_violation then null; end;
 update storage.buckets set versioning_status='ENABLED';
 update storage.objects set archived_at=now() where id=qa_id(22);
 begin
   insert into sbuild_private.work_photo_lineage values (qa_id(31),qa_id(11),qa_id(12),qa_id(1),qa_id(2),qa_id(21),qa_id(22),'v1','v2',repeat('a',64),repeat('b',64),'synthetic only');
   raise exception 'archived version accepted';
 exception when check_violation then null; end;
 update storage.objects set archived_at=null where id=qa_id(22);
 update storage.objects set is_delete_marker=true where id=qa_id(22);
 begin
   insert into sbuild_private.work_photo_lineage values (qa_id(31),qa_id(11),qa_id(12),qa_id(1),qa_id(2),qa_id(21),qa_id(22),'v1','v2',repeat('a',64),repeat('b',64),'synthetic only');
   raise exception 'delete marker version accepted';
 exception when check_violation then null; end;
 update storage.objects set is_delete_marker=false where id=qa_id(22);
 insert into sbuild_private.work_photo_lineage values
   (qa_id(31),qa_id(11),qa_id(12),qa_id(1),qa_id(2),qa_id(21),qa_id(22),'v1','v2',repeat('a',64),repeat('b',64),'synthetic only');
 begin
   update sbuild_private.work_photo_lineage set source_sha256=repeat('c',64);
   raise exception 'lineage changed';
 exception when check_violation then null; end;
 begin
   delete from sbuild_private.work_photo_lineage;
   raise exception 'lineage deleted';
 exception when check_violation then null; end;
 if (select count(*) from sbuild_private.work_photo_lineage) <> 1 then raise exception 'expected one attested derivative'; end if;
end $$;
