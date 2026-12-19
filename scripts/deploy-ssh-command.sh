#!/usr/bin/env bash
# Forced SSH command for the GitHub Actions deploy key (.github/workflows/release-deploy.yml).
# Install it on the VPS (see docs/Self-Hosting.md, "Automatic deploys"). It accepts exactly
# `deploy <tag>` or `deploy <tag> force` and runs deploy-gridshift for that tag. Anything else is refused.
set -euo pipefail

DEPLOY_BIN="${DEPLOY_BIN:-/usr/local/bin/deploy-gridshift}"
read -r -a words <<< "${SSH_ORIGINAL_COMMAND:-}"

refuse() { echo "refused: $1" >&2; exit 2; }

[ "${#words[@]}" -eq 2 ] || [ "${#words[@]}" -eq 3 ] || refuse 'expected: deploy <tag> [force]'
[ "${words[0]}" = deploy ] || refuse 'expected: deploy <tag> [force]'
tag="${words[1]}"
[[ "$tag" =~ ^v[0-9]+\.[0-9]+(\.[0-9]+)?$ ]] || refuse "bad tag: $tag"

args=(--ref "$tag")
if [ "${#words[@]}" -eq 3 ]; then
  [ "${words[2]}" = force ] || refuse "unknown option: ${words[2]}"
  args+=(--force)
fi

echo "deploy: $DEPLOY_BIN ${args[*]}"
exec "$DEPLOY_BIN" "${args[@]}"
