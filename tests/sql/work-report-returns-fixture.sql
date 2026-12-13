-- Extend the existing disposable work-report delegation fixture.
do $$
begin
  if current_database() <> 'sbuild_report_delegation_test' then
    raise exception 'Use the dedicated disposable report delegation test database';
  end if;
end;
$$;
alter table public.sbuild_work_reports add column description text, add column quantity numeric;
