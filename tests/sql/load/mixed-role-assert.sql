-- Read committed state from a new connection after pgbench exits.
select sbuild_mixed_load.require(count(*) = :level, 'every scheduled project is seeded')
from sbuild_mixed_load.scenarios where level = :level;

select sbuild_mixed_load.require(not exists (
  select 1
  from sbuild_mixed_load.scenarios s
  left join public.sbuild_work_reports r on r.id = s.report_id
    and r.project_id = s.project_id and r.zone_id = s.zone_id and r.worker_id = s.worker_id
    and r.status = 'owner_approved' and r.foreman_approved_by = s.foreman_id and r.owner_approved_by = s.owner_id
  left join public.sbuild_work_report_final_approvals a on a.report_id = s.report_id
    and a.project_id = s.project_id and a.approved_by = s.owner_id and a.approval_route = 'two_stage'
  left join sbuild_private.payroll_reviews review on review.project_id = s.project_id
    and review.worker_id = s.worker_id and review.week_start = '2025-06-09'
    and review.state = 'approved' and review.reviewed_by = s.accountant_id and review.decided_by = s.owner_id
  left join public.sbuild_client_report_snapshots snapshot on snapshot.project_id = s.project_id
    and snapshot.week_start = '2025-06-09' and snapshot.report = '{
      "project":"Synthetic load site","period":{"start":"2025-06-09","end":"2025-06-15"},
      "groups":[["Plant room",[{"date":"2025-06-11","description":"Synthetic installation","quantity":"3","unit":"шт","subtotal":123000}]]],
      "knownTotal":123000,"unpricedCount":0
    }'::jsonb
  where s.level = :level and (
    r.id is null or a.report_id is null or review.id is null or snapshot.project_id is null
    or (select array_agg(photo.stage order by photo.stage collate "C")
      from public.sbuild_work_photos photo
      join storage.objects object on object.bucket_id = 'sbuild-work-photos'
        and object.name = photo.storage_path and object.owner_id = s.worker_id::text
      where photo.report_id = s.report_id and photo.project_id = s.project_id
        and photo.zone_id = s.zone_id and photo.uploaded_by = s.worker_id
        and photo.storage_path like s.project_id::text || '/' || s.report_id::text || '/%'
        and object.metadata->>'mimetype' = 'image/jpeg'
        and object.metadata->>'size' = '1000') is distinct from array['after','before','during']
    or (select count(*) from public.sbuild_weekly_payouts p where p.project_id = s.project_id
      and p.worker_id = s.worker_id and p.week_start = '2025-06-09') <> 1
    or not exists (select 1 from public.sbuild_weekly_payouts p where p.project_id = s.project_id
      and p.worker_id = s.worker_id and p.week_start = '2025-06-09' and p.amount = 375 and p.status = 'paid')
  )
), 'each project has the matching report, photo provenance, approval, independent payroll and sanitized snapshot');
