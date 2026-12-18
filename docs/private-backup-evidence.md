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

## Record the checkpoint evidence

Keep one immutable checkpoint record in the restricted evidence store. Bind the
checkpoint time and database marker to the exact database dump and object
manifest by recording both artifact references and their SHA-256 digests. The
DB restore log and the Storage verification report must each reference that
same record and record its SHA-256 from the same saved bytes, after verifying
its respective artifact digest. Retain the log and report separately. Use their
independently verified checkpoint digests for `databaseCheckpointSha256` and
`storageCheckpointSha256`, and the verified artifact digests for
`databaseDumpSha256` and `storageManifestSha256`. Do not fill these fields by
copying an unverified digest between reports.

The [object byte verifier](backup-restore-acceptance.md#звірка-відновлених-байтів-для-всіх-приватних-бакетів)
checks the manifest's file list and byte hashes. Its output does not identify a
checkpoint, verify the database dump, or prove hosted role access. A passing
[private role smoke](private-https-role-smoke.md) only confirms login and role
screens; it does not replace reading all four restored file classes through the
app as their allowed synthetic roles. For each file, also record denial for an
approved synthetic actor from another object and for an unauthenticated session.

The release evidence item `restore.fileClasses` has one record each for
`work-photo`, `question-attachment`, `purchase-receipt`, and `project-drawing`.
Record the `fileClass`, `status: "reopened"`, and an opaque `evidenceRef` to
that class's private application check, only after the successful role-based
reopen. A held or unavailable class leaves the restore check pending even
when the checkpoint hashes and byte verification match.
