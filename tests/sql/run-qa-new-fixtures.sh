#!/usr/bin/env bash
set -euo pipefail
root=$(pwd)
run() (
 name=$1; database=$2; shift 2
 c=$(docker run --pull never --rm --detach --network none --pids-limit 128 --memory 768m --cpus 1 -v "$root:/suite:ro" -e POSTGRES_HOST_AUTH_METHOD=trust postgres:17-bookworm -c listen_addresses='')
 trap 'docker rm -f "$c" >/dev/null 2>&1 || true' EXIT
 for i in {1..60}; do
  if docker exec "$c" sh -c 'test "$(cat /proc/1/comm)" = postgres && pg_isready -U postgres -d postgres' >/dev/null 2>&1; then break; fi
  sleep 1
 done
 docker exec "$c" psql -AXq -v ON_ERROR_STOP=1 -U postgres -d postgres -c 'show server_version_num' | grep -Ex '17[0-9]{4}'
 docker exec "$c" createdb -U postgres "$database"
 if [[ "$name" == 121 ]]; then docker exec "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$database" -c 'CREATE ROLE service_role NOLOGIN'; fi
 args=()
 for file in "$@"; do args+=(-f "/suite/$file"); done
 docker exec "$c" psql -X -v ON_ERROR_STOP=1 -U postgres -d "$database" "${args[@]}"
 printf 'SBUILD_NEW_FIXTURE_PASS %s\n' "$name"
)
case "${1:-}" in
120) run 120 sbuild_photo_lineage_test tests/sql/work-photo-lineage.sql;;
121) run 121 sbuild_checklist_resolver_test tests/sql/work-assignments-fixture.sql supabase/staged/work_assignments.sql tests/sql/quality-report-link-fixture.sql supabase/staged/quality_report_link.sql supabase/staged/quality_checklist_review.sql supabase/staged/checklist_suggestion_drafts.sql supabase/staged/checklist_suggestion_source_resolver.sql tests/sql/checklist-suggestion-source-resolver.sql;;
344) run 344 sbuild_invitation_atomic_test tests/sql/qa-344-prereq.sql supabase/staged/pending_invitation_links.sql tests/sql/qa-344-atomic.sql;;
296) run 296 sbuild_expense_evidence_test tests/sql/qa-296-prereq.sql supabase/staged/client_report_expense_evidence.sql tests/sql/client-report-expense-evidence.sql;;
*) exit 2;;
esac
