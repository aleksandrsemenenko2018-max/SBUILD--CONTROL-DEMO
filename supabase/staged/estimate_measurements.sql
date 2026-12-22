-- After estimate_import_room_provenance and project_pdf_catalog.
-- Extend the JSONB contract without replacing the four #337 public RPCs.
begin;

do $$
begin
  if to_regclass('sbuild_private.estimate_import_versions') is null
    or to_regclass('public.sbuild_project_pdfs') is null
    or to_regprocedure('sbuild_private.require_estimate_import_owner(uuid)') is null
    or to_regprocedure('sbuild_private.validate_estimate_import_rows(jsonb)') is null
    or to_regprocedure('public.sbuild_save_estimate_import(uuid,uuid,uuid,integer,text,jsonb)') is null
    or to_regprocedure('public.sbuild_get_estimate_import(uuid,uuid,integer)') is null
    or to_regprocedure('public.sbuild_list_estimate_imports(uuid)') is null
    or to_regprocedure('public.sbuild_list_estimate_import_versions(uuid,uuid)') is null then
    raise object_not_in_prerequisite_state using message='Verify the versioned JSONB estimate baseline and project PDF catalog';
  end if;
end $$;

-- The first owner-provided digest for a registered PDF is pinned transactionally.
-- This records evidence, not an independent server download or attestation of bytes.
create table sbuild_private.estimate_pdf_fingerprints (
  pdf_id uuid primary key references public.sbuild_project_pdfs(id),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  recorded_by uuid not null references public.sbuild_profiles(user_id),
  recorded_at timestamptz not null default statement_timestamp()
);
alter table sbuild_private.estimate_pdf_fingerprints enable row level security;
revoke all on sbuild_private.estimate_pdf_fingerprints from public, anon, authenticated, service_role;

create function sbuild_private.measure_points(points jsonb, minimum integer, maximum integer)
returns boolean language plpgsql immutable security invoker set search_path = '' as $$
declare
  pair jsonb;
  value jsonb;
begin
  if jsonb_typeof(points) is distinct from 'array' then return false; end if;
  if jsonb_array_length(points) not between minimum and maximum then return false; end if;
  for pair in select jsonb_array_elements(points) loop
    if jsonb_typeof(pair) <> 'array' then return false; end if;
    if jsonb_array_length(pair) <> 2 then return false; end if;
    for value in select jsonb_array_elements(pair) loop
      if jsonb_typeof(value) <> 'number' then return false; end if;
      if abs((value #>> '{}')::numeric) > 1e308 then return false; end if;
    end loop;
  end loop;
  return points->0 <> points->1;
end $$;

create function sbuild_private.valid_measure_scale(scale_data jsonb)
returns boolean language plpgsql immutable security invoker set search_path = '' as $$
declare
  segment jsonb;
  dx numeric;
  dy numeric;
  dx1 numeric;
  dy1 numeric;
  len numeric;
  len1 numeric;
  ratio numeric;
  ratio1 numeric;
begin
  if jsonb_typeof(scale_data) is distinct from 'object' then return false; end if;
  if (scale_data - array['points','metres','scanCheck']) <> '{}'::jsonb then return false; end if;
  for segment in select scale_data - 'scanCheck'
                 union all select scale_data->'scanCheck' where scale_data ? 'scanCheck' loop
    if jsonb_typeof(segment) is distinct from 'object' then return false; end if;
    if (segment - array['points','metres']) <> '{}'::jsonb
      or not sbuild_private.measure_points(segment->'points',2,2)
      or not sbuild_private.valid_estimate_import_quantity(segment->'metres') then return false; end if;
    dx := (segment#>>'{points,1,0}')::numeric - (segment#>>'{points,0,0}')::numeric;
    dy := (segment#>>'{points,1,1}')::numeric - (segment#>>'{points,0,1}')::numeric;
    len := sqrt(dx*dx+dy*dy);
    if len <= 0 then return false; end if;
    ratio := (segment->>'metres')::numeric / len;
    if ratio1 is not null then
      -- Two independent axes, at least 60 degrees apart, scales within 1%.
      return abs(dx*dx1+dy*dy1) <= 0.5*len*len1
        and abs(ratio-ratio1) <= 0.01*least(ratio,ratio1);
    end if;
    dx1 := dx;
    dy1 := dy;
    len1 := len;
    ratio1 := ratio;
  end loop;
  return true;
end $$;

-- Preserve the complete existing validator, including its previous limits and room semantics.
alter function sbuild_private.validate_estimate_import_rows(jsonb)
  rename to validate_estimate_import_rows_before_marks;
create function sbuild_private.validate_estimate_import_rows(p_rows jsonb)
returns void language plpgsql immutable security invoker set search_path = '' as $$
declare
  r jsonb;
  m jsonb;
  ring jsonb;
  mark_key text;
  seen text[] := '{}';
  legacy jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or octet_length(p_rows::text)>2097152 then
    raise invalid_parameter_value;
  end if;
  if jsonb_array_length(p_rows) not between 1 and 1000 then raise invalid_parameter_value; end if;
  if not exists (select 1 from jsonb_array_elements(p_rows) x where x ? 'measurement') then
    perform sbuild_private.validate_estimate_import_rows_before_marks(p_rows);
    return;
  end if;
  select jsonb_agg(value - 'measurement' order by ordinality)
    into legacy from jsonb_array_elements(p_rows) with ordinality;
  perform sbuild_private.validate_estimate_import_rows_before_marks(legacy);
  for r in select jsonb_array_elements(p_rows) loop
    if not (r ? 'measurement') then continue; end if;
    m := r->'measurement';
    if jsonb_typeof(m) is distinct from 'object' then raise invalid_parameter_value; end if;
    if (
      (m - array['schema','id','page','pdfSha256','scale','unit','points','rings','depthMetres','verified','review','binding','document'])='{}'::jsonb
      and m->'schema'='1'::jsonb and m->'verified'='true'::jsonb
      and jsonb_typeof(m->'pdfSha256')='string' and m->>'pdfSha256' ~ '^[a-f0-9]{64}$'
      and m->'page'=r->'page' and jsonb_typeof(m->'page')='number'
      and m->>'id' ~ '^M[1-9][0-9]*[.][1-9][0-9]*$'
      and split_part(m->>'id','.',1)='M'||(r->>'page')
      and m->>'unit' in ('м.п.','м²','м³') and m->'unit'=r->'unit'
      and m->'review'=jsonb_build_object('label',r->'label','kind',r->'kind','quantity',r->'quantity','unit',r->'unit')
      and sbuild_private.valid_measure_scale(m->'scale')
      and case when m->>'unit'='м.п.' then sbuild_private.measure_points(m->'points',2,2)
               else sbuild_private.measure_points(m->'points',3,32) end
      and case when m->>'unit'='м³' then sbuild_private.valid_estimate_import_quantity(m->'depthMetres')
               else m->'depthMetres'='null'::jsonb end
    ) is not true then raise invalid_parameter_value using message='Invalid or unreviewed measurement'; end if;
    mark_key := (m->>'pdfSha256') || ':' || (m->>'id');
    if mark_key = any(seen) then raise invalid_parameter_value using message='Repeated measurement'; end if;
    seen := array_append(seen,mark_key);
    if m ? 'rings' then
      if m->>'unit'='м.п.' or jsonb_typeof(m->'rings') <> 'array' then raise invalid_parameter_value; end if;
      if jsonb_array_length(m->'rings') not between 1 and 15 then raise invalid_parameter_value; end if;
      for ring in select jsonb_array_elements(m->'rings') loop
        if (jsonb_typeof(ring)='object' and (ring - array['type','points'])='{}'::jsonb
          and ring->>'type' in ('area','hole') and sbuild_private.measure_points(ring->'points',3,32))
          is not true then raise invalid_parameter_value using message='Invalid contour'; end if;
      end loop;
    end if;
  end loop;
end $$;

-- Use the INSERT tuple itself after the RPC has locked the parent and checked
-- idempotency. A retry does not create another version or pin another file.
create function sbuild_private.enforce_estimate_measurement_binding()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare
  item record;
  m jsonb;
  doc jsonb;
  registered uuid;
  pinned text;
begin
  if tg_op <> 'INSERT' then
    if exists (select 1 from jsonb_array_elements(old.rows) x where x ? 'measurement') then
      raise check_violation using message='Measured versions are append-only';
    end if;
    if tg_op='DELETE' then return old; end if;
    if exists (select 1 from jsonb_array_elements(new.rows) x where x ? 'measurement') then
      raise check_violation using message='Create a separate measured version';
    end if;
    return new;
  end if;
  for item in select value, ordinality from jsonb_array_elements(new.rows) with ordinality
              where value ? 'measurement' loop
    m := item.value->'measurement';
    perform sbuild_private.require_estimate_import_owner(new.project_id);
    if new.created_by is distinct from auth.uid() then raise insufficient_privilege; end if;
    if m->'binding' is distinct from jsonb_build_object('projectId',new.project_id,'importId',new.import_id,
        'version',new.version,'row',item.ordinality) then
      raise invalid_parameter_value using message='Wrong project, draft, version or row for measurement';
    end if;
    if m ? 'document' then
      doc := m->'document';
      select pdf.id into registered from public.sbuild_project_pdfs pdf
        where pdf.id=(doc->>'pdfId')::uuid and pdf.project_id=new.project_id
          and sbuild_private.can_view_project_pdfs(pdf.project_id)
          and doc=jsonb_build_object('pdfId',pdf.id,'projectId',pdf.project_id,'roomId',pdf.room_id)
          and (pdf.room_id is null or exists (
            select 1 from public.sbuild_zones z where z.id=pdf.room_id and z.project_id=pdf.project_id and z.kind='room'))
        for key share;
      if not found then raise insufficient_privilege using message='PDF is outside the draft scope'; end if;
      insert into sbuild_private.estimate_pdf_fingerprints(pdf_id,sha256,recorded_by)
        values(registered,m->>'pdfSha256',new.created_by) on conflict (pdf_id) do nothing;
      select sha256 into strict pinned from sbuild_private.estimate_pdf_fingerprints where pdf_id=registered;
      if pinned is distinct from m->>'pdfSha256' then
        raise check_violation using message='Registered document bytes changed';
      end if;
    end if;
  end loop;

  -- The save RPC already serialized callers on the draft head. Preserve the
  -- whole source geometry across versions, even if an older client sends no
  -- measurement keys. Reordering, reviewed edits and extra marks are allowed.
  -- A lost-response retry returns its original snapshot before any INSERT.
  if new.version > 1 and exists (
    select 1 from sbuild_private.estimate_import_versions v
      cross join lateral jsonb_array_elements(v.rows) prior
     where (v.project_id,v.import_id,v.version)=(new.project_id,new.import_id,new.version-1)
       and prior.value ? 'measurement'
       -- The validator already enforces unique (hash, mark id). An older
       -- local mark may gain a verified registration once, never change it.
       and not exists (
         select 1 from jsonb_array_elements(new.rows) incoming
         where incoming.value ? 'measurement'
           and (prior.value->'measurement') - array['binding','review','verified','document']
             = (incoming.value->'measurement') - array['binding','review','verified','document']
           and (not ((prior.value->'measurement') ? 'document') or
             prior.value#>'{measurement,document}'=incoming.value#>'{measurement,document}')
       )
  ) then
    raise serialization_failure using message='A saved drawing measurement would be lost. Reopen with a compatible client.';
  end if;
  return new;
end $$;

revoke all on function sbuild_private.validate_estimate_import_rows(jsonb),
  sbuild_private.measure_points(jsonb,integer,integer), sbuild_private.valid_measure_scale(jsonb),
  sbuild_private.enforce_estimate_measurement_binding() from public,anon,authenticated,service_role;

create trigger enforce_estimate_measurement_binding
  before insert or update or delete on sbuild_private.estimate_import_versions
  for each row execute function sbuild_private.enforce_estimate_measurement_binding();

notify pgrst,'reload schema';
commit;
