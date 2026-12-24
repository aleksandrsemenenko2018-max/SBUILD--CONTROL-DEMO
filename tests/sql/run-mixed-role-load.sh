#!/usr/bin/env bash
set -euo pipefail

case "${SBUILD_LOAD_LEVELS:-all}" in
  all) levels=(20 50 100 200) ;;
  20|50|100|200) levels=("$SBUILD_LOAD_LEVELS") ;;
  *) echo 'SBUILD_LOAD_LEVELS must be all, 20, 50, 100 or 200.' >&2; exit 1 ;;
esac

suite_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
container=$(docker run --pull never --rm --detach --network none --pids-limit 512 --memory 3g --cpus 2 --shm-size 128m \
  --mount "type=bind,source=$suite_dir/tests/sql,target=/suite/tests/sql,readonly" \
  --mount "type=bind,source=$suite_dir/supabase/staged,target=/suite/supabase/staged,readonly" \
  --env POSTGRES_HOST_AUTH_METHOD=trust postgres:17-bookworm \
  -c listen_addresses='' -c max_connections=224 -c shared_buffers=32MB \
  -c statement_timeout=30s -c lock_timeout=25s)
trap 'docker rm -f "$container" >/dev/null 2>&1 || true' EXIT

ready=false
for _ in {1..30}; do
  if docker exec "$container" sh -c 'test "$(cat /proc/1/comm)" = postgres && pg_isready -U postgres -d postgres' >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 1
done
if [[ $ready != true ]]; then
  docker logs "$container" >&2
  exit 1
fi

database=sbuild_delegated_payroll_chain_test
docker exec "$container" createdb -U postgres "$database"
psql_test=(docker exec "$container" psql -X --quiet --no-password -v ON_ERROR_STOP=1 -U postgres -d "$database")
"${psql_test[@]}" \
  -f /suite/tests/sql/work-assignments-fixture.sql \
  -f /suite/supabase/staged/work_assignments.sql \
  -f /suite/tests/sql/quality-report-link-fixture.sql \
  -f /suite/supabase/staged/quality_report_link.sql \
  -f /suite/tests/sql/work-instruction-fixture.sql \
  -f /suite/supabase/staged/work_instruction_acknowledgement.sql \
  -f /suite/tests/sql/photo-requirements-fixture.sql \
  -f /suite/supabase/staged/photo_requirements_control.sql \
  -f /suite/tests/sql/work-photo-evidence-fixture.sql \
  -f /suite/supabase/staged/work_photo_evidence.sql \
  -f /suite/supabase/staged/work_photo_rechecks.sql \
  -f /suite/tests/sql/attendance-payroll-fixture.sql \
  -f /suite/supabase/staged/attendance_weekly_payroll.sql \
  -f /suite/supabase/staged/brigade_pay.sql \
  -f /suite/tests/sql/staged-workflow-fixture.sql \
  -f /suite/supabase/staged/client_report_snapshots.sql \
  -f /suite/tests/sql/work-photo-during-fixture.sql \
  -f /suite/supabase/staged/work_photo_during_requirement.sql \
  -f /suite/tests/sql/delegated-payroll-chain-fixture.sql \
  -f /suite/supabase/staged/work_report_final_delegation.sql \
  -f /suite/supabase/staged/weekly_payroll_review.sql \
  -f /suite/tests/sql/load/mixed-role-fixture.sql

for level in "${levels[@]}"; do
  "${psql_test[@]}" -v level="$level" -f /suite/tests/sql/load/mixed-role-seed.sql
  echo "Synthetic mixed workflow: $level PostgreSQL sessions, one transaction per session"
  timeout 120s docker exec "$container" /usr/lib/postgresql/17/bin/pgbench \
    -U postgres --no-vacuum --protocol=simple -c "$level" -j 4 -t 1 -D "level=$level" \
    -f /suite/tests/sql/load/mixed-role.pgbench --log --log-prefix="/tmp/sbuild-mixed-$level" "$database"
  "${psql_test[@]}" -v level="$level" -f /suite/tests/sql/load/mixed-role-assert.sql
  docker exec "$container" sh -c 'cat "/tmp/sbuild-mixed-$1".*' sh "$level" |
    awk '{print $1, $3}' | sort -k2,2n |
    awk -v expected="$level" '
      $1 !~ /^[0-9]+$/ || $2 !~ /^[0-9]+$/ || seen[$1]++ { invalid = 1 }
      { samples[NR] = $2 }
      END {
        if (invalid || NR != expected) exit 1;
        p95 = int((95 * NR + 99) / 100);
        printf "Committed %d mixed workflows, p95 %.2f ms\n", NR, samples[p95] / 1000;
      }
    '
done
