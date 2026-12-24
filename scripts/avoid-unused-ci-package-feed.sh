#!/usr/bin/env bash
set -euo pipefail
# The Ubuntu runner ships an unrelated Microsoft feed. It is not needed by S-BUILD.
# Restrict this change to GitHub's disposable Linux runner; no signature checks are bypassed.
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_OS:-}" == Linux && -d "${RUNNER_TEMP:-}" ]] || exit 0

for source in /etc/apt/sources.list.d/microsoft-prod.list /etc/apt/sources.list.d/microsoft-prod.sources; do
  [[ -f "$source" ]] || continue
  if grep -Eq '^([[:space:]]*deb |[[:space:]]*URIs: )[[:space:][:print:]]*https://packages[.]microsoft[.]com/ubuntu/24[.]04/prod([ /]|$)' "$source"; then
    # Use an archive instead of deleting the runner's original configuration.
    sudo mv -- "$source" "$RUNNER_TEMP/unused-sbuild-${source##*/}"
  fi
done
