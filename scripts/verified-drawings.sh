#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
"$TEST_PG_BIN/postgres" --version | grep -E 'PostgreSQL\) 17\.'
export VERIFIED_DRAWINGS_ONLY=1
node --test --test-reporter=tap --test-concurrency=1 tests/verified-{history,ai,mobile}.test.cjs tests/estimate-documents.integration.cjs
