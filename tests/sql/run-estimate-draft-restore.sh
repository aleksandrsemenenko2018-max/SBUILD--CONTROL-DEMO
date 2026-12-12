#!/usr/bin/env bash
set -euo pipefail

case "${PGHOST:-}" in
  localhost|127.0.0.1) ;;
  *) echo 'Use the disposable localhost PostgreSQL service.' >&2; exit 1 ;;
esac
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGDATABASE

source_db=sbuild_estimate_restore_source_test
restored_db=sbuild_estimate_restore_target_test
archive=$(mktemp)
trap 'rm -f -- "$archive"' EXIT

createdb --maintenance-db=postgres "$source_db"
psql -X -v ON_ERROR_STOP=1 -v retain_fixture_for_restore=1 -d "$source_db" \
  -f tests/sql/work-assignments-fixture.sql -f supabase/staged/estimate_review_drafts.sql \
  -f tests/sql/estimate-review-drafts.sql
pg_dump --format=custom --file="$archive" "$source_db"
createdb --maintenance-db=postgres "$restored_db"
pg_restore --exit-on-error --dbname="$restored_db" "$archive"
psql -X -v ON_ERROR_STOP=1 -d "$restored_db" <<'SQL'
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000701',true);
do $$
begin
  if (select array_agg((rows->0->>'quantity')::numeric order by revision)
      from public.sbuild_estimate_review_drafts
      where project_id = '00000000-0000-4000-8000-000000000711') is distinct from array[12.5,15,12.5]::numeric[] then
    raise exception 'Restored project lost its saved revisions';
  end if;
end;
$$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000704',true);
do $$
begin
  if exists (select revision from public.sbuild_estimate_review_drafts) then
    raise exception 'Restored database exposed estimate drafts to a worker';
  end if;
end;
$$;
rollback;
SQL
