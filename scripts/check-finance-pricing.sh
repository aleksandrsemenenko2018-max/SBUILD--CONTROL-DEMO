#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node --test --test-reporter=tap --test-concurrency=1 --test-name-pattern='pricing gate|PG17 • price|payroll approval labels translate|client print groups approved|draft keeps zonal|Excel recalculates|client workbook overview separates|handles finished work with no zone' \
 tests/finance-pricing.{pg.cjs,test.mjs} tests/payroll-approval-language.browser.test.cjs tests/client-report{.test.mjs,-print-work-table.test.mjs,-overview-xlsx.test.mjs,.browser.test.cjs}
