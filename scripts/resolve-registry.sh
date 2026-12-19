#!/usr/bin/env bash
# Resolve the package registry state a deploy builds from.
#
# The published https://libtmux.org/registry.json is the last state a shell
# deploy resolved. gen-registry.mjs probes each live registry and falls back,
# entry by entry, to that copy, so an outage keeps what the site already says.
# Without a published copy (first deploy, or the site is unreachable) the
# committed file is the baseline instead.
#
# Usage: resolve-registry.sh <published-out> <resolved-out> [gen-registry args...]
# Env:   LIBTMUX_DOCS_REGISTRY_URL  the published copy (default: libtmux.org)
#        GITHUB_TOKEN               raises the GitHub tag API's rate limit
set -euo pipefail

[[ $# -ge 2 ]] || { echo 'usage: resolve-registry.sh <published-out> <resolved-out> [gen-registry args...]' >&2; exit 2; }
published=$(realpath -m -- "$1")
resolved=$(realpath -m -- "$2")
shift 2
cd "$(dirname "$0")/.."

if ! curl -fsS --retry 3 --max-time 30 \
    "${LIBTMUX_DOCS_REGISTRY_URL:-https://libtmux.org/registry.json}" -o "$published"; then
  echo "::notice::No published registry; falling back to the committed file"
  cp site/src/data/registry.json "$published"
fi
node scripts/gen-registry.mjs --baseline "$published" --out "$resolved" "$@"
