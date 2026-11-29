# Independent finance review

Reviewed material-calculator.js, estimate-finance.js, brigade-pay.js, project-finance-ledger.js and existing ledger tests on work. Static review only; no production access.

## Findings

- High: estimate-finance.js number() accepts whitespace, booleans and arrays through Number coercion. Reject nonnumeric types and blank strings before conversion; preserve legitimate zero. Test whitespace, true, [], null and numeric strings.
- High: estimateLine/materialLine can return Infinity for finite inputs whose product or cents conversion overflows. Reject nonfinite results and define business bounds; test 1e308 times 10. Prefer explicit decimal rounding policy shared with SQL.
- Medium: project-finance-ledger.js today() uses device local date, whereas payroll uses Europe/Kyiv. Test around Kyiv midnight with device timezone UTC and America/Los_Angeles; use shared Kyiv helper if accounting dates follow Kyiv.
- Medium: brigade-pay.js submission reads live week.value rather than the captured week associated with rendered allocations. Capture week and verify selected context before sending RPC. Test rapid week switching and stale form submission; server must independently enforce closed week, membership, pool and approval rules.
- Medium: material calculator profiles uses total linear length divided by stock length; this is a lower-bound purchasing estimate, not a cutting plan. Label clearly and test layouts where offcuts cannot be reused.

## Acceptance
Run existing tests plus targeted regressions, compare frontend monetary rounding to PostgreSQL, verify role isolation and retries on disposable staging. Do not change production Supabase or send external messages. Findings are static code observations, not evidence of production exploitation. Coordinate fixes with active work branch agents before merging.
