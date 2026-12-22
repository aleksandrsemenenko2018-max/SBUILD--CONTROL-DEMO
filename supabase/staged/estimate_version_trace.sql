-- No changes to approved rows, operational limits, reports or payroll.
begin;

-- A row measured on a room-specific registered PDF cannot map to another room.
create function sbuild_private.require_estimate_source_room()
returns trigger language plpgsql security definer set search_path='' as $$
declare snapshot jsonb; required_room uuid;
begin
  select v.rows into strict snapshot from sbuild_private.estimate_import_versions v
    where (v.project_id,v.import_id,v.version)=(new.project_id,new.import_id,new.version);
  if tg_table_name='estimate_import_work_drafts' then
    required_room := (snapshot->(new.row_number-1)#>>'{measurement,document,roomId}')::uuid;
    if required_room is not null and new.zone_id is distinct from required_room then
      raise check_violation using message='Draft zone differs from measured room';
    end if;
  elsif exists (
    select 1 from jsonb_each_text(new.mapping) e
    join public.sbuild_estimate_items i on i.id=e.value::uuid
    cross join lateral (select (snapshot->(e.key::int-1)#>>'{measurement,document,roomId}')::uuid as room) source
    where source.room is not null and i.zone_id is distinct from source.room
  ) then raise check_violation using message='Mapped zone differs from measured room';
  end if;
  return new;
end $$;
revoke all on function sbuild_private.require_estimate_source_room() from public,anon,authenticated,service_role;
create trigger require_source_room before insert on sbuild_private.estimate_import_work_drafts
 for each row execute function sbuild_private.require_estimate_source_room();
create trigger require_source_room before insert on sbuild_private.estimate_version_approvals
 for each row execute function sbuild_private.require_estimate_source_room();

create table sbuild_private.estimate_extra_sources(
 proposal_id uuid primary key references public.sbuild_additional_work_proposals(id),
 project_id uuid not null, import_id uuid not null, version integer not null, row_number integer not null check(row_number>0),
 recorded_by uuid not null references public.sbuild_profiles(user_id),
 recorded_at timestamptz not null default statement_timestamp(),
 foreign key(project_id,import_id,version) references sbuild_private.estimate_version_approvals(project_id,import_id,version)
);
alter table sbuild_private.estimate_extra_sources enable row level security;
revoke all on sbuild_private.estimate_extra_sources from public,anon,authenticated,service_role;
create index estimate_extra_by_version on sbuild_private.estimate_extra_sources(project_id,import_id,version,row_number);

create function public.sbuild_link_estimate_extra(p_project_id uuid,p_import_id uuid,p_version integer,p_row integer,p_proposal uuid)
returns uuid language plpgsql security definer set search_path='' as $$
begin
  perform sbuild_private.require_estimate_import_owner(p_project_id);
  -- Selection is explicit. A separate approved proposal can have its own unit.
  if not exists (
    select 1 from sbuild_private.estimate_version_approvals a
    join public.sbuild_estimate_items i on i.id=(a.mapping->>p_row::text)::uuid and i.project_id=a.project_id
    join public.sbuild_additional_work_proposals p on p.project_id=i.project_id and p.zone_id=i.zone_id
    join public.sbuild_additional_work_decisions d on d.proposal_id=p.id and d.outcome='accepted'
    where (a.project_id,a.import_id,a.version)=(p_project_id,p_import_id,p_version) and p.id=p_proposal
  ) then raise check_violation using message='Choose a mapped row and accepted proposal in the same zone'; end if;
  insert into sbuild_private.estimate_extra_sources(proposal_id,project_id,import_id,version,row_number,recorded_by)
    values (p_proposal,p_project_id,p_import_id,p_version,p_row,auth.uid()) on conflict do nothing;
  if not exists(select 1 from sbuild_private.estimate_extra_sources s where
    (s.proposal_id,s.project_id,s.import_id,s.version,s.row_number)=(p_proposal,p_project_id,p_import_id,p_version,p_row))
    then raise unique_violation using message='Proposal already linked'; end if;
  return p_proposal;
end $$;

create function public.sbuild_estimate_version_trace(p_project_id uuid,p_import_id uuid,p_version integer)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
  perform sbuild_private.require_estimate_import_owner(p_project_id);
  select jsonb_build_object('project_id',a.project_id,'import_id',a.import_id,'version',a.version,
    'rows',coalesce((
      select jsonb_agg(jsonb_build_object(
        'row_number',e.key::int,'label',src.r->>'label','unit',src.r->>'unit','planned',src.r->>'quantity',
        'zone_id',i.zone_id,'item_id',i.id,'page',src.r->'page','mark',src.r#>>'{measurement,id}',
        'pdf_sha256',src.r#>>'{measurement,pdfSha256}','room',src.r->>'roomLabel',
        'approved',f.total::text,'delta',(f.total-(src.r->>'quantity')::numeric)::text,
        'version_approved',f.pinned::text,'report_ids',f.reports,
        'extras',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'label',p.description,
          'quantity',p.quantity::text,'unit',p.unit) order by s.recorded_at,p.id)
          from sbuild_private.estimate_extra_sources s join public.sbuild_additional_work_proposals p on p.id=s.proposal_id
          where (s.project_id,s.import_id,s.version,s.row_number)=(a.project_id,a.import_id,a.version,e.key::int)), '[]'::jsonb)
      ) order by e.key::int)
      from jsonb_each_text(a.mapping) e
      join public.sbuild_estimate_items i on i.id=e.value::uuid and i.project_id=a.project_id
      cross join lateral (select v.rows->(e.key::int-1) r) src
      cross join lateral (
        select coalesce(sum(w.quantity),0) total,
          coalesce(sum(w.quantity) filter(where pin.report_id is not null),0) pinned,
          coalesce(jsonb_agg(w.id order by w.id) filter(where pin.report_id is not null),'[]'::jsonb) reports
        from public.sbuild_work_reports w left join sbuild_private.estimate_version_report_rows pin
          on pin.report_id=w.id and (pin.project_id,pin.import_id,pin.version,pin.row_number)=
             (a.project_id,a.import_id,a.version,e.key::int)
        where w.project_id=a.project_id and w.estimate_item_id=i.id and w.status='owner_approved'
      ) f
    ),'[]'::jsonb),
    'available', coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'zone_id',p.zone_id,
       'label',p.description,'unit',p.unit,'quantity',p.quantity::text) order by p.id)
      from public.sbuild_additional_work_proposals p
      join public.sbuild_additional_work_decisions d on d.proposal_id=p.id and d.outcome='accepted'
      where p.project_id=a.project_id and not exists(select 1 from sbuild_private.estimate_extra_sources s where s.proposal_id=p.id)
    ),'[]'::jsonb))
  into result from sbuild_private.estimate_version_approvals a
  join sbuild_private.estimate_import_versions v using(project_id,import_id,version)
  where (a.project_id,a.import_id,a.version)=(p_project_id,p_import_id,p_version);
  return result;
end $$;
revoke all on function public.sbuild_link_estimate_extra(uuid,uuid,integer,integer,uuid),
  public.sbuild_estimate_version_trace(uuid,uuid,integer) from public,anon,authenticated,service_role;
grant execute on function public.sbuild_link_estimate_extra(uuid,uuid,integer,integer,uuid),
  public.sbuild_estimate_version_trace(uuid,uuid,integer) to authenticated;
notify pgrst,'reload schema';
commit;
