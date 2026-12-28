-- Emergency rollback: retain the boundary and audit trail. Never restore expired rights.
begin;
revoke execute on function public.sbuild_access_request(jsonb) from public,authenticated,anon,service_role;
delete from sbuild_admission.reviewed_rpc;
lock table sbuild_admission.requests in access exclusive mode;
update sbuild_admission.requests set state='rejected',decided_at=clock_timestamp(),claim_hash=null,code_hash=null where state in ('issued','pending');
delete from public.sbuild_project_members m using sbuild_admission.requests r
 where r.state='approved' and r.ends_at is not null and r.applicant=m.user_id and r.project_id=m.project_id;
notify pgrst,'reload schema';
commit;
