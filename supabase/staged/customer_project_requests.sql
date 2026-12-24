-- Customer requests are available without a report share; this migration sends nothing.
begin;
create function sbuild_private.is_project_request_client(pid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select sbuild_private.can_access_project(pid) is true and exists (
    select 1 from public.sbuild_profiles p join public.sbuild_project_members m on m.user_id=p.user_id
    where m.project_id=pid and p.user_id=(select auth.uid()) and p.active and p.role='client'
  )
$$;
revoke execute on function sbuild_private.is_project_request_client(uuid) from public,anon,authenticated,service_role;
grant execute on function sbuild_private.is_project_request_client(uuid) to authenticated;

create table public.sbuild_customer_project_requests (
  id uuid primary key,
  project_id uuid not null references public.sbuild_projects(id),
  submitted_by uuid not null references public.sbuild_profiles(user_id),
  subject text not null check (char_length(subject) between 1 and 150),
  body text not null check (char_length(body) between 1 and 4000),
  submitted_at timestamptz not null default statement_timestamp()
);
create index customer_project_requests_scope_idx on public.sbuild_customer_project_requests(project_id,submitted_at desc,id);
create table public.sbuild_customer_request_acknowledgements (
  request_id uuid primary key references public.sbuild_customer_project_requests(id),
  acknowledged_by uuid not null references public.sbuild_profiles(user_id),
  acknowledged_at timestamptz not null default statement_timestamp()
);
alter table public.sbuild_customer_project_requests enable row level security;
alter table public.sbuild_customer_request_acknowledgements enable row level security;
revoke all on public.sbuild_customer_project_requests,public.sbuild_customer_request_acknowledgements from public,anon,authenticated,service_role;
grant select(id,project_id,subject,body,submitted_at) on public.sbuild_customer_project_requests to authenticated;
grant select(request_id,acknowledged_at) on public.sbuild_customer_request_acknowledgements to authenticated;
create policy customer_project_request_read on public.sbuild_customer_project_requests for select to authenticated using (
  (sbuild_private.can_manage_project(project_id) and sbuild_private.can_access_project(project_id))
  or (submitted_by=(select auth.uid()) and sbuild_private.is_project_request_client(project_id))
);
create policy customer_request_ack_read on public.sbuild_customer_request_acknowledgements for select to authenticated using (
  exists(select 1 from public.sbuild_customer_project_requests r where r.id=request_id)
);
create view public.sbuild_customer_request_inbox with (security_invoker=true) as
select r.id,r.project_id,r.subject,r.body,r.submitted_at,
  case when a.request_id is null then 'received' else 'acknowledged' end as status,a.acknowledged_at
from public.sbuild_customer_project_requests r
left join public.sbuild_customer_request_acknowledgements a on a.request_id=r.id;
revoke all on public.sbuild_customer_request_inbox from public,anon,authenticated,service_role;
grant select on public.sbuild_customer_request_inbox to authenticated;

create function public.sbuild_customer_request_projects()
returns table(project_id uuid,name text)
language sql stable security definer set search_path = '' as $$
  select project.id,project.name::text from public.sbuild_projects project
  join public.sbuild_project_members m on m.project_id=project.id and m.user_id=(select auth.uid())
  where sbuild_private.is_project_request_client(project.id)
  order by project.name,project.id
$$;

create function public.sbuild_submit_customer_request(p_id uuid,p_project_id uuid,p_subject text,p_body text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
 actor uuid := (select auth.uid());
 saved public.sbuild_customer_project_requests%rowtype;
 clean_subject text := btrim(p_subject,E' \r\n\t');
 clean_body text := btrim(p_body,E' \r\n\t');
begin
 if actor is null or sbuild_private.is_project_request_client(p_project_id) is distinct from true then raise insufficient_privilege; end if;
 insert into public.sbuild_customer_project_requests(id,project_id,submitted_by,subject,body)
 values(p_id,p_project_id,actor,clean_subject,clean_body) on conflict(id) do nothing;
 select * into strict saved from public.sbuild_customer_project_requests where id=p_id;
 if (saved.project_id,saved.submitted_by,saved.subject,saved.body)
   is distinct from (p_project_id,actor,clean_subject,clean_body) then raise unique_violation; end if;
 return p_id;
end;
$$;

create function public.sbuild_acknowledge_customer_request(p_request_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare actor uuid := (select auth.uid());
begin
 if actor is null or not exists(select 1 from public.sbuild_customer_project_requests r
   where r.id=p_request_id and sbuild_private.can_manage_project(r.project_id) is true
     and sbuild_private.can_access_project(r.project_id) is true) then raise insufficient_privilege; end if;
 insert into public.sbuild_customer_request_acknowledgements(request_id,acknowledged_by)
 values(p_request_id,actor) on conflict(request_id) do nothing;
 return p_request_id;
end;
$$;
revoke execute on function public.sbuild_customer_request_projects(),
  public.sbuild_submit_customer_request(uuid,uuid,text,text),public.sbuild_acknowledge_customer_request(uuid)
from public,anon,authenticated,service_role;
grant execute on function public.sbuild_customer_request_projects(),
  public.sbuild_submit_customer_request(uuid,uuid,text,text),public.sbuild_acknowledge_customer_request(uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
