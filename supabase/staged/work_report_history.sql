begin;

create table public.sbuild_work_report_history (
  id bigint generated always as identity primary key,
  report_id uuid not null,
  project_id uuid not null,
  actor_id uuid,
  action text not null check (action in ('insert','update','delete')),
  recorded_at timestamptz not null default clock_timestamp(),
  changes jsonb not null
);
create index work_report_history_report_idx
  on public.sbuild_work_report_history(report_id,id desc);

alter table public.sbuild_work_report_history enable row level security;
revoke all on public.sbuild_work_report_history from public, anon, authenticated, service_role;
grant select on public.sbuild_work_report_history to authenticated;
create policy work_report_history_owner_read on public.sbuild_work_report_history
  for select to authenticated using (
    sbuild_private.is_owner() and sbuild_private.can_access_project(project_id)
  );

create function sbuild_private.record_work_report_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  before_values jsonb := case when tg_op = 'INSERT' then '{}'::jsonb else to_jsonb(old) end;
  after_values jsonb := case when tg_op = 'DELETE' then '{}'::jsonb else to_jsonb(new) end;
  changes jsonb;
begin
  select jsonb_object_agg(field.name, jsonb_build_object(
    'before',before_values->field.name,'after',after_values->field.name
  )) into changes
  from jsonb_object_keys(before_values || after_values) as field(name)
  where field.name not in ('id','project_id','updated_at')
    and (before_values->field.name) is distinct from (after_values->field.name);

  if changes is not null then
    insert into public.sbuild_work_report_history(report_id,project_id,actor_id,action,changes)
    values (coalesce(new.id,old.id),coalesce(new.project_id,old.project_id),
      (select auth.uid()),lower(tg_op),changes);
  end if;
  return null;
end;
$$;
revoke execute on function sbuild_private.record_work_report_history() from public, anon, authenticated, service_role;

create trigger record_work_report_history
  after insert or update or delete on public.sbuild_work_reports
  for each row execute function sbuild_private.record_work_report_history();

commit;
