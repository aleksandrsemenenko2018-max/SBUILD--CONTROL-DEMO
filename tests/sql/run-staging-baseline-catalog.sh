#!/usr/bin/env bash
set -euo pipefail

case "${PGHOST:-}" in
  127.0.0.1|localhost) ;;
  *) echo 'Set PGHOST to a disposable localhost PostgreSQL instance.' >&2; exit 1 ;;
esac
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGDATABASE

probe=supabase/staging-production-chain-preflight.sql
database=sbuild_staging_catalog_test
createdb --maintenance-db=postgres --template=sbuild_delegated_payroll_chain_test "$database"
psql_test=(psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -d "$database")
"${psql_test[@]}" -f tests/sql/staging-baseline-catalog-fixture.sql -f "$probe"

"${psql_test[@]}" -c 'alter table public.sbuild_expenses drop column receipt_path;'
if output=$("${psql_test[@]}" -f "$probe" 2>&1); then
  echo 'Catalog preflight accepted a broken baseline fixture.' >&2
  exit 1
fi
if [[ $output != *'55000:'* || $output != *'column: public.sbuild_expenses.receipt_path'* ]]; then
  printf '%s\n' "$output" >&2
  echo 'Catalog preflight did not identify the expected missing baseline column.' >&2
  exit 1
fi
