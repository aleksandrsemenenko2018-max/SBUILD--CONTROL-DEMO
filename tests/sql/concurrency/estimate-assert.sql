do $$
begin
  assert (select count(*) from sbuild_private.estimate_fixture_attempts where outcome = 'accepted') = 1;
  assert (select count(*) from sbuild_private.estimate_fixture_attempts where outcome = 'rejected') = 7;
  assert (select sum(quantity) from public.sbuild_work_reports where status = 'owner_approved'
    and estimate_item_id = '00000000-0000-4000-8000-000000008101') = 100;
  assert (select count(*) from public.sbuild_work_report_final_approvals) = 2;
  begin
    update public.sbuild_estimate_items set quantity = 99 where id = '00000000-0000-4000-8000-000000008101';
    raise exception 'Plan quantity reduced below approved work';
  exception when check_violation then null; end;
  begin
    delete from public.sbuild_work_reports where id = '00000000-0000-4000-8000-000000008201';
    raise exception 'An approved linked report was removed';
  exception when check_violation then null; end;
end
$$;
