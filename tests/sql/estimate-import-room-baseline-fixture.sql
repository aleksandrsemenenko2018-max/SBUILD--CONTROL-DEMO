-- The disposable room test needs only the two baseline private routines.
create schema sbuild_private;
create function sbuild_private.valid_estimate_import_quantity(v jsonb)
returns boolean language sql immutable as $$
  select case when jsonb_typeof(v) = 'number' then (v#>>'{}')::numeric > 0 else false end
$$;
create function sbuild_private.validate_estimate_import_rows(p_rows jsonb)
returns void language plpgsql immutable as $$ begin
  raise exception 'Expected replacement by the staged migration';
end $$;
