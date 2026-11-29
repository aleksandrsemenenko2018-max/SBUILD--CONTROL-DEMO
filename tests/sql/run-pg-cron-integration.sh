#!/usr/bin/env bash
set -euo pipefail

suite_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
image=sbuild-pg-cron-test
docker build --tag "$image" - < "$suite_dir/tests/sql/pg-cron.Dockerfile"
container=$(docker run --rm --detach --network none \
  --mount "type=bind,source=$suite_dir,target=/suite,readonly" \
  --env POSTGRES_HOST_AUTH_METHOD=trust "$image" \
  -c listen_addresses='' -c shared_preload_libraries=pg_cron \
  -c cron.database_name=postgres -c cron.timezone=UTC \
  -c cron.use_background_workers=on -c cron.log_run=on)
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

psql_test=(docker exec "$container" psql -X --no-password -v ON_ERROR_STOP=1 -U postgres -d postgres)
weekly=/suite/supabase/staged/client_report_snapshot_schedule.sql
digest=/suite/supabase/staged/owner_digest_cron_activation.sql
"${psql_test[@]}" -c 'create extension pg_cron;' \
  -f /suite/tests/sql/scheduler-callback-fixture.sql \
  -f "$weekly" -f "$digest" -f "$weekly" -f "$digest" \
  -f /suite/tests/sql/pg-cron-validate-jobs.sql

baseline=$("${psql_test[@]}" -qAt -c 'select coalesce(max(runid), 0) from cron.job_run_details;')
[[ $baseline =~ ^[0-9]+$ ]]
# Accelerate only the disposable registrations after validating their release schedules.
"${psql_test[@]}" -c "select cron.alter_job(jobid, schedule => '1 second') from cron.job;"
for _ in {1..30}; do
  success=$("${psql_test[@]}" -qAt -c "
    select count(distinct run.jobid) = 2
      and (select array_agg(distinct callback order by callback) =
           array['current-owner-digests', 'previous-kyiv-week'] and bool_and(scheduler_role = 'postgres')
           from sbuild_private.activation_test_calls)
    from cron.job_run_details run
    join cron.job job on job.jobid = run.jobid and job.active and job.schedule = '1 second'
    where run.status = 'succeeded' and run.runid > $baseline;")
  if [[ $success == 't' ]]; then
    "${psql_test[@]}" -c 'select cron.alter_job(jobid, active => false) from cron.job;'
    echo 'Both pg_cron jobs fired and completed their local callbacks.'
    exit 0
  fi
  sleep 1
done
"${psql_test[@]}" -c 'select jobid, status, return_message from cron.job_run_details order by runid desc limit 10;' >&2
docker logs "$container" >&2
exit 1
