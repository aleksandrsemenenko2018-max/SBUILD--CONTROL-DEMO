-- Worker may read and resolve only their own applicable active object issues.
begin;
create function public.sbuild_worker_report_issues(p_project_id uuid)
returns table(id uuid,title text,status text) language sql stable security definer set search_path='' as $$
 select i.id,i.title,i.status from public.sbuild_issues i
 where auth.uid() is not null and i.project_id=p_project_id
  and sbuild_private.can_access_project(p_project_id) is true
  and exists(select 1 from public.sbuild_profiles p where p.user_id=auth.uid() and p.role='worker' and p.active)
  and (i.assigned_to=auth.uid() or (i.assigned_to is null and i.reported_by=auth.uid()))
  and i.status in ('open','assigned','in_progress')
 order by i.created_at desc,i.id limit 50;
$$;
create function public.sbuild_worker_resolve_report_issue(p_project_id uuid,p_issue_id uuid,p_resolution text)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 actor uuid := auth.uid();
 target public.sbuild_issues%rowtype;
 note text := btrim(p_resolution,E' \n\r\t');
begin
 if actor is null or sbuild_private.can_access_project(p_project_id) is distinct from true then
   raise insufficient_privilege;
 end if;
 perform 1 from public.sbuild_profiles p where p.user_id=actor and p.role='worker' and p.active for share;
 if not found then raise insufficient_privilege; end if;
 perform 1 from public.sbuild_project_members m where m.project_id=p_project_id and m.user_id=actor for share;
 if not found then raise insufficient_privilege; end if;
 select * into target from public.sbuild_issues i where i.id=p_issue_id and i.project_id=p_project_id
  and (i.assigned_to=actor or (i.assigned_to is null and i.reported_by=actor)) for update;
 if not found then raise insufficient_privilege; end if;
 if note is null or char_length(note) not between 1 and 1000 then raise invalid_parameter_value; end if;
 if target.status='resolved' and target.resolution=note then return p_issue_id; end if;
 if target.status not in ('open','assigned','in_progress') then raise check_violation; end if;
 update public.sbuild_issues i set status='resolved',resolution=note,updated_at=clock_timestamp()
 where i.id=p_issue_id and i.project_id=p_project_id;
 return p_issue_id;
end;
$$;
revoke all on function public.sbuild_worker_report_issues(uuid),
 public.sbuild_worker_resolve_report_issue(uuid,uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_worker_report_issues(uuid),
 public.sbuild_worker_resolve_report_issue(uuid,uuid,text) to authenticated;
notify pgrst,'reload schema';
commit;
