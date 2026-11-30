# Blocks 7–8 targeted checks

- PASS: JPY precision
- PASS: KWD precision
- PASS: negative FX rounding
- PASS: Kyiv midnight
- PASS: New York midnight
- PASS: legacy UAH
- FAIL: invalid country
- PASS: missing FX provenance

Executed extracted module functions in JavaScript; not full browser, database or CI tests. Production deployment remains blocked. Country validation currently checks syntax only; ISO country allowlist required.
