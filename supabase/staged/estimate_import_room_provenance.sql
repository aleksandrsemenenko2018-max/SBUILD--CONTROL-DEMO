-- The baseline supplies the four existing versioned estimate import RPCs.
-- They store and read the validated JSONB unchanged; do not replace those RPCs.
begin;
do $$
begin
  if to_regprocedure('sbuild_private.validate_estimate_import_rows(jsonb)') is null
     or to_regprocedure('sbuild_private.valid_estimate_import_quantity(jsonb)') is null
  then raise exception 'Apply the estimate import baseline before room provenance'; end if;
end
$$;
CREATE OR REPLACE FUNCTION sbuild_private.validate_estimate_import_rows(p_rows jsonb)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare
  r jsonb;
  b jsonb;
  pg_number numeric;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' or octet_length(p_rows::text) > 2097152 then
    raise invalid_parameter_value using message = 'Invalid estimate draft payload';
  end if;
  if jsonb_array_length(p_rows) not between 1 and 1000 then
    raise invalid_parameter_value using message = 'Estimate draft must contain 1 to 1000 rows';
  end if;
  for r in select value from jsonb_array_elements(p_rows) loop
    if jsonb_typeof(r) <> 'object' then
      raise invalid_parameter_value using message = 'Invalid estimate draft row';
    end if;
    if (r - array['label','unit','quantity','kind','page','source','calculation','basis','roomLabel','roomSource']) <> '{}'::jsonb
      or jsonb_typeof(r->'label') is distinct from 'string'
      or char_length(r->>'label') > 120 or btrim(r->>'label') = ''
      or jsonb_typeof(r->'unit') is distinct from 'string'
      or char_length(r->>'unit') > 24 or btrim(r->>'unit') = ''
      or (r->>'unit') ~ '[[:cntrl:]]'
      or not sbuild_private.valid_estimate_import_quantity(r->'quantity')
      or (r ? 'kind' and (jsonb_typeof(r->'kind') <> 'string' or (r->>'kind') not in ('','work','material')))
      or (r ? 'roomLabel' and (jsonb_typeof(r->'roomLabel') is distinct from 'string'
        or char_length(r->>'roomLabel') > 120 or btrim(r->>'roomLabel') = ''
        or (r->>'roomLabel') ~ '[[:cntrl:]]'))
      or (r ? 'roomSource' and (not (r ? 'roomLabel') or jsonb_typeof(r->'roomSource') is distinct from 'string'
        or char_length(r->>'roomSource') > 2000 or btrim(r->>'roomSource') = ''
        or (r->>'roomSource') ~ '[[:cntrl:]]'))
      or (r ? 'source' and (jsonb_typeof(r->'source') <> 'string' or char_length(r->>'source') > 2000))
      or (r ? 'calculation' and (jsonb_typeof(r->'calculation') <> 'string' or char_length(r->>'calculation') > 2000)) then
      raise invalid_parameter_value using message = 'Invalid estimate draft row';
    end if;

    if r ? 'page' and r->'page' <> 'null'::jsonb then
      if jsonb_typeof(r->'page') <> 'number' then
        raise invalid_parameter_value using message = 'Invalid estimate draft page';
      end if;
      pg_number := (r->>'page')::numeric;
      if pg_number not between 1 and 100000 or pg_number <> trunc(pg_number) then
        raise invalid_parameter_value using message = 'Invalid estimate draft page';
      end if;
    end if;

    b := r->'basis';
    if b is not null and b <> 'null'::jsonb then
      if jsonb_typeof(b) <> 'object' then
        raise invalid_parameter_value using message = 'Invalid estimate draft basis';
      end if;
      if (b - array['label','unit','quantity','description']) <> '{}'::jsonb
        or jsonb_typeof(b->'label') is distinct from 'string'
        or char_length(b->>'label') > 120 or btrim(b->>'label') = ''
        or jsonb_typeof(b->'unit') is distinct from 'string'
        or char_length(b->>'unit') > 24 or btrim(b->>'unit') = ''
        or (b->>'unit') ~ '[[:cntrl:]]'
        or not sbuild_private.valid_estimate_import_quantity(b->'quantity')
        or jsonb_typeof(b->'description') is distinct from 'string'
        or char_length(b->>'description') > 2000 then
        raise invalid_parameter_value using message = 'Invalid estimate draft basis';
      end if;
    end if;
  end loop;
end;
$function$;
notify pgrst,'reload schema';
commit;
