#!/usr/bin/env bash
set -eu
node --test --test-reporter=tap tests/access-lifecycle.cjs tests/comms-invite-status-language.test.mjs tests/invitation-{create-incomplete.test.cjs,share-state.test.mjs,approval-list-order.test.mjs,approval-result-copy.test.mjs}
