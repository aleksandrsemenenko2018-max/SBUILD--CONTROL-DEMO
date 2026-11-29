# International configuration

Owner approved 2026-11-29. Ukraine defaults are not permanent restrictions.

- Company administrator configures country (ISO 3166), IANA accounting timezone, ISO 4217 base currency, default locale, date/number formatting and jurisdiction-specific tax configuration. Users can override interface language independently. Default UA, Europe/Kyiv, UAH, uk-UA.
- Persist timestamps in UTC; derive business dates and weekly payroll boundaries from company timezone, not device timezone. Preserve historical business dates and configuration versions.
- Store currency with each financial record; use exact minor units with currency-specific precision. Changing base currency must never relabel or silently convert historical balances. Explicit exchange rates and audit history required for conversions.
- Externalize UI strings, notifications, PDF exports and validation messages. Localize formatting and phone validation; do not assume +380 outside Ukraine.
- Tax rules require jurisdiction-specific validation and effective dates; no automatic assumption that changing country makes tax calculations compliant.
- Restrict company settings changes to authorized administrators; audit changes and enforce tenant isolation server-side.
- Acceptance: Ukrainian defaults, Polish and English locales, PLN/EUR/USD and a zero-decimal currency, DST boundaries, different device/company zones, historical records after configuration changes, PDF/Telegram localization and unauthorized settings edits.

Implementation pending: shared configuration provider, persistence and access policies, migration of hardcoded values, translations and integration tests. Coordinate with active work branch agents before merging. No production database changes.
