begin;
do $$
begin
 if exists(select from pg_db_role_setting s,unnest(s.setconfig) v where (s.setrole=0 or s.setrole='authenticator'::regrole) and v like 'pgrst.db_pre_request=%')
 then raise exception 'Existing hook must be reviewed and composed'; end if;
end $$;
alter role authenticator set pgrst.db_pre_request='public.sbuild_admission_pre_request';
notify pgrst,'reload config';
commit;
