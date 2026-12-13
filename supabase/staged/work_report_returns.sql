-- Keep review reasons and resubmission changes attached to their original report.
begin;

alter table public.sbuild_work_reports add column return_reason text;
grant select (return_reason) on public.sbuild_work_reports to authenticated;

create table public.sbuild_work_report_return_events (
  id bigint generated always as identity primary key,
  report_id uuid not null references public.sbuild_work_reports(id),
  project_id uuid not null references public.sbuild_projects(id),
  actor_id uuid not null,
  action text not null check (action in ('returned','resubmitted')),
  reason text,
  previous_status text not null,
  changes jsonb,
  recorded_at timestamptz not null default clock_timestamp(),
  check ((action = 'returned' and reason is not null and changes is null)
    or (action = 'resubmitted' and reason is null and changes is not null))
);
create index sbuild_work_report_return_events_report_idx
  on public.sbuild_work_report_return_events(report_id,id);
alter table public.sbuild_work_report_return_events enable row level security;
revoke all on public.sbuild_work_report_return_events from public, anon, authenticated;
grant select on public.sbuild_work_report_return_events to authenticated;

create policy report_return_events_read on public.sbuild_work_report_return_events
  for select to authenticated using (
    sbuild_private.can_manage_project(project_id)
    or (sbuild_private.can_access_project(project_id) and exists (
      select 1 from public.sbuild_work_reports report
      where report.id = sbuild_work_report_return_events.report_id and report.worker_id = (select auth.uid())
    ))
  );

create function sbuild_private.enforce_work_report_return()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if new.return_reason is not null or new.status = 'returned' then
      raise check_violation using message = 'Only a reviewer can return a submitted report';
    end if;
    return new;
  end if;

  if new.status = 'returned' and old.status is distinct from 'returned' then
    if old.status not in ('submitted','foreman_approved') then
      raise check_violation using message = 'Only a report awaiting review can be returned';
    end if;
    if actor is null or actor = old.worker_id or sbuild_private.can_manage_project(old.project_id) is distinct from true then
      raise insufficient_privilege using message = 'An independent project manager must return the report';
    end if;
    new.return_reason := btrim(new.return_reason, E' \n\r\t');
    if new.return_reason is null or char_length(new.return_reason) not between 1 and 1000 then
      raise check_violation using message = 'Enter a return reason of 1–1000 characters';
    end if;
    if (to_jsonb(new) - array['status','return_reason','foreman_approved_by','owner_approved_by','updated_at'])
      is distinct from (to_jsonb(old) - array['status','return_reason','foreman_approved_by','owner_approved_by','updated_at']) then
      raise check_violation using message = 'Returning a report cannot change its contents';
    end if;
    insert into public.sbuild_work_report_return_events(report_id,project_id,actor_id,action,reason,previous_status)
    values (old.id,old.project_id,actor,'returned',new.return_reason,old.status);
  elsif old.status = 'returned' then
    if new.status = 'returned' and (to_jsonb(new) - 'updated_at') = (to_jsonb(old) - 'updated_at') then
      return new;
    end if;
    if actor is null or actor is distinct from old.worker_id or sbuild_private.can_access_project(old.project_id) is distinct from true then
      raise insufficient_privilege using message = 'Only the original author can resubmit the returned report';
    end if;
    if new.status is distinct from 'submitted' or new.return_reason is not null
      or new.description is null or char_length(btrim(new.description, E' \n\r\t')) not between 1 and 2000
      or new.quantity is null or not (new.quantity > 0 and new.quantity < 'Infinity'::numeric)
      or (to_jsonb(new) - array['status','return_reason','description','quantity','updated_at'])
        is distinct from (to_jsonb(old) - array['status','return_reason','description','quantity','updated_at']) then
      raise check_violation using message = 'Resubmission requires a valid description and quantity without changing the report scope';
    end if;
    insert into public.sbuild_work_report_return_events(report_id,project_id,actor_id,action,previous_status,changes)
    values (old.id,old.project_id,actor,'resubmitted',old.status,jsonb_build_object(
      'before',jsonb_build_object('description',old.description,'quantity',old.quantity),
      'after',jsonb_build_object('description',new.description,'quantity',new.quantity)
    ));
  elsif new.return_reason is distinct from old.return_reason then
    raise check_violation using message = 'Return reasons are recorded only by the return workflow';
  end if;
  return new;
end;
$$;
revoke execute on function sbuild_private.enforce_work_report_return() from public, anon, authenticated;
create trigger zz_work_report_return before insert or update on public.sbuild_work_reports
  for each row execute function sbuild_private.enforce_work_report_return();

create function sbuild_private.return_work_report(p_report_id uuid,p_reason text)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Sign in to review a report';
  end if;
  update public.sbuild_work_reports report set
    status = 'returned',return_reason = p_reason,foreman_approved_by = null,owner_approved_by = null
  where report.id = p_report_id and report.status in ('submitted','foreman_approved')
    and sbuild_private.can_manage_project(report.project_id);
  return found;
end;
$$;

create function sbuild_private.resubmit_work_report(p_report_id uuid,p_description text,p_quantity numeric)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then
    raise insufficient_privilege using message = 'Sign in to resubmit a report';
  end if;
  update public.sbuild_work_reports report set
    status = 'submitted',return_reason = null,description = btrim(p_description, E' \n\r\t'),quantity = p_quantity
  where report.id = p_report_id and report.status = 'returned'
    and report.worker_id = (select auth.uid()) and sbuild_private.can_access_project(report.project_id);
  return found;
end;
$$;

create function public.sbuild_return_work_report(p_report_id uuid,p_reason text)
returns boolean language sql security invoker set search_path = '' as $$
  select sbuild_private.return_work_report(p_report_id,p_reason)
$$;
create function public.sbuild_resubmit_work_report(p_report_id uuid,p_description text,p_quantity numeric)
returns boolean language sql security invoker set search_path = '' as $$
  select sbuild_private.resubmit_work_report(p_report_id,p_description,p_quantity)
$$;
revoke execute on function sbuild_private.return_work_report(uuid,text),
  sbuild_private.resubmit_work_report(uuid,text,numeric),public.sbuild_return_work_report(uuid,text),
  public.sbuild_resubmit_work_report(uuid,text,numeric) from public,anon;
grant execute on function sbuild_private.return_work_report(uuid,text),
  sbuild_private.resubmit_work_report(uuid,text,numeric),public.sbuild_return_work_report(uuid,text),
  public.sbuild_resubmit_work_report(uuid,text,numeric) to authenticated;

notify pgrst, 'reload schema';
commit;
