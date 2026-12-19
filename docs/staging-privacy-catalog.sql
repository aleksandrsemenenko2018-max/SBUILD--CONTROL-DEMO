-- Catalog-only staging review; no rows from application, Auth, or Storage objects.
begin read only;

select c.relname as relation, c.relrowsecurity as row_security,
  coalesce(array_agg(distinct a.attname) filter (where a.attname is not null), '{}') as detected_fields,
  count(distinct p.polname) as policy_count
from pg_class c join pg_namespace n on n.oid = c.relnamespace
left join pg_attribute a on a.attrelid=c.oid and a.attnum>0 and not a.attisdropped
  and a.attname ~ '(key|token|email|phone|name|attachment|receipt|file|photo|note|address|message|payout|rate|amount|description|payload|content|snapshot|expires)'
left join pg_policy p on p.polrelid=c.oid
where n.nspname='public' and c.relname like 'sbuild_%' and c.relkind in ('r','p')
group by c.relname,c.relrowsecurity order by c.relname;

select coalesce(bool_and(not public), true) as all_buckets_private, count(*) as bucket_count
from storage.buckets;
select count(*) as object_policy_count from pg_policies
where schemaname='storage' and tablename='objects';
select schemaname,tablename,policyname,roles,cmd
from pg_policies where schemaname='public'
and tablename in ('sbuild_profiles','sbuild_project_contacts','sbuild_projects','sbuild_work_reports',
  'sbuild_work_photos','sbuild_expenses','sbuild_client_report_snapshots','sbuild_project_finance_ledger',
  'sbuild_weekly_payouts')
order by tablename,policyname;

rollback;
