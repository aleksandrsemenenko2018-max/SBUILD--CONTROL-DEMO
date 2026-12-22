-- DRAFT ONLY. Not in the staging plan. Do not apply without the live baseline review.
-- Requires estimate_import_room_provenance.sql. Validate legacy data with the
-- exact existing validator. The save RPC must also compare binding to its actual
-- project, import and expected_version+1 (not available to the row validator).
begin;

alter function sbuild_private.validate_estimate_import_rows(jsonb)
  rename to validate_estimate_import_rows_before_marks;

create function sbuild_private.validate_estimate_import_rows(p_rows jsonb)
returns void language plpgsql immutable set search_path = '' as $$
declare
  r jsonb;
  m jsonb;
  point jsonb;
  i integer := 0;
  legacy jsonb;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or octet_length(p_rows::text)>2097152 then
    raise invalid_parameter_value;
  end if;
  select jsonb_agg(value - 'measurement' order by ordinality)
    into legacy from jsonb_array_elements(p_rows) with ordinality;
  perform sbuild_private.validate_estimate_import_rows_before_marks(coalesce(legacy,'[]'::jsonb));
  for r in select value from jsonb_array_elements(p_rows) loop
    i := i+1;
    if not (r ? 'measurement') then continue; end if;
    m := r->'measurement';
    if (
      jsonb_typeof(m)='object'
      and (m - array['schema','id','page','pdfSha256','scale','unit','points','depthMetres','verified','review','binding'])='{}'::jsonb
      and m->'schema'='1'::jsonb and m->'verified'='true'::jsonb
      and jsonb_typeof(m->'pdfSha256')='string' and m->>'pdfSha256' ~ '^[a-f0-9]{64}$'
      and m->'page'=r->'page' and jsonb_typeof(m->'page')='number'
      and m->>'id' ~ ('^M'||(r->>'page')||'[.][1-9][0-9]*$')
      and m->>'unit' in ('м.п.','м²','м³') and m->'unit'=r->'unit'
      and m->'review'=jsonb_build_object('label',r->'label','kind',r->'kind','quantity',r->'quantity','unit',r->'unit')
      and jsonb_typeof(m->'binding')='object'
      and ((m->'binding') - array['projectId','importId','version','row'])='{}'::jsonb
      and m#>'{binding,row}'=to_jsonb(i)
      and (m#>>'{binding,projectId}')::uuid is not null
      and (m#>>'{binding,importId}')::uuid is not null
      and jsonb_typeof(m#>'{binding,version}')='number'
      and m#>>'{binding,version}' ~ '^[1-9][0-9]*$'
      and ((m->'scale') - array['points','metres'])='{}'::jsonb
      and jsonb_array_length(m#>'{scale,points}')=2
      and m#>'{scale,points,0}'<>m#>'{scale,points,1}'
      and jsonb_typeof(m#>'{scale,metres}')='number' and (m#>>'{scale,metres}')::numeric>0
      and case when m->>'unit'='м.п.' then jsonb_array_length(m->'points')=2
               else jsonb_array_length(m->'points') between 3 and 32 end
      and case when m->>'unit'='м³' then jsonb_typeof(m->'depthMetres')='number' and (m->>'depthMetres')::numeric>0
               else m->'depthMetres'='null'::jsonb end
    ) is not true then raise invalid_parameter_value using message='Invalid PDF mark'; end if;
    for point in select value from jsonb_array_elements((m->'points') || (m#>'{scale,points}')) loop
      if jsonb_array_length(point) is distinct from 2
        or jsonb_typeof(point->0) is distinct from 'number'
        or jsonb_typeof(point->1) is distinct from 'number'
      then raise invalid_parameter_value; end if;
    end loop;
  end loop;
end $$;
revoke all on function sbuild_private.validate_estimate_import_rows(jsonb)
  from public, anon, authenticated, service_role;
-- Review RPC owner and grants plus any dependencies bound to the previous function OID.
-- Intentional rollback until the authoritative RPC implementation has been reviewed.
rollback;
