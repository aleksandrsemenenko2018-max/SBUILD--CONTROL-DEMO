#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
git rev-parse HEAD
node --test --test-concurrency=1 --test-reporter=tap \
  tests/plan-geometry.test.mjs tests/plan-rings.browser.test.cjs \
  tests/estimate-generator.browser.test.cjs tests/estimate-documents.integration.cjs
