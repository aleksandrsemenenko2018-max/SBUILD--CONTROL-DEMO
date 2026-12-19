-- Add one optional issue atomically when a worker submits a report.
begin;
create table sbuild_private.submitted_report_issues (
 actor_id uuid not null,
 submission_id uuid not null,
 project_id uuid not null,
 issue_id uuid not null unique references public.sbuild_issues(id),
 title text not null,
 description text not null,
 primary key(actor_id,submission_id)
);
alter table sbuild_private.submitted_report_issues enable row level security;
revoke all on sbuild_private.submitted_report_issues from public,anon,authenticated,service_role;

create function public.sbuild_register_submitted_report_issue(p_project_id uuid,p_submission_id uuid,p_issue jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 zone uuid;
 issue uuid;
 previous sbuild_private.submitted_report_issues%rowtype;
 subject text;
 detail text;
begin
 if actor is null or sbuild_private.can_access_project(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 perform 1 from public.sbuild_profiles p where p.user_id=actor and p.role='worker' and p.active for share;
 if not found then raise insufficient_privilege; end if;
 perform 1 from public.sbuild_project_members m where m.project_id=p_project_id and m.user_id=actor for share;
 if not found then raise insufficient_privilege; end if;
 if jsonb_typeof(p_issue) is distinct from 'object' or (p_issue - array['title','description']) <> '{}'::jsonb or
    jsonb_typeof(p_issue->'title') is distinct from 'string' or jsonb_typeof(p_issue->'description') is distinct from 'string' then
    raise invalid_parameter_value using message='Supply an issue title and description';
 end if;
 subject:=btrim(p_issue->>'title',E' \n\t\r');
 detail:=btrim(p_issue->>'description',E' \n\t\r');
 if char_length(subject) not between 3 and 120 or char_length(detail)>2000 then raise invalid_parameter_value; end if;
 perform pg_advisory_xact_lock(hashtextextended(
  'sbuild:work-report-submission:' || actor::text || ':' || p_submission_id::text, 0));
 select r.zone_id into zone from sbuild_private.work_report_receipts receipt
 join public.sbuild_work_reports r on r.id=receipt.report_id and r.project_id=receipt.project_id and r.worker_id=receipt.actor_id
 where (receipt.actor_id,receipt.submission_id,receipt.submission_position,receipt.project_id)=(actor,p_submission_id,1,p_project_id);
 if not found then raise insufficient_privilege using message='Submit the report before attaching an issue'; end if;
 select * into previous from sbuild_private.submitted_report_issues x
 where (x.actor_id,x.submission_id)=(actor,p_submission_id);
 if found then
  if (previous.project_id,previous.title,previous.description) is distinct from (p_project_id,subject,detail) then
    raise unique_violation using message='The issue in this submission cannot be replaced on retry';
  end if;
  return previous.issue_id;
 end if;
 issue := gen_random_uuid();
 insert into public.sbuild_issues(id,project_id,zone_id,title,description,category,priority,status,reported_by)
 values(issue,p_project_id,zone,subject,detail,'problem','normal','open',actor);
 insert into sbuild_private.submitted_report_issues(actor_id,submission_id,project_id,issue_id,title,description)
 values(actor,p_submission_id,p_project_id,issue,subject,detail);
 return issue;
end;
$$;

create function public.sbuild_submit_work_report_with_issue(p_project_id uuid,p_submission_id uuid,
 p_zone_id uuid,p_work_date date,p_measures jsonb,p_issue jsonb)
returns uuid[] language plpgsql security invoker set search_path='' as $$
declare reports uuid[];
begin
 reports:=public.sbuild_submit_work_reports_once(p_project_id,p_submission_id,p_zone_id,p_work_date,p_measures);
 perform public.sbuild_register_submitted_report_issue(p_project_id,p_submission_id,p_issue);
 return reports;
end;
$$;
revoke all on function public.sbuild_register_submitted_report_issue(uuid,uuid,jsonb),
 public.sbuild_submit_work_report_with_issue(uuid,uuid,uuid,date,jsonb,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_register_submitted_report_issue(uuid,uuid,jsonb),
 public.sbuild_submit_work_report_with_issue(uuid,uuid,uuid,date,jsonb,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
