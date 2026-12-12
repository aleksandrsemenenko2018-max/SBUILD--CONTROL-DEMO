#!/usr/bin/env bash
set -euo pipefail

case "${PGHOST:-}" in
  127.0.0.1|localhost) ;;
  *) echo 'Set PGHOST to a disposable localhost PostgreSQL instance.' >&2; exit 1 ;;
esac
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGDATABASE
export PGCONNECT_TIMEOUT=5 PGOPTIONS='-c statement_timeout=20000 -c lock_timeout=12000'

logs=$(mktemp -d)
trap 'rm -rf -- "$logs"' EXIT

run_clients() {
  local scenario="$1" database="$2"
  local prefix="tests/sql/concurrency/$scenario"
  local -a client_pids=()
  local gate client pid failed=0
  local -a db=(psql -X -v ON_ERROR_STOP=1 -d "$database")

  "${db[@]}" -f "$prefix-setup.sql"
  gate=$("${db[@]}" -qAt -c "select clock_timestamp() + interval '2 seconds'")
  for client in {1..8}; do
    "${db[@]}" -v start_at="$gate" -v client_id="$client" -f "$prefix-client.sql" > "$logs/$scenario-$client" 2>&1 &
    client_pids+=("$!")
  done
  for pid in "${client_pids[@]}"; do
    if ! wait "$pid"; then failed=1; fi
  done
  if (( failed )); then
    cat "$logs/$scenario-"* >&2
    return 1
  fi
  "${db[@]}" -f "$prefix-assert.sql"
  echo "Eight parallel clients passed the $scenario check"
}

run_clients stock sbuild_warehouse_test
run_clients payout sbuild_work_assignment_test
run_clients notifications sbuild_owner_daily_summary_test

run_clients estimate sbuild_work_estimate_test

run_clients publication sbuild_client_operations_test
