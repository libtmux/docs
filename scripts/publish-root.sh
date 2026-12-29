#!/usr/bin/env bash
#
# Publish the shared pages, or tmux's versions, to the documentation bucket.
#
# usage: publish-root.sh [root|tmux]
#
# A file rather than a `run:` block in `.github/workflows/deploy-shell.yml`,
# because three readers need this text and only one of them is the deploy:
# `check-publish` exercises it against the artifact without uploading, and
# `site/test/publish-prefixes.test.ts` drives it with a recording `aws`.
#
# It ships inside the publication metadata artifact, so the publishing job
# still runs without a checkout of its own: the script it runs is the one
# carried by the commit that built the tree it is publishing.
#
# Reads BUCKET, and shell-paths.json beside `dist/`.
# Its siblings `large-json.sh` and `expire-assets.sh` ship beside it, in the
# repository and in that artifact.

set -euo pipefail
part=${1:-root}
[[ "$part" == root || "$part" == tmux ]] || { echo "::error::nothing to publish called '$part'" >&2; exit 1; }
# shellcheck source=large-json.sh
. "$(dirname "${BASH_SOURCE[0]}")/large-json.sh"
# shellcheck source=expire-assets.sh
. "$(dirname "${BASH_SOURCE[0]}")/expire-assets.sh"
# Filled by `large_json_excludes` before each copy and sync.
large_json_args=()
# The artifact declares what other builds publish. Missing metadata must never
# turn a port's folder into an unrestricted sync.
if ! jq -e '.schema == 1 and ([.ports, .tmux] | all(type == "array" and length > 0 and all(type == "string" and test("^[a-z0-9_][a-z0-9._-]*$"))))' shell-paths.json > /dev/null; then
  echo '::error::shell-paths.json is missing or does not declare ports and tmux' >&2
  exit 1
fi
mapfile -t ports < <(jq -r '.ports[]' shell-paths.json)
mapfile -t versions < <(jq -r '.tmux[]' shell-paths.json)

shopt -s nullglob dotglob globstar
# Validate the entire artifact before the first AWS operation.
# Following links could publish files outside the validated subtree.
for entry in dist dist/**; do
  if [[ -L "$entry" ]]; then
    echo "::error::symlink in publication artifact: $entry" >&2
    exit 1
  fi
done
for port in "${ports[@]}"; do
  [[ ! -e "dist/$port" ]] || { echo "::error::dist/$port is published by the $port port itself" >&2; exit 1; }
done
dirs=()
if [[ "$part" == tmux ]]; then
  for version in "${versions[@]}"; do
    [[ -d "dist/tmux/$version" ]] || { echo "::error::missing tmux tree: tmux/$version" >&2; exit 1; }
    dirs+=("tmux/$version")
  done
else
  [[ -f dist/index.html ]] || { echo '::error::the artifact has no home page' >&2; exit 1; }
  for version in "${versions[@]}"; do
    [[ ! -e "dist/tmux/$version" ]] || { echo "::error::dist/tmux/$version is published by the tmux build" >&2; exit 1; }
  done
  for entry in dist/*; do
    name=${entry##*/}
    # `dotglob` is on so that nothing hides from these checks. A dot-entry at the
    # root is not something the assembly writes, and adopting one would sync it
    # to a prefix of its own, so it fails the run instead.
    case "$name" in
      .*) echo "::error::$entry is a hidden entry at the artifact root" >&2; exit 1 ;;
      manifest | pr-* | en | ja) echo "::error::$entry is not a folder of the shared pages" >&2; exit 1 ;;
    esac
    [[ -d "$entry" ]] && dirs+=("$name")
  done
fi

# Each deleting sync owns one subtree, never the site or a port.
# A JSON file above CloudFront's compression limit is left out of every copy
# and sync here and published gzip-encoded last (large-json.sh).
# Upload immutable assets before any HTML that refers to them, and keep the
# older ones: expire-assets.sh removes them once no page needs them.
for name in "${dirs[@]}"; do
  [[ "${name##*/}" == _astro ]] || continue
  large_json_excludes "dist/$name"
  aws s3 sync "dist/$name/" "s3://$BUCKET/$name/" \
    "${large_json_args[@]}" --cache-control "public, max-age=31536000, immutable"
done
for name in "${dirs[@]}"; do
  [[ "${name##*/}" == _astro ]] && continue
  large_json_excludes "dist/$name"
  # The record says what the shared pages may read from a version, so it goes up after all of it.
  [[ "$part" == tmux ]] && large_json_args+=(--exclude build-provenance.json)
  # tmux's guides are shared pages; its versions, beside them, are not, and this sync deletes what it does not hold.
  # A run of an older commit does not know a newer version, so every folder that starts with a digit is left alone.
  kept=()
  [[ "$name" != tmux ]] || kept=(--exclude '_astro/*' --exclude 'latest/*' --exclude '[0-9]*')
  aws s3 sync "dist/$name/" "s3://$BUCKET/$name/" \
    --delete "${kept[@]}" "${large_json_args[@]}" --cache-control "public, max-age=0, s-maxage=300"
done
if [[ "$part" == tmux ]]; then
  for name in "${dirs[@]}"; do large_json_upload "dist/$name" "s3://$BUCKET/$name" "public, max-age=0, s-maxage=300"; done
  [[ ! -d dist/tmux/_astro ]] || expire_assets dist/tmux/_astro tmux/_astro
  for name in "${dirs[@]}"; do
    [[ "${name##*/}" == _astro ]] && continue
    aws s3 cp "dist/$name/build-provenance.json" "s3://$BUCKET/$name/build-provenance.json" \
      --cache-control "public, max-age=0, s-maxage=300"
  done
  exit 0
fi
for file in dist/*; do
  [[ -f "$file" && "$file" != dist/trees.json ]] || continue
  large_json_is_large "$file" && continue
  aws s3 cp "$file" "s3://$BUCKET/${file##*/}" \
    --cache-control "public, max-age=0, s-maxage=300"
done
# Every key is its path under dist/, whichever loop above covers its parent.
large_json_upload dist "s3://$BUCKET" "public, max-age=0, s-maxage=300"
[[ ! -d dist/_astro ]] || expire_assets dist/_astro _astro
# trees.json tells the hourly run which builds the site already shows, so it goes up once the site does.
if [[ -f dist/trees.json ]]; then
  aws s3 cp dist/trees.json "s3://$BUCKET/trees.json" --cache-control "public, max-age=0, s-maxage=300"
fi
