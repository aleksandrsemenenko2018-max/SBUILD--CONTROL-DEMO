# Synthetic mixed-role PostgreSQL load

Run from the repository root with a local Docker engine and the cached
`postgres:17-bookworm` image.

```sh
SBUILD_LOAD_LEVELS=20 bash tests/sql/run-mixed-role-load.sh
bash tests/sql/run-mixed-role-load.sh
```

The first command runs the 20-session check. The second runs 20, 50, 100 and
200 concurrent PostgreSQL clients sequentially. Each client runs one
transaction against a distinct synthetic project at each level. The container
has no network, listens only on its internal Unix socket, mounts fixtures
read-only and is destroyed after the run. No database URL, Supabase project
reference, credentials, workers or outside services are required.

The SQL verifies that a worker cannot see another project's zones or finally
approve their own technically reviewed report. It then submits and approves a
report, verifies that missing photo evidence blocks final approval, and has the
worker register before, during and after photos against synthetic Storage
metadata. The workflow records independent accountant review and owner
approval, retries the payout, and captures the client-facing snapshot. A
separate connection verifies committed report, photo provenance, review and
approval records, exactly one synthetic payout
with the expected amount, and a client snapshot with the expected total and
fields.

Record the tested SHA, tier, observed client/transaction counts, p95 and any
failed assertion. A SQL error, failed invariant, dropped session or incomplete
latency sample fails the stage. With the image cached, budget up to 30 seconds
for startup plus a 120-second benchmark timeout per tier, fixture installation
and result verification.

Evidence applies to the mixed production/payroll/snapshot database workload for
requirements 360, 361 and 379. It includes a synthetic payout ledger write.
Separate warehouse contention results, HTTPS request latency, real Auth,
physical devices, object storage, outside providers and shared-project
contention require their own evidence.

## Executed run

Candidate `7d49fd9908a8c8bce33e235d825bf92432bff579` completed all four
isolated tiers with zero failed transactions. [GitHub Actions log](https://github.com/aleksandrsemenenko2018-max/SBUILD--CONTROL-DEMO/actions/runs/49130276977/job/151131496813)

| Concurrent PostgreSQL sessions | Committed workflows | p95 |
| ---: | ---: | ---: |
| 20 | 20 | 269.56 ms |
| 50 | 50 | 709.70 ms |
| 100 | 100 | 1459.15 ms |
| 200 | 200 | 3088.09 ms |
