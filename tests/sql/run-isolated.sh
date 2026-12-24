#!/usr/bin/env bash
set -euo pipefail

case "${PGHOST:-}" in
  127.0.0.1|localhost) ;;
  *) echo 'Set PGHOST to a disposable localhost PostgreSQL instance.' >&2; exit 1 ;;
esac
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGDATABASE
run_suite() {
  local db="$1"
  shift
  createdb --maintenance-db=postgres "$db"
  local -a files=()
  for file in "$@"; do files+=(-f "$file"); done
  psql -X -v ON_ERROR_STOP=1 -d "$db" "${files[@]}"
}

run_hidden_evidence_bridge() {
  run_suite sbuild_hidden_evidence_bridge_test tests/sql/work-assignments-fixture.sql \
    tests/sql/client-report-snapshot-fixture.sql supabase/staged/client_report_snapshots.sql \
    supabase/staged/customer_snapshot_access.sql supabase/staged/work_assignments.sql \
    tests/sql/work-report-final-delegation-fixture.sql supabase/staged/work_report_final_delegation.sql \
    tests/sql/photo-requirements-fixture.sql supabase/staged/photo_requirements_control.sql \
    tests/sql/work-photo-evidence-fixture.sql supabase/staged/work_photo_evidence.sql \
    supabase/staged/work_photo_rechecks.sql tests/sql/hidden-evidence-report-fixture.sql \
    supabase/staged/private_receipts.sql supabase/staged/client_operation_publication.sql \
    supabase/staged/client_report_charges.sql supabase/staged/client_operation_attachments.sql \
    supabase/staged/client_operation_document_types.sql supabase/staged/client_receipt_png_privacy.sql \
    supabase/staged/customer_hidden_work_archive.sql tests/sql/hidden-evidence-report.sql
}

if [[ "${1:-}" == '--hidden-evidence-bridge-only' ]]; then
  run_hidden_evidence_bridge
  exit
fi

run_hidden_evidence_bridge

run_suite sbuild_warehouse_test tests/sql/warehouse-fixture.sql \
  supabase/migrations/20261128003000_warehouse_operations.sql tests/sql/warehouse-operations.sql \
  supabase/staged/warehouse_private_price_history.sql \
  supabase/staged/inventory_movement_history.sql tests/sql/inventory-movement-history.sql \
  supabase/staged/inventory_movement_search.sql tests/sql/inventory-movement-search.sql \
  supabase/migrations/20261128003100_plan_analysis_quota.sql tests/sql/plan-analysis.sql \
  supabase/staged/plan_analysis_caps.sql tests/sql/plan-analysis-caps.sql \
  supabase/staged/material_request_progress.sql tests/sql/material-request-progress.sql \
  tests/sql/material-request-integrity-fixture.sql supabase/staged/material_request_integrity.sql \
  tests/sql/material-request-integrity.sql
run_suite sbuild_service_visits_test tests/sql/work-assignments-fixture.sql \
  tests/sql/client-report-snapshot-fixture.sql supabase/staged/work_assignments.sql \
  supabase/staged/service_visits.sql tests/sql/service-visits.sql \
  supabase/staged/service_visit_rates.sql tests/sql/service-visit-rates.sql \
  supabase/staged/service_night_intervals.sql tests/sql/service-night-intervals.sql \
  supabase/staged/service_visit_recognition.sql supabase/staged/project_finance_ledger.sql \
  tests/sql/service-visit-recognition.sql \
  supabase/staged/project_currency.sql tests/sql/project-currency.sql \
  supabase/staged/project_historical_fx_quotes.sql tests/sql/project-historical-fx-quotes.sql \
  supabase/staged/project_payment_currency_source.sql tests/sql/project-payment-currency-source.sql
run_suite sbuild_project_pdf_catalog_test tests/sql/work-assignments-fixture.sql \
  supabase/staged/zone_hierarchy.sql tests/sql/project-pdf-catalog-fixture.sql \
  supabase/staged/project_pdf_catalog.sql tests/sql/project-pdf-catalog.sql \
  supabase/staged/project_pdf_remarks.sql tests/sql/project-pdf-remarks.sql
run_suite sbuild_open_job_listings_test tests/sql/work-assignments-fixture.sql \
  tests/sql/client-report-snapshot-fixture.sql supabase/staged/work_assignments.sql \
  supabase/staged/work_instruction_acknowledgement.sql \
  supabase/staged/open_job_listings.sql tests/sql/open-job-listings.sql
run_suite sbuild_work_assignment_test tests/sql/work-assignments-fixture.sql \
  supabase/staged/work_assignments.sql tests/sql/work-assignments.sql \
  supabase/staged/zone_hierarchy.sql tests/sql/zone-hierarchy.sql \
  supabase/staged/zone_subsegments.sql tests/sql/zone-subsegments.sql \
  tests/sql/quality-report-link-fixture.sql supabase/staged/quality_report_link.sql tests/sql/quality-report-link.sql \
  tests/sql/work-instruction-fixture.sql supabase/staged/work_instruction_acknowledgement.sql tests/sql/work-instruction.sql \
  tests/sql/photo-requirements-fixture.sql supabase/staged/photo_requirements_control.sql tests/sql/photo-requirements.sql \
  tests/sql/work-photo-evidence-fixture.sql supabase/staged/work_photo_evidence.sql tests/sql/work-photo-evidence.sql \
  supabase/staged/work_photo_subjects.sql supabase/staged/work_photo_detail_categories.sql supabase/staged/work_photo_subject_requirements.sql tests/sql/work-photo-subjects.sql \
  supabase/staged/work_photo_questions.sql supabase/staged/work_photo_measurements.sql tests/sql/work-photo-questions.sql \
  supabase/staged/work_photo_rechecks.sql tests/sql/work-photo-rechecks.sql \
  supabase/staged/hidden_photo_reminders.sql tests/sql/hidden-photo-reminders.sql \
  tests/sql/private-project-photo-archive-fixture.sql supabase/staged/private_project_photo_archive.sql \
  tests/sql/private-project-photo-archive.sql \
  supabase/staged/private_work_photo_context.sql tests/sql/private-work-photo-context.sql \
  supabase/staged/quality_defects.sql supabase/staged/report_evidence_preflight.sql tests/sql/report-evidence-preflight.sql \
  tests/sql/attendance-payroll-fixture.sql supabase/staged/attendance_weekly_payroll.sql tests/sql/attendance-payroll.sql \
  supabase/staged/attendance_days_off.sql tests/sql/attendance-days-off.sql \
  supabase/staged/brigade_pay.sql tests/sql/brigade-pay.sql \
  tests/sql/staged-workflow-fixture.sql supabase/staged/brigade_percentage.sql tests/sql/brigade-percentage.sql \
  supabase/staged/brigade_finance.sql tests/sql/brigade-finance.sql \
  supabase/staged/owner_daily_summary.sql \
  supabase/staged/project_notification_queue.sql supabase/staged/client_report_snapshots.sql \
  supabase/staged/client_report_charges.sql tests/sql/staged-workflow.sql \
  tests/sql/work-photo-during-fixture.sql supabase/staged/work_photo_during_requirement.sql \
  tests/sql/work-photo-during.sql tests/sql/role-acceptance-matrix.sql \
  supabase/staged/project_issue_assignment.sql tests/sql/project-issue-assignment.sql \
  supabase/staged/project_lifecycle.sql tests/sql/project-lifecycle.sql
# Clone the migrated fixture so the integrated gates do not change the base suite's later concurrency checks.
createdb --maintenance-db=postgres --template=sbuild_work_assignment_test sbuild_delegated_payroll_chain_test
psql -X -v ON_ERROR_STOP=1 -d sbuild_delegated_payroll_chain_test \
  -f tests/sql/delegated-payroll-chain-fixture.sql -f supabase/staged/work_report_final_delegation.sql \
  -f supabase/staged/weekly_payroll_review.sql -f supabase/staged/payroll_corrections.sql \
  -f tests/sql/warehouse-tables-fixture.sql -f tests/sql/staged-procurement-fixture.sql \
  -f supabase/migrations/20261128003000_warehouse_operations.sql -f supabase/staged/material_request_progress.sql \
  -f supabase/staged/quality_checklist_review.sql -f supabase/staged/work_report_client_rates.sql \
  -f supabase/staged/work_report_returns.sql -f supabase/staged/telegram_report_return_notice.sql \
  -f supabase/staged/work_assignment_predecessors.sql -f supabase/staged/work_report_history.sql -f tests/sql/delegated-payroll-chain.sql \
  -f tests/sql/technical-director-same-role-scope.sql \
  -f tests/sql/work-assignment-predecessors.sql \
  -f supabase/staged/work_assignment_priority.sql -f tests/sql/work-assignment-priority.sql \
  -f tests/sql/material-custody-request-fixture.sql -f supabase/staged/material_request_integrity.sql \
  -f supabase/staged/material_worker_custody.sql -f supabase/staged/material_issue_margin.sql \
  -f supabase/staged/material_custody_margin.sql -f tests/sql/material-worker-custody.sql \
  -f supabase/staged/material_request_routing.sql -f supabase/staged/material_request_manual_assignment.sql -f tests/sql/material-request-routing.sql \
  -f supabase/staged/material_shipments.sql -f tests/sql/material-shipments.sql \
  -f supabase/staged/project_supplier_directory.sql -f tests/sql/project-supplier-directory.sql \
  -f supabase/staged/material_overrun_approval.sql -f tests/sql/material-overrun-approval.sql \
  -f supabase/staged/service_visits.sql -f supabase/staged/telegram_notification_delivery.sql \
  -f supabase/staged/material_request_notifications.sql -f tests/sql/material-request-notifications.sql \
  -f supabase/staged/customer_snapshot_access.sql -f supabase/staged/customer_report_notifications.sql \
  -f tests/sql/customer-report-notifications.sql \
  -f tests/sql/urgent-service-requests-fixture.sql -f supabase/staged/urgent_service_requests.sql \
  -f tests/sql/urgent-service-requests.sql \
  -f tests/sql/worker-report-issues-fixture.sql -f supabase/staged/worker_report_issues.sql -f tests/sql/worker-report-issues.sql \
  -f supabase/staged/technical_decisions.sql -f tests/sql/technical-decisions.sql \
  -f supabase/staged/technical_decision_reviewer_candidates.sql -f tests/sql/technical-decision-reviewer-candidates.sql

bash tests/sql/run-staging-baseline-catalog.sh

# Exercise estimate linking on its own clone so catalog baseline probes own their fixture shape.
createdb --maintenance-db=postgres --template=sbuild_delegated_payroll_chain_test sbuild_material_estimate_link_test
psql -X -v ON_ERROR_STOP=1 -d sbuild_material_estimate_link_test \
  -f tests/sql/material-request-estimate-fixture.sql -f supabase/staged/material_request_estimate_links.sql \
  -f supabase/staged/material_estimate_consumption_warning.sql \
  -f tests/sql/material-request-estimate-links.sql \
  -f supabase/staged/project_submission_overrides.sql -f tests/sql/project-submission-overrides.sql \
  -f supabase/staged/material_purchase_overrun_hold.sql -f tests/sql/material-purchase-overrun-hold.sql \
  -f tests/sql/material-purchase-money-ceiling.sql

run_suite sbuild_worker_production_finance_test tests/sql/work-assignments-fixture.sql \
  tests/sql/worker-production-finance-fixture.sql supabase/staged/worker_production_finance.sql \
  tests/sql/worker-production-finance.sql
run_suite sbuild_checklist_item_photos_test tests/sql/work-assignments-fixture.sql supabase/staged/work_assignments.sql \
  tests/sql/quality-report-link-fixture.sql supabase/staged/quality_report_link.sql \
  supabase/staged/quality_checklist_review.sql tests/sql/photo-requirements-fixture.sql \
  supabase/staged/photo_requirements_control.sql tests/sql/work-photo-evidence-fixture.sql \
  supabase/staged/work_photo_evidence.sql supabase/staged/checklist_item_photos.sql tests/sql/checklist-item-photos.sql
run_suite sbuild_communications_test tests/sql/communications-setup.sql \
  supabase/migrations/20261127230500_scope_project_communications.sql \
  supabase/migrations/20261127230501_protect_telegram_contact_tokens.sql tests/sql/communications-assertions.sql \
  supabase/migrations/20261127231500_reconcile_telegram_delivery.sql tests/sql/telegram-delivery.sql
createdb --maintenance-db=postgres --template=sbuild_delegated_payroll_chain_test sbuild_client_consumption_charge_test
psql -X -v ON_ERROR_STOP=1 -d sbuild_client_consumption_charge_test \
  -f supabase/staged/client_operation_publication.sql -f tests/sql/client-operation-attachments-fixture.sql \
  -f supabase/staged/client_operation_attachments.sql -f supabase/staged/client_material_detail.sql \
  -f supabase/staged/client_report_charge_project_scope.sql -f supabase/staged/client_consumption_charge.sql \
  -f tests/sql/client-consumption-charge.sql

run_suite sbuild_quality_defects_test tests/sql/work-assignments-fixture.sql \
  supabase/staged/work_assignments.sql supabase/staged/quality_defects.sql tests/sql/quality-defects.sql

run_suite sbuild_payroll_review_test tests/sql/work-assignments-fixture.sql \
  supabase/staged/work_assignments.sql tests/sql/photo-requirements-fixture.sql \
  tests/sql/attendance-payroll-fixture.sql supabase/staged/attendance_weekly_payroll.sql \
  supabase/staged/brigade_pay.sql tests/sql/payroll-review-fixture.sql \
  supabase/staged/weekly_payroll_review.sql tests/sql/weekly-payroll-review.sql \
  supabase/staged/payroll_corrections.sql tests/sql/payroll-corrections.sql \
  tests/sql/payroll-same-role-scope.sql

run_suite sbuild_finance_rule_test tests/sql/work-assignments-fixture.sql \
  supabase/staged/finance_adjustment_rules.sql tests/sql/finance-adjustment-rules.sql

run_suite sbuild_report_delegation_test tests/sql/work-assignments-fixture.sql \
  tests/sql/work-report-final-delegation-fixture.sql supabase/staged/work_report_final_delegation.sql \
  tests/sql/work-report-final-delegation.sql \
  tests/sql/work-report-returns-fixture.sql supabase/staged/work_report_returns.sql tests/sql/work-report-returns.sql \
  supabase/staged/work_report_bulk_approval.sql tests/sql/work-report-bulk-approval.sql

run_suite sbuild_work_estimate_test tests/sql/work-assignments-fixture.sql \
  tests/sql/work-report-final-delegation-fixture.sql supabase/staged/work_report_final_delegation.sql \
  tests/sql/work-report-estimate-fixture.sql tests/sql/attendance-payroll-fixture.sql \
  supabase/staged/attendance_weekly_payroll.sql supabase/staged/work_report_estimate_limits.sql \
  tests/sql/work-report-submit-once-fixture.sql supabase/staged/work_report_client_rates.sql \
  supabase/staged/work_report_submit_once.sql supabase/staged/work_report_supplements.sql tests/sql/work-report-submit-once.sql \
  tests/sql/submitted-report-issue-fixture.sql supabase/staged/submitted_report_issue.sql tests/sql/submitted-report-issue.sql \
  supabase/staged/estimate_fixed_worker_rates.sql tests/sql/estimate-fixed-worker-rates.sql \
  supabase/staged/preapproval_individual_worker_rate.sql tests/sql/preapproval-individual-worker-rate.sql \
  supabase/staged/estimate_worker_plan_fact.sql tests/sql/estimate-worker-plan-fact.sql \
  supabase/staged/estimate_operation_identity.sql tests/sql/estimate-operation-identity.sql \
  tests/sql/estimate-import-jsonb-contract-baseline.sql supabase/staged/estimate_import_version_approval.sql \
  supabase/staged/approved_import_work_link.sql tests/sql/approved-import-work-link.sql \
  supabase/staged/approved_import_work_drafts.sql tests/sql/approved-import-work-drafts.sql \
  tests/sql/approved-import-work-promotion-fixture.sql supabase/staged/approved_import_work_promotions.sql \
  tests/sql/approved-import-work-promotions.sql

run_suite sbuild_quality_checklist_independent_test tests/sql/work-assignments-fixture.sql \
  supabase/staged/work_assignments.sql tests/sql/quality-report-link-fixture.sql \
  supabase/staged/quality_report_link.sql supabase/staged/quality_checklist_review.sql \
  supabase/staged/quality_checklist_order.sql supabase/staged/quality_checklist_thickness.sql \
  supabase/staged/quality_checklist_pause.sql tests/sql/quality-checklist-pause.sql \
  supabase/staged/quality_checklist_ambient.sql tests/sql/quality-checklist-ambient.sql \
  supabase/staged/quality_deviations.sql tests/sql/quality-deviations.sql \
  tests/sql/quality-checklist-review.sql tests/sql/quality-checklist-order.sql tests/sql/quality-checklist-thickness.sql

run_suite sbuild_project_finance_test tests/sql/work-assignments-fixture.sql \
  supabase/staged/project_finance_ledger.sql tests/sql/project-finance-ledger.sql \
  supabase/staged/project_finance_ledger_scope.sql tests/sql/project-finance-ledger-scope.sql \
  supabase/staged/project_cash_projection_drafts.sql tests/sql/project-cash-projection-drafts.sql \
  supabase/staged/project_cash_projection_compare.sql tests/sql/project-cash-projection-compare.sql \
  supabase/staged/project_transport_trips.sql tests/sql/project-transport-trips.sql
run_suite sbuild_client_report_snapshot_test tests/sql/work-assignments-fixture.sql \
  tests/sql/client-report-snapshot-fixture.sql supabase/staged/project_membership_revocation.sql \
  tests/sql/project-membership-revocation.sql supabase/staged/staff_access_status.sql \
  tests/sql/staff-access-status.sql supabase/staged/work_report_description_corrections.sql \
  tests/sql/work-report-description-corrections.sql supabase/staged/work_report_quantity_corrections.sql \
  tests/sql/work-report-quantity-corrections.sql supabase/staged/customer_project_requests.sql \
  tests/sql/customer-project-requests.sql supabase/staged/work_report_creation_overrides.sql \
  tests/sql/work-report-creation-overrides.sql supabase/staged/project_staff_titles.sql \
  tests/sql/project-staff-titles.sql supabase/staged/project_construction_guidance.sql \
  tests/sql/project-construction-guidance.sql supabase/staged/local_helper_finance_blocks.sql \
  tests/sql/local-helper-finance-blocks.sql supabase/staged/estimate_import_version_approval.sql \
  tests/sql/estimate-import-version-approval.sql supabase/staged/error_journal.sql tests/sql/error-journal.sql \
  supabase/staged/client_report_snapshots.sql \
  tests/sql/client-report-snapshot.sql \
  supabase/staged/client_report_charges.sql tests/sql/client-report-charges.sql \
  supabase/staged/client_report_charge_project_scope.sql supabase/staged/client_snapshot_owner_scope.sql \
  tests/sql/client-report-charge-project-scope.sql

run_suite sbuild_additional_work_test tests/sql/work-assignments-fixture.sql \
  tests/sql/client-report-snapshot-fixture.sql supabase/staged/work_assignments.sql \
  supabase/staged/additional_work_proposals.sql tests/sql/additional-work-proposals.sql

run_suite sbuild_material_issue_margin_test tests/sql/work-assignments-fixture.sql \
  tests/sql/client-report-snapshot-fixture.sql tests/sql/warehouse-tables-fixture.sql \
  supabase/staged/material_issue_margin.sql tests/sql/material-issue-margin.sql \
  supabase/migrations/20261128003000_warehouse_operations.sql \
  supabase/staged/warehouse_private_price_history.sql tests/sql/warehouse-private-price-history.sql

publication_log=$(mktemp)
trap 'rm -f -- "$publication_log"' EXIT
run_suite sbuild_project_transport_forecast_test tests/sql/work-assignments-fixture.sql \
  tests/sql/client-report-snapshot-fixture.sql supabase/staged/project_finance_ledger.sql \
  supabase/staged/project_transport_forecast.sql tests/sql/project-transport-forecast.sql \
  supabase/staged/company_ledger_period.sql tests/sql/company-ledger-period.sql
run_suite sbuild_customer_snapshot_access_test tests/sql/work-assignments-fixture.sql \
  tests/sql/client-report-snapshot-fixture.sql supabase/staged/client_report_snapshots.sql \
  supabase/staged/customer_snapshot_access.sql tests/sql/customer-snapshot-access.sql \
  supabase/staged/customer_volume_rechecks.sql tests/sql/customer-volume-rechecks.sql
run_suite sbuild_client_operations_test tests/sql/work-assignments-fixture.sql \
  tests/sql/client-report-snapshot-fixture.sql supabase/staged/client_report_snapshots.sql \
  tests/sql/client-operation-publication-fixture.sql supabase/staged/client_operation_publication.sql \
  supabase/staged/client_operation_headings.sql \
  supabase/staged/client_report_predecessor.sql tests/sql/client-report-predecessor.sql \
  supabase/staged/client_report_identity_context.sql tests/sql/client-report-identity-context.sql \
  tests/sql/client-operation-publication.sql supabase/staged/client_report_charges.sql \
  tests/sql/client-operation-attachments-fixture.sql supabase/staged/client_operation_attachments.sql \
  supabase/staged/client_report_expense_evidence.sql tests/sql/client-report-expense-evidence.sql \
  supabase/staged/zone_hierarchy.sql \
  tests/sql/client-operation-dimensions-fixture.sql supabase/staged/client_operation_dimensions.sql \
  tests/sql/client-operation-dimensions.sql tests/sql/client-operation-document-types-fixture.sql \
  supabase/staged/client_operation_document_types.sql tests/sql/client-operation-document-types.sql \
  supabase/staged/client_operation_work_types.sql tests/sql/client-operation-work-types.sql \
  supabase/staged/client_operation_project_scope.sql tests/sql/client-operation-project-scope.sql \
  supabase/staged/client_receipt_png_privacy.sql tests/sql/client-receipt-png-privacy.sql \
  supabase/staged/client_material_detail.sql supabase/staged/project_finance_ledger.sql \
  supabase/staged/client_report_financial_balance.sql tests/sql/client-operation-attachments.sql \
  supabase/staged/client_purchase_plan.sql tests/sql/client-purchase-plan.sql \
  supabase/staged/client_report_payment_attribution.sql tests/sql/client-report-payment-attribution.sql \
  tests/sql/customer-archive-photo-fixture.sql supabase/staged/work_photo_evidence.sql \
  supabase/staged/customer_hidden_work_archive.sql tests/sql/customer-hidden-work-archive.sql \
  supabase/staged/work_report_quantity_corrections.sql tests/sql/work-report-quantity-impact-fixture.sql \
  supabase/staged/work_report_quantity_impact.sql tests/sql/work-report-quantity-impact.sql \
  supabase/staged/project_currency.sql supabase/staged/project_historical_fx_quotes.sql \
  supabase/staged/project_payment_currency_source.sql supabase/staged/client_report_foreign_payments.sql \
  tests/sql/client-report-foreign-payments.sql | tee "$publication_log"
sed -n 's/^SBUILD_PUBLICATION_FIXTURE //p' "$publication_log" | node tests/client-publication-db-export.integration.mjs
rm -f -- "$publication_log"
trap - EXIT

run_suite sbuild_owner_daily_summary_test tests/sql/owner-daily-summary-fixture.sql \
  supabase/staged/owner_daily_summary.sql tests/sql/owner-daily-summary.sql \
  tests/sql/project-notification-queue-fixture.sql supabase/staged/project_notification_queue.sql \
  tests/sql/project-notification-queue.sql \
  supabase/staged/telegram_notification_delivery.sql tests/sql/telegram-notification-delivery.sql \
  supabase/staged/telegram_retry_after.sql tests/sql/telegram-retry-after.sql \
  supabase/staged/owner_digest_schedule.sql tests/sql/owner-digest-schedule.sql \
  supabase/staged/owner_digest_preferences.sql tests/sql/owner-digest-preferences.sql \
  supabase/staged/owner_digest_cadence.sql tests/sql/owner-digest-cadence.sql \
  supabase/staged/owner_telegram_link.sql tests/sql/owner-telegram-link.sql \
  supabase/staged/member_telegram_link.sql tests/sql/member-telegram-link.sql \
  tests/sql/owner-telegram-prelaunch.sql

run_suite sbuild_report_client_rates_test tests/sql/work-assignments-fixture.sql \
  tests/sql/client-report-snapshot-fixture.sql tests/sql/work-report-client-rates-fixture.sql \
  supabase/staged/client_report_snapshots.sql supabase/staged/work_report_client_rates.sql tests/sql/work-report-client-rates.sql

run_suite sbuild_project_cost_plan_test tests/sql/work-assignments-fixture.sql \
  tests/sql/client-report-snapshot-fixture.sql supabase/staged/project_cost_plan.sql tests/sql/project-cost-plan.sql

run_suite sbuild_private_receipts_test tests/sql/private-receipts-fixture.sql   supabase/staged/private_receipts.sql tests/sql/private-receipts.sql \
  supabase/staged/client_report_receipts.sql tests/sql/client-report-receipts.sql

bash tests/sql/run-scheduler-activation.sh

bash tests/sql/run-concurrency.sh

run_suite sbuild_estimate_import_rooms_test tests/sql/work-assignments-fixture.sql tests/sql/estimate-import-room-baseline-fixture.sql \
  tests/sql/estimate-import-jsonb-contract-baseline.sql supabase/staged/estimate_import_version_approval.sql \
  supabase/staged/estimate_import_room_provenance.sql tests/sql/estimate-import-room-provenance.sql \
  tests/sql/estimate-import-room-contract.sql

run_suite sbuild_staff_nickname_test tests/sql/work-assignments-fixture.sql tests/sql/staff-nickname-fixture.sql \
  supabase/staged/project_membership_revocation.sql supabase/staged/staff_nicknames.sql tests/sql/staff-nickname.sql
