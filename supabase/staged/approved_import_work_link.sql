-- Optional post-approval mapping: keep the existing exact-version approval as the source.
-- Only links existing approved rows. Never creates new limits or changes rates.
begin;
create table sbuild_private.estimate_version_approvals (
  project_id uuid not null,
  import_id uuid not null,
  version integer not null,
  approved_by uuid not null,
  approved_at timestamptz not null default clock_timestamp(),
  mapping jsonb not null,
  primary key (project_id, import_id, version),
  foreign key (project_id, import_id, version)
    references public.sbuild_estimate_import_version_approvals(project_id, import_id, version)
);
create table sbuild_private.estimate_approved_work_lines (
  estimate_item_id uuid primary key references public.sbuild_estimate_items(id),
  project_id uuid not null,
  import_id uuid not null,
  foreign key (project_id, import_id) references sbuild_private.estimate_imports(project_id, import_id)
);
create table sbuild_private.estimate_version_report_rows (
  report_id uuid primary key references public.sbuild_work_reports(id) on delete cascade,
  project_id uuid not null,
  import_id uuid not null,
  version integer not null,
  row_number integer not null check (row_number > 0),
  foreign key (project_id, import_id, version)
    references sbuild_private.estimate_version_approvals(project_id, import_id, version)
);
create index estimate_version_report_rows_by_version
  on sbuild_private.estimate_version_report_rows(project_id,import_id,version,row_number);
alter table sbuild_private.estimate_version_approvals enable row level security;
alter table sbuild_private.estimate_approved_work_lines enable row level security;
alter table sbuild_private.estimate_version_report_rows enable row level security;
revoke all on sbuild_private.estimate_version_approvals, sbuild_private.estimate_approved_work_lines,
  sbuild_private.estimate_version_report_rows from public, anon, authenticated, service_role;

create function public.sbuild_review_approved_import_work_link(p_project_id uuid, p_import_id uuid, p_version integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  draft sbuild_private.estimate_import_versions%rowtype;
  approval sbuild_private.estimate_version_approvals%rowtype;
  latest integer;
begin
  perform sbuild_private.require_estimate_import_owner(p_project_id);
  if not exists(select 1 from public.sbuild_estimate_import_version_approvals stamp
    where (stamp.project_id,stamp.import_id,stamp.version)=(p_project_id,p_import_id,p_version)) then
    raise check_violation using message='Approve this saved estimate version before mapping work';
  end if;
  select * into draft from sbuild_private.estimate_import_versions v
  where (v.project_id,v.import_id,v.version) = (p_project_id,p_import_id,p_version);
  if not found then return null; end if;
  select * into approval from sbuild_private.estimate_version_approvals a
  where (a.project_id,a.import_id,a.version) = (p_project_id,p_import_id,p_version);
  select d.latest_version into latest from sbuild_private.estimate_imports d
  where (d.project_id,d.import_id) = (p_project_id,p_import_id);
  return sbuild_private.estimate_import_summary(draft) || jsonb_build_object(
    'is_latest', latest = p_version, 'approved_at', approval.approved_at, 'mapping', approval.mapping,
    'rows', (select jsonb_agg(jsonb_build_object('row_number', r.n, 'label', r.value->>'label',
      'kind', r.value->>'kind', 'unit', r.value->>'unit', 'quantity', r.value->'quantity',
      'report_count', case when approval.approved_at is not null then (
        select count(*) from sbuild_private.estimate_version_report_rows pin
        where (pin.project_id,pin.import_id,pin.version,pin.row_number) =
          (p_project_id,p_import_id,p_version,r.n)
      ) else 0 end,
      'candidates', case when approval.approved_at is not null or r.value->>'kind' is distinct from 'work'
        then '[]'::jsonb else coalesce((
        select jsonb_agg(to_jsonb(c) order by c.description,c.id) from (
          select i.id,i.description,z.name as zone_name
          from public.sbuild_estimate_items i
          left join public.sbuild_zones z on z.id = i.zone_id and z.project_id = i.project_id
          left join sbuild_private.estimate_approved_work_lines m on m.estimate_item_id = i.id
          where i.project_id = p_project_id and i.status = 'approved' and i.catalog_id is not null
            and i.unit = r.value->>'unit' and i.quantity = (r.value->>'quantity')::numeric
            and (m.estimate_item_id is null or (m.project_id,m.import_id) = (p_project_id,p_import_id))
          order by i.description,i.id limit 100
        ) c), '[]'::jsonb) end) order by r.n)
      from jsonb_array_elements(draft.rows) with ordinality r(value,n)));
end;
$$;

create function public.sbuild_link_approved_import_work(p_project_id uuid, p_import_id uuid,
  p_version integer, p_mapping jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  draft sbuild_private.estimate_import_versions%rowtype;
  saved sbuild_private.estimate_version_approvals%rowtype;
  item public.sbuild_estimate_items%rowtype;
  row_data record;
  item_id uuid;
  latest integer;
  work_count integer;
begin
  perform sbuild_private.require_estimate_import_owner(p_project_id);
  if jsonb_typeof(p_mapping) is distinct from 'object' or octet_length(p_mapping::text) > 65536 then
    raise invalid_parameter_value using message = 'Invalid estimate line mapping';
  end if;
  select d.latest_version into latest from sbuild_private.estimate_imports d
  where (d.project_id,d.import_id) = (p_project_id,p_import_id) for update;
  if not found then raise invalid_parameter_value using message = 'Unknown estimate'; end if;
  select * into saved from sbuild_private.estimate_version_approvals a
  where (a.project_id,a.import_id,a.version) = (p_project_id,p_import_id,p_version);
  if found then
    if saved.mapping is distinct from p_mapping then
      raise check_violation using message = 'Approved mapping is immutable';
    end if;
    return jsonb_build_object('project_id',p_project_id,'import_id',p_import_id,'version',p_version,'approved_at',saved.approved_at);
  end if;
  if latest is distinct from p_version then
    raise serialization_failure using message = 'Open the latest saved estimate before approval';
  end if;
  if not exists(select 1 from public.sbuild_estimate_import_version_approvals stamp
    where (stamp.project_id,stamp.import_id,stamp.version)=(p_project_id,p_import_id,p_version)) then
    raise check_violation using message='Approve this saved estimate version before mapping work';
  end if;
  select * into strict draft from sbuild_private.estimate_import_versions v
  where (v.project_id,v.import_id,v.version) = (p_project_id,p_import_id,p_version);
  if exists (select 1 from jsonb_array_elements(draft.rows) r(value) where coalesce(value->>'kind','') not in ('work','material')) then
    raise check_violation using message = 'Choose the type of every saved row before approval';
  end if;
  select count(*) into work_count from jsonb_array_elements(draft.rows) r(value) where value->>'kind' = 'work';
  if (select count(*) from jsonb_each(p_mapping)) <> work_count
    or (select count(distinct value) from jsonb_each(p_mapping)) <> work_count
    or exists (select 1 from jsonb_each_text(p_mapping) m where m.value is null
      or m.value !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
    raise check_violation using message = 'Map each work row to a different approved catalog line';
  end if;
  if exists (select 1 from sbuild_private.estimate_approved_work_lines m
    where (m.project_id,m.import_id) = (p_project_id,p_import_id)
      and m.estimate_item_id::text not in (select value from jsonb_each_text(p_mapping))) then
    raise check_violation using message = 'Do not remove a previously mapped work line from a revision';
  end if;
  -- Stable lock order across all mapping requests.
  for row_data in select r.value, r.n, p_mapping->>r.n::text as destination
    from jsonb_array_elements(draft.rows) with ordinality r(value,n)
    where r.value->>'kind' = 'work' order by destination loop
    item_id := row_data.destination::uuid;
    if item_id is null then raise check_violation using message = 'Missing work mapping'; end if;
    select * into item from public.sbuild_estimate_items i
    where i.id=item_id and i.project_id=p_project_id and i.status='approved' and i.catalog_id is not null
    for share;
    if not found or item.unit is distinct from row_data.value->>'unit'
      or item.quantity is distinct from (row_data.value->>'quantity')::numeric then
      raise check_violation using message = 'Work line must match the approved project, quantity and unit';
    end if;
    perform sbuild_private.lock_work_estimate_item(item_id);
    insert into sbuild_private.estimate_approved_work_lines (estimate_item_id,project_id,import_id)
      values (item_id,p_project_id,p_import_id) on conflict (estimate_item_id) do nothing;
    if not exists (select 1 from sbuild_private.estimate_approved_work_lines m
      where (m.estimate_item_id,m.project_id,m.import_id) = (item_id,p_project_id,p_import_id)) then
      raise check_violation using message = 'This work line belongs to a different imported estimate';
    end if;
  end loop;
  insert into sbuild_private.estimate_version_approvals(project_id,import_id,version,approved_by,mapping)
    values (p_project_id,p_import_id,p_version,auth.uid(),p_mapping) returning * into saved;
  return jsonb_build_object('project_id',p_project_id,'import_id',p_import_id,'version',p_version,'approved_at',saved.approved_at);
end;
$$;

create function sbuild_private.pin_report_estimate_version()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.estimate_item_id is null then return new; end if;
  perform sbuild_private.lock_work_estimate_item(new.estimate_item_id);
  insert into sbuild_private.estimate_version_report_rows(report_id,project_id,import_id,version,row_number)
  select new.id,a.project_id,a.import_id,a.version,entry.key::integer
  from sbuild_private.estimate_approved_work_lines m
  join lateral (select published.* from sbuild_private.estimate_version_approvals published
    where (published.project_id,published.import_id) = (m.project_id,m.import_id)
    order by published.version desc limit 1) a on true
  cross join lateral jsonb_each_text(a.mapping) entry
  where m.estimate_item_id=new.estimate_item_id and m.project_id=new.project_id
    and entry.value=new.estimate_item_id::text
  order by a.version desc limit 1;
  return new;
end;
$$;
create trigger pin_report_estimate_version after insert on public.sbuild_work_reports
for each row execute function sbuild_private.pin_report_estimate_version();

create function sbuild_private.protect_approved_estimate_work_line()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if row(new.project_id,new.zone_id,new.catalog_id,new.unit,new.quantity,new.status)
    is not distinct from row(old.project_id,old.zone_id,old.catalog_id,old.unit,old.quantity,old.status) then
    return new;
  end if;
  perform sbuild_private.lock_work_estimate_item(old.id);
  if exists (select 1 from sbuild_private.estimate_approved_work_lines m where m.estimate_item_id=old.id) then
    raise check_violation using message = 'Cannot change the scope or quantity of a versioned approved work line';
  end if;
  return new;
end;
$$;
create trigger aa_protect_approved_estimate_work_line before update of project_id,zone_id,catalog_id,unit,quantity,status
on public.sbuild_estimate_items for each row execute function sbuild_private.protect_approved_estimate_work_line();

revoke all on function sbuild_private.pin_report_estimate_version(),sbuild_private.protect_approved_estimate_work_line(),
  public.sbuild_review_approved_import_work_link(uuid,uuid,integer),public.sbuild_link_approved_import_work(uuid,uuid,integer,jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.sbuild_review_approved_import_work_link(uuid,uuid,integer),
  public.sbuild_link_approved_import_work(uuid,uuid,integer,jsonb) to authenticated;
notify pgrst, 'reload schema';
commit;
