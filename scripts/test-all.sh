#!/usr/bin/env bash
# Publication audit: source checks, complete assembly, output and browser audits.
# This has no development-loop time budget; use pnpm test for fresh sampled rendering.
#
# Usage: scripts/test-all.sh [--skip-build | --preview pr-N | --output-only pr-N]
set -euo pipefail

cd "$(dirname "$0")/.."
out="$(node --input-type=module -e 'import { resolve } from "node:path"; console.log(resolve(process.env.LIBTMUX_DOCS_OUT_DIR || "_site"))')"
export LIBTMUX_DOCS_OUT_DIR="$out"
export LIBTMUX_DOCS_TEST_SITE="$out"
SERVE_URL="${LIBTMUX_DOCS_SERVE:-http://localhost:8080}"
# The served site, one locale segment below the origin. serve.sh serves the
# bucket root, so a page URL carries the prefix the assembly built under.
preview=""
skip_build=false
output_only=false
case "${1:-}" in
  '') ;;
  --skip-build) skip_build=true ;;
  --preview|--output-only)
    [[ "${2:-}" =~ ^pr-[1-9][0-9]*$ && $# == 2 ]] || { echo 'expected one preview prefix: pr-N' >&2; exit 1; }
    preview="/$2"
    [[ "$1" == --output-only ]] && output_only=true
    ;;
  *) echo "unknown publication audit option: $1" >&2; exit 1 ;;
esac
export LIBTMUX_DOCS_TEST_PREFIX="$preview"
SERVE_SITE="$SERVE_URL$preview/${LIBTMUX_DOCS_LOCALE:-en}"
if [[ -n "$preview" ]]; then
  export LIBTMUX_DOCS_TEST_PRODUCTION_SITE="${out}.production"
fi

# shellcheck source=scripts/skip-summary.sh
. "$(dirname "$0")/skip-summary.sh"
skipped=""
skip_reason=""
note_skip() { skipped="${skipped:+$skipped, }$1"; }

step() { printf '\n\033[1m== %s\033[0m\n' "$1"; }

if [[ "$output_only" == true ]]; then note_skip 'source checks and build (explicit --output-only)'; fi

if [[ "$output_only" == false ]]; then
step 'cached inventories'
# The inventories are committed, so this only reports their absence — but a
# build without them silently produces fewer links rather than failing, which
# is exactly the kind of quiet degradation worth a line of output.
node scripts/fetch-inventories.mjs --check
node scripts/build-inventories.mjs --check

# `publish-root.sh` is the one script here that can delete objects from a
# bucket, so it is worth a linter that reads shell. `-x` follows the sourced
# bookkeeping instead of reporting a caller's variables as unassigned, and the
# probe is `--version` rather than `command -v` because a version manager's
# shim resolves and then fails.
step 'shell scripts'
if shellcheck --version > /dev/null 2>&1; then
  shellcheck -x -S warning scripts/*.sh
else
  note_skip 'shellcheck (not installed)'
  echo 'shellcheck not installed; skipped'
fi

# Source-level, so it needs no assembly and runs in a quarter second. It
# shares `decideMention` with the linker, so it cannot disagree with the build
# about what should have been a link.
step 'api links in prose'
node scripts/check-api-links.mjs

step 'mention index'
node scripts/gen-mentions.mjs --check

# The commands, options and keys that workspace prose links to, read from the
# CLI manual and Configuration pages. The negative case is a unit test.
step 'workspace entity index'
node scripts/gen-workspace-entities.mjs --check

# The curated reference sidebar, against the model it curates: a symbol no
# bucket claims, a bucket no port fills, a symbol two buckets claim, and an
# exemption that has started matching again.
step 'reference sidebar curation'
node scripts/check-nav.mjs

# And the proof that each of those checks can fail. Five checks in this repository could
# not, so a check now ships with the input that breaks it.
step 'reference sidebar curation (negative)'
node scripts/check-nav.negative.mjs

# The palette is gp-sphinx's and lives in tokens. A hard-coded grey is two
# greys that have to be kept in step by hand, and they were not.
step 'palette'
node scripts/check-palette.mjs

step 'palette (negative)'
node scripts/check-palette.negative.mjs

step 'source links (negative)'
node scripts/check-source-links.negative.mjs

# The run summary has to say what it did not run. Four checks skip whenever
# nothing is serving, which is always in CI.
step 'run summary (negative)'
./scripts/check-summary.negative.sh

# A version slug names a source. This script only ever renders HEAD, so a slug
# naming anything else would publish today's tree as though it were a release.
step 'version slugs (negative)'
./scripts/check-versions.negative.sh

# The one class of link nothing else covers: `check-links.mjs` follows
# internal links, and a source link is a GitHub blob URL. Skips per port when
# the sibling checkout is absent rather than failing a fresh clone.
# The extracted models are committed so CI can build with no sibling
# checkouts. Committed generated data rots silently unless something compares
# it against its source, and nothing did.
step 'api model freshness'
# The site CI job stages Ruby/Lua guides from raw model-pinned sources. It
# deliberately does not build their native exporter artifacts: that remains a
# port-owned docs-site gate. Keep the omission explicit instead of treating a
# guide checkout as an exporter checkout.
native_model_skip_ports="${LIBTMUX_DOCS_SKIP_NATIVE_MODEL_PORTS:-}"
if [ -n "$native_model_skip_ports" ]; then
  node scripts/gen-api-model.mjs --check --skip-native-model-ports "$native_model_skip_ports"
else
  node scripts/gen-api-model.mjs --check
fi

# site/public/_shell/shell.js is injected into rustdoc, Dokka, DocC and Sphinx
# output, so it has no bundler and cannot import ports.ts. Its copy of the port
# table is generated and compared here for the same reason the API models are:
# a hand-kept copy rots silently, and this one already had — its comment named
# a `referenceMode` field ports.ts no longer has.
# Prose inlines the code each port actually tests, read from that port's
# checkout. CI has none, so the resolved sources are committed and compared
# here — the same contract as the API models above. Without it the cache rots
# into showing code no port runs any more, which is worse than no example.
step 'example sources'
node scripts/gen-example-sources.mjs --check

step 'example sources (negative)'
node scripts/gen-example-sources.negative.mjs

# Behaviour facts are sentences of each declaration's doc comment, kept with their line at the model's revision.
# CI has no checkout, so the committed facts are held to the evidence lines they recorded.
step 'behaviour facts'
node scripts/gen-api-behavior.mjs --check

step 'behaviour facts (negative)'
node scripts/gen-api-behavior.negative.mjs

# Source pages and the source pane show pinned copies of the files each API model cites; the cache is committed
# with a digest per file, and the check compares it against the models' revisions.
step 'api sources'
node scripts/gen-api-sources.mjs --check

step 'api sources (negative)'
node scripts/gen-api-sources.negative.mjs

# The workspace showcase quotes configurations a port's own tests load, read
# at the revision its API model records. Without the checkouts this verifies
# the committed bytes against their digests and the sources they describe.
step 'workspace showcase'
node scripts/gen-workspace-showcase.mjs --check

step 'workspace showcase (negative)'
node scripts/gen-workspace-showcase.negative.mjs

# The product pages' introductions name each port's verbs, formats and MCP SDK.
# Each claim is read from the port's own files at the pinned revision.
step 'product copy'
node scripts/gen-product-copy.mjs --check

step 'product copy (negative)'
node scripts/gen-product-copy.negative.mjs

# The tmux catalog is extracted from the C tables at the pinned tags and
# committed. Without a tmux checkout this verifies its digests and shape; set
# LIBTMUX_TMUX_SOURCE to a clone to regenerate and compare as well.
step 'tmux catalog'
if [ -n "${LIBTMUX_TMUX_SOURCE:-}" ]; then
  node scripts/gen-tmux-catalog.mjs --check --source "$LIBTMUX_TMUX_SOURCE"
else
  node scripts/gen-tmux-catalog.mjs --check
fi

step 'tmux catalog (negative)'
node scripts/gen-tmux-catalog.negative.mjs

# Which library symbols send which tmux command is read from each port's
# source at the revision its API model was extracted from. Without the port
# checkouts this verifies shape and revisions; with them it regenerates too.
step 'tmux library usage'
node scripts/gen-tmux-usage.mjs --check --source

step 'tmux library usage (negative)'
node scripts/gen-tmux-usage.negative.mjs

# The tmux releases each port's optional features need are read from the
# `capabilities.json` each port publishes, at the revision its API model is
# pinned to. Without the port checkouts this validates every committed entry
# and resolves its names against the committed models; set LIBTMUX_TMUX_SOURCE
# to a tmux clone to compare the release columns with tmux's refs as well.
step 'tmux capabilities'
node scripts/gen-tmux-capabilities.mjs --check

step 'shell port table'
node scripts/gen-shell-ports.mjs --check

step 'shell port table (negative)'
node scripts/gen-shell-ports.negative.mjs

# /mcp/ and /mcp/tools/ count and compare the tools each port registers, read
# from that port's own registration site. Absent from this gate, the matrix
# went stale unnoticed: libtmux-java replaced ToolSpec.of with a capability
# registry and its 45 tools extracted as none. Skips when the sibling
# checkouts are absent, as the API models above do.
step 'mcp tool matrix'
node scripts/gen-mcp-tools.mjs --check

# A tool page links the file and line where its tool is registered, at the
# revision of the port's API model. The matrix can run ahead of that model, and
# a tool the model's revision lacks then links a file that is not there. This
# reads each registration at the revision it cites. A port with no checkout, or
# without that revision, fails unless it is named in `--allow-missing`: a check
# that read nothing is not a pass. The publication workflow checks out only
# Ruby among the ports with MCP servers, so the others are named here and are
# still read wherever their checkout exists. A port added to the matrix is not
# named, so it fails until its checkout is provided or it is named on purpose.
mcp_unchecked_in_ci='csharp,cxx,go,java,julia,py,rs,swift,ts'
step 'mcp source links'
node scripts/check-mcp-source-links.mjs --allow-missing "$mcp_unchecked_in_ci"

# The Wraps row on a tool page names a library call and the line of the
# server's source that makes it. This reads each cited line at the revision
# the entry names, under the same rule as the step above, and prints the ports
# whose lines it read and the calls it did not.
step 'mcp wraps'
node scripts/check-mcp-wraps.mjs --allow-missing "$mcp_unchecked_in_ci"

# Each port's own MCP server, built and run to compare its live tool,
# resource and prompt schemas against the committed snapshot in
# site/src/data/mcp-protocol/. Skips when the sibling checkouts are absent,
# as the tool matrix above does — this machine builds them, a fresh clone
# does not.
step 'mcp protocol snapshots'
node scripts/gen-mcp-protocol.mjs --check

# Every page and agent prompt that shows an install command composes it from
# this file, so it must name every port and be exactly what the generator
# writes. Offline: a port publishing somewhere else is not a defect in the
# commit under test, and checking the live registries here failed every
# commit until someone refreshed the file.
step 'package registry state'
node scripts/gen-registry.mjs --check --offline

step 'package registry state (negative)'
node scripts/gen-registry.negative.mjs

# The inventory's packages and their versions are read from the pinned
# manifests. Every port whose checkouts are present is compared and the rest
# are named as not checked, so a missing checkout narrows the check without
# silencing it; Python is left out whole if either companion is absent.
step 'manifest packages'
node scripts/gen-manifest-packages.mjs --check

step 'manifest packages (negative)'
node scripts/gen-manifest-packages.negative.mjs

# The header links to these package, API and source pages. The evidence is
# requested by hand (node scripts/verify-destinations.mjs) and re-verified
# weekly by .github/workflows/verify-destinations.yml; this compares it
# with the inventory and the manifests offline, and fails when a port in
# ports.ts has no inventory entry. The negative case proves the comparison,
# that rule and the identity rules fail on a wrong package, a 404 and a
# changed manifest. Old evidence is a printed warning here, not a failure: the
# live run and the weekly job's --check --fresh are where age is enforced.
# Neither this step nor the manifest steps above reaches a host: they read
# local files and, in the negative cases, a loopback server.
step 'destination evidence'
node scripts/verify-destinations.mjs --check

step 'destination verification (negative)'
node scripts/verify-destinations.negative.mjs

# A Perl reference page links a declaration to its section of the POD on
# MetaCPAN only where the latest CPAN release has that fragment. The record of
# each release's documents, file digests and fragments is read from MetaCPAN's
# API (node scripts/gen-perl-pod.mjs, re-checked weekly by the same workflow as
# the destinations). This reads the committed file and requests nothing: a
# distribution dropped, a digest that is not one, a package naming a missing
# document and a repeated fragment all fail.
step 'perl pod record'
node scripts/gen-perl-pod.mjs --check --offline

step 'perl pod record (negative)'
node scripts/gen-perl-pod.negative.mjs

# The standard-library and SDK links the reference pages, guides and glossary
# make. Each lands on the page, fragment and symbol it names, as the host's own
# page shows (node scripts/verify-api-destinations.mjs, re-run weekly by the
# same workflow). This reads the destinations from the source and the evidence
# from the repository and requests nothing: a link with no passing record, a
# record for a link nothing makes, and a name never checked against its page
# all fail. A host that could not be read is printed as unresolved.
step 'api destination evidence'
node scripts/verify-api-destinations.mjs --check

step 'api destination verification (negative)'
node scripts/verify-api-destinations.negative.mjs

step 'source links'
node scripts/check-source-links.mjs

step 'example indentation'
node scripts/check-example-indentation.mjs

step 'example indentation (negative)'
node scripts/check-example-indentation.negative.mjs

step 'example blocks'
node scripts/check-example-blocks.mjs

# Also proves the mode that resolves a page's file= fences at a port's own
# revision. The cache above is bound to the revision in the port's model, which
# is not the trunk the port's docs build reads.
step 'example blocks (negative)'
node scripts/check-example-blocks.negative.mjs

step 'unit tests'
LIBTMUX_DOCS_TEST_SOURCE_ONLY=1 pnpm run --recursive --if-present test

step 'lint'
pnpm run lint

step 'type-check'
pnpm run type-check

if [[ "${LIBTMUX_DOCS_SKIP_BROWSER_MATRIX:-}" == "1" ]]; then
  note_skip 'fresh browser matrix (delegated to parallel browser-matrix job)'
else
  step 'fresh browser matrix'
  node site/scripts/check-dev.mjs
fi

if [[ "$skip_build" == true ]]; then
  printf '\nskipped the build; link and reference checks did not run\n'
  exit 0
fi

# The assembly, not one shell build.
#
# This used to run a single `astro build` into a scratch directory, which
# produces the root site and nothing else. Eleven of the output suites assert
# on what the *assembly* produces — `sitemap-index.xml`, each port's shell,
# every version the manifest advertises — so they failed, reporting a scratch
# directory's absences as defects. A command whose failures are its own
# artifacts is worse than no command: it trains you to read red as noise.
#
# The script already knew this and said so twelve lines down, where the style
# parity step notes it needs "a full assembly" and quietly reads a tree
# something else had built. Now one thing builds it.
#
# `build-site.sh` is content-addressed, so an unchanged tree reassembles in
# seconds and a changed one rebuilds only what moved. It writes `_site`, which
# is what `scripts/serve.sh` publishes — so what is checked here is the tree a
# reader gets, not a near-copy of it.
step 'build'
if [[ -n "$preview" ]]; then
  LIBTMUX_DOCS_LOCALES_ROOT="$preview" LIBTMUX_DOCS_VERSION="${preview#/}" \
    LIBTMUX_DOCS_VERSION_KIND=pr LIBTMUX_DOCS_IS_DEFAULT=false \
    ./scripts/build-site.sh --versions latest

  # Production robots, sitemaps and indexing must still render on a PR.
  # Two root locale renders cover those contracts without rebuilding ports.
  step 'production root renders'
  (
    flock -x 9
    defaults="$(node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync(process.argv[1])).defaultVersion))' "$out$preview/en/versions.json")"
    locales="$(node --input-type=module -e 'import { LOCALES } from "./site/src/i18n/locales.ts"; console.log(LOCALES.join(" "))')"
    for locale in $locales; do
      (cd site && LIBTMUX_DOCS_LOCALES_ROOT='' LIBTMUX_DOCS_PORT='' \
        LIBTMUX_DOCS_BASE="/$locale/" LIBTMUX_DOCS_ROOT="/$locale/" \
        LIBTMUX_DOCS_PORT_ROOT=/en LIBTMUX_DOCS_LOCALE="$locale" \
        LIBTMUX_DOCS_PORT_DEFAULTS="$defaults" LIBTMUX_DOCS_VERSION=latest \
        LIBTMUX_DOCS_VERSION_KIND=trunk LIBTMUX_DOCS_IS_DEFAULT=true \
        LIBTMUX_DOCS_SKIP_PAGEFIND=true pnpm exec astro build \
        --outDir "$LIBTMUX_DOCS_TEST_PRODUCTION_SITE/$locale")
    done
    cp "$LIBTMUX_DOCS_TEST_PRODUCTION_SITE/en/robots.txt" "$LIBTMUX_DOCS_TEST_PRODUCTION_SITE/robots.txt"
  ) 9>.build.lock
else
  ./scripts/build-site.sh
fi
fi

[[ -f "$out$preview/en/index.html" ]] || { echo "missing audited assembly: $out$preview/en" >&2; exit 1; }
step 'Sphinx inventories and rendered destinations'
uv run --locked python scripts/check-inventories.py "$out$preview/en" "$preview/en/"
if [[ -n "$preview" ]]; then
  [[ -f "$LIBTMUX_DOCS_TEST_PRODUCTION_SITE/en/sitemap-index.xml" ]] || { echo 'missing production root render' >&2; exit 1; }
  step 'preview isolation'
  bash scripts/check-preview.sh "$out" "${preview#/}"
fi

# Named explicitly rather than left to the default. It is the same directory,
# and saying so is what stops the next person reintroducing a scratch build
# without noticing which suites depend on the assembly.
# Named, not just counted.
#
# A skipped `describe` reports as a pass, so "134 passed" and "109 passed, 25
# skipped" both read as green in a summary. The suites here skip on purpose
# when their inputs are absent — a fresh clone has no sibling checkouts — so
# skipping is not a failure, but it is a check that did not run and the reader
# should be told which.
step 'output tests'
output_log="$(mktemp "${TMPDIR:-/tmp}/libtmux-output-tests.XXXXXX")"
trap 'rm -f "$output_log"' EXIT
mapfile -t output_test_files < <(grep -rlE "from ['\"]\./site-root(\.ts)?['\"]" site/test --include='*.test.ts' | sed 's|^site/||' | sort)
if (( ${#output_test_files[@]} == 0 )); then
  echo 'no output test files found importing ./site-root' >&2
  exit 1
fi
set +e
LIBTMUX_DOCS_TEST_SOURCE_ONLY=0 pnpm --filter @libtmux/site exec vitest run --reporter=verbose "${output_test_files[@]}" 2>&1 \
  | tee "$output_log" \
  | rg -v '^\s+[✓·]'
output_codes=("${PIPESTATUS[@]}")
set -e
if (( output_codes[0] != 0 )); then exit "${output_codes[0]}"; fi
if (( output_codes[1] != 0 )); then exit "${output_codes[1]}"; fi
if (( output_codes[2] > 1 )); then exit "${output_codes[2]}"; fi
if rg -q '[0-9]+ skipped' "$output_log"; then
  printf '\nskipped suites (a skip is a check that did not run):\n'
  rg -m 20 '^\s*[↓-]|skipped' "$output_log"
fi

# No link step here. `build-site.sh` above already ran the authoritative one —
# `check-links.mjs "$out" --all` plus a `--vendored` exclusion per port and
# version — and fails the build when a link this repo generates is broken, so
# `set -e` carries it. Running the bare command again checked only
# `class="api-mention"` links: 4,060 against the assembly's 374,478, printed
# immediately below a line reporting the larger number. A weaker check that
# looks like the strong one is worse than no second check.
# What a port's sidebar offers is not a link-checking question: every link
# here resolved before this check existed, because the missing ones were
# simply never emitted.
# The checks below read the site; `$out` is the bucket root, which also holds
# robots.txt above every locale. The site itself is one segment in.
site_out="$out$preview/${LIBTMUX_DOCS_LOCALE:-en}"

step 'sidebar references'
LIBTMUX_DOCS_LOCALES_ROOT="$preview" node scripts/check-sidebar-refs.mjs "$site_out"

# A cross-reference that stops resolving still renders, as plain code, so no
# link breaks and nothing else fails. Only a floor catches it.
step 'sidebar references (negative)'
LIBTMUX_DOCS_LOCALES_ROOT="$preview" ./scripts/check-sidebar-refs.negative.sh "$site_out"

step 'cross-reference resolution'
node scripts/check-xrefs.mjs "$site_out"

step 'cross-reference resolution (negative)'
node scripts/check-xrefs.negative.mjs

# A type name that resolves to nothing still renders, as plain text. Swift's
# conformances rendered mangled symbol ids that way through a green suite.
step 'type name resolution'
node scripts/check-type-links.mjs "$site_out"

step 'type name resolution (negative)'
node scripts/check-type-links.negative.mjs

# The edge function decides file-versus-page from an extension allowlist. A
# generator adding a file type breaks that URL class at the CDN, where no link
# check here can see it — every link in the tree still resolves.
# The reference tree carries no version and no locale, so a page there has no
# other page to point at. Nothing else asserts a canonical anywhere.
step 'reference canonicals'
LIBTMUX_DOCS_LOCALES_ROOT="$preview" node scripts/check-canonicals.mjs "$site_out"

step 'reference canonicals (negative)'
node scripts/check-canonicals.negative.mjs

# The function CloudFront actually runs is the copy in the infrastructure
# repository, because Terraform cannot read across repositories. The edit that
# would go unnoticed is exactly the one the check above guards — an extension
# allowlist changed here, correct here, and not deployed.
step 'edge function copy'
node scripts/check-edge-function-copy.mjs

step 'edge function copy (negative)'
node scripts/check-edge-function-copy.negative.mjs

step 'edge extensions'
node scripts/check-edge-extensions.mjs "$out"

step 'edge extensions (negative)'
node scripts/check-edge-extensions.negative.mjs

step 'api fidelity'
node scripts/check-api-fidelity.mjs "$site_out"

# The visual checks need the pages served, and style parity needs the gp-sphinx
# twin as well — which only a full assembly produces. Both run against a
# running server; `pnpm test:publication` reports that they were not run rather than
# implying they passed.
if curl --connect-timeout 1 --max-time 3 -sf -o /dev/null "$SERVE_SITE/py/latest/reference/libtmux-server/"; then
  # Type is checked here rather than with the static suites because half of
  # it is a rendering question: which faces a page opens with is answered by
  # laying the page out, not by reading its HTML.
  step 'fonts'
  (cd site && node scripts/check-fonts.mjs --site "$out$preview" --url "$SERVE_SITE")

  # The mobile shell is behaviour, not pixels: which drawer is open, what has
  # focus, whether the toolbar is there at all at a given width. None of it
  # shows up in a screenshot of one viewport.
  step 'mobile navigation'
  (cd site && node scripts/check-mobile-nav.mjs "$SERVE_SITE")

  step 'clipboard widgets'
  (cd site && node scripts/check-clipboard.mjs "$SERVE_SITE")

  step 'table layout'
  (cd site && node scripts/check-tables.mjs "$SERVE_SITE")

  step 'visual regression'
  (cd site && node scripts/check-visual.mjs "$SERVE_SITE")

  step 'Ruby and Lua browser coverage'
  (cd site && node scripts/check-ruby-lua.mjs "$SERVE_SITE")

  if curl --connect-timeout 1 --max-time 3 -sf -o /dev/null "$SERVE_SITE/py/latest/api/api/libtmux.server/"; then
    step 'native page navigation'
    (cd site && node scripts/check-native-shell.mjs "$SERVE_SITE")
    (cd site && node scripts/check-native-navigation.mjs "$SERVE_SITE")

    step 'style parity with gp-sphinx'
    (cd site && node scripts/check-style-parity.mjs "$SERVE_SITE")
  else
    printf '\nstyle parity skipped: no gp-sphinx page at %s — run scripts/build-site.sh\n' "$SERVE_URL"
    note_skip 'style parity'
    note_skip 'native page navigation'
    skip_reason="no gp-sphinx page at $SERVE_URL — run scripts/build-site.sh"
  fi
else
  printf '\nvisual checks skipped: nothing serving at %s\n' "$SERVE_URL"
  note_skip 'fonts'
  note_skip 'mobile navigation'
  note_skip 'clipboard widgets'
  note_skip 'table layout'
  note_skip 'visual regression'
  note_skip 'style parity'
  note_skip 'native page navigation'
  skip_reason="nothing serving at $SERVE_URL — run scripts/serve.sh"
fi

summarise_run "$skipped" "$skip_reason"
