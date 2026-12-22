#!/usr/bin/env bash
set -euo pipefail
case "${PGHOST:-}" in
  localhost|127.0.0.1) ;;
  *) echo 'Use a disposable local PostgreSQL instance' >&2; exit 1 ;;
esac
unset PGHOSTADDR PGSERVICE PGSERVICEFILE PGDATABASE PGOPTIONS
db=sbuild_estimate_measurements_test
createdb --maintenance-db=postgres "$db"
psql -X -v ON_ERROR_STOP=1 -d "$db" \
  -f tests/sql/work-assignments-fixture.sql \
  -f supabase/staged/zone_hierarchy.sql \
  -f tests/sql/project-pdf-catalog-fixture.sql \
  -f supabase/staged/project_pdf_catalog.sql \
  -f tests/sql/estimate-measurement-fixture.sql \
  -f tests/sql/estimate-import-jsonb-contract-baseline.sql \
  -f supabase/staged/estimate_import_version_approval.sql \
  -f supabase/staged/estimate_import_room_provenance.sql \
  -f supabase/staged/estimate_measurements.sql \
  -f tests/sql/estimate-measurement-save.sql
psql -X -v ON_ERROR_STOP=1 -d "$db" -f tests/sql/estimate-measurement-reopen.sql
