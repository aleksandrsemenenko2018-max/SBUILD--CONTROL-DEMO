# Private backup and restore: one matched rehearsal

This does not run a backup or authorize creation of a paid clone. The isolated rehearsal restores a disposable PostgreSQL checkpoint and bytes
for all four private file classes from separate copies, then checks the restored
SQL policies before opening those files. It is not proof of a hosted restore or
a live Supabase Storage/Auth/HTTPS check.

1. In an approved private test environment, use the same four **synthetic**
   artifacts as the HTTPS workflow: work photo, question attachment, purchase
   receipt, and project drawing. Keep the memory of expected roles and the
   origin object's IDs in the restricted test record, not the PR.
2. Build one checkpoint across database, object bytes, and private bucket
   settings. Stop or fence the test writer during capture; do not assume a
   database backup includes Storage object bytes. Record checkpoint time, a
   database marker, and the SHA-256 and byte length of each of the four source
   files. Make a distinct marker change **after** the checkpoint on the
   disposable synthetic source only.
3. Restore that checkpoint into a different approved disposable target. Verify
   source/target are not production and are not the same environment. Restore
   bucket privacy and access rules with data; never use an administrator
   session to establish that an application role can read a file.
4. Verify the marker from the checkpoint and absence of the later change; for
   every file, use the appropriate signed-in synthetic role through the app to
   reopen it. Compare length and SHA-256, verify a signed-in role from another
   object is denied, and verify an unauthenticated session is denied. A restore of
   metadata alone does not pass. Keep signed URLs, account IDs and secrets out
   of the PR evidence.
5. Record measured recovery time from starting the restore until application
   access is verified, and the measured checkpoint gap. Do not record either
   proposed tolerance as a passing target until the owner ratifies it. Bind the
   restricted evidence to the exact Git SHA and artifact hash. An isolated or
   skipped restore does not pass the managed private HTTPS gate.
