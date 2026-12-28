# Кандидат перенесення фінансового циклу від 3f5d4f3

Окремий генератор формує одну транзакцію для схеми, на якій уже виконано канонічні залежності. Команда не підключається до БД.

```sh
node scripts/build-finance-migration.mjs > finance-integration.sql
sha256sum finance-integration.sql
```

SHA-256 перевіреного SQL — `cfd55cfd5300232ce8127a36cf2778cb482a8dbdabb14dc70418493cd3565f13`. Старі збірки для sbuild_pricing_test перед цим кандидатом не запускати. За наявності частини фінансових таблиць потрібне окреме зіставлення версій. Будь-яка помилка транзакції скасовує весь пакет.

## Залежності

Порядок відсутніх вузлів із supabase/staging-plan.json. Нижче наведені назви канонічних файлів у supabase/staged. Вони залишаються у відповідному серверному пакеті. Кандидат їх не встановлює. Якщо об’єкт наявний, перевірити його визначення та права й не повторювати DDL.

| Крок | Передумови | Канонічний SQL | Результат |
|---|---|---|---|
| 1 | work_report_final_delegation.sql та work_report_client_rates.sql → work_report_returns.sql | work_report_history.sql | Тригер record_work_report_history |
| 2 | work_report_client_rates.sql та work_report_estimate_limits.sql | work_report_submit_once.sql | Квитанції й тригер capture_work_report_receipt |
| 3 | material_request_integrity.sql та project_issue_assignment.sql → project_submission_overrides.sql, а також крок 2 | submitted_report_issue.sql | sbuild_register_submitted_report_issue(uuid,uuid,jsonb) та групове подання |
| 4 | Кроки 1–3, фото, бухгалтерія та публікація нижче | finance-integration.sql | Черга, погодження, перенесення, захищені вкладення та фінансові перевірки |

Перші дві залежності незалежні. Прихована колонка сама по собі не доводить наявності повного обмеження читання. Перевіряються канонічні тіла функцій, права, RLS та активні тригери. Для звірки з новим знімком визначення в каталозі мають відповідати очікуваним. Розбіжність зупиняє встановлення.

- Фото потребують photo_requirements_control, work_photo_evidence, work_photo_subjects, work_photo_subject_requirements, work_assignments, work_photo_rechecks і work_photo_during_requirement.
- Розрахунки потребують attendance_weekly_payroll → brigade_pay → weekly_payroll_review, worker_production_finance, estimate_fixed_worker_rates та preapproval_individual_worker_rate.
- Знімки потребують client_report_snapshots, customer_snapshot_access, client_snapshot_owner_scope, client_report_charges та client_report_charge_project_scope.
- Після client_operation_publication потрібні client_operation_attachments, client_operation_headings, client_operation_dimensions з zone_hierarchy, client_operation_document_types з private_receipts, client_operation_work_types, далі client_operation_project_scope та client_receipt_png_privacy.
- Зв’язок чека з позицією використовує client_report_predecessor → client_report_identity_context → client_report_expense_evidence. Вкладення не додає до суми другого нарахування.

## Виявлений конфлікт повернення

У реконструкції від 07.12.2026 старий тригер sbuild_enforce_report_approval відхиляє повторне подання робітником ще до перевірки zz_work_report_return. Для цієї відомої версії кандидат коригує лише умову переходу власного звіту returned → submitted для активного автора з доступом. Перевіряються SHA-256 тіла старої функції та канонічний тригер повернення. Інші перевірки ролей, аудиту та погодження залишаються. За іншого тіла старої функції встановлення зупиняється. Якщо старий тригер відсутній, адаптація пропускається. Перевірено двоетапний маршрут.

## Фото

Автор може зберегти до восьми JPEG-чернеток на позицію, до 2 МіБ кожна. Інтерфейс зменшує довшу сторону до 1920 пікселів. Вміст доступний через RPC автора з чинним доступом. Перенесення прив’язує чернетки до звіту в тій самій транзакції. Завантаження в приватне сховище відбувається після фіксації звіту. За втрати відповіді інтерфейс порівнює байти за незмінним шляхом без перезапису. Кнопка «Зареєструвати фото у звіті» повторює цю дію. Сервер перевіряє власника, шлях, розмір і штатну реєстрацію. Він не читає байти зі Storage напряму. Чернетка зберігається в приватній таблиці й після реєстрації. Політику очищення не запроваджено.

Незареєстровані чернетки блокують остаточне погодження. Автор не може подати hidden_recheck через чернетку. Для цього потрібне призначення наступного фахівця, його окреме фото й приймання.

## Межі доказів

Один сценарій tests/finance-integration.pg.cjs. Локально FINANCE_BASELINE вказує на приватний розпакований SBUILD-schema-only з перевіреними SHA256SUMS. PostgreSQL 17 завантажує реконструкцію DDL від 07.12.2026, синтетичні Auth/Storage, знімок політик та 53 SQL-залежності за графом плану. Архів у Git не потрапляє. GitHub Actions використовує окрему базу з відкритими тестовими структурами репозиторію та канонічними функціями. Обидва режими запускають один сценарій у тимчасовому кластері без URL зовнішньої БД.

Перевірено відкат після заборони вкладеної проблеми, повтор перенесення, повернення, захист фіксованої ціни, приймання повторного фото, виплату 26,03 грн і публікацію v2. Робота 40,82 грн і матеріал 12,34 грн дають 53,16 грн. Дубль чека відкочує публікацію. Стара затверджена робота й архівний знімок збігаються до та після. Чинний серверний DDL, керовані права Supabase, HTTP-завантаження з пристрою та живе приймання залишаються неперевіреними.
