#!/usr/bin/env bash
#
# Merge every port's published manifest into each named locale's live
# `versions.json`, for a scheduled deploy that rebuilt nothing. A port publish
# writes only `manifest/<port>.json`, so without this a tree it publishes after
# the last shell build stays out of every version switcher until the next one.
#
# Usage: refresh-versions.sh LOCALE... (BUCKET in the environment). It applies
# publish-root's merge to the live file, so each port's entries become those
# of its newest manifest, as a full build would make them. A locale is
# uploaded only when the merge changed it, with publish-root's cache header.
#
# A file rather than a `run:` block so `site/test/refresh-versions.test.ts`
# drives the text the deploy runs.

set -euo pipefail
: "${BUCKET:?BUCKET names the site bucket}"
(( $# > 0 )) || { echo "usage: refresh-versions.sh LOCALE..." >&2; exit 2; }

merge_script="$(dirname "${BASH_SOURCE[0]}")/merge-version-manifests.mjs"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

mkdir "$work/manifests"
aws s3 sync "s3://$BUCKET/manifest/" "$work/manifests/" \
  --exclude '*' --include '*.json' --only-show-errors

summary=${GITHUB_STEP_SUMMARY:-/dev/null}
manifests=$(find "$work/manifests" -name '*.json' -printf '%f\n' | sed 's/\.json$//' | sort | paste -sd ' ')
printf '### Port manifests merged into versions.json\n\nManifests: %s\n\n' "${manifests:-none}" >> "$summary"
for locale in "$@"; do
  key="s3://$BUCKET/$locale/versions.json"
  echo "Merging the port manifests into $locale/versions.json"
  aws s3 cp "$key" "$work/$locale.live.json" --only-show-errors
  node "$merge_script" --base "$work/$locale.live.json" \
    --fragments "$work/manifests" --out "$work/$locale.merged.json"
  if cmp -s "$work/$locale.live.json" "$work/$locale.merged.json"; then
    echo "$locale/versions.json already lists every published version"
    printf -- '- %s: unchanged\n' "$locale" >> "$summary"
    continue
  fi
  aws s3 cp "$work/$locale.merged.json" "$key" \
    --content-type application/json \
    --cache-control 'public, max-age=0, s-maxage=300' --only-show-errors
  echo "$locale/versions.json now lists every published version"
  printf -- '- %s: updated\n' "$locale" >> "$summary"
done
