#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname -- "${BASH_SOURCE[0]}")/../.."
# Never inherit a service/host/user selection. This harness connects only to a
# container with no network, or a fresh password-protected local loopback cluster.
unset DOCKER_CONTEXT DOCKER_HOST
while IFS= read -r name; do
  if [[ "$name" == PG* ]]; then unset "$name"; fi
done < <(compgen -e || true)
docker_local=(docker --host unix:///var/run/docker.sock)
source_db=sbuild_recovery_source
target_db=sbuild_recovery_target
project=00000000-0000-4000-8000-000000009001
author=00000000-0000-4000-8000-000000009101
outsider=00000000-0000-4000-8000-000000009102
owner=00000000-0000-4000-8000-000000009103
photo_path=$project/00000000-0000-4000-8000-000000009200/00000000-0000-4000-8000-000000009300.png
question_path=$author/00000000-0000-4000-8000-000000009401/attachment.pdf
receipt_path=$project/receipt.png
pdf_path=$project/project/00000000-0000-4000-8000-000000009410.pdf
photo=sbuild-work-photos/$photo_path
question=sbuild-question-media/$question_path
receipt=sbuild-receipts/$receipt_path
pdf=sbuild-project-pdfs/$pdf_path

scratch=$(mktemp -d /tmp/sbuild-recovery.XXXXXXXX)
container=
pgbin=${SBUILD_RECOVERY_PG_BIN:-}
local_running=false
cleanup() {
  if [[ "$local_running" == true ]]; then "$pgbin/pg_ctl" -D "$scratch/pgdata" -w -m fast stop >/dev/null || true; fi
  if [[ -n "$container" ]]; then "${docker_local[@]}" rm -f "$container" >/dev/null 2>&1 || true; fi
  rm -rf -- "$scratch"
}
trap cleanup EXIT

if [[ -n "$pgbin" ]]; then
  [[ "$pgbin" = /* && -x "$pgbin/initdb" && -x "$pgbin/pg_ctl" ]]
  umask 077
  port=$(python3 -c "import socket; s=socket.socket(); s.bind(('127.0.0.1',0)); print(s.getsockname()[1])")
  node -e "process.stdout.write(require('node:crypto').randomBytes(24).toString('hex'))" > "$scratch/password"
  "$pgbin/initdb" -D "$scratch/pgdata" --no-instructions --no-locale -E UTF8 -U postgres \
    --auth-host=scram-sha-256 --auth-local=scram-sha-256 --pwfile="$scratch/password" >/dev/null
  "$pgbin/pg_ctl" -D "$scratch/pgdata" -l "$scratch/postgres.log" -w \
    -o "-h 127.0.0.1 -p $port -c unix_socket_directories='' -c statement_timeout=30s -c lock_timeout=10s" start >/dev/null ||
    { cat "$scratch/postgres.log" >&2; exit 1; }
  local_running=true
  printf '127.0.0.1:%s:*:postgres:%s\n' "$port" "$(< "$scratch/password")" > "$scratch/pgpass"
  rm -- "$scratch/password"
  export PGPASSFILE="$scratch/pgpass" PGCONNECT_TIMEOUT=5
  pg() {
    local program=$1; shift
    "$pgbin/$program" -h 127.0.0.1 -p "$port" -U postgres --no-password "$@"
  }
else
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
  pg() {
    local program=$1; shift
    "${docker_local[@]}" exec -i "$container" "$program" -U postgres --no-password "$@"
  }
fi

read_sql() { pg psql -Xq -v ON_ERROR_STOP=1 "$@"; }
pg createdb "$source_db"
pg createdb "$target_db"
for file in tests/sql/work-assignments-fixture.sql supabase/staged/work_assignments.sql \
  supabase/staged/zone_hierarchy.sql tests/sql/photo-requirements-fixture.sql \
  tests/sql/work-photo-evidence-fixture.sql tests/sql/recovery-four-bucket-fixture.sql \
  supabase/staged/work_photo_evidence.sql supabase/migrations/20261127230500_scope_project_communications.sql \
  supabase/staged/private_receipts.sql supabase/staged/project_pdf_catalog.sql; do
  read_sql -d "$source_db" < "$file" >/dev/null
done

for key in "$photo" "$question" "$receipt" "$pdf"; do mkdir -p "$(dirname -- "$scratch/source/$key")"; done
base64 -d tests/fixtures/synthetic-material-label.png.b64 > "$scratch/source/$photo"
base64 -d tests/fixtures/synthetic-receipt.png.b64 > "$scratch/source/$receipt"
cp tests/fixtures/estimate-mixed-en.pdf "$scratch/source/$question"
cp tests/fixtures/estimate-complex-table.pdf "$scratch/source/$pdf"
vars=(-v photo_path="$photo_path" -v question_path="$question_path" -v receipt_path="$receipt_path" -v pdf_path="$pdf_path"
      -v photo_size="$(wc -c < "$scratch/source/$photo")" -v question_size="$(wc -c < "$scratch/source/$question")"
      -v receipt_size="$(wc -c < "$scratch/source/$receipt")" -v pdf_size="$(wc -c < "$scratch/source/$pdf")")
read_sql -d "$source_db" "${vars[@]}" < tests/sql/recovery-four-bucket-seed.sql >/dev/null

# Single writer is quiescent across the database snapshot and the filesystem copy.
now_ms() { node -e 'process.stdout.write(String(Date.now()))'; }
checkpoint=$(now_ms)
mkdir "$scratch/snapshot" "$scratch/authorized"
pg pg_dump -Fc "$source_db" > "$scratch/snapshot/database.dump"
cp -a "$scratch/source" "$scratch/snapshot/objects"
node --input-type=module - "$scratch/source" "$photo" "$question" "$receipt" "$pdf" > "$scratch/snapshot/manifest.json" <<'JS'
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
const [, , root,...files]=process.argv;
console.log(JSON.stringify({version:1,objects:files.map(path=>{
 const [bucket,...key]=path.split('/');
 const bytes=readFileSync(join(root,path));
 return {bucket,key:key.join('/'),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
})}));
JS

# All four live source paths change after the checkpoint, to exclude stale-source comparisons.
read_sql -d "$source_db" -c "insert into public.sbuild_projects values ('00000000-0000-4000-8000-000000009003')"
for key in "$photo" "$question" "$receipt" "$pdf"; do printf 'post-checkpoint data\n' >> "$scratch/source/$key"; done
post_checkpoint=$(now_ms)

started=$(now_ms)
pg pg_restore --exit-on-error --single-transaction -d "$target_db" < "$scratch/snapshot/database.dump"
cp -a "$scratch/snapshot/objects" "$scratch/restored"
read_sql -d "$target_db" "${vars[@]}" < tests/sql/recovery-four-bucket-assert.sql >/dev/null

# The local file bridge emits only paths returned by SELECT under the restored
# synthetic actor's role. It is not a Supabase Storage API or live Auth test.
visible() {
  local role=$1 actor=$2
  read_sql -At -F $'\t' -d "$target_db" -c "begin read only; set local role $role;
    set local request.jwt.claim.sub = '$actor';
    select bucket_id||'/'||name,metadata->>'size' from storage.objects order by bucket_id,name; rollback;"
}
assert_visible() {
  local actual=$1; shift
  local expected='' key
  if (($#)); then
    expected=$(for key in "$@"; do
      printf '%s\t%s\n' "$key" "$(wc -c < "$scratch/restored/$key" | tr -d '[:space:]')"
    done | LC_ALL=C sort)
  fi
  if [[ "$actual" != "$expected" ]]; then echo 'Unexpected restored role visibility or object length.' >&2; exit 1; fi
}
author_rows=$(visible authenticated "$author")
owner_rows=$(visible authenticated "$owner")
assert_visible "$author_rows" "$photo" "$question" "$pdf"
assert_visible "$owner_rows" "$photo" "$question" "$receipt" "$pdf"
assert_visible "$(visible authenticated "$outsider")"
assert_visible "$(visible anon '')"
for key in "$photo" "$question" "$receipt" "$pdf"; do
  if cmp -s "$scratch/source/$key" "$scratch/restored/$key"; then
    echo 'Restored bytes unexpectedly match the changed source.' >&2; exit 1
  fi
done
# Use the normal member for field evidence and the owner only for the receipt.
receipt_rows=$(printf '%s\n' "$owner_rows" | grep '^sbuild-receipts/')
while IFS=$'\t' read -r key size; do
  mkdir -p "$(dirname -- "$scratch/authorized/$key")"
  cp "$scratch/restored/$key" "$scratch/authorized/$key"
done < <(printf '%s\n%s\n' "$author_rows" "$receipt_rows")
node scripts/verify-storage-restore.mjs "$scratch/snapshot/manifest.json" "$scratch/authorized"
printf '{"scope":"isolated-postgresql-and-filesystem","allowedFiles":4,"crossProjectDenied":4,"anonymousDenied":4,"restoreMs":%d,"postCheckpointWriteMs":%d}\n' \
  "$(($(now_ms)-started))" "$((post_checkpoint-checkpoint))"
