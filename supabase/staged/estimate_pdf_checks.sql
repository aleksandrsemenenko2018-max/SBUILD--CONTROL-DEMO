begin;
create table sbuild_private.estimate_pdf_checks (
 actor uuid not null, operation uuid not null, digest bytea not null, expires timestamptz not null,
 primary key(actor,operation,digest)
);
alter table sbuild_private.estimate_pdf_checks enable row level security;
revoke all on sbuild_private.estimate_pdf_checks from public,anon,authenticated,service_role;
create function public.sbuild_record_pdf_checks(p_user uuid,p_operation uuid,p_marks jsonb)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists (select from public.sbuild_profiles where user_id=p_user and active and role='owner')
 then raise insufficient_privilege; end if;
 delete from sbuild_private.estimate_pdf_checks where expires<=clock_timestamp();
 insert into sbuild_private.estimate_pdf_checks
 select distinct p_user,p_operation,sha256(convert_to(m::text,'UTF8')),statement_timestamp()+interval '3 minutes'
 from jsonb_array_elements(p_marks) m
 on conflict(actor,operation,digest) do update set expires=excluded.expires;
end $$;
revoke all on function public.sbuild_record_pdf_checks(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.sbuild_record_pdf_checks(uuid,uuid,jsonb) to service_role;

create function sbuild_private.require_checked_pdf() returns trigger language plpgsql security invoker set search_path='' as $$
declare m jsonb;
begin
 for m in select item->'measurement' from jsonb_array_elements(new.rows) item where item ? 'measurement' loop
   if m#>>'{document,pdfId}' is null then raise check_violation using message='Open a registered project PDF first'; end if;
   delete from sbuild_private.estimate_pdf_checks where actor=auth.uid() and operation=new.operation_id
     and expires>clock_timestamp() and digest=sha256(convert_to(m::text,'UTF8'));
   if not found then raise check_violation using message='Missing or stale server PDF verification'; end if;
 end loop;
 return new;
end $$;
revoke all on function sbuild_private.require_checked_pdf() from public,anon,authenticated,service_role;
create trigger require_checked_pdf before insert on sbuild_private.estimate_import_versions
 for each row execute function sbuild_private.require_checked_pdf();
commit;
