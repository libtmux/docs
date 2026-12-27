#!/usr/bin/env bash
# Resolve the package registry state a deploy builds from.
#
# The site's registry.json is the last state the shell deploy resolved.
# gen-registry.mjs keeps its entry for every probe that fails, so an outage
# leaves what the site already says. When that copy cannot be fetched or read,
# the committed file takes its place.
#
# Usage: resolve-registry.sh <published-out> <resolved-out> [gen-registry args...]
# Env:   GITHUB_TOKEN  raises the GitHub tag API's rate limit
set -euo pipefail

[[ $# -ge 2 ]] || { echo 'usage: resolve-registry.sh <published-out> <resolved-out> [gen-registry args...]' >&2; exit 2; }
published=$1
resolved=$2
shift 2
scripts=$(dirname "$0")

readable() {
  node -e 'if (!JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"))?.ports) process.exit(1)' \
    "$published" 2> /dev/null
}

if ! curl -fsS --retry 3 --max-time 30 \
    "${LIBTMUX_DOCS_SITE:-https://libtmux.org}/registry.json" -o "$published" || ! readable; then
  echo "::notice::No readable published registry; falling back to the committed file"
  cp "$scripts/../site/src/data/registry.json" "$published"
fi
node "$scripts/gen-registry.mjs" --baseline "$published" --out "$resolved" "$@"
