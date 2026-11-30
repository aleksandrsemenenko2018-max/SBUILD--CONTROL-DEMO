#!/usr/bin/env bash
set -euo pipefail

case "${SBUILD_LOAD_LEVELS:-all}" in
  all) levels=(20 50 100 200) ;;
  20|50|100|200) levels=("$SBUILD_LOAD_LEVELS") ;;
  *) echo 'SBUILD_LOAD_LEVELS must be all, 20, 50, 100 or 200.' >&2; exit 1 ;;
esac
repetitions=${SBUILD_LOAD_REPETITIONS:-3}
if [[ ! $repetitions =~ ^[1-8]$ ]]; then
  echo 'SBUILD_LOAD_REPETITIONS must be an integer from 1 through 8.' >&2
  exit 1
fi

suite_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
container=$(docker run --pull never --rm --detach --network none --pids-limit 512 --memory 3g --cpus 2 --shm-size 128m \
  --mount "type=bind,source=$suite_dir/tests/sql,target=/suite/tests/sql,readonly" \
  --mount "type=bind,source=$suite_dir/supabase/migrations,target=/suite/supabase/migrations,readonly" \
  --env POSTGRES_HOST_AUTH_METHOD=trust postgres:17-bookworm \
  -c listen_addresses='' -c max_connections=224 -c shared_buffers=32MB \
  -c statement_timeout=20s -c lock_timeout=15s)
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

database=sbuild_warehouse_test
docker exec "$container" createdb -U postgres "$database"
psql_test=(docker exec "$container" psql -X --no-password -v ON_ERROR_STOP=1 -U postgres -d "$database")
"${psql_test[@]}" -f /suite/tests/sql/warehouse-fixture.sql \
  -f /suite/supabase/migrations/20261128003000_warehouse_operations.sql \
  -f /suite/tests/sql/load/stock-fixture.sql

for level in "${levels[@]}"; do
  denied_clients=$(( (level + 3) / 4 ))
  stock=$(( (level - denied_clients) * repetitions / 2 ))
  "${psql_test[@]}" -v level="$level" -v stock="$stock" -f /suite/tests/sql/load/stock-seed.sql

  echo "Synthetic stage: $level PostgreSQL sessions, $repetitions transactions per session"
  timeout 90s docker exec "$container" /usr/lib/postgresql/17/bin/pgbench \
    -U postgres --no-vacuum --clients="$level" --jobs=4 --transactions="$repetitions" \
    --define="level=$level" --file=/suite/tests/sql/load/stock.pgbench \
    --log --log-prefix="/tmp/sbuild-stock-$level" "$database"

  "${psql_test[@]}" -v level="$level" -v repetitions="$repetitions" -v stock="$stock" \
    -f /suite/tests/sql/load/stock-assert.sql
  docker exec "$container" sh -c 'cat "/tmp/sbuild-stock-$1".*' sh "$level" |
    awk '{print $3}' | sort -n |
    awk -v expected="$(( level * repetitions ))" '
      { samples[NR] = $1 }
      END {
        if (NR != expected) exit 1;
        p95 = int((95 * NR + 99) / 100);
        printf "Measured %d transaction latencies, p95 %.2f ms\n", NR, samples[p95] / 1000;
      }
    '
done
