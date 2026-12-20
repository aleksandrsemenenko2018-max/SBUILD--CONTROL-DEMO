# Preparing a pinned private S-BUILD Control acceptance build

1. Pick a CI-confirmed, exact review-branch commit. Build from that clean checkout into a new directory using `node scripts/build-staging-preview.mjs <new-dir> <staging-origin> <staging-publishable-key> <exact-git-sha>`. The private-staging origin must not be production. Do not supply a service-role secret. Keep the generated `sbuild-build-manifest.json` independently. It records the Git SHA and each artifact's SHA-256 and byte count, including `app.html`; compare it to the checksums of the separately delivered package. A Site snapshot identifier is not a Git commit or the generated app checksum.
2. The private Supabase already has a schema-only baseline, an isolated 43-migration overlay and four private buckets. Names in its migration list do not prove current dependency fingerprints. On the candidate's `supabase/staging-plan.json`, enumerate one combined dependency set with `node scripts/staging-gate-plan.mjs <observed-files.json> signIn workReport customerReport procurement estimateReview`. Run [the read-only RPC-presence check](staging-route-preflight.sql) on the isolated project first. A missing signature is a deployment blocker, and an existing name still requires a semantic fingerprint and role verification. The input is a local JSON object mapping exact SQL paths to `verified` (checked semantic fingerprint), `missing` (checked absence), or `present-unverified` (metadata alone). An empty object returns a review checklist, not a deployment list. This command has no credentials, network implementation or database writer. It never includes the activation list.
3. Only a separate authorized operator may review and apply an approved exact candidate plan to the private environment, after a disposable rehearsal and backup. Do not reapply already verified objects. Leave absent activation/Edge features disabled by default. Do not send email, SMS, Telegram or introduce paid services from this exercise.
4. Host the isolated artifact as owner-only. Verify bytes on the candidate path rather than treating an old private preview as current. Use the [private role smoke](private-https-role-smoke.md) with existing synthetic roles and one combined acceptance route through report, private photo/receipt, approved project access, procurement, and estimate draft. Distinguish role smoke, app workflows, backup/restore, HTTPS load and manual-device checks. Use the [single four-bucket recovery rehearsal](private-backup-evidence.md) for backup acceptance. Do not report a private pass for any skipped stage. Keep confirmation, banking and worker contact data out of evidence.

5. Record the release gates in local metadata bound to the exact Git SHA and artifact hash. Run `node scripts/review-private-release-evidence.mjs <local metadata.json>` to flag missing proof, wrong candidates, and mock/isolated results entered as private evidence. This only validates recorded metadata, not the content of the referenced evidence. It never grants production approval or updates the requirements register.

### Record the owner's physical-device acceptance (№381)

Use the exact private build already pinned above. For each checklist item the
owner actually sees on a physical device, record the requirement or scenario ID,
device model, OS and browser/app version, UTC observation time, exact Git SHA and
artifact SHA-256, observed result, and the restricted evidence reference. Mark
unseen items `not-run` or `blocked`; list automated browser or emulation
evidence separately. A CI run is not a physical-device observation.

Record the owner's decision separately with its UTC decision time, the same
exact build pins, and the checklist items the decision covers. For an accepted
physical-device gate, use the observation log as `ownerDevice.deviceEvidenceRef`
and the separate decision record as `ownerDevice.ownerDecisionRef`. The review
tool validates the metadata and distinct references, not the content or coverage
of those records. Do not count unseen checklist items as accepted.

### Explicit preflight before private role smoke (№355/344/359)

A separately authorized operator can run the reproducible read-only command:

```sh
SBUILD_ENABLE_PRIVATE_PREFLIGHT=yes   node scripts/private-acceptance-preflight.mjs /local/pinned/sbuild-build-manifest.json
```

Use protected environment variable `SBUILD_PRIVATE_PREFLIGHT_CONFIG` with
the existing three-role smoke configuration, plus `gitSha` (exact CI-confirmed
revision), `expectedManifestSha256` (independently recorded manifest digest),
`publishableKey` (public browser key for the synthetic Auth project) and
`schemaEvidence: {gitSha, authOrigin, observedAt, observations}`. Use the exact
same SHA/Auth origin, record the operator's UTC observation timestamp, and
supply the schema fingerprint statuses for the five gates. A result from a
different revision or backend cannot be reused. Verify those observations
against the database before running the preflight; the tool does not query them.
Use the separately recorded `expectedAppSha256`, not a digest computed from
the running site. A gated preview may use the authorized Playwright storage
state under `SBUILD_PREVIEW_STORAGE_STATE`. Never commit or chat the config.

The command requires all gate dependencies verified, pins the HTTPS manifest
and every declared file, rejects production references and privileged keys,
and reuses the existing availability and role smoke checks. By default it
stops at `SYNTHETIC_ROLES_NOT_RUN`. Only add `SBUILD_ENABLE_PRIVATE_SMOKE=yes`
with permission for one sign-in per synthetic role, sequentially. Any role
failure stops the pass. HTTP redirects are not followed, unrelated origins,
notification functions, websocket connections and non-sign-in writes are
blocked. The only expected write-shaped HTTP call is synthetic password
sign-in at the pinned Auth origin.

Record the HTTP checks against the same pinned private artifact before a role
run. The manifest and all declared files must be served at the expected URL
with HTTP 200, no redirects and exact byte length and SHA-256. In addition,
record the browser media type (`Content-Type`) for these entry points:

| Pinned response | Required media type |
| --- | --- |
| `/app.html` and `/password-reset.html` when recovery is included | `text/html` |
| `/service-worker.js` and the app's direct bootstrap scripts | JavaScript |
| `/modules/password-recovery.js` and `/modules/password-recovery.js?v=2` when recovery is included | JavaScript for both URLs; the versioned response must match the same declared module bytes |

For the JavaScript rows, the verifier accepts `text/javascript`,
`application/javascript`, `text/ecmascript` and `application/ecmascript`
(parameters such as `charset` do not change the media type). Do not count
a matching hash with an unusable media type as a verified entry point.
The bootstrap check does not cover transitive imports, and these checks
do not exercise sign-in or password recovery.

Even `PREFLIGHT_READY` grants no acceptance or production approval. The
[disposable browser rehearsal](../tests/private-acceptance-preflight.browser.test.cjs)
uses one loopback TLS listener with synthetic fixture routes. It does not
authenticate to private Supabase, run any HTTPS load or deploy the candidate.

### Record signup confirmation and password recovery separately (№340/341/344)

The role smoke checks sign-in to existing synthetic accounts, not signup,
confirmation or recovery. Record `isolated-auth-confirmation` separately with
the exact Git SHA, artifact SHA-256 and a dated private evidence reference.
That record must point to the pinned manifest and its verified app/recovery
routes (including the versioned recovery module), plus the authorized
operator's check of the test Auth origin, synthetic account controls and
app/confirmation/recovery redirect allowlist. Record the functional outcome
separately; static verification or a role sign-in alone is not a pass.
Do not record passwords, keys, tokens, recovery links or email addresses.
Mark an unexecuted journey `not-run`, or `blocked` if a prerequisite is missing.

### Verify only the private static package

The CLI imports the Playwright package in this mode too; install it on the
authorized operator machine before running the command. Artifact-only mode
does not launch Chromium or run synthetic role sign-in.

For a scoped review such as the estimate draft, set
`SBUILD_PRIVATE_ARTIFACT_ONLY=yes` with `SBUILD_ENABLE_PRIVATE_PREFLIGHT=yes`
and the same manifest path. Supply the preview/Auth origins, independently
recorded app and manifest hashes, exact Git SHA, staging publishable key and
`syntheticOnly: true` in the config. Omit `fixtures` and `schemaEvidence`;
do not enable role smoke. This mode requests only the pinned preview files,
not Auth or backend health, and returns `PINNED_ARTIFACT_VERIFIED` with
`ready: false`. Its `recoveryArtifact` field distinguishes a verified pinned
page and versioned module (`pinned-pair-verified`) from an omitted pair
(`not-in-artifact`) or an incomplete pair (`not-verified`). This describes
package contents, not the reset flow, database readiness or acceptance.
