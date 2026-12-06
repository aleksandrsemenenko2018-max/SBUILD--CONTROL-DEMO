# Staged work assignments

`work_assignments.sql` is a transactional migration candidate for the existing S-BUILD Supabase schema. Apply it only to an isolated database that has the projects, profiles, project membership, zones, work reports and private project-access helpers. The migration does not backfill existing work reports. Use a native Supabase migration on a staging environment before production rollout.

The assignment workflow reuses existing report approvals. An active foreman manages tasks on assigned projects. An active owner manages tasks across projects. Workers and brigade leads see their own assignments on member projects. An assignee can start work and attach their submitted report from the same project and zone. A report returned in the existing review flow can be detached for rework. Final work status and photos continue to use the existing report workflow. The assignment audit trail is generated within the same transaction as each change.

## Isolated database assertions

With a disposable, empty local database named `sbuild_work_assignment_test`, use a PostgreSQL user allowed to create roles and tables. The fixture rejects a database that already contains an `auth` schema or S-BUILD projects.

```sh
psql -X -v ON_ERROR_STOP=1 -d sbuild_work_assignment_test \
  -f tests/sql/work-assignments-fixture.sql \
  -f supabase/staged/work_assignments.sql \
  -f tests/sql/work-assignments.sql
```

The fixture mimics the existing membership helpers and applies the actual migration. Assertions run as synthetic anonymous, worker and manager roles. They exercise cross-project isolation, scopes, assignment state changes, audit integrity and the relationship to existing reports. Browser tests in `tests/work-assignments.browser.test.cjs` mock all Supabase requests.

## Typed project zones

`zone_hierarchy.sql` adds floor → room → segment A–G to the existing zone table. Existing zone IDs and names are preserved. This extension uses the existing zone-access policies. Workers can browse their project hierarchy and owners or project foremen can create and rename typed zones. Moves, reclassification and deletion are outside this workflow because other records reference zone IDs.

To verify both migration candidates in one empty disposable database, append `-f supabase/staged/zone_hierarchy.sql -f tests/sql/zone-hierarchy.sql` to the preceding command.

## Work-report quality checklists

`quality_report_link.sql` uses the existing `report_id` column. A worker can link a checklist to their own report, and a project manager can link a checklist to visible reports for their project. Linked checklists inherit the report zone. Project managers and the report author can read linked checklists. Final approval requires all linked checklists to be approved and preserves the resulting evidence. General project checklists remain available.

For isolated assertions, run `tests/sql/quality-report-link-fixture.sql`, `supabase/staged/quality_report_link.sql` and `tests/sql/quality-report-link.sql` in that order after the work assignment fixture and migration.

## Work-instruction acknowledgement

`work_instruction_acknowledgement.sql` follows `work_assignments.sql`. Managers enter the job-specific technology instructions when assigning work. The assigned worker reads and acknowledges them before starting. PostgreSQL enforces the start condition and stores the actor and timestamp in an append-only acknowledgement. Previously issued assignments without instructions are grandfathered.

For isolated assertions, run `tests/sql/work-instruction-fixture.sql`, `supabase/staged/work_instruction_acknowledgement.sql` and `tests/sql/work-instruction.sql` in that order after the work assignment fixture and migration.

## Hidden-work photo requirements

`photo_requirements_control.sql` enables owners and project foremen to configure the existing default photo-rule row until the report is finally approved. The change locks the report, is audited, and keeps the existing server-side photo approval checks. Rule changes are made through the scoped RPC. A recheck can be required when hidden-work evidence is required.

For isolated assertions, run `tests/sql/photo-requirements-fixture.sql`, `supabase/staged/photo_requirements_control.sql` and `tests/sql/photo-requirements.sql` in that order after the work assignment fixture and migration.

## Project finance ledger

`project_finance_ledger.sql` depends on the project and profile tables plus the existing private project-access helper. This staged schema gives active owners an append-only UAH ledger. Owners can record agreed customer charges, actual payments and advances, refunds, and transport expenses. A reversal records a reason and cancels one original entry without erasing it. Retry of an identical operation uses its original ID.

Customer balance is recorded charges plus refunds minus payments and advances. A negative balance is customer credit. Approved work stays in existing project finance analytics until an agreed charge is entered. This ledger does not infer invoices, due dates, taxes, rates, or customer-facing receipt eligibility. Transport entries stay separate from the existing expense-based margin and the customer report.

Verify the schema in a disposable database with `tests/sql/work-assignments-fixture.sql`, `supabase/staged/project_finance_ledger.sql`, and `tests/sql/project-finance-ledger.sql` in that order. The existing isolated SQL CI runs these files. Browser scenarios stub every Supabase request, including the ledger RPC. When the staged schema is unavailable, the app shows the ledger as unavailable and disables recording.

## Work-photo upload and access

`work_photo_evidence.sql` restricts the existing private work-photo bucket to the author of the report and authorized project managers. It allows JPG, PNG and WebP objects to be registered only after verifying an existing owned Storage object, matching project/report path, size and declared MIME type. Repeat registration of the same evidence returns the existing ID. Supabase Storage's configured 15 MiB limit and MIME allowlist still apply to upload. Visual content scanning is outside this workflow.

For isolated assertions, run `tests/sql/work-photo-evidence-fixture.sql`, `supabase/staged/work_photo_evidence.sql` and `tests/sql/work-photo-evidence.sql` in that order after the photo-requirements fixture and migration.

The owner's charts use the ledger history view for the selected project and calendar date range, up to twelve monthly buckets. They compare recorded customer charges with gross payments and advances, split customer cash movements by type, and show transport separately. Reversed entries are excluded according to their current status. The lifetime balance remains separate from period flows.

## Verified attendance and weekly payout ledger

`attendance_weekly_payroll.sql` uses `sbuild_attendance_daily` as the application ledger. Project owners and assigned foremen can record attendance for active members on past or current Kyiv dates. Workers browse their own history. The older `sbuild_attendance` table remains available for historical administration.

Weekly payroll summaries show only the selected worker’s own amounts outside the owner role. The owner records a completed payment for a closed Monday-to-Sunday period based on finalized reports with complete rates. The server computes and stores the paid amount and records the actor. Duplicate writes return the existing outcome. Work approved later appears as an unpaid difference. The screen records an external payment and does not initiate one. The module leaves disbursement, advances, and separate adjustment payments to a later workflow.

Run `tests/sql/attendance-payroll-fixture.sql`, `supabase/staged/attendance_weekly_payroll.sql` and `tests/sql/attendance-payroll.sql` in that order after the existing production-workflow and photo-requirements fixtures.
## Тижневі знімки звітів замовнику

`client_report_snapshots.sql` використовує чинну схему об’єктів, зон і звітів
про виконані роботи, а також перевірку активного директора
`sbuild_private.is_owner()`. Перевіряйте його через `tests/sql/run-isolated.sh`
у порожньому тестовому PostgreSQL.

Виклик `sbuild_capture_client_report_week()` створює по одному незмінному
знімку за попередній завершений ISO-тиждень для кожного активного об’єкта.
Звичайний запуск використовує календар Києва. Службова роль може також
указати `p_week_start` (понеділок завершеного тижня), `p_project_id`
або `p_time_zone => 'UTC'` для тесту чи історичного знімка. Повторний
виклик повертає кількість нових знімків і зберігає вже зафіксовані дані.
Пізні затвердження враховуються в ручному звіті, але не переписують
раніше збережений знімок.

Знімок доступний лише активному директору. Він містить затверджені
обсяги за зонами, клієнтську вартість робіт і кількість рядків без ціни.
У ньому немає працівників, внутрішніх ставок, закупівельних цін,
маржинальності, чернеток, фото, чеків або посилань на сховище. Вільний
текст опису потребує перевірки директором перед передаванням замовнику.
Автоматичний знімок не розсилається. Наявний ручний експорт залишається
доступним окремо.

`client_report_snapshot_schedule.sql` окремо реєструє завдання в
ізольованій базі з увімкненим Supabase Cron і налаштуванням UTC.
Реєстрацію виконує роль-власник функції. Завдання планується щопонеділка
о 06:00 UTC з повторними спробами о 07:00 і 08:00 UTC. У робочій базі ці
скрипти не застосовувалися.
## Owner daily summary

Apply `owner_daily_summary.sql` after work assignments and communications access policies in an isolated environment, then verify an active owner and an authenticated non-owner. The read-only RPC `sbuild_owner_daily_summary` returns counts per accessible project. The activity counts are a live snapshot. The date defaults to Europe/Kyiv and determines which unfinished assignments are due or overdue. Telegram distribution and scheduling are separate.

For an isolated PostgreSQL fixture run the three files in order with `psql -v ON_ERROR_STOP=1 -f tests/sql/owner-daily-summary-fixture.sql -f supabase/staged/owner_daily_summary.sql -f tests/sql/owner-daily-summary.sql`.

## Customer-approved report charges

Apply `client_report_charges.sql` after the weekly snapshot schema on a disposable or staging database. An active owner explicitly enters a date, customer-facing description, category, and amount in UAH. Live reports and new weekly snapshots include only active approvals for the selected project and period. CSV, XLSX and PDF use the same customer fields. Revocation leaves saved snapshots intact.

The approval table has its own row policies and audit actor. It has no dependency on internal expense, payroll, purchase-price, inventory, receipt or ledger data. Approvals are report lines and do not post receivables. Attachment disclosure and accounting remain separate workflows. The isolated SQL runner covers owner approval, foreign project/period exclusion, revocation, and immutable snapshots.

## Brigade allocation

`brigade_pay.sql` follows `attendance_weekly_payroll.sql`. The owner establishes the project brigade. The brigade lead proposes a split of the finalized earnings booked to the lead, and the owner can adjust or approve it. Personal approved wages recorded under each member remain separate. The split preserves the total to a kopeck, applies to a closed Monday-to-Sunday week, and cannot alter an existing paid record or a previously approved allocation. A shared transaction lock coordinates approvals and payout recording. This workflow records disbursements through the existing payroll ledger, with no transfer.

The weekly split snapshots the approved pool. Subsequent approved report amounts remain visible through weekly payroll. Crew roster changes and separate correction/advance workflows require their own operating rules.

Run `supabase/staged/brigade_pay.sql` and `tests/sql/brigade-pay.sql` after the attendance/payroll suite in the disposable database.

## Private expense receipts

Apply `private_receipts.sql` in an isolated Supabase environment with the existing expenses, project policies and private receipt bucket. It keeps expense metadata behind the active-owner and project-access checks and retains authenticated Storage reads. The dashboard offers a confirmed local copy and optional device share dialog, with no public or signed link. Automatic delivery and embedding receipts into client reports stay outside this flow. Check with `tests/sql/run-isolated.sh` on disposable localhost PostgreSQL.

## Повторна фотофіксація прихованих робіт

`work_photo_rechecks.sql` застосовується після призначення робіт, вимог
до фото і реєстрації фотодоказів. Керівник об’єкта вибирає відкрите
завдання іншого активного виконавця в тій самій зоні. До повторного
фото треба зареєструвати оригінальний фотодоказ прихованих робіт.
Наступний спеціаліст бачить призначення та коментарі в розділі
«Мої повторні перевірки». Він може завантажити лише власне фото цього
призначення без доступу до чужих файлів. Керівник приймає конкретне
фото або повертає його з причиною. Остаточне затвердження вихідного
звіту заблоковано до прийняття повторного фото. Призначення, спроби
фіксації та рішення зберігаються в аудиті.

Старі остаточно затверджені звіти не змінюються. Для відкритих звітів,
які вже вимагають повторного фото, потрібне формальне призначення.
Сценарій браузера використовує підміну Supabase, а SQL-перевірка
входить до `tests/sql/run-isolated.sh`. Розсилка сповіщень не входить
до цього сценарію.
## Project notification outbox

Apply `project_notification_queue.sql` after work assignments and the owner daily summary. The migration records assignment, report-review and project problem transitions in the same transaction as the source change. Events have stable IDs, per-source event versions and an explicit payload version. Standard events contain status and routing identifiers. They omit task text, problem descriptions, contact tokens and provider data.

An active owner can explicitly enqueue one Kyiv-date digest via `sbuild_enqueue_owner_daily_digest()`. The payload is the existing owner-scoped summary, captured when scheduled. Repeating the call for the same owner and day returns the existing event. The private service-only claim function issues five-minute leases, and the service settles only with the current lease token. Failures use bounded backoff and the eighth failed or abandoned attempt leaves the active queue.

A disabled-by-default Telegram consumer is prepared in `supabase/functions/sbuild-telegram-notifications`. Stage `telegram_notification_delivery.sql` after the outbox to enable its service-only reservation RPCs. They recheck membership and private chat consent before reserving each delivery. A lost reservation is marked uncertain to prevent duplicate sends. Schedule, provider credentials and external delivery require separate staging configuration.

The disposable owner summary suite in `tests/sql/run-isolated.sh` checks transitions, transaction rollback, routing, owner-only deduplication, queue privileges, lease expiry, retries and terminal states.

## Customer report receipt images

Apply `client_report_receipts.sql` after `private_receipts.sql` in an isolated Supabase environment. Only an active owner can list private receipt images attached to expenses in a selected project and week. In the report builder an owner reviews each local raster, may cover sensitive parts with opaque blocks, and approves the resulting image for the PDF. Covering a new area cancels approval. Spreadsheet exports and automatic snapshots contain no receipt images or URLs. Existing PDF receipts are available through the separate private-copy workflow.

## Scheduled owner digest notification

Apply `owner_digest_schedule.sql` after `telegram_notification_delivery.sql` in the isolated environment. Then apply `owner_digest_preferences.sql`. An active owner can set or remove their own schedule in the dashboard, after a verified private Telegram binding has been provisioned and enabled on the server. `local_hour` uses Europe/Kyiv time. Remove the schedule to stop future enqueueing. Disable the chat binding to prevent delivery of a previously queued message too. The hourly executor reuses the outbox's owner and Kyiv-date deduplication. The notification points to the owner dashboard and carries no project details.

The separate `owner_digest_cron_activation.sql` registers the job when explicitly applied as the scheduler function owner on a UTC pg_cron installation. The existing weekly capture activation remains separate in `client_report_snapshot_schedule.sql`. Neither file is part of the automatic migration chain.

## Personal Telegram linking for directors

Apply `owner_telegram_link.sql` after digest preferences and deploy the updated
`sbuild-telegram` webhook in an isolated environment. The dashboard creates an
owner-scoped code valid for ten minutes. The database stores its hash and the
webhook redeems it only for a verified private user chat. Linking leaves the
digest schedule off. Disconnecting removes the chat binding, any pending code,
and the schedule. Test with synthetic data before enabling delivery.

Apply `telegram_retry_after.sql` after notification delivery and before deploying
the updated worker. A confirmed Telegram 429 with a positive `retry_after`
atomically returns the delivery to the queue and defers re-claiming the event
until both the provider delay and internal backoff have elapsed.

### Фото в процесі роботи

`work_photo_during_requirement.sql` додає вимогу фото «у процесі» для
нових звітів. Вимоги старих звітів зберігаються. Керівник об’єкта може
змінити вимогу до остаточного затвердження, а система фіксує зміну в
журналі. Сервер блокує остаточне затвердження, поки потрібний знімок
не зареєстровано. Цю перевірку підключено до ізольованого SQL-тесту.

## Accountant review and payroll approval

Apply `weekly_payroll_review.sql` after weekly attendance/payroll and brigade
pay. Active directors grant scoped accountant or approver duties to active
project members. A distinct accountant reviews the computed amount before a
director or delegate can approve it. This approval is separate from recording
an already completed payout. The latter requires an unchanged approved amount
and remains director-only. Existing paid rows are preserved. Use the tested
isolated suite before rolling out the migration.

## Director finance adjustment rules

Apply `finance_adjustment_rules.sql` in the staged environment. Rules use
explicit inputs and evidence. Drafts can be returned, approved or retired
with a versioned audit trail. Withholding rules reduce payout estimates.
Rule approval records configuration only. It does not apply jurisdiction
defaults, change payroll or post ledger movements.

## Final report delegation

Stage `work_report_final_delegation.sql` after the existing report approval,
photo, checklist and defect gates. Delegations cover one project and a
finite period. Directors grant and revoke access, and delegates use the
finalization RPC. The report UPDATE still runs all underlying evidence
gates. Finalization records an audit entry in the same transaction.

The director selects a route per project in the report delegation panel. The
default requires first-stage review and a different authorized final reviewer.
Direct approval starts after submission by the worker and uses the same final
evidence gates and authority checks. Route changes are audited and apply only
to newly created reports.

## Payroll corrections

Stage `payroll_corrections.sql` after weekly payroll review. Accountants
propose corrections in signed minor currency units. A separate approver
decides the proposal. The original paid record remains intact.

## Work report quantities against a named estimate line

Stage `work_report_estimate_limits.sql` after `work_report_final_delegation.sql`.
Submitting a single measurement with a selected estimate line validates the
project, zone, catalog identifier and unit. Final approval reserves capacity
against that line's exact ID. Two equal labels remain distinct. The project
can still submit unlinked work; legacy and other unlinked reports do not count
toward this specific line guard. Historic allocation requires a separate
reviewed import. The database serializes confirmations for one line and
rejects approvals above its plan, including concurrent attempts.

## Work-report customer rates

Deploy the owner-only rate readers in `app.html` and `index.html` before staging `work_report_client_rates.sql`. The migration preserves existing readable work-report columns and moves customer-rate reads to `sbuild_owner_work_report_rates`, which checks active director and project access and has bounded cursor pages. It fails if a broader inherited grant would still expose `client_rate`. Ordinary reports, photo lists, and payroll keep their existing scopes. Snapshot generation keeps its scheduler-owned calculation. This change addresses read access only.

Run the disposable SQL suite in this order: `work-assignments-fixture.sql`, `client-report-snapshot-fixture.sql`, `work-report-client-rates-fixture.sql`, `supabase/staged/client_report_snapshots.sql`, `supabase/staged/work_report_client_rates.sql`, `work-report-client-rates.sql`. Fixture and assertion files reside in `tests/sql/`.
