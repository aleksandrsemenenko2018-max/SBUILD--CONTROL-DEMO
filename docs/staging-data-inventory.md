# Staging data inventory and acceptance gates (№348–349)

Run [the catalog-only SQL](staging-privacy-catalog.sql) against the isolated staging environment. The review enumerates relation/column names and policy counts, never profile rows, Storage files, Auth email addresses, provider keys or personal data. Name matching is discovery assistance, not a data classifier: review free text and JSON shapes as well. Recheck inventory after adding or changing a data-bearing route.

| Data | Where to review | Release acceptance with synthetic fixtures |
|---|---|---|
| Identity and access | Auth identities, profiles, membership, access requests, invitations, nickname, linked Telegram identifiers | Check individual and assigned-role visibility and revocation, expiration of invites and linking tokens; do not include credentials or codes in artifacts |
| Project/customer contacts | Projects, contacts, task and designer messages, customer requests, project attachments | Verify object-scoped grants and revocation in two projects; customer sees only explicitly shared data; no cross-object contact access |
| Field evidence and free text | Daily/weekly reports, notes, attendance, photos, repeated hidden-work evidence, receipt attachments, question attachments, PDF documents | Test one private file in each area and one unrelated-role denial after revocation; review descriptions and EXIF only with synthetic fixtures |
| Financial and release output | Rates, payroll, estimates, expenses, ledger entries, audit history and client snapshots | Check owner/accountant scopes and employee's own data only; a client artifact never includes internal prices or margins |
| Configuration and integrations | Auth redirect settings, Edge Functions, environment secret names, bearer-token/authorization boundaries, logs and delivery history | Check only feature-name/settings metadata; no values in app build or logs. Provider-specific feature requires approved staging deployment and scoped synthetic authentication |
| Local cache and backups | Offline drafts, staged XLSX/documents, manifest files, DB and private object backups | Verify account switch clears unauthorized caches/links and restore reproduces role restrictions; do not put personal data or secrets in sample or fixture transfer |

Isolated catalog check completed on the private staging project: row-level security for 53 app tables, four private Storage buckets and 14 Storage object policies. Stage Edge Functions list was empty at the time checked, so deployed/provider protection and live delivery cannot be accepted from repository functions or mocks alone. Table grants/policy metadata are necessary but do not prove actual role/session behavior.

Before accepting №348, name the owner of retention for each class, define approved deletion/anonymization and what must be kept for audit, set the staging-specific cleanup window, and record the evidence from the combined HTTPS synthetic role and backup round-trip. Before accepting №349, map the reviewed Edge Function source SHA to each deployed function and verify secret names/placement and access without printing values. No retention period, provider approval, production rollout or destructive cleanup is implied by this document.

## Temporary specialist rollout (№34)

Read-only shape check on the same stage found one policy and thirteen routines with membership/staff table references, plus 43 policies referring to the central project access helper. These text-based counts overlap and are not exhaustive proofs. A date check added only to the helper would not establish expiry for every path; review the direct references, Storage and edge invitation/approval handlers before proposing the migration. The role history must remain readable to authorized owners and expired users must not retain a current project assignment, file privileges or pending-report submission. No hosted access has been changed.

The owner-only staging artifact builder rejects recognizable privileged API credentials in browser assets or local public configuration without printing matched values. This defensive guard complements source review and is not evidence that deployed edge configuration is correct.
