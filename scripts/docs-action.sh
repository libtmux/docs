#!/usr/bin/env bash
# The work action.yml does once docs-action.mjs has decided what a run is:
#
#   lay         put the port's docs folder, and what the other ports published, where the site reads them
#   prepare     record the inputs and run the port's own export
#   releases    ask the port's package registry what the pages should name
#   build       build the port's tree from its checkout
#   check       follow the tree's links
#   pages       run the checks this repository keeps for one port's pages
#   publish     put the tree in the port's folder
#   cloudflare  give the tree to the port's Worker
#   preview     put a pull request's tree in a folder that S3 empties (preview/action.yml)
set -euo pipefail
scripts=$(cd "$(dirname "$0")" && pwd)

# What the builder and its generators read. Each port's checkout is named to them by its own variable.
settings() {
  export "LIBTMUX_DOCS_CHECKOUT_${PORT^^}=$SOURCE" LIBTMUX_DOCS_PORT="$PORT" LIBTMUX_DOCS_SITE="$SITE" \
    LIBTMUX_DOCS_VERSION="$DOCS_VERSION" LIBTMUX_DOCS_VERSION_KIND="$DOCS_KIND" LIBTMUX_DOCS_OUT_DIR="$OUT" \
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

# Install commands name the port's newest release, which its package registry knows. A build that is not published must
# not depend on another service, so it keeps the releases the port last published. A port that has published nothing has
# none to keep. Prints the file to build with, if there is a new one.
releases() {
  local held=false
  node -e 'process.exit(require(process.argv[1]).ports[process.argv[2]] ? 0 : 1)' \
    "$scripts/../site/src/data/registry.json" "$PORT" 2> /dev/null && held=true
  [[ "$PUBLISH" == true || "$held" == false ]] || return 0
  if bash "$scripts/resolve-registry.sh" "$RUNNER_TEMP/published.json" "$RUNNER_TEMP/registry.json" --port "$PORT" >&2; then
    echo "$RUNNER_TEMP/registry.json"
  elif [[ "$held" == true ]]; then
    echo "::warning::Could not read $PORT's package registry; its pages name the releases it last published" >&2
  else
    echo "::error::could not read $PORT's package registry, and it has published no pages that name a release" >&2
    return 1
  fi
}

build() {
  settings
  export LIBTMUX_DOCS_INPUT_SNAPSHOT="$RUNNER_TEMP/build-inputs.json"

  # The tree this one replaces: a page it has and this one lacks becomes a redirect. A preview replaces nothing.
  if [[ "$DOCS_KIND" != pr ]]; then
    local previous="$RUNNER_TEMP/previous-provenance.json" status
    status=$(curl -sS --retry 3 --max-time 60 -o "$previous" -w '%{http_code}' "$SITE/$PREFIX/build-provenance.json")
    case "$status" in
      200) export LIBTMUX_DOCS_PREVIOUS_PROVENANCE="$previous" ;;
      403 | 404) echo "Nothing is published at $SITE/$PREFIX/ yet." ;;
      *) echo "::error::reading the published tree's record: HTTP $status" >&2; return 1 ;;
    esac
  fi

  local registry
  registry=$(releases)
  [[ -z "$registry" ]] || export LIBTMUX_DOCS_REGISTRY="$registry"

  # Python's reference is rendered by Sphinx from its own checkout; every other port's comes from its API model.
  local references=(--skip-refs)
  [[ "$PORT" != py ]] || references=()
  "$scripts/build-site.sh" --ports "$PORT" --skip-shell "${references[@]}" --skip-pagefind
  node "$scripts/docs-action.mjs" verify "$OUT/$PREFIX"
  echo "tree=$OUT/$PREFIX" >> "$GITHUB_OUTPUT"
}

check() {
  # Sphinx writes Python's reference from its own templates, so a broken link there is reported but is not the port's.
  local sphinx=()
  [[ "$PORT" != py ]] || sphinx=(--vendored "$PREFIX/api")
  node "$scripts/check-links.mjs" "$OUT" --all --within "$PREFIX" "${sphinx[@]}"
  # The rest of the site is what it last published. A link there can break without this port changing.
  local records="$RUNNER_TEMP/records"
  LIBTMUX_DOCS_SITE="$SITE" LIBTMUX_DOCS_ACTION_SHA="$DOCS_SHA" node "$scripts/fetch-published.mjs" "$records" --records
  node "$scripts/check-published-links.mjs" --site "$TREE" --trees "$records" --port "$PORT"
}

# What a port's guides promise a reader who copies them. Lean's and Rust's have a check here.
pages() {
  settings
  local site="$scripts/../site" report="$RUNNER_TEMP/pages.json"
  case "$PORT" in
    lean)
      # Vitest also succeeds when it skips every test, so count them.
      (cd "$site" && LIBTMUX_DOCS_TEST_SITE="$OUT" LIBTMUX_DOCS_TEST_SOURCE_ONLY=0 node node_modules/vitest/vitest.mjs run \
        test/lean-pages.test.ts --reporter=default --reporter=json --outputFile.json="$report")
      node -e 'const { numTotalTests: all, numPassedTests: passed } = require(process.argv[1]); process.exit(all > 0 && passed === all ? 0 : 1)' "$report" ||
        { echo '::error::the checks of the Lean pages did not all run' >&2; return 1; }
      ;;
    rs)
      (cd "$site" && LIBTMUX_DOCS_TEST_SOURCE_ONLY=1 LIBTMUX_DOCS_TEST_RUST_TREE="$TREE" \
        node node_modules/vitest/vitest.mjs run test/rust-port-output.test.ts)
      # Each program on the pages equals its source file, installs from GitHub and prints what its page says.
      node "$scripts/verify-rust-examples.mjs" --source "$SOURCE" --rendered "$TREE" --output-dir "$RUNNER_TEMP/rust-copy-proof"
      ;;
  esac
}

publish() {
  export AWS_CONFIG_FILE="$scripts/aws-config"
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

preview() {
  export AWS_CONFIG_FILE="$scripts/aws-config" CACHE_CONTROL='public, max-age=0, s-maxage=300'
  # The pull request built this tree. A link in it could name a file of this job's.
  [[ -z "$(find "$TREE" -type l -print -quit)" ]] || { echo '::error::a preview may not hold symbolic links' >&2; return 1; }
  # Start empty: S3 counts a file's days from its own upload, so one kept from an earlier preview would go early.
  node "$scripts/site-preview.mjs" empty "$PREFIX"
  # The front page goes first and alone, to learn when S3 will delete it.
  aws s3 cp "$TREE/index.html" "s3://$BUCKET/$PREFIX/index.html" --cache-control "$CACHE_CONTROL" --only-show-errors
  local expiry
  expiry=$(aws s3api head-object --bucket "$BUCKET" --key "$PREFIX/index.html" --query Expiration --output text)
  if [[ ! "$expiry" =~ expiry-date=\"([^\"]+)\" ]]; then
    echo "::error::nothing deletes $PREFIX/ in this bucket, so it is not published" >&2
    node "$scripts/site-preview.mjs" empty "$PREFIX"
    return 1
  fi
  expiry=${BASH_REMATCH[1]}
  bash "$scripts/publish-tree.sh" "$TREE"
  printf 'Preview of pull request %s: <%s>\n\nS3 deletes it after %s.\n' "$PR" "$URL" "$expiry" >> "$GITHUB_STEP_SUMMARY"
}

case "${1:-}" in
  lay | prepare | releases | build | check | pages | publish | cloudflare | preview) "$1" ;;
  fetch) fetch "${@:2}" ;;
  *) echo 'usage: docs-action.sh lay|prepare|releases|build|check|pages|publish|cloudflare|preview' >&2; exit 2 ;;
esac
