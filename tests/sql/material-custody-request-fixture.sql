-- Supply the hosted request columns in the disposable production-cycle clone.
do $$ begin
  if current_database() <> 'sbuild_delegated_payroll_chain_test' then
    raise exception 'Use the disposable staged-workflow clone';
  end if;
end $$;

alter table public.sbuild_material_requests
  add column requested_by uuid,
  add column work_type text,
  add column material_name text,
  add column unit text,
  add column quantity numeric;

grant insert (requested_by,work_type,material_name,unit,quantity)
  on public.sbuild_material_requests to authenticated;
