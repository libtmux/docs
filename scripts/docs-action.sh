#!/usr/bin/env bash
# The work action.yml does once docs-action.mjs has decided what a run is: `lay` puts the port's docs folder, and what
# the other ports published, where the site reads them, `prepare` records the inputs and runs the port's own export, `build` builds the port's tree from its checkout, `publish` puts that tree in the port's folder, and `cloudflare` gives it to the port's Worker.
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)

# What the builder and its generators read. Each port's checkout is named to them by its own variable.
settings() {
  export "LIBTMUX_DOCS_CHECKOUT_${PORT^^}=$SOURCE" LIBTMUX_DOCS_PORT="$PORT" LIBTMUX_DOCS_SITE="$SITE" \
    LIBTMUX_DOCS_VERSION=latest LIBTMUX_DOCS_VERSION_KIND=trunk LIBTMUX_DOCS_OUT_DIR="$OUT" \
    LIBTMUX_DOCS_SOURCE_REF="$SOURCE_SHA" LIBTMUX_DOCS_SOURCE_SHA="$SOURCE_SHA" LIBTMUX_DOCS_ACTION_SHA="$DOCS_SHA"
  local variable repository sha
  companions=$(node "$scripts/docs-action.mjs" companions)
  while read -r variable repository sha; do
    [[ -z "$variable" ]] || export "$variable=$RUNNER_TEMP/companions/$repository"
  done <<< "$companions"
}

# fetch REPOSITORY SHA DIRECTORY: a public repository at one commit.
fetch() {
  echo "Fetching $1 at $2"
  git init --quiet "$3"
  git -C "$3" remote add origin "https://github.com/$1"
  git -C "$3" fetch --quiet --depth 1 "${GITHUB_SERVER_URL:-https://github.com}/$1" "$2" ||
    { echo "::error::could not read $1 at $2" >&2; return 1; }
  git -C "$3" checkout --quiet --detach "$2"
}

lay() {
  node "$scripts/fetch-published.mjs" "$RUNNER_TEMP/published" --data
  node "$scripts/port-docs.mjs" lay --own "$PORT" "$SOURCE/docs" --bundles "$RUNNER_TEMP/published"
}

prepare() {
  settings
  local repository sha
  rm -rf "$RUNNER_TEMP/companions"
  while read -r _ repository sha; do
    [[ -z "$repository" ]] || fetch "$repository" "$sha" "$RUNNER_TEMP/companions/$repository"
  done <<< "$companions"

  # Before the export, whose files must not look like edits to the source.
  node "$scripts/publication-provenance.mjs" snapshot "$RUNNER_TEMP/build-inputs.json" "$scripts/.."
  [[ -z "$PREPARE" ]] || (cd "$SOURCE" && LIBTMUX_DOCS=$(dirname "$scripts") bash -euo pipefail -c "$PREPARE")
}

build() {
  settings
  export LIBTMUX_DOCS_INPUT_SNAPSHOT="$RUNNER_TEMP/build-inputs.json"

  # The tree this one replaces: a page it has and this one lacks becomes a redirect.
  local previous="$RUNNER_TEMP/previous-provenance.json" status
  status=$(curl -sS --retry 3 --max-time 60 -o "$previous" -w '%{http_code}' "$SITE/$PREFIX/build-provenance.json")
  case "$status" in
    200) export LIBTMUX_DOCS_PREVIOUS_PROVENANCE="$previous" ;;
    403 | 404) echo "Nothing is published at $SITE/$PREFIX/ yet." ;;
    *) echo "::error::reading the published tree's record: HTTP $status" >&2; return 1 ;;
  esac

  # Install commands name the port's newest release, which its package registry knows. A build that is not published
  # must not depend on another service, so it keeps the releases this revision holds.
  if [[ "$PUBLISH" == true ]]; then
    if bash "$scripts/resolve-registry.sh" "$RUNNER_TEMP/published.json" "$RUNNER_TEMP/registry.json" --port "$PORT"; then
      export LIBTMUX_DOCS_REGISTRY="$RUNNER_TEMP/registry.json"
    else
      echo "::warning::Could not read $PORT's package registry; its pages name the releases this revision of libtmux/docs holds"
    fi
  fi

  # Python's reference is rendered by Sphinx from its own checkout; every other port's comes from its API model.
  local references=(--skip-refs)
  [[ "$PORT" != py ]] || references=()
  "$scripts/build-site.sh" --ports "$PORT" --skip-shell "${references[@]}" --skip-pagefind
  node "$scripts/docs-action.mjs" verify "$OUT/$PREFIX"
  echo "tree=$OUT/$PREFIX" >> "$GITHUB_OUTPUT"
}

publish() {
  aws configure set default.s3.preferred_transfer_client crt
  aws configure set default.s3.target_bandwidth 30Gb/s
  aws configure set default.s3.max_concurrent_requests 64
  aws configure set default.s3.multipart_threshold 64MB
  node "$scripts/skip-unchanged.mjs" --dir "$TREE" --bucket "$BUCKET" --prefix "$PREFIX/" --policy-since '2026-10-12'
  CACHE_CONTROL='public, max-age=0, s-maxage=300' bash "$scripts/publish-tree.sh" "$TREE"
  echo "Published <$URL>" >> "$GITHUB_STEP_SUMMARY"
}

cloudflare() {
  local missing="$RUNNER_TEMP/404.html" page=()
  if curl -fsS --retry 3 --max-time 60 -o "$missing" "$SITE/404.html"; then page=(--not-found "$missing")
  else echo "::warning::Could not read $SITE/404.html; an address with no page answers without one"; fi
  node "$scripts/publish-cloudflare.mjs" "$WORKER" "$TREE" --prefix "$PREFIX" "${page[@]}"
}

case "${1:-}" in
  lay | prepare | build | publish | cloudflare) "$1" ;;
  fetch) fetch "${@:2}" ;;
  *) echo 'usage: docs-action.sh lay|prepare|build|publish|cloudflare' >&2; exit 2 ;;
esac
