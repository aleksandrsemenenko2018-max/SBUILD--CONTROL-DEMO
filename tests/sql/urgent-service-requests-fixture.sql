-- Hosted issue fields used by the existing operations form, added only to the disposable clone.
do $$
begin
  if current_database() <> 'sbuild_delegated_payroll_chain_test' then
    raise exception 'Use the disposable staged-workflow clone';
  end if;
end;
$$;
alter table public.sbuild_issues
  add column title text not null,
  add column description text,
  add column category text not null check (category in ('problem','design','quality','safety','other')),
  add column priority text not null check (priority in ('normal','high','urgent','low')),
  add column reported_by uuid not null;
