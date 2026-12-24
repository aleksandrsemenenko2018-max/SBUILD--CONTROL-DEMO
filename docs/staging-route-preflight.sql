-- Presence check only. No passwords, keys, application rows, mutations, or external calls.
begin read only;
with gates(name,provided_by,procedure) as (values
 ('08-worker-submit','work_report_submit_once.sql','public.sbuild_submit_work_reports_once(uuid,uuid,uuid,date,jsonb)'),
 ('08-worker-issue-submit','submitted_report_issue.sql','public.sbuild_submit_work_report_with_issue(uuid,uuid,uuid,date,jsonb,jsonb)'),
 ('02-worker-nickname','staff_nicknames.sql','public.sbuild_set_my_staff_nickname(text)'),
 ('05-volume-addendum','work_report_quantity_corrections.sql','public.sbuild_propose_work_report_quantity_correction(uuid,uuid,numeric,text)'),
 ('05-volume-impact-context','work_report_quantity_impact.sql','public.sbuild_owner_quantity_correction_impact(uuid,uuid)'),
 ('03-operation-catalogue','estimate_operation_identity.sql','public.sbuild_link_estimate_operation(uuid,uuid,text)'),
 ('11-manual-material-handoff','material_request_manual_assignment.sql','public.sbuild_manually_assign_material_request(uuid,uuid,uuid)'),
 ('11-warehouse-replay','20261128003000_warehouse_operations.sql','public.sbuild_record_inventory_once(uuid,uuid,text,text,text,numeric,uuid,uuid,numeric,numeric,uuid,text)'),
 ('11-movement-search','inventory_movement_search.sql','public.sbuild_find_inventory_movements(uuid,date,date,integer,timestamptz,uuid,text,text,text)'),
 ('14-client-publication','client_operation_publication.sql','public.sbuild_publish_client_operation(uuid,date,date)'),
 ('14-customer-notice','customer_report_notifications.sql','public.sbuild_queue_customer_report_notification(uuid,date,uuid,boolean)'),
 ('15-worker-report-issues','worker_report_issues.sql','public.sbuild_worker_report_issues(uuid)'),
 ('16-estimate-save','baseline estimate import contract','public.sbuild_save_estimate_import(uuid,uuid,uuid,integer,text,jsonb)'),
 ('16-estimate-approve-version','estimate_import_version_approval.sql','public.sbuild_approve_estimate_import_version(uuid,uuid,uuid,integer)'),
 ('16-estimate-create-missing-item','approved_import_work_drafts.sql','public.sbuild_draft_approved_import_work(uuid,uuid,integer,integer,uuid)'),
 ('16-estimate-promote-item','approved_import_work_promotions.sql','public.sbuild_promote_import_work_draft(uuid,uuid,integer,integer,uuid,text)'),
 ('12-individual-worker-rate','preapproval_individual_worker_rate.sql','public.sbuild_set_preapproval_worker_report_rate(uuid,uuid,uuid,numeric,numeric,text)')
)
select name,provided_by,case
 when procedure is null then 'requires manual contract inspection'
 when to_regprocedure(procedure) is null then 'not present'
 else 'present; verify fingerprint and role' end as stage_presence
from gates
union all select '11-purchase-hold-audit','material_purchase_overrun_hold.sql',case when
  to_regclass('sbuild_private.material_purchase_approval_uses') is null then 'not present'
  else 'present; verify fingerprint and role' end
order by name;
rollback;
