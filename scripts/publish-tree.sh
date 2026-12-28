#!/usr/bin/env bash
# Publish one built tree to its own folder of the bucket.
#
# Usage: publish-tree.sh TREE
# Env:   BUCKET  PREFIX, the folder, without slashes at its ends  CACHE_CONTROL
set -euo pipefail
tree=${1:?usage: publish-tree.sh TREE}
# shellcheck source=scripts/large-json.sh
. "$(dirname "$0")/large-json.sh"
# Retain old hashes for cached HTML, and sync only changed/new assets.
# Every sync remains inside PREFIX.
# A JSON file above CloudFront's compression limit stays out of
# both and goes up gzip-encoded last, under the same cache policy.
while IFS= read -r -d '' assets; do
  large_json_excludes "$assets"
  aws s3 sync "$assets/" "s3://$BUCKET/$PREFIX/${assets#"$tree"/}/" \
    "${large_json_args[@]}" \
    --cache-control "public, max-age=31536000, immutable"
done < <(find "$tree" -type d -name _astro -print0)
large_json_excludes "$tree"
aws s3 sync "$tree/" "s3://$BUCKET/$PREFIX/" \
  --delete --exclude "_astro/*" --exclude "*/_astro/*" --exclude build-provenance.json \
  "${large_json_args[@]}" --cache-control "$CACHE_CONTROL"
large_json_upload "$tree" "s3://$BUCKET/$PREFIX" "$CACHE_CONTROL"
# The shared pages read this tree once its record changes, so the
# record goes up after everything it lists.
if [[ -f "$tree/build-provenance.json" ]]; then
  aws s3 cp "$tree/build-provenance.json" "s3://$BUCKET/$PREFIX/build-provenance.json" --cache-control "$CACHE_CONTROL"
fi
