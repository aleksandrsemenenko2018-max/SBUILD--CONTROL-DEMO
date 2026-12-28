#!/usr/bin/env bash
set -euo pipefail
python3 review/access/audit.py | diff -u review/access/calls.csv -
if [[ -z "${POSTGREST_BIN:-}" ]]; then
  dir=$(mktemp -d)
  archive=postgrest-v12.2.12-linux-static-x86-64.tar.xz
  curl --fail --silent --show-error --location --retry 2 "https://github.com/PostgREST/postgrest/releases/download/v12.2.12/$archive" -o "$dir/$archive"
  echo "5de4092f1719da3353c40bf96c8dec6913f2254a7cd0b61cc05f233153b557d5  $dir/$archive" | sha256sum -c - >&2
  tar -xJf "$dir/$archive" -C "$dir"
  export POSTGREST_BIN="$dir/postgrest"
fi
node --test --test-reporter=tap tests/access-{routes,entrypoints}.cjs
