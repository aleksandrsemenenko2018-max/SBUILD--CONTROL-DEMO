#!/usr/bin/env bash
set -euo pipefail

case "${PGHOST:-}" in
  127.0.0.1|localhost) ;;
  *) echo 'Set PGHOST to a disposable localhost PostgreSQL instance.' >&2; exit 1 ;;
esac
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGDATABASE

database=sbuild_schedule_activation_test
createdb --maintenance-db=postgres "$database"
psql_test=(psql -X -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -d "$database")
"${psql_test[@]}" -f tests/sql/scheduler-activation-fixture.sql -f tests/sql/scheduler-callback-fixture.sql

weekly=supabase/staged/client_report_snapshot_schedule.sql
digest=supabase/staged/owner_digest_cron_activation.sql
for activation in "$weekly" "$digest"; do
  for bad_zone in '' 'Europe/Kyiv'; do
    if output=$("${psql_test[@]}" -c "set cron.timezone = '$bad_zone'" -f "$activation" 2>&1); then
      echo "Activation accepted an unset or non-UTC Cron timezone in $activation" >&2
      exit 1
    fi
    if [[ $output != *'22023:'* || $output != *'Supabase Cron must use UTC'* ]]; then
      printf '%s\n' "$output" >&2
      echo "Activation did not report the expected timezone validation error in $activation" >&2
      exit 1
    fi
  done
done

"${psql_test[@]}" -c "set cron.timezone = 'UTC'" -f "$weekly" -f "$digest" \
  -c "set cron.timezone = 'GMT'" -f "$weekly" -f "$digest" \
  -f tests/sql/scheduler-activation.sql
