# №356: Dry-run reviewed reference transfer

Separate the test environment from production. Do not clone test users, Auth IDs, Storage files, workers, contacts, transactions, receipts or any real project history. This isolate-only plan covers hand-reviewed public reference content, such as catalogue, checklist and technology reference text. An approver must inspect title and body for personal or confidential data; field validation does not infer what free text contains.

Export the explicitly approved references and existing destination references to equivalent arrays of {kind, slug, title, body, approved}. Kinds: technology, checklist, catalogue. Use reviewReferenceTransfer from scripts/reference-transfer-plan.mjs to inspect hashes, unchanged keys, new keys and any conflicting destination key. The module has no database or network writer. A conflict stops the whole planned batch; merging or replacement requires a new reviewed plan. Compare fresh source and destination fingerprints immediately before any approved import. Fingerprints preserve exact exported title and body text, including line endings and Unicode form; re-review any older plan whose hashes do not match.

In a disposable target first, reproduce the planned insert-only batch with a designated tool and match a fresh destination export using checkReferenceTransfer. During rollback, remove only this batch's unchanged inserted keys using their stored hashes; stop on any hash change, dependency or drift and have the operator resolve it explicitly. Compare the complete export with checkReferenceRollback. Mixed roles or actual production transfer are not accepted by this proof.

The [synthetic database rehearsal](../tests/reference-transfer-rehearsal.test.mjs)
uses a fresh temporary SQLite file and writes one insert-only batch. It reopens
the database, compares the entire destination against the reviewed plan, and
rehearses rollback. A stale destination, a changed imported row or a foreign-key
dependency refuses the operation without partial changes. This proves the local
rehearsal, not the compatibility or approval of a managed database import.
