-- Only the original author can stage or retrieve bytes. A draft cannot
-- count as photo evidence. Storage and the existing photo RPC remain authoritative.
create table sbuild_private.volume_attachments(
 id uuid primary key, project_id uuid not null references public.sbuild_projects,
 author uuid not null references public.sbuild_profiles(user_id),
 line_id uuid not null, revision int not null,
 stage text not null check(stage in ('before','during','after','hidden_before_close')),
 subject text check(subject is null or (stage='hidden_before_close' and subject in ('electrical_wiring','plumbing_communications','waterproofing'))),
 payload bytea not null check(octet_length(payload) between 4 and 2097152),
 report_id uuid references public.sbuild_work_reports(id) check(report_id=line_id),
 photo_id uuid unique references public.sbuild_work_photos(id),
 created_at timestamptz not null default clock_timestamp(),
 check(photo_id is null or report_id is not null)
);
create index volume_attachment_line on sbuild_private.volume_attachments(line_id);
alter table sbuild_private.volume_attachments enable row level security;
revoke all on sbuild_private.volume_attachments from public,anon,authenticated,service_role;

create function public.sbuild_stage_volume_photo(p_id uuid,p_project uuid,p_line uuid,p_revision int,p_stage text,p_jpeg text,p_subject text default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare a uuid:=auth.uid(); bytes bytea;
begin
 if a is null or sbuild_private.can_access_project(p_project) is not true or not exists(
   select from public.sbuild_profiles where user_id=a and active and role in ('owner','foreman','brigadier','worker'))
 then raise insufficient_privilege; end if;
 perform from sbuild_private.price_queue where project_id=p_project and actor=a and p_line=any(volume_ids)
   and revision=p_revision for update;
 if not found then raise insufficient_privilege; end if;
 if p_jpeg is null or length(p_jpeg)>2796204 then raise invalid_parameter_value; end if;
 bytes:=decode(p_jpeg,'base64');
 if substring(bytes,1,3)<>decode('ffd8ff','hex') or substring(bytes,length(bytes)-1)<>decode('ffd9','hex')
 then raise invalid_parameter_value; end if;
 if exists(select from sbuild_private.volume_attachments where id=p_id and subject is not distinct from p_subject and
   (project_id,author,line_id,revision,stage,payload)=(p_project,a,p_line,p_revision,p_stage,bytes))
 then return p_id; end if;
 if (select count(*) from sbuild_private.volume_attachments where line_id=p_line)>=8 then raise check_violation; end if;
 insert into sbuild_private.volume_attachments(id,project_id,author,line_id,revision,stage,payload,subject)
 values(p_id,p_project,a,p_line,p_revision,p_stage,bytes,p_subject);
 return p_id;
end $$;

create function public.sbuild_volume_photos(p_project uuid,p_id uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or sbuild_private.can_access_project(p_project) is not true or not exists(
   select from public.sbuild_profiles where user_id=auth.uid() and active and role in ('owner','foreman','brigadier','worker'))
 then raise insufficient_privilege; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',id,'line',line_id,'report',report_id,'stage',stage,
   'revision',revision,'subject',subject,'jpeg',case when p_id=id then encode(payload,'base64') end) order by created_at)
 from sbuild_private.volume_attachments where project_id=p_project and author=auth.uid()
   and photo_id is null and (p_id is null or p_id=id)),'[]');
end $$;

create function sbuild_private.bind_volume_attachments() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
   if new.submission_id is not null then
     update sbuild_private.volume_attachments set report_id=new.id where line_id=new.id
       and project_id=new.project_id and author=new.worker_id and report_id is null;
   end if;
 elsif new.status='owner_approved' and old.status<>'owner_approved' and exists(
    select from sbuild_private.volume_attachments where report_id=new.id and photo_id is null)
 then raise check_violation using message='Register pending photo drafts before final approval'; end if;
 return new;
end $$;
revoke all on function sbuild_private.bind_volume_attachments() from public,anon,authenticated,service_role;
create trigger bind_volume_attachments after insert on public.sbuild_work_reports for each row
 execute function sbuild_private.bind_volume_attachments();
create trigger check_volume_attachments before update of status on public.sbuild_work_reports for each row
 execute function sbuild_private.bind_volume_attachments();

create function public.sbuild_register_volume_photo(p_project uuid,p_id uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare d sbuild_private.volume_attachments%rowtype; proof uuid; path text;
begin
 if auth.uid() is null or sbuild_private.can_access_project(p_project) is not true or not exists(
   select from public.sbuild_profiles where user_id=auth.uid() and active and role in ('owner','foreman','brigadier','worker'))
 then raise insufficient_privilege; end if;
 select * into d from sbuild_private.volume_attachments where id=p_id and project_id=p_project
  and author=auth.uid() and report_id is not null for update;
 if not found then raise insufficient_privilege; end if;
 if d.photo_id is not null then return d.photo_id; end if;
 path:=p_project||'/'||d.report_id||'/'||d.id||'.jpg';
 if not exists(select from storage.objects where bucket_id='sbuild-work-photos' and name=path
   and metadata->>'size'=length(d.payload)::text and coalesce(owner_id,owner::text)=auth.uid()::text)
 then raise check_violation; end if;
 if d.subject is null then
   proof:=public.sbuild_register_work_photo(d.report_id,path,d.stage,'');
 else
   proof:=public.sbuild_register_work_photo_v2(d.report_id,path,d.stage,'',d.subject);
 end if;
 update sbuild_private.volume_attachments set photo_id=proof where id=d.id;
 return proof;
end $$;
revoke all on function public.sbuild_stage_volume_photo(uuid,uuid,uuid,int,text,text,text),
 public.sbuild_volume_photos(uuid,uuid), public.sbuild_register_volume_photo(uuid,uuid) from public,anon,service_role;
grant execute on function public.sbuild_stage_volume_photo(uuid,uuid,uuid,int,text,text,text),
 public.sbuild_volume_photos(uuid,uuid), public.sbuild_register_volume_photo(uuid,uuid) to authenticated;
