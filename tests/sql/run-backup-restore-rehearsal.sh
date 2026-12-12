#!/usr/bin/env bash
set -euo pipefail

suite_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
cd "$suite_dir"
unset DOCKER_CONTEXT DOCKER_HOST
docker_local=(docker --host unix:///var/run/docker.sock)
source_db=sbuild_recovery_source
target_db=sbuild_recovery_target
photo_path=00000000-0000-4000-8000-000000009001/00000000-0000-4000-8000-000000009200/00000000-0000-4000-8000-000000009300.png
object="objects/$photo_path"
object_dir=$(dirname -- "$object")

scratch=$(mktemp -d)
container=
cleanup() {
  if [[ -n "$container" ]]; then "${docker_local[@]}" rm -f "$container" >/dev/null 2>&1 || true; fi
  rm -rf -- "$scratch"
}
trap cleanup EXIT

container=$("${docker_local[@]}" run --pull never --rm --detach --network none \
  --pids-limit 128 --memory 2g --tmpfs /var/lib/postgresql/data:rw,nosuid,size=1g \
  --env POSTGRES_HOST_AUTH_METHOD=trust postgres:17-bookworm \
  -c listen_addresses='' -c statement_timeout=30s -c lock_timeout=10s)
ready=false
for _ in {1..30}; do
  if "${docker_local[@]}" exec "$container" sh -c 'test "$(cat /proc/1/comm)" = postgres && pg_isready -q -U postgres'; then
    ready=true
    break
  fi
  sleep 1
done
[[ "$ready" == true ]] || { echo 'Disposable PostgreSQL readiness timeout.' >&2; exit 1; }

pgexec=("${docker_local[@]}" exec -i "$container")
psql_test=("${pgexec[@]}" psql -X --no-password -U postgres -v ON_ERROR_STOP=1)
"${pgexec[@]}" createdb -U postgres "$source_db"
"${pgexec[@]}" createdb -U postgres "$target_db"
for file in tests/sql/work-assignments-fixture.sql \
  supabase/staged/work_assignments.sql tests/sql/photo-requirements-fixture.sql \
  tests/sql/work-photo-evidence-fixture.sql supabase/staged/work_photo_evidence.sql; do
  "${psql_test[@]}" -d "$source_db" < "$file"
done

for area in source snapshot restored; do mkdir -p "$scratch/$area/$object_dir"; done
base64 -d tests/fixtures/synthetic-material-label.png.b64 > "$scratch/source/$object"
photo_size=$(wc -c < "$scratch/source/$object" | tr -d '[:space:]')
"${psql_test[@]}" -d "$source_db" -v photo_path="$photo_path" -v photo_size="$photo_size" \
  < tests/sql/recovery-photo-seed.sql

"${pgexec[@]}" pg_dump -U postgres -Fc "$source_db" > "$scratch/snapshot/database.dump"
cp "$scratch/source/$object" "$scratch/snapshot/$object"
(cd "$scratch/snapshot" && sha256sum "$object" > evidence.sha256)

# Simulate writes after the checkpoint in both source stores.
"${psql_test[@]}" -d "$source_db" -c "insert into public.sbuild_projects values ('00000000-0000-4000-8000-000000009003')"
printf 'post-checkpoint data\n' >> "$scratch/source/$object"

"${pgexec[@]}" pg_restore -U postgres --exit-on-error --single-transaction -d "$target_db" \
  < "$scratch/snapshot/database.dump"
cp "$scratch/snapshot/$object" "$scratch/restored/$object"
cp "$scratch/snapshot/evidence.sha256" "$scratch/restored/evidence.sha256"
(cd "$scratch/restored" && sha256sum -c evidence.sha256)
if cmp -s "$scratch/source/$object" "$scratch/restored/$object"; then
  echo 'Restored object unexpectedly matches the changed source.' >&2
  exit 1
fi
"${psql_test[@]}" -d "$target_db" -v photo_path="$photo_path" -v photo_size="$photo_size" \
  < tests/sql/recovery-photo-assert.sql
echo 'Synthetic database and separate object restore passed: bytes, checkpoint and private access verified.'
