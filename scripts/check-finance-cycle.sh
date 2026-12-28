#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node --test --test-reporter=tap --test-concurrency=1 "$@" tests/finance-cycle.{pg.cjs,browser.cjs,mjs}
