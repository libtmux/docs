#!/usr/bin/env bash
#
# Assemble the complete local libtmux.org site into _site/: the Astro
# shell (once for shared prose, once per self-hosted port x version), each
# self-hosted port's reference where its toolchain is present, and one
# Pagefind index over the whole tree.
#
# Integrated builds use committed MCP catalogs. A selected-source build
# requires its MCP toolchain and captures that source's runtime contracts.
# Optional native reference generators report missing toolchains as skips.
#
# See scripts/README.md for usage.
set -euo pipefail

usage() {
  cat <<'USAGE'
Usage: scripts/build-site.sh [options]

  --versions v1,v2,...  Version slugs to build per self-hosted port
                         (default: latest)
  --ports p1,p2,...     Limit to these port slugs (default: all self-hosted
                         ports from site/src/lib/ports.ts)
  --locales l1,l2,...   Limit root shell builds to these locale codes
  --skip-refs           Skip native reference renderers (selected-source MCP is required)
  --skip-shell          Skip building the root locale shells (requires --ports)
  --no-cache            Rebuild every shell even if its inputs are unchanged
  --skip-pagefind       Skip the final Pagefind indexing pass
  -h, --help            Show this message
USAGE
}

versions_arg="latest"
versions_explicit=0
ports_filter=""
locales_filter=""
skip_refs=0
skip_shell=0
skip_pagefind=0

while [ $# -gt 0 ]; do
  case "$1" in
    --versions)
      versions_arg="$2"
      versions_explicit=1
      shift 2
      ;;
    --ports)
      ports_filter="$2"
      shift 2
      ;;
    --locales)
      locales_filter="$2"
      shift 2
      ;;
    --skip-refs)
      skip_refs=1
      shift
      ;;
    --skip-shell)
      skip_shell=1
      shift
      ;;
    --skip-pagefind)
      skip_pagefind=1
      shift
      ;;
    --no-cache)
      no_cache=1
      shift
      ;;
    -h | --help)
      usage
      exit 0
      ;;
    *)
      echo "build-site.sh: unrecognised argument: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if [ "$versions_explicit" -eq 0 ] && [ -n "${LIBTMUX_DOCS_VERSION:-}" ]; then
  versions_arg="$LIBTMUX_DOCS_VERSION"
fi
if [ "$skip_shell" -eq 1 ] && [ -z "$ports_filter" ]; then
  printf 'build-site: --skip-shell requires --ports\n' >&2
  exit 1
fi

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd "$script_dir/.." && pwd)"
site_dir="$repo_root/site"
# Overridable so a test can drive a real build without overwriting the tree the
# rest of the suite is checking. `check-versions.negative.sh` needs to run this
# script for its controls, and pointing it at _site left later checks reading a
# half-built site.
out_dir="${LIBTMUX_DOCS_OUT_DIR:-$repo_root/_site}"
site_origin="${LIBTMUX_DOCS_SITE:-https://libtmux.org}"

# Keep the bucket root for absolute-link checks; previews mount below it.
LIBTMUX_DOCS_LOCALES_ROOT="${LIBTMUX_DOCS_LOCALES_ROOT:-}"
LIBTMUX_DOCS_LOCALES_ROOT="${LIBTMUX_DOCS_LOCALES_ROOT%/}"
export LIBTMUX_DOCS_LOCALES_ROOT
assembly_out="$out_dir$LIBTMUX_DOCS_LOCALES_ROOT"
locale="${LIBTMUX_DOCS_LOCALE:-en}"
site_out="$assembly_out/$locale"
preview_build=0
root_version=latest
if [ "${LIBTMUX_DOCS_VERSION_KIND:-}" = pr ]; then
  preview_build=1
  root_version="${LIBTMUX_DOCS_VERSION:-latest}"
fi

# Every locale the shell is published in, from the module that owns them.
list_locales() {
  node --input-type=module -e '
    const { LOCALES } = await import(`file://'"$site_dir"'/src/i18n/locales.ts`)
    process.stdout.write(LOCALES.join(" "))
  '
}
LIBTMUX_DOCS_ROOT="${LIBTMUX_DOCS_LOCALES_ROOT:-}/$locale/"
export LIBTMUX_DOCS_ROOT

# Only one Astro build may run in this working tree at a time.
#
# Two concurrent assemblies interleave into `_site` and produce a tree whose
# pages and bundled `/_astro/*.js` come from different builds. Nothing reports
# it; it surfaces later as a component that "doesn't work" on a page whose
# script never rendered it, which has cost us hours twice.
#
# The guard used to be `pgrep -f build-site.sh`, which is unreliable in both
# directions: it matches the shell wrapper whose command line contains the
# pattern, and it matches a watcher waiting on the very thing it is testing
# for. It has reported a build running when none was, and none running while
# one was, on the same machine within an hour.
#
# flock answers the question the kernel already knows.
#
# The lock covers the whole working tree, not just `_site`. A build with its
# own `--outDir` looks parallel-safe and is not: every Astro build in this tree
# shares `site/.astro/`, so two of them race on the prerender chunks whatever
# their output directory. That has already produced an ERR_MODULE_NOT_FOUND on
# a chunk one build deleted while another was reading it. Scope the lock to the
# shared state, which is the tree.
lock_file="$repo_root/.build.lock"
mkdir -p "$(dirname "$lock_file")"
exec 9>"$lock_file"
if ! flock --nonblock 9; then
  holder="$(cat "$lock_file" 2>/dev/null || true)"
  printf 'build-site: another assembly is writing %s%s\n' \
    "$out_dir" "${holder:+ (started $holder)}" >&2

  # Name the processes actually holding it. The lock outlives a SIGKILLed
  # script whenever a child inherited the descriptor — and a child that is
  # still running is still writing the tree, so continuing to block is right.
  # What is not right is leaving someone to guess why: without this, a hung
  # sphinx or astro reads as a stuck lock with no visible cause.
  if command -v fuser >/dev/null 2>&1; then
    pids="$(fuser "$lock_file" 2>/dev/null | tr -s ' ')"
    if [ -n "${pids// /}" ]; then
      printf 'build-site: held by:\n' >&2
      for pid in $pids; do
        # This process holds the descriptor too, having just opened it.
        [ "$pid" = "$$" ] && continue
        line="$(ps -p "$pid" -o pid=,etime=,args= 2>/dev/null | cut -c1-100)"
        [ -n "${line// /}" ] && printf '  %s\n' "$line" >&2
      done
    fi
  fi
  printf 'build-site: wait for it to finish, or kill those and retry.\n' >&2
  exit 1
fi
# Recorded for the message above, never read for correctness — the lock is the
# lock. Nothing here has to clean up a stale file: the kernel drops the lock
# when the last descriptor closes, which is why this beats a lockfile we
# manage ourselves and why a SIGKILL cannot strand it.
printf '%s by pid %s\n' "$(date -Is)" "$$" >&9

# A version manager can leave a shadowing stub earlier on PATH than the real
# binary — e.g. an npm-installed `bun` inside node's bin dir whose postinstall
# never ran. toolchain_ready() correctly reports those as unusable, which is
# right but unhelpful when a working copy is sitting in a mise install dir.
# Prepend the newest working one so the generator runs instead of skipping.
prefer_working_toolchain() {
  local cmd="$1" candidate
  if "$cmd" --version >/dev/null 2>&1; then
    return 0
  fi
  for candidate in \
    "$HOME/.config/mise/installs/$cmd"/*/bin/"$cmd" \
    "$HOME/.local/share/mise/installs/$cmd"/*/bin/"$cmd"
  do
    [ -x "$candidate" ] || continue
    "$candidate" --version >/dev/null 2>&1 || continue
    PATH="$(dirname "$candidate"):$PATH"
    export PATH
    return 0
  done
  return 1
}

for _tool in bun go cargo; do
  prefer_working_toolchain "$_tool" || true
done
unset _tool

# docfx is a .NET global tool, so it needs two things `prefer_working_toolchain`
# cannot supply: DOTNET_ROOT (its apphost refuses to start without one — mise
# installs the SDK outside every location the host searches) and the global
# tools directory on PATH. Both are no-ops when .NET is not installed, so this
# stays silent on machines that will skip the port anyway.
prefer_dotnet_toolchain() {
  local candidate
  if [ -z "${DOTNET_ROOT:-}" ]; then
    for candidate in \
      "$HOME/.config/mise/installs/dotnet"/*/dotnet \
      "$HOME/.local/share/mise/installs/dotnet"/*/dotnet \
      /usr/share/dotnet/dotnet
    do
      [ -x "$candidate" ] || continue
      DOTNET_ROOT="$(dirname "$candidate")"
      export DOTNET_ROOT
      break
    done
  fi
  [ -n "${DOTNET_ROOT:-}" ] || return 0
  case ":$PATH:" in
    *":$DOTNET_ROOT:"*) ;;
    *) PATH="$DOTNET_ROOT:$PATH" ;;
  esac
  [ -d "$HOME/.dotnet/tools" ] && case ":$PATH:" in
    *":$HOME/.dotnet/tools:"*) ;;
    *) PATH="$HOME/.dotnet/tools:$PATH" ;;
  esac
  export PATH
  # docfx reads global.json from its own working directory; the .NET docs
  # worktree pins an SDK with rollForward disabled, and telemetry/logo noise
  # would otherwise land in the generator log.
  export DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
}
prefer_dotnet_toolchain

# Sweep scratch directories a previous run left behind.
#
# The EXIT trap below handles a normal exit and an ordinary interrupt, and
# cannot handle SIGKILL — which is what a `pkill -9` on a stuck assembly
# sends. Seven abandoned directories totalling 815 MB accumulated that way on
# a disk that then hit 100% full, which failed a Swift DocC build with
# ENOSPC and looked for all the world like a toolchain problem.
#
# So: clean up after the runs that could not clean up after themselves. Only
# directories older than an hour, so a concurrent assembly's scratch is never
# removed out from under it.
find "${TMPDIR:-/tmp}" -maxdepth 1 -type d -name 'libtmux-docs-build.*' -mmin +60 \
  -exec rm -rf {} + 2>/dev/null || true

scratch="$(mktemp -d "${TMPDIR:-/tmp}/libtmux-docs-build.XXXXXX")"
# INT and TERM as well as EXIT: a plain `kill` or a Ctrl-C should still clean
# up. SIGKILL cannot be trapped by anything, which is what the sweep above is
# for.
trap 'rm -rf "$scratch"' EXIT INT TERM

log() { printf '==> %s\n' "$*" >&2; }
warn() { printf 'build-site: warning: %s\n' "$*" >&2; }
die() {
  printf 'build-site: error: %s\n' "$*" >&2
  exit 1
}

contains() {
  # contains LIST NEEDLE — LIST is comma-separated, empty LIST means "all".
  [ -z "$1" ] && return 0
  case ",$1," in
    *",$2,"*) return 0 ;;
    *) return 1 ;;
  esac
}

# ---------------------------------------------------------------------------
# Preflight
# ---------------------------------------------------------------------------

command -v node >/dev/null 2>&1 || die "node is required and was not found on PATH"
command -v pnpm >/dev/null 2>&1 || die "pnpm is required and was not found on PATH"

if [ ! -d "$site_dir/node_modules" ]; then
  log "site/node_modules missing — running pnpm install"
  (cd "$repo_root" && pnpm install --frozen-lockfile)
fi

# A port caller must bind the rendered tree to one verified source checkout.
# These inputs are deliberately redundant: the ref proves human intent, the
# SHA makes races impossible, and HEAD proves the exporter read that tree.
if [ -n "${LIBTMUX_DOCS_SOURCE_SHA:-}" ] || [ -n "${LIBTMUX_DOCS_SOURCE_REF:-}" ]; then
  [ -n "${LIBTMUX_DOCS_PORT:-}" ] || die "source-bound builds require LIBTMUX_DOCS_PORT"
  [ -n "${LIBTMUX_DOCS_SOURCE_SHA:-}" ] || die "source-bound builds require LIBTMUX_DOCS_SOURCE_SHA"
  [ -n "${LIBTMUX_DOCS_SOURCE_REF:-}" ] || die "source-bound builds require LIBTMUX_DOCS_SOURCE_REF"
  [ "$ports_filter" = "$LIBTMUX_DOCS_PORT" ] || die "source-bound builds require --ports $LIBTMUX_DOCS_PORT"
  [ "$versions_arg" = "${LIBTMUX_DOCS_VERSION:-}" ] || die "source-bound builds require exactly --versions ${LIBTMUX_DOCS_VERSION:-}"
  checkout_var="LIBTMUX_DOCS_CHECKOUT_$(printf '%s' "$LIBTMUX_DOCS_PORT" | tr '[:lower:]' '[:upper:]')"
  source_checkout="${!checkout_var:-}"
  [ -n "$source_checkout" ] || die "source-bound builds require $checkout_var"
  [ -d "$source_checkout/.git" ] || git -C "$source_checkout" rev-parse --git-dir >/dev/null 2>&1 ||
    die "$source_checkout is not a git checkout"
  source_head="$(git -C "$source_checkout" rev-parse HEAD)"
  source_resolved="$(git -C "$source_checkout" rev-parse "$LIBTMUX_DOCS_SOURCE_REF^{commit}")"
  [ "$source_head" = "$LIBTMUX_DOCS_SOURCE_SHA" ] || die "checkout HEAD $source_head differs from selected source $LIBTMUX_DOCS_SOURCE_SHA"
  [ "$source_resolved" = "$LIBTMUX_DOCS_SOURCE_SHA" ] || die "source ref resolves to $source_resolved, expected $LIBTMUX_DOCS_SOURCE_SHA"
  # Capture dirty state before generators rewrite the committed API models.
  node "$script_dir/publication-provenance.mjs" snapshot "$scratch/build-inputs.json" "$repo_root"
fi

# Reject a mismatched version before staging the guides, running the native
# generators or replacing an existing assembly. A failed version check
# leaves the previous preview available for inspection.
kind_for_version() {
  if [ "$1" = "${LIBTMUX_DOCS_VERSION:-}" ] && [ -n "${LIBTMUX_DOCS_VERSION_KIND:-}" ]; then
    echo "$LIBTMUX_DOCS_VERSION_KIND"
    return
  fi
  case "$1" in
    latest) echo trunk ;;
    pr-*) echo pr ;;
    v*.x) echo branch ;;
    v*.*.*) echo tag ;;
    *)
      warn "unrecognised version slug '$1' — treating as kind 'branch'"
      echo branch
      ;;
  esac
}

IFS=',' read -r -a versions <<<"$versions_arg"

# Non-trunk slugs are accepted only when a port caller supplies the exact
# source ref, commit and checkout that build-site.sh verified above. A local
# multi-port build still refuses them because its worktrees are not historical
# archives.
for version in "${versions[@]}"; do
  case "$(kind_for_version "$version")" in
    trunk | alias) ;;
    *)
      if [ -n "${LIBTMUX_DOCS_PORT:-}" ] && [ -n "${LIBTMUX_DOCS_SOURCE_SHA:-}" ] &&
         [ "$version" = "${LIBTMUX_DOCS_VERSION:-}" ]; then
        continue
      fi
      die "cannot build '$version': this script renders the checkout at HEAD and
  never checks anything out, so this slug would publish current content at
  /<port>/$version/ as though it came from that source. Use latest."
      ;;
  esac
done

# A port publish names the registry state it resolved. Pages, integrations and
# scripts all read the committed path, so the state goes there: a reader that
# kept the committed file would put two releases on one page. The snapshot
# above has already recorded whether the checkout was clean.
if [ -n "${LIBTMUX_DOCS_REGISTRY:-}" ]; then
  [ "$(kind_for_version "$versions_arg")" != tag ] || die "an immutable tag builds from the committed registry"
  cp "$LIBTMUX_DOCS_REGISTRY" "$site_dir/src/data/registry.json"
fi

# Ordinary builds use committed, revision-bound guides. A selected source
# replaces only its port's guides after native artifact validation.
rm -rf "$site_dir/src/content/docs/_staged"
node "$script_dir/stage-port-docs.mjs" --cached
if [ -n "${LIBTMUX_DOCS_PORT:-}" ] && { [ "$LIBTMUX_DOCS_PORT" = ruby ] || [ "$LIBTMUX_DOCS_PORT" = lua ]; }; then
  node "$script_dir/gen-api-model.mjs" --port "$LIBTMUX_DOCS_PORT"
  node "$script_dir/stage-port-docs.mjs" --port "$LIBTMUX_DOCS_PORT"
elif [ -n "${LIBTMUX_DOCS_SOURCE_SHA:-}" ] && { [ "$LIBTMUX_DOCS_PORT" = powershell ] || [ "$LIBTMUX_DOCS_PORT" = julia ] ||
  [ "$LIBTMUX_DOCS_PORT" = elixir ] || [ "$LIBTMUX_DOCS_PORT" = ocaml ] || [ "$LIBTMUX_DOCS_PORT" = haskell ] || [ "$LIBTMUX_DOCS_PORT" = perl ] || [ "$LIBTMUX_DOCS_PORT" = lisp ] || [ "$LIBTMUX_DOCS_PORT" = erlang ] ||
  [ "$LIBTMUX_DOCS_PORT" = raku ] || [ "$LIBTMUX_DOCS_PORT" = lean ]; }; then
  node "$script_dir/gen-api-model.mjs" --port "$LIBTMUX_DOCS_PORT"
  node "$script_dir/stage-port-docs.mjs" --port "$LIBTMUX_DOCS_PORT" --from-source
  node "$script_dir/gen-api-model.mjs" --port "$LIBTMUX_DOCS_PORT" --nav
  if [ "$LIBTMUX_DOCS_PORT" = haskell ] || [ "$LIBTMUX_DOCS_PORT" = lean ]; then
    node "$script_dir/gen-tmux-usage.mjs" --ports "$LIBTMUX_DOCS_PORT" --source
  fi
elif [ -n "${LIBTMUX_DOCS_SOURCE_SHA:-}" ] && node --input-type=module -e '
  const { PORT_BY_SLUG } = await import("file://'"$site_dir"'/src/lib/ports.ts");
  process.exit(PORT_BY_SLUG[process.env.LIBTMUX_DOCS_PORT]?.parentLibrary ? 0 : 1);
'; then
  node "$script_dir/stage-port-docs.mjs" --port "$LIBTMUX_DOCS_PORT" --from-source
  node "$script_dir/gen-api-model.mjs" --port "$LIBTMUX_DOCS_PORT"
elif [ -n "${LIBTMUX_DOCS_SOURCE_SHA:-}" ]; then
  # A source-bound build renders the reference from the verified checkout,
  # not from the model committed here, which describes whatever revision was
  # last refreshed. The generator re-checks the SHA and records it.
  node "$script_dir/gen-api-model.mjs" --port "$LIBTMUX_DOCS_PORT"
  node "$script_dir/gen-api-model.mjs" --port "$LIBTMUX_DOCS_PORT" --nav
fi
if [ "${LIBTMUX_DOCS_PORT:-}" = perl ] && [ -n "${LIBTMUX_DOCS_SOURCE_SHA:-}" ]; then
  node "$script_dir/gen-tmux-usage.mjs" --ports perl
fi
# The model above now describes the selected revision. The source pages, the
# source pane and the behaviour facts cite its lines, so they are rebuilt from
# the same checkout; copies committed for an older revision would show other
# code beside this model's line numbers.
if [ -n "${LIBTMUX_DOCS_PORT:-}" ] && [ -n "${LIBTMUX_DOCS_SOURCE_SHA:-}" ]; then
  node "$script_dir/gen-api-sources.mjs" --port "$LIBTMUX_DOCS_PORT" --source-bound
  node "$script_dir/gen-api-behavior.mjs" --source-bound "$LIBTMUX_DOCS_PORT"
  node "$script_dir/gen-tmux-capabilities.mjs" --port "$LIBTMUX_DOCS_PORT" --source-bound
elif [ "${LIBTMUX_DOCS_PORT:-}" = ruby ] || [ "${LIBTMUX_DOCS_PORT:-}" = lua ]; then
  node "$script_dir/gen-api-sources.mjs" --port "$LIBTMUX_DOCS_PORT"
fi
node "$script_dir/stage-port-docs.mjs" --wrappers
if [ -n "${LIBTMUX_DOCS_SOURCE_SHA:-}" ]; then
  if [ "$LIBTMUX_DOCS_PORT" = clojure ]; then
    # gen-tmux-usage also reads the Java core the wrapper stands on; the
    # checkout resolver (scripts/lib/port-checkout.mjs) serves it from the
    # wrapper's own checkout, which is the Java repository.
    node "$script_dir/gen-tmux-usage.mjs" --ports clojure
  fi
  # The selected API and wire contracts must come from the same product source.
  # Python's MCP product has its own checkout and revision.
  if node --input-type=module -e '
    const { PORT_BY_SLUG } = await import("file://'"$site_dir"'/src/lib/ports.ts");
    process.exit(PORT_BY_SLUG[process.env.LIBTMUX_DOCS_PORT]?.productAvailability?.mcp === "excluded" ? 1 : 0);
  '; then
    node "$script_dir/gen-mcp-protocol.mjs" --port "$LIBTMUX_DOCS_PORT" --source-bound
    node "$script_dir/gen-mcp-tools.mjs" --port "$LIBTMUX_DOCS_PORT" --source-bound
  fi
fi
node "$script_dir/gen-example-sources.mjs"
node "$script_dir/gen-mentions.mjs"

rm -rf "$out_dir"
mkdir -p "$out_dir"

# ---------------------------------------------------------------------------
# Shell build cache.
#
# The assembly runs the same Astro build fourteen times with different
# environment variables, and every one of them takes ten seconds whether or
# not a byte of input changed. The cache is content-addressed: the key is a
# digest of every file a build reads, folded together with that build's own
# parameters, so a hit is only possible when the output would be identical.
#
# It lives outside $out_dir because $out_dir is wiped above, and it is
# content-addressed rather than timestamped because timestamps are what made
# Astro's own content cache serve a stale page after a plugin changed: mtime
# says a file was written, not what is in it.
# ---------------------------------------------------------------------------
cache_dir="${LIBTMUX_DOCS_CACHE:-$repo_root/.build-cache}"
no_cache="${no_cache:-0}"
if [ "$no_cache" -eq 1 ]; then
  base_fingerprint="no-cache-$(date +%s%N)"
else
  base_fingerprint="$(node "$script_dir/fingerprint.mjs")"
  mkdir -p "$cache_dir"
  # Every edit to a hashed file makes a whole new generation of entries, and
  # a generation is roughly 200 MB. Entries are pruned by age rather than by
  # count because age is what "no longer any branch you are working on" looks
  # like; a fortnight is long enough to switch between two branches all week
  # and still get hits on both. `rm -rf .build-cache` is always safe.
  find "$cache_dir" -maxdepth 1 -mindepth 1 -type d -mtime +14 -exec rm -rf {} + 2>/dev/null || true
fi
# Counted in files, not variables. `build_reference` is invoked through
# command substitution to capture its status line, and a shell variable
# incremented inside that subshell is lost — the first version of this
# reported "14 cached" for eighteen calls.
cache_stats="$scratch/cache-stats"
: >"$cache_stats"
note_cache() { printf '%s\n' "$1" >>"$cache_stats"; }

# ---------------------------------------------------------------------------
# Port metadata, read from ports.ts (the source of truth) rather than
# duplicated here. Emits one '|'-separated line per port:
#   slug|name|versionedDocs|renderer|generator|checkout|ecosystemHostName
#
# '|' rather than a tab: bash's `read` collapses runs of IFS *whitespace*
# (space/tab/newline) and drops empty fields between them, which silently
# shifts every column after the first empty one — ecosystem ports have an
# empty `generator`, so a tab delimiter would misalign checkout/host on
# every one of them. '|' is not IFS whitespace, so empty fields survive.
# Empty values are also written as '-' as a second line of defense.
# ---------------------------------------------------------------------------

list_ports() {
  LIBTMUX_DOCS_REPO_ROOT="$repo_root" node --input-type=module <<'NODE'
const repoRoot = process.env.LIBTMUX_DOCS_REPO_ROOT
const { PORTS } = await import(new URL('site/src/lib/ports.ts', `file://${repoRoot}/`).href)
for (const p of PORTS) {
  const fields = [p.slug, p.name, p.versionedDocs ? 'versioned' : 'unversioned', p.renderer, p.generator, p.checkout, p.ecosystemHost?.name ?? '', p.publishesOwnApi ? 'own-api' : '-']
  process.stdout.write(fields.map((f) => (String(f).trim() || '-').replaceAll('|', ' ')).join('|') + '\n')
}
NODE
}

# ---------------------------------------------------------------------------
# Version bookkeeping
# ---------------------------------------------------------------------------

# shellcheck source=scripts/version-bookkeeping.sh
. "$script_dir/version-bookkeeping.sh"

# ---------------------------------------------------------------------------
# One Astro build invocation. All build-time identity is env vars, per
# astro.config.ts and site/src/lib/versions.ts's buildTarget() — there is no
# CLI flag for base/site/version on `astro build` (Astro 7).
# ---------------------------------------------------------------------------

build_shell() {
  local base="$1" version="$2" kind="$3" is_default="$4" default_version="$5" outdir="$6"
  if [ "$preview_build" -eq 1 ]; then
    kind='pr'
    is_default=false
  fi
  mkdir -p "$outdir"

  local key cached native_context_digest=""
  if [ -n "${LIBTMUX_DOCS_NATIVE_CONTEXT:-}" ]; then
    native_context_digest="$(sha256sum "$LIBTMUX_DOCS_NATIVE_CONTEXT" | cut -d' ' -f1)"
  fi
  # The origin sets canonical URLs and the sitemap; the root sets where links
  # resolve. Builds that differ only in these must not share an entry.
  key="$(printf '%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s|%s' \
    "$base_fingerprint" "$base" "$version" "$kind" "$is_default" "$default_version" \
    "${LIBTMUX_DOCS_PORT:-}" "${LIBTMUX_DOCS_PORT_DEFAULTS:-}" \
    "${LIBTMUX_DOCS_LOCALE:-}" "${LIBTMUX_DOCS_PORT_ROOT:-}" "$native_context_digest" \
    "$site_origin" "${LIBTMUX_DOCS_ROOT:-/}" "${LIBTMUX_DOCS_SOURCE_SHA:-}" | sha256sum | cut -c1-40)"
  cached="$cache_dir/shell-$key"
  if [ "$no_cache" -eq 0 ] && [ -d "$cached" ]; then
    cp -a "$cached/." "$outdir/"
    touch "$cached"
    note_cache shell-hit
    log "cached: $base ($version)"
    return 0
  fi
  note_cache shell-miss

  (
    cd "$site_dir"
    LIBTMUX_DOCS_BASE="$base" \
      LIBTMUX_DOCS_ROOT="${LIBTMUX_DOCS_ROOT:-/}" \
      LIBTMUX_DOCS_SITE="$site_origin" \
      LIBTMUX_DOCS_PORT_DEFAULTS="${LIBTMUX_DOCS_PORT_DEFAULTS:-}" \
      LIBTMUX_DOCS_LOCALE="${LIBTMUX_DOCS_LOCALE:-}" \
      LIBTMUX_DOCS_PORT_ROOT="${LIBTMUX_DOCS_PORT_ROOT:-}" \
      LIBTMUX_DOCS_LOCALES_ROOT="${LIBTMUX_DOCS_LOCALES_ROOT:-}" \
      LIBTMUX_DOCS_VERSION="$version" \
      LIBTMUX_DOCS_VERSION_KIND="$kind" \
      LIBTMUX_DOCS_IS_DEFAULT="$is_default" \
      LIBTMUX_DOCS_DEFAULT_VERSION="$default_version" \
      LIBTMUX_DOCS_SKIP_PAGEFIND=true \
      LIBTMUX_DOCS_PORT="${LIBTMUX_DOCS_PORT:-}" \
      LIBTMUX_DOCS_NATIVE_CONTEXT="${LIBTMUX_DOCS_NATIVE_CONTEXT:-}" \
      pnpm exec astro build --outDir "$outdir"
  )

  # Populate through a temporary directory and rename, so an interrupted copy
  # never leaves a half-written tree that a later run would treat as a hit.
  if [ "$no_cache" -eq 0 ]; then
    rm -rf "$cached" "$cached.partial"
    mkdir -p "$cached.partial"
    cp -a "$outdir/." "$cached.partial/" && mv "$cached.partial" "$cached"
  fi
}

# ---------------------------------------------------------------------------
# Reference generators, one per self-hosted renderer. Each prints exactly
# one tab-separated "status<TAB>reason" line to stdout and does its own
# toolchain/entrypoint detection so an absent tool degrades to a skip
# instead of aborting the run.
#
# Status values:
#   built       generator produced final HTML, copied to <port>/<version>/api/
#   model-only  generator produced an intermediate model (JSON/YAML/Markdown)
#               that the shell has no page route to render yet — nothing is
#               copied, see the contradiction this is flagged with in the
#               PR/summary
#   skipped     toolchain absent, unusable (see toolchain_ready below), or
#               the generator's entrypoint/config isn't in the checkout yet
#   failed      toolchain usable, generator invoked, exited non-zero
# ---------------------------------------------------------------------------

find_first() {
  # find_first DIR NAME_PATTERN MAXDEPTH — first match of `find -name`, or empty.
  find "$1" -maxdepth "$3" -name "$2" -print 2>/dev/null | head -n1
}

toolchain_broken_reason=""
toolchain_ready() {
  # toolchain_ready CMD [VERSION_ARG] — true only if CMD both resolves on
  # PATH *and* actually runs. A binary that resolves but fails its own
  # version check (observed here: an npm-installed `bun` shim whose
  # postinstall never ran, in a sandbox that skips postinstall scripts) is
  # "absent" for this script's purposes, not "present but the generator is
  # broken" — sets toolchain_broken_reason with the first line of output
  # when that distinction matters for the skip message.
  #
  # The third argument is a directory to probe from, and it matters for any
  # version manager that resolves per-directory. mise picks the toolchain from
  # the nearest `.tool-versions`, and only the port's own checkout pins one —
  # so `swift --version` run from this repository fails with "No version is
  # set for shim: swift" while the very same command inside libtmux-swift
  # reports 6.2.4. Probing here rather than there reported Swift as absent on
  # a machine that had it, and skipped its reference silently.
  local cmd="$1" version_arg="${2:---version}" probe_dir="${3:-}"
  toolchain_broken_reason=""
  if ! command -v "$cmd" >/dev/null 2>&1; then
    return 1
  fi
  local out
  if out="$(cd "${probe_dir:-.}" && "$cmd" "$version_arg" 2>&1)"; then
    return 0
  fi
  toolchain_broken_reason="${out%%$'\n'*}"
  return 1
}

# render_markdown_reference SLUG VERSION OUTDIR SRC_MD TITLE GENERATOR
#
# Ports whose generator emits Markdown (rather than a finished HTML site) are
# rendered by the shell itself, so they inherit the layout, theme, search and
# version switcher instead of landing as an unstyled island. The file is
# staged into the `api` content collection, then the shell is rebuilt with
# LIBTMUX_DOCS_PORT set so only this port's reference is emitted.
render_markdown_reference() {
  local slug="$1" version="$2" outdir="$3" src_md="$4" title="$5" generator="$6"
  local repo="${7:-libtmux/libtmux-$slug}"
  [ -f "$src_md" ] || { echo "no generated markdown at $src_md" >&2; return 1; }

  local staged="$site_dir/src/content/api/$slug"
  rm -rf "$staged"
  mkdir -p "$staged"
  {
    printf -- '---\n'
    printf 'title: "%s"\n' "$title"
    printf 'port: "%s"\n' "$slug"
    printf 'generator: "%s"\n' "$generator"
    printf -- '---\n\n'
    # Drop the source file's own H1 (the layout renders the title already),
    # then repoint links that are relative to the generator's own repo layout.
    # `../README.md` resolves inside that checkout, not on this site, so it
    # would 404 here; send it to the file on GitHub instead.
    sed -e '0,/^# /{/^# /d;}' \
        -e "s#](\.\./README\.md)#](https://github.com/${repo}/blob/HEAD/README.md)#g" \
        -e "s#](\./README\.md)#](https://github.com/${repo}/blob/HEAD/README.md)#g" \
        "$src_md"
  } >"$staged/index.md"

  render_staged_reference "$slug" "$version" "$outdir"
}

# render_markdown_tree_reference SLUG VERSION OUTDIR SRC_DIR
#
# The multi-file sibling of render_markdown_reference. docfx emits one
# Markdown file per type rather than one file per library, so the staging step
# is a script (scripts/stage-docfx.mjs) rather than a sed pipeline: sibling
# `Foo.md` hrefs and docfx's `<xref>` element both have to be rewritten, and
# an index has to be synthesised, before any of it is valid Astro content.
render_markdown_tree_reference() {
  local slug="$1" version="$2" outdir="$3" src_dir="$4"
  [ -d "$src_dir" ] || { echo "no generated markdown tree at $src_dir" >&2; return 1; }

  local staged="$site_dir/src/content/api/$slug"
  node "$repo_root/scripts/stage-docfx.mjs" "$src_dir" "$staged" "$slug" || return 1
  render_staged_reference "$slug" "$version" "$outdir"
}

# render_staged_reference SLUG VERSION OUTDIR
#
# Builds the shell once with LIBTMUX_DOCS_PORT set and lifts its api/ tree into
# the assembled output. Shared by both staging paths above; the only thing they
# disagree about is how src/content/api/<slug>/ got populated.
render_staged_reference() {
  local slug="$1" version="$2" outdir="$3"
  local staged="$site_dir/src/content/api/$slug"
  local build_out="$scratch/api-$slug-$version"
  local rc=0
  rm -rf "$build_out"
  LIBTMUX_DOCS_PORT="$slug" build_shell \
    "$LIBTMUX_DOCS_PORT_ROOT/$slug/$version/" "$version" "$(kind_for_version "$version")" \
    false "$version" "$build_out" || rc=$?

  if [ "$rc" -eq 0 ] && [ -d "$build_out/api" ]; then
    mkdir -p "$outdir"
    cp -R "$build_out/api/." "$outdir/"
  else
    rc=1
    echo "shell build produced no api/ directory" >&2
  fi
  rm -rf "$staged"
  return "$rc"
}

# build_reference_cached SLUG CHECKOUT VERSION OUTDIR DEFAULT_VERSION
#
# `build_reference` around a content-addressed cache. Sphinx, Doxygen, docfx
# and DocC account for most of an assembly's wall clock and none of them is
# incremental across a wiped output directory, so a rebuild that changed
# nothing in a port's source repaid the whole cost.
#
# The key is the port checkout's commit and working-tree state folded together
# with this repo's own fingerprint — the second half matters because the
# Doxyfile, the Sphinx conf augmentation and the staging scripts all live here
# and all change the output.
#
# The status line is cached alongside the tree. It is what the summary prints,
# and a hit that reported "built" for a generator that had been skipped would
# be a lie that survives until someone reads the site.
# write_reference_redirect SLUG VERSION DEST
#
# A static site has no server to answer 301 with, so the redirect is a page:
# a meta refresh for the browser, a canonical link so a crawler follows the
# same edge, and a visible link for anyone whose browser refuses the refresh.
# `noindex` keeps the placeholder out of search results while the canonical
# still points at the real page.
write_reference_redirect() {
  local slug="$1" version="$2" dest="$3"
  # Through the site root, like every other link the assembly emits.
  local path="${LIBTMUX_DOCS_ROOT%/}/$slug/$version/reference/"
  local target="${site_origin%/}$path"
  cat >"$dest" <<HTML
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>API reference moved</title>
    <link rel="canonical" href="$target" />
    <meta name="robots" content="noindex, follow" />
    <meta http-equiv="refresh" content="0; url=$path" />
  </head>
  <body>
    <p>This reference now lives at <a href="$path">$path</a>.</p>
  </body>
</html>
HTML
}

build_reference_cached() {
  local slug="$1" checkout="$2" version="$3" outdir="$4" default_version="$5"
  if [ "$no_cache" -eq 1 ]; then
    build_reference "$slug" "$checkout" "$version" "$outdir" "$default_version"
    return
  fi

  # The directory the generator reads, which is usually the `-docs` worktree
  # and not the checkout. Keying on the checkout meant the cxx entry ignored
  # the Doxyfile that produces it, and the py entry tracked a branch that has
  # nothing to do with the docs build.
  local src rev
  src="$(reference_source_dir "$slug" "$checkout")"
  rev="absent"
  if git -C "$src" rev-parse --git-dir >/dev/null 2>&1; then
    rev="$(git -C "$src" rev-parse HEAD 2>/dev/null || echo unknown)"
    rev="$rev-$(git -C "$src" status --porcelain 2>/dev/null | sha256sum | cut -c1-12)"
  fi

  local key cached
  # The origin, root and default version decide the URLs Sphinx declares.
  key="$(printf '%s|%s|%s|%s|%s|%s|%s' "$base_fingerprint" "$slug" "$version" "$rev" \
    "$site_origin" "$LIBTMUX_DOCS_PORT_ROOT" "$default_version" |
    sha256sum | cut -c1-40)"
  cached="$cache_dir/ref-$key"

  if [ -f "$cached/.status" ]; then
    mkdir -p "$outdir"
    # `.status` and `.log` are metadata about the cache entry, not part of
    # the reference.
    (cd "$cached" && tar cf - --exclude=./.status --exclude=./.log .) |
      (cd "$outdir" && tar xf -)
    # The status line this returns says "see <log file>". On the first cached
    # run the generator does not write one, so that pointer led nowhere —
    # a build log that exists only when the build was slow is the kind of
    # observability that disappears exactly when it is wanted.
    if [ -f "$cached/.log" ]; then
      mkdir -p "$out_dir/.build-logs"
      cp "$cached/.log" "$out_dir/.build-logs/$slug-$version.log"
    fi
    # Touch on hit: the prune is by age, and an entry used every day would
    # otherwise be deleted on its fifteenth.
    touch "$cached"
    note_cache ref-hit
    cat "$cached/.status"
    return 0
  fi

  local result rc=0
  result="$(build_reference "$slug" "$checkout" "$version" "$outdir" "$default_version")" || rc=$?
  note_cache ref-miss
  printf '%s' "$result"

  # Only a successful build is worth keeping. A skip is cheap to repeat and
  # depends on toolchain availability, which is not in the key.
  if [ "$rc" -eq 0 ] && [ "${result%%$'\t'*}" = "built" ] && [ -d "$outdir" ]; then
    rm -rf "$cached" "$cached.partial"
    mkdir -p "$cached.partial"
    if cp -a "$outdir/." "$cached.partial/"; then
      printf '%s' "$result" >"$cached.partial/.status"
      [ -f "$out_dir/.build-logs/$slug-$version.log" ] &&
        cp "$out_dir/.build-logs/$slug-$version.log" "$cached.partial/.log"
      mv "$cached.partial" "$cached"
    else
      rm -rf "$cached.partial"
    fi
  fi
  return "$rc"
}

# reference_source_dir SLUG CHECKOUT — the directory a generator actually reads.
#
# Each port has a sibling worktree on the `docs-site` branch (see
# notes/adding-a-port.md). Documentation config that does not belong on the
# port's default branch lives there, so it wins when it carries the
# generator's entrypoint, and the checkout is the fallback.
#
# A function rather than a few lines inside `build_reference`, because the
# cache key has to agree with it. Keyed on the checkout while the build read
# the worktree, editing `libtmux-cxx-docs/Doxyfile` would not have
# invalidated anything, and a commit on the user's unrelated in-progress
# branch would have invalidated everything.
reference_source_dir() {
  local slug="$1" checkout="$2"
  # LIBTMUX_DOCS_CHECKOUT_<SLUG> wins outright when set, and skips the
  # worktree probing below: a CI runner has one port checked out at a path it
  # chose, with no `-docs` sibling to find. Same variable the prose fences
  # read (site/src/plugins/remark-port-code.mjs), so a job configures a port's
  # location once and both halves of the build agree.
  local override_var
  override_var="LIBTMUX_DOCS_CHECKOUT_$(printf '%s' "$slug" | tr '[:lower:]' '[:upper:]')"
  local override="${!override_var:-}"
  if [ -n "$override" ]; then
    printf '%s\n' "${override/#\~/$HOME}"
    return 0
  fi
  local expanded="${checkout/#\~/$HOME}"
  local worktree="${expanded}-docs"
  case "$slug" in
    py) worktree="$HOME/work/python/libtmux-python-docs" ;;
  esac
  if [ -d "$worktree" ]; then
    case "$slug" in
      py | cxx) [ -f "$worktree/docs/conf.py" ] && expanded="$worktree" ;;
      csharp) [ -f "$worktree/docfx.json" ] && expanded="$worktree" ;;
    esac
  fi
  printf '%s' "$expanded"
}

build_reference() {
  local slug="$1" checkout="$2" version="$3" outdir="$4" default_version="$5"
  local checkout_expanded
  checkout_expanded="$(reference_source_dir "$slug" "$checkout")"
  # Logs live under $out_dir, not $scratch, so they survive the trap
  # cleanup and the summary's "see <path>" pointers stay valid after the
  # script exits. Pagefind only indexes .html, so a stray .log tree is
  # harmless in the assembled output.
  mkdir -p "$out_dir/.build-logs"
  local log_file="$out_dir/.build-logs/$slug-$version.log"

  if [ ! -d "$checkout_expanded" ]; then
    printf 'skipped\tcheckout not found at %s\n' "$checkout"
    return
  fi

  case "$slug" in
    py)
      if ! toolchain_ready uv; then
        printf 'skipped\tuv not usable (needed to run sphinx-build)%s\n' "${toolchain_broken_reason:+: $toolchain_broken_reason}"
        return
      fi
      if [ ! -f "$checkout_expanded/docs/conf.py" ]; then
        printf 'skipped\tno docs/conf.py in checkout\n'
        return
      fi
      # Federate this port's Sphinx build with the other seven, so a
      # docstring can write `:ref:`libtmux-go:tmux.Server.Sessions``. Only
      # into a worktree: `checkout_expanded` is upstream's own checkout when
      # no worktree was made, and this repo does not edit that.
      # Truncate first, then append: `sphinx-build` below redirects with a
      # single `>`, which silently discarded this step's own output.
      : >"$log_file"
      # Declare libtmux.org's URLs in place of upstream's legacy host. Passed
      # as `-D` because they override conf.py, which derives them from a
      # `docs_url` this build must not edit.
      local url_settings url_args=() url_setting
      if ! url_settings="$(sphinx_url_settings "$slug" "$version" "$default_version" 2>>"$log_file")"; then
        printf 'failed\tcomputing the Sphinx URL settings failed, see %s\n' "$log_file"
        return
      fi
      while IFS= read -r url_setting; do url_args+=(-D "$url_setting"); done <<<"$url_settings"
      # The worktree is a checkout of someone else's repository, with its own
      # remotes — this repo neither creates it nor owns it. Augmenting
      # `conf.py` in place is the only way to reach Sphinx's config without a
      # `-c` that would break every path the file resolves relative to itself,
      # so the file is put back afterwards, on success or failure alike.
      # Left modified it carried absolute local paths into a tracked file, one
      # `git commit -a` from leaving the machine.
      local conf_backup=""
      if [ -f "$checkout_expanded/docs/conf.py" ]; then
        conf_backup="$scratch/conf-$slug-$version.py"
        cp "$checkout_expanded/docs/conf.py" "$conf_backup"
        if ! node "$script_dir/add-intersphinx.mjs" \
          "$checkout_expanded/docs" "$out_dir" "$site_origin" "$slug" >>"$log_file" 2>&1; then
          cp "$conf_backup" "$checkout_expanded/docs/conf.py"
          printf 'failed\tadding intersphinx inventories failed, see %s\n' "$log_file"
          return
        fi
      fi
      restore_conf() {
        [ -n "$conf_backup" ] && [ -f "$conf_backup" ] &&
          cp "$conf_backup" "$checkout_expanded/docs/conf.py"
      }
      # Doctrees are Sphinx's own incremental-build cache, not output — they
      # go in $scratch so `cp -a "$outdir/." "$port_out/api/"` below never
      # ships pickled build state into the assembled site.
      if (cd "$checkout_expanded/docs" && uv run sphinx-build -q -b dirhtml "${url_args[@]}" -d "$scratch/doctrees-$slug-$version" . "$outdir") >>"$log_file" 2>&1; then
        restore_conf
        printf 'built\tSphinx dirhtml (see %s)\n' "$log_file"
      else
        restore_conf
        printf 'failed\tsphinx-build exited non-zero, see %s\n' "$log_file"
      fi
      ;;

    cxx)
      if ! toolchain_ready doxygen; then
        printf 'skipped\tdoxygen not usable%s\n' "${toolchain_broken_reason:+: $toolchain_broken_reason}"
        return
      fi
      if ! toolchain_ready uv; then
        printf 'skipped\tuv not usable%s\n' "${toolchain_broken_reason:+: $toolchain_broken_reason}"
        return
      fi
      local doxyfile
      doxyfile="$(find_first "$checkout_expanded" 'Doxyfile*' 3)"
      if [ -z "$doxyfile" ] || [ ! -f "$checkout_expanded/docs/conf.py" ]; then
        printf 'skipped\tno Doxygen+Breathe config in checkout yet\n'
        return
      fi
      # Doxygen XML and Sphinx doctrees are intermediate build state, not
      # output — kept in $scratch so only the final HTML tree in $outdir
      # gets copied into the assembled site below.
      local doxygen_xml="$scratch/doxygen-xml-$slug-$version"
      mkdir -p "$doxygen_xml"
      if ! (cd "$(dirname "$doxyfile")" && OUTPUT_DIRECTORY="$doxygen_xml" doxygen "$(basename "$doxyfile")") >"$log_file" 2>&1; then
        printf 'failed\tdoxygen exited non-zero, see %s\n' "$log_file"
        return
      fi
      # Federate with the other seven, as the Python build is. Backed up and
      # restored for the same reason: the worktree is a checkout of another
      # repository, and a tracked file left carrying absolute local paths is
      # one `git commit -a` from leaving the machine.
      local cxx_conf_backup=""
      if [ -f "$checkout_expanded/docs/conf.py" ]; then
        cxx_conf_backup="$scratch/conf-$slug-$version.py"
        cp "$checkout_expanded/docs/conf.py" "$cxx_conf_backup"
        node "$script_dir/add-intersphinx.mjs" \
          "$checkout_expanded/docs" "$out_dir" "$site_origin" "$slug" >>"$log_file" 2>&1 || true
      fi
      restore_cxx_conf() {
        [ -n "$cxx_conf_backup" ] && [ -f "$cxx_conf_backup" ] &&
          cp "$cxx_conf_backup" "$checkout_expanded/docs/conf.py"
      }
      # Resolve the C++ renderer from this repository's locked docs group;
      # the port's docs directory has no Python project of its own.
      if (cd "$checkout_expanded/docs" && uv run \
        --project "$script_dir/.." --locked --group docs \
        sphinx-build -q -b dirhtml \
        -D "breathe_projects.$slug=$doxygen_xml/xml" \
        -d "$scratch/doctrees-$slug-$version" . "$outdir") >>"$log_file" 2>&1; then
        restore_cxx_conf
        printf 'built\tDoxygen + Breathe + Sphinx dirhtml (see %s)\n' "$log_file"
      else
        restore_cxx_conf
        printf 'failed\tsphinx-build (breathe) exited non-zero, see %s\n' "$log_file"
      fi
      ;;

    ts)
      if ! toolchain_ready bun; then
        printf 'skipped\tbun not usable%s\n' "${toolchain_broken_reason:+: $toolchain_broken_reason}"
        return
      fi
      if [ ! -f "$checkout_expanded/packages/libtmux/scripts/generate-api-docs.ts" ]; then
        printf 'skipped\tno generate-api-docs.ts in checkout\n'
        return
      fi
      # This is the generator's own documented invocation (AGENTS.md: "Run
      # `bun run docs:api` and commit the result") — it writes docs/api.md
      # in the checkout, the same side effect `sphinx-build` has on py's
      # gitignored _build/ (only difference: this one output is tracked, so
      # a local assembly may leave a real diff in that sibling checkout).
      if ! (cd "$checkout_expanded/packages/libtmux" && bun run docs:api) >"$log_file" 2>&1; then
        printf 'failed\tbun run docs:api exited non-zero, see %s\n' "$log_file"
        return
      fi
      if render_markdown_reference "$slug" "$version" "$outdir" \
        "$checkout_expanded/packages/libtmux/docs/api.md" \
        "TypeScript API reference" \
        "@microsoft/api-extractor and the package's own generate-api-docs.ts" \
        "libtmux/libtmux-ts" \
        >>"$log_file" 2>&1
      then
        printf 'built\trendered through the shell at /%s/%s/api/\n' "$slug" "$version"
      else
        printf 'failed\tshell render of api.md failed, see %s\n' "$log_file"
      fi
      ;;

    csharp)
      if ! toolchain_ready docfx; then
        printf 'skipped\tdocfx not usable%s\n' "${toolchain_broken_reason:+: $toolchain_broken_reason}"
        return
      fi
      if [ ! -f "$checkout_expanded/docfx.json" ]; then
        printf 'skipped\tno docfx.json in checkout yet\n'
        return
      fi
      # `--outputFormat markdown` (docfx >= 2.71) skips docfx's own site
      # generator entirely: it writes one Markdown file per type, which is
      # exactly the input the shell already knows how to render. Building
      # docfx's HTML instead would give this port a look no other port has.
      local docfx_out
      docfx_out="$(cd "$checkout_expanded" && node -e 'const c=require("./docfx.json");process.stdout.write(c.metadata[0].dest)' 2>/dev/null || echo '_docfx/api')"
      if ! (cd "$checkout_expanded" && docfx metadata docfx.json) >"$log_file" 2>&1; then
        printf 'failed\tdocfx metadata exited non-zero, see %s\n' "$log_file"
        return
      fi
      if render_markdown_tree_reference "$slug" "$version" "$outdir" \
        "$checkout_expanded/$docfx_out" >>"$log_file" 2>&1
      then
        printf 'built\trendered through the shell at /%s/%s/api/\n' "$slug" "$version"
      else
        printf 'failed\tshell render of the docfx Markdown tree failed, see %s\n' "$log_file"
      fi
      ;;

    swift)
      if ! toolchain_ready swift --version "$checkout_expanded"; then
        printf 'skipped\tswift not usable%s\n' "${toolchain_broken_reason:+: $toolchain_broken_reason}"
        return
      fi
      local docc_dir target_name
      docc_dir="$(find_first "$checkout_expanded/Sources" '*.docc' 2)"
      if [ -z "$docc_dir" ]; then
        printf 'skipped\tno .docc catalog under Sources/\n'
        return
      fi
      target_name="$(basename "$docc_dir" .docc)"
      mkdir -p "$outdir"
      # DocC bakes an absolute base path into every route (unlike the other
      # seven generators, which compute page-relative links), so this has to
      # run once per version rather than once per port and be copied — the
      # one generator here that genuinely cannot be built once and reused.
      if (cd "$checkout_expanded" && swift package --allow-writing-to-directory "$outdir" \
        generate-documentation --target "$target_name" \
        --output-path "$outdir" \
        --transform-for-static-hosting \
        --hosting-base-path "$slug/$version/api") >"$log_file" 2>&1; then
        printf 'built\tDocC (%s), see %s\n' "$target_name" "$log_file"
      else
        printf 'failed\tswift generate-documentation exited non-zero, see %s\n' "$log_file"
      fi
      ;;

    *)
      printf 'skipped\tno generator wired up for this port\n'
      ;;
  esac
}

# ---------------------------------------------------------------------------
# 1. Shared shell, shared prose — always built once, at the site root.
# ---------------------------------------------------------------------------

skipped_locales=()
if [ "$skip_shell" -eq 0 ]; then
  log "building shell root (shared prose)"
  # One build per locale. SITE_ROOT is a single value per invocation, so a
  # build emitting two locales gave one of them the other's prefix — a Japanese
  # page whose every link pointed into /en/.
  for shell_locale in $(list_locales); do
    if ! contains "$locales_filter" "$shell_locale"; then
      skipped_locales+=("$shell_locale")
      log "skipping $shell_locale shell build (--locales $locales_filter)"
      continue
    fi
    log "building the shell for $shell_locale (base=$LIBTMUX_DOCS_LOCALES_ROOT/$shell_locale/)"
    LIBTMUX_DOCS_PORT="" LIBTMUX_DOCS_NATIVE_CONTEXT="" \
      LIBTMUX_DOCS_LOCALE="$shell_locale" \
      LIBTMUX_DOCS_ROOT="${LIBTMUX_DOCS_LOCALES_ROOT:-}/$shell_locale/" \
      build_shell "$LIBTMUX_DOCS_LOCALES_ROOT/$shell_locale/" "$root_version" "trunk" "true" "latest" "$assembly_out/$shell_locale"
  done

  # Every port's home page (site/src/pages/[port]/index.astro) is built here,
  # at the root, because its own getStaticPaths() only emits routes for the
  # root base. Save each one now: an ecosystem port's prose pass below is a
  # second full site build rooted at /<slug>/, and that build's own
  # site/src/pages/index.astro (the main landing page, which carries no such
  # guard) lands at exactly this port's index.html in the same output tree —
  # clobbering the port home page just built with a copy of the site
  # homepage. Restored after that pass; see below.
  port_home_snapshots="$scratch/port-homes"
  mkdir -p "$port_home_snapshots"
  while IFS='|' read -r slug _name _versioned _renderer _generator _checkout _ecosystem_host _own_api; do
    [ -f "$site_out/$slug/index.html" ] && cp "$site_out/$slug/index.html" "$port_home_snapshots/$slug.html"
  done < <(list_ports)
else
  log "skipping shell root (--skip-shell)"
  mkdir -p "$site_out"
  cp -R "$site_dir/public/." "$site_out/"
fi

# gen-versions.mjs's derived manifest supersedes the static two-entry seed
# that the root build just copied from site/public/versions.json — the seed
# exists so the switcher works before any deploy has run this script at
# all; a local assembly can do better since the checkouts are right here.
#
# It is written now so the per-port builds below can read it, then rewritten
# at the end against what was actually assembled: a git tag is evidence that
# a release happened, not that its docs were published, and offering a reader
# a version that 404s is worse than not listing it.
cp "$manifest" "$site_out/versions.json"

# ---------------------------------------------------------------------------
# 2/3. Self-hosted ports: shell build per port x version, plus reference
# generation. Ecosystem ports get no local output — recorded for the
# summary table only.
# ---------------------------------------------------------------------------

summary_rows=()

while IFS='|' read -r slug name versioned renderer generator checkout ecosystem_host own_api; do
  contains "$ports_filter" "$slug" || continue

  if [ "$versioned" != "versioned" ]; then
    # A port whose reference this site does not build. Its prose still
    # belongs here — /rs/concepts/transports/ is the Rust reading of that
    # page, and the language switcher links to it from every other port —
    # but a version number over prose alone would promise an archive that
    # does not exist.
    #
    # No port takes this branch today. Rust, Go and Java did while their
    # references lived on docs.rs, pkg.go.dev and javadoc; now that all
    # eight are built here, all eight are versioned, which is also what
    # every one of those ecosystems does. The branch stays because
    # `versionedDocs: false` stays supported, not because anything uses it.
    log "building $name ($slug) prose only (base=$LIBTMUX_DOCS_PORT_ROOT/$slug/, reference on $ecosystem_host)"
    LIBTMUX_DOCS_PORT="$slug" \
      build_shell "$LIBTMUX_DOCS_PORT_ROOT/$slug/" "latest" "trunk" "false" "latest" "$site_out/$slug"
    # That build just overwrote this port's home page with a copy of the
    # site homepage — see the snapshot comment above. Put the real one back.
    [ -f "$port_home_snapshots/$slug.html" ] &&
      cp "$port_home_snapshots/$slug.html" "$site_out/$slug/index.html"
    summary_rows+=("$slug|-|$versioned|prose|one unversioned prose tree; see versionedDocs in ports.ts")
    continue
  fi

  default_version="$(default_version_for "$slug")"

  for version in "${versions[@]}"; do
    if ! port_lists_version "$slug" "$version"; then
      summary_rows+=("$slug|$version|-|not listed|no such version in this port's manifest")
      continue
    fi
    kind="$(kind_for_version "$version")"
    is_default=false
    [ "$version" = "$default_version" ] && is_default=true

    port_out="$site_out/$slug/$version"
    native_context=""
    if [ "$skip_refs" -eq 0 ] && [ "$own_api" = "own-api" ]; then
      ref_outdir="$scratch/ref-$slug-$version"
      result="$(build_reference_cached "$slug" "$checkout" "$version" "$ref_outdir" "$default_version")"
      ref_status="${result%%$'\t'*}"
      ref_reason="${result#*$'\t'}"
      if [ "$ref_status" = built ] && [ "$renderer" = sphinx ]; then
        native_context="$scratch/native-context-$slug-$version.json"
        native_source="$(reference_source_dir "$slug" "$checkout")"
        node "$script_dir/native-shell-context.mjs" "$ref_outdir" "$LIBTMUX_DOCS_PORT_ROOT" \
          "$slug" "$version" "$native_source" "$native_context" "${LIBTMUX_DOCS_SOURCE_SHA:-}"
      fi
    fi
    log "building $name ($slug)/$version (base=$LIBTMUX_DOCS_PORT_ROOT/$slug/$version/)"
    # LIBTMUX_DOCS_PORT is what makes this a *language* build rather than a
    # copy of the shared prose: the remark plugin drops every code fence
    # belonging to another port, and Seo/sidebar treat the page as that
    # port's own rather than a duplicate of the root's.
    LIBTMUX_DOCS_PORT="$slug" LIBTMUX_DOCS_NATIVE_CONTEXT="$native_context" \
      build_shell "$LIBTMUX_DOCS_PORT_ROOT/$slug/$version/" "$version" "$kind" "$is_default" "$default_version" "$port_out"

    if [ "$skip_refs" -eq 1 ]; then
      summary_rows+=("$slug|$version|$renderer|skipped|--skip-refs")
      continue
    fi

    # One reference per port and version, at /<slug>/<version>/reference/,
    # rendered by that port's own shell build above.
    #
    # Five ports used to answer "the API" twice, in three different visual
    # systems: Breathe for C++, DocC for Swift, staged Markdown for TypeScript
    # and .NET, and this site's own components at /reference/. A reader
    # arriving at /cxx/latest/api/ met a page with no cards, no badges, no
    # source links and no prose, while /reference/cxx/ had all four.
    #
    # A port that publishes its own API tree is the exception and stays
    # generated: /py/latest/api/ is gp-sphinx rendering upstream's own
    # documentation — the thing this reference is built to match, and the
    # oracle `site/scripts/check-style-parity.mjs` compares against. Deleting
    # it would delete the measurement. `publishesOwnApi` in ports.ts carries
    # that fact to the publisher too, which must not overwrite the tree that
    # port's own pipeline uploads.
    if [ "$own_api" != "own-api" ]; then
      mkdir -p "$port_out/api"
      write_reference_redirect "$slug" "$version" "$port_out/api/index.html"
      summary_rows+=("$slug|$version|redirect|redirected|to $LIBTMUX_DOCS_PORT_ROOT/$slug/$version/reference/")
      continue
    fi

    if [ "$ref_status" = "built" ]; then
      native_shell_args=()
      if [ "$renderer" = sphinx ]; then
        native_shell_args+=("$slug" "$version" "$native_context" "$port_out")
      fi
      node "$script_dir/normalize-native-shell.mjs" "$ref_outdir" "$LIBTMUX_DOCS_PORT_ROOT" "${native_shell_args[@]}"
      # The temporary exports are replaced before search or publication sees them.
      rm -rf "$port_out/api"
      mkdir -p "$port_out/api"
      cp -a "$ref_outdir/." "$port_out/api/"
      # A preview builds no sitemap, so its pages name none; every other build
      # names the one in the port's default version.
      sitemap_version_args=()
      if [ "$preview_build" -eq 0 ]; then
        sitemap_version_args+=("$default_version")
      fi
      node "$script_dir/brand-native-pages.mjs" "$port_out/api" "$slug" "$LIBTMUX_DOCS_PORT_ROOT" \
        "${sitemap_version_args[@]}"
      # Astro marks its own pages as it builds them; native pages need the same marker in their HTML.
      node "$script_dir/mark-external-links.mjs" "$port_out/api" "$site_origin"
    elif [ "$ref_status" = "skipped" ]; then
      mkdir -p "$port_out/api"
      write_reference_redirect "$slug" "$version" "$port_out/api/index.html"
    fi

    summary_rows+=("$slug|$version|$renderer|$ref_status|[$generator] $ref_reason")
  done
done < <(list_ports)

# Compiled native exports and their assets must be complete before indexing.
node "$script_dir/inject-shell.mjs" --site "$assembly_out"

# The shell's sitemap lists what the shell renders. Each port tree that crawlers
# may index, its default version, carries a sitemap of its own, written from the
# finished files so the language home, the reference and a native tree are all
# in it; the shell's index names it. A preview and every other version are
# noindex and list nothing.
if [ "$preview_build" -eq 0 ]; then
  while IFS='|' read -r slug _name versioned _rest; do
    contains "$ports_filter" "$slug" || continue
    [ "$versioned" = "versioned" ] || continue
    default_version="$(default_version_for "$slug")"
    for version in "${versions[@]}"; do
      [ "$version" = "$default_version" ] && [ -f "$site_out/$slug/$version/index.html" ] || continue
      node "$script_dir/gen-port-sitemap.mjs" "$site_out/$slug/$version" \
        "$site_origin$LIBTMUX_DOCS_PORT_ROOT/$slug/$version/"
    done
  done < <(list_ports)
fi

# Production owns the origin's robots.txt; a preview keeps its copy inside
# its publish prefix.
if [ -f "$site_out/robots.txt" ]; then
  cp "$site_out/robots.txt" "$assembly_out/robots.txt"
fi

# ---------------------------------------------------------------------------
# 4. One Pagefind pass over the assembled tree, so search spans the shell,
# every Sphinx/DocC-rendered port and (once wired up) the Astro-rendered
# ones alike — Pagefind indexes rendered HTML and does not care which tool
# produced which page.
# ---------------------------------------------------------------------------

if [ "$skip_pagefind" -eq 0 ]; then
  # One index per locale, not one for the default locale's tree. Every page
  # carries a search chip, so a locale with no index of its own had a control
  # that fetched a directory nothing wrote — and because that fetch happens in
  # the browser, no link check or build step could see it fail. The port trees
  # live under the default locale, so that pass still covers them.
  #
  # Separate indexes rather than one shared one: Pagefind stems by language,
  # and a single index would stem Japanese pages with English rules. The
  # placeholders carry data-pagefind-ignore, so a locale's index holds what is
  # really written in it.
  for index_locale in $(list_locales); do
    [ -d "$assembly_out/$index_locale" ] || continue
    log "indexing $assembly_out/$index_locale with Pagefind"
    (cd "$site_dir" && pnpm exec pagefind --site "$assembly_out/$index_locale")
  done
else
  log "skipping Pagefind (--skip-pagefind)"
fi

# ---------------------------------------------------------------------------
# Summary
# ---------------------------------------------------------------------------

# ---------------------------------------------------------------------------
# Reconcile the manifest against what was actually assembled.
#
# gen-versions.mjs derives candidates from git refs; this trims them to the
# prefixes that exist in the output tree, so the switcher never offers a
# version that would 404. A port without a version tree gets an empty list:
# it has no /<port>/<version>/ prefix at all, so there is nothing to keep.
# ---------------------------------------------------------------------------
LIBTMUX_DOCS_OUT="$site_out" \
LIBTMUX_DOCS_UNVERSIONED="$(list_ports | awk -F'|' '$3 != "versioned" { printf "%s ", $1 }')" \
node -e '
  const fs = require("node:fs"), path = require("node:path")
  const out = process.env.LIBTMUX_DOCS_OUT
  const file = path.join(out, "versions.json")
  const m = JSON.parse(fs.readFileSync(file, "utf8"))
  const UNVERSIONED = new Set(process.env.LIBTMUX_DOCS_UNVERSIONED.split(" ").filter(Boolean))
  let dropped = 0
  for (const [port, entries] of Object.entries(m.ports)) {
    // No local version tree at all; an empty list keeps any consumer of the
    // manifest from linking into one. The list comes from ports.ts rather
    // than a second copy of the slugs, which is what it was: a literal
    // `new Set(["rs","go","java"])` that nothing checked against the type.
    if (UNVERSIONED.has(port)) { m.ports[port] = []; continue }
    const kept = entries.filter((e) => {
      if (fs.existsSync(path.join(out, port, e.slug, "index.html"))) return true
      dropped++
      return false
    })
    m.ports[port] = kept
    if (!kept.some((e) => e.slug === m.defaultVersion[port]) && kept.length) {
      m.defaultVersion[port] = kept[0].slug
    }
  }
  fs.writeFileSync(file, JSON.stringify(m, null, 2) + "\n")
  if (dropped) console.error(`  trimmed ${dropped} unpublished version entries from versions.json`)
'

printf '\n%-8s %-8s %-14s %-10s %s\n' "PORT" "VERSION" "MODE" "STATUS" "REASON"
had_failure=0
for row in "${summary_rows[@]}"; do
  IFS='|' read -r r_slug r_version r_mode r_status r_reason <<<"$row"

  printf '%-8s %-8s %-14s %-10s %s\n' "$r_slug" "$r_version" "$r_mode" "$r_status" "$r_reason"
  [ "$r_status" = "failed" ] && had_failure=1
done
printf '\nAssembled site: %s\n' "$out_dir"
printf 'Shell builds: %d cached, %d built\n' \
  "$(grep -c '^shell-hit$' "$cache_stats" || true)" \
  "$(grep -c '^shell-miss$' "$cache_stats" || true)"
printf 'References:   %d cached, %d built\n' \
  "$(grep -c '^ref-hit$' "$cache_stats" || true)" \
  "$(grep -c '^ref-miss$' "$cache_stats" || true)"

if [ "$had_failure" -eq 1 ]; then
  warn "one or more reference generators failed (toolchain present, build broke) — see per-port .log files above"
  exit 1
fi

log "publishing inventories from assembled pages"
node "$script_dir/publish-inventories.mjs" "$site_out" "$LIBTMUX_DOCS_PORT_ROOT/"

# Only here is a whole-site link check meaningful. Every `/py/latest/` path is
# written by a different `astro build`, so any single build reports thousands
# of them missing and is right to; the assembly is the first moment all of
# them exist at once.
#
# A broken link from a page this repo generates fails the assembly. One from a
# vendored generator's own output is reported and does not, because we cannot
# fix Sphinx's genindex from here.
#
# That used to be a blanket warning, excused as "upstream output this repo
# does not control". True of Sphinx and docfx; never true of /reference/,
# which this repo generates — so the one class worth failing on was precisely
# the class being excused, and 52 broken links accumulated under it.
vendored_args=()
while IFS='|' read -r slug _name _versioned renderer _rest; do
  # 'astro' renders through this repo's own shell and is ours to get right.
  # 'sphinx' and 'native-skinned' emit their own HTML, links and anchors.
  case "$renderer" in
    sphinx | native-skinned) ;;
    *) continue ;;
  esac
  for version in "${versions[@]}"; do
    # The native tree alone, not the whole port: this repo's own reference
    # now lives under `$slug/$version/reference/`, and excusing the port
    # would excuse the one class of link worth failing on.
    vendored_args+=(--vendored "${LIBTMUX_DOCS_LOCALES_ROOT#/}/$locale/$slug/$version/api")
  done
done < <(list_ports)

printf '\n'
# A `--ports` build is partial by construction, and the link checker reads the
# whole tree: every port NOT built is missing, and the port switcher on every
# page links to all of them. A single-port run reports ~82,000 broken links,
# none of them real, which drowns the ones that would be. Skipped rather than
# scoped, because a built port's pages legitimately link into the trees that
# were not built — there is no honest subset to check.
#
# Said out loud rather than silently: a run that checks nothing must not read
# like a run that found nothing.
ignored_locale_args=()
for skipped_locale in "${skipped_locales[@]}"; do
  ignored_locale_args+=(--ignore-target-prefix "${LIBTMUX_DOCS_LOCALES_ROOT#/}/$skipped_locale")
done
if [ -n "$ports_filter" ]; then
  log "skipping the link check: --ports built a partial tree, so cross-port links cannot resolve"
elif ! node "$(dirname "$0")/check-links.mjs" "$out_dir" --all "${vendored_args[@]}" ${ignored_locale_args[@]+"${ignored_locale_args[@]}"}; then
  printf 'build-site: broken internal links from pages this repo generates (see the list above)\n' >&2
  exit 1
fi

# Run identity lives in a separate artifact; these bytes remain identical on
# a rerun of the same clean inputs. Full local assemblies have no source claim.
if [ -f "$scratch/build-inputs.json" ]; then
  # Resolved state is in no commit, so the tree carries the copy it was built from.
  [ -z "${LIBTMUX_DOCS_REGISTRY:-}" ] ||
    cp "$LIBTMUX_DOCS_REGISTRY" "$site_out/$LIBTMUX_DOCS_PORT/$LIBTMUX_DOCS_VERSION/registry.json"
  node "$script_dir/publication-provenance.mjs" record \
    "$site_out/$LIBTMUX_DOCS_PORT/$LIBTMUX_DOCS_VERSION" "$scratch/build-inputs.json"
fi
