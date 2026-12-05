#!/usr/bin/env bash
# Which versions of a port's docs one event builds, and which of them it
# publishes: the identity job of .github/workflows/port-docs.yml.
#
# - A pull request builds `latest` from the merge commit GitHub tests, and
#   publishes nothing by default. A caller with preview hosting may opt in
#   to publishing same-repository PRs under pr-N; forks remain build-only.
#   Rust and Lean use the exact PR head. Rust joins the native archive
#   proof of that source. Lean readers install that commit with Lake and
#   follow links to the same files. Other ports retain the merge commit.
#   This workflow does not restore or save a cross-run dependency cache.
# - A push to the default branch publishes `latest`. It is the default version
#   only until the port's first final release: from then on the newest final
#   release tag is, and a push to trunk must not take the default back. TAGS
#   lists the port's tags, one per line.
# - An opted-in Lua maintenance branch publishes its own nondefault `vN.x`.
#   A manual maintenance build must select that same branch.
# - A release tag publishes its version alone, plus `next` for a prerelease.
#   A final release is the default only when no newer final release tag
#   exists, so a backport tag never takes the default from a newer release.
#   TAG_PREFIX is stripped first, so libtmux-rs's `libtmux@v0.1.0` publishes
#   `v0.1.0`.
# - A dispatch publishes exactly what its inputs name, at any ref.
#   A Lua PR dispatch with previews enabled verifies the requested PR and
#   builds its pinned merge commit. Forks remain build-only.
# - A schedule builds exactly what its inputs name and never publishes: the
#   docs repository's port-heads.yml builds each port's head this way.
#
# Reads the event from the environment and writes source_ref, matrix and
# should_publish to $GITHUB_OUTPUT.
set -euo pipefail

entry() {
  jq -cn --arg version "$1" --arg kind "$2" --argjson isDefault "$3" \
    --arg resolvesTo "$4" --argjson publish "$5" \
    '{version: $version, kind: $kind, isDefault: $isDefault, resolvesTo: $resolvesTo, publish: $publish}'
}

slug='^[A-Za-z0-9][A-Za-z0-9._-]*$'
maintenance='^v[0-9]+\.x$'

# The final release versions in TAGS, prefix stripped. Any letter after the
# leading v marks a prerelease, whatever the grammar: 0.1.0-alpha.1, 0.62.0a1,
# 0.1.0.alpha.1, 0.1.0alpha1.
final_versions() {
  local name version
  while IFS= read -r name; do
    [[ "$name" == "$TAG_PREFIX"* ]] || continue
    version="${name#"$TAG_PREFIX"}"
    if [[ "$version" =~ ^v?[0-9]+\.[0-9]+ && ! "${version#v}" =~ [A-Za-z] ]]; then
      printf '%s\n' "$version"
    fi
  done <<< "${TAGS:-}"
}

case "$EVENT" in
  pull_request)
    source_ref="$SHA"
    if [[ "${PORT:-}" == rs || "${PORT:-}" == lean ]]; then
      [[ "${PR_HEAD_SHA:-}" =~ ^[a-f0-9]{40}$ ]] || {
        language=Rust
        if [[ "$PORT" == lean ]]; then language=Lean; fi
        echo "$language pull request requires its exact head SHA" >&2
        exit 1
      }
      source_ref="$PR_HEAD_SHA"
    fi
    if [[ "${PUBLISH_PREVIEWS:-false}" == true ]]; then
      [[ "${PR_NUMBER:-}" =~ ^[0-9]+$ ]] || {
        echo 'preview requires a numeric pull request number' >&2
        exit 1
      }
      publish=false
      [[ "${SAME_REPOSITORY_PR:-false}" == true ]] && publish=true
      entries=$(entry "pr-$PR_NUMBER" pr false '' "$publish")
    else
      entries=$(entry latest trunk false '' false)
    fi
    ;;
  push)
    source_ref="$SHA"
    if [[ "$REF_TYPE" == tag ]]; then
      [[ "$REF_NAME" == "$TAG_PREFIX"* ]] || {
        echo "tag $REF_NAME does not start with $TAG_PREFIX" >&2
        exit 1
      }
      version="${REF_NAME#"$TAG_PREFIX"}"
      [[ "$version" =~ ^v?[0-9]+\.[0-9]+ && "$version" =~ $slug ]] || {
        echo "unsupported release tag: $REF_NAME" >&2
        exit 1
      }
      if [[ "${version#v}" =~ [A-Za-z] ]]; then
        entries=$(entry "$version" tag false '' true)
        entries+=$'\n'$(entry next alias false "$version" true)
      else
        # Newest by version order among every final tag and this one.
        newest=$(printf '%s\n%s\n' "$(final_versions)" "$version" | sed '/^$/d; s/^v//' | sort -V | tail -n 1)
        is_default=false
        [[ "${version#v}" == "$newest" ]] && is_default=true
        entries=$(entry "$version" tag "$is_default" '' true)
      fi
    elif [[ "$REF_NAME" == "$DEFAULT_BRANCH" ]]; then
      default=true
      [[ -n "$(final_versions)" ]] && default=false
      entries=$(entry latest trunk "$default" '' true)
    elif [[ "${PUBLISH_LUA_MAINTENANCE_BRANCHES:-false}" == true && "$REF_TYPE" == branch && "$REF_NAME" =~ $maintenance ]]; then
      entries=$(entry "$REF_NAME" branch false '' true)
    else
      echo "unsupported documentation branch: $REF_NAME" >&2
      exit 1
    fi
    ;;
  workflow_dispatch | schedule)
    [[ "$EVENT" == workflow_dispatch || "${INPUT_PUBLISH:-false}" != true ]] || {
      echo 'a scheduled build cannot publish' >&2
      exit 1
    }
    source_ref="$INPUT_SOURCE_REF"
    [[ -n "$source_ref" ]] || {
      echo 'a dispatch requires source-ref' >&2
      exit 1
    }
    [[ "$INPUT_VERSION" =~ $slug ]] || {
      echo "invalid version slug: $INPUT_VERSION" >&2
      exit 1
    }
    case "$INPUT_KIND" in
      pr)
        [[ "$EVENT" == workflow_dispatch && "${PORT:-}" == lua && "${PUBLISH_PREVIEWS:-false}" == true &&
          "${GITHUB_REPOSITORY:-}" == libtmux/libtmux-lua && "${SOURCE_REPOSITORY:-}" == "$GITHUB_REPOSITORY" ]] || {
          echo "invalid version-kind: $INPUT_KIND" >&2
          exit 1
        }
        [[ "${INPUT_DEFAULT:-false}" == false ]] || {
          echo 'PR previews cannot be defaults' >&2
          exit 1
        }
        ;;
      trunk | tag | alias) ;;
      branch)
        [[ "$EVENT" == workflow_dispatch && "${PUBLISH_LUA_MAINTENANCE_BRANCHES:-false}" == true ]] || {
          echo 'invalid version-kind: branch' >&2
          exit 1
        }
        [[ "$INPUT_VERSION" =~ $maintenance && "${INPUT_DEFAULT:-false}" == false &&
          ( "$source_ref" == "$INPUT_VERSION" || "$source_ref" == "refs/heads/$INPUT_VERSION" ) ]] || {
          echo 'Lua maintenance dispatch requires the matching vN.x branch and a nondefault version' >&2
          exit 1
        }
        source_ref="refs/heads/$INPUT_VERSION"
        ;;
      *) echo "invalid version-kind: $INPUT_KIND" >&2; exit 1 ;;
    esac
    if [[ "$INPUT_KIND" == alias && -z "$INPUT_RESOLVES_TO" ]]; then
      echo 'an alias requires resolves-to' >&2
      exit 1
    fi
    if [[ "$INPUT_KIND" != alias && -n "$INPUT_RESOLVES_TO" ]]; then
      echo 'resolves-to applies only to aliases' >&2
      exit 1
    fi
    publish=${INPUT_PUBLISH:-false}
    if [[ "$INPUT_KIND" == pr ]]; then
      preview=$(bash "$(dirname "$0")/lua-preview-source.sh" "$INPUT_VERSION" "$source_ref")
      source_ref=$(jq -r '.merge' <<< "$preview")
      [[ $(jq -r '.sameRepository' <<< "$preview") == true ]] || publish=false
    fi
    entries=$(entry "$INPUT_VERSION" "$INPUT_KIND" "${INPUT_DEFAULT:-false}" "$INPUT_RESOLVES_TO" "$publish")
    ;;
  *)
    echo "unsupported event: $EVENT" >&2
    exit 1
    ;;
esac

matrix=$(jq -cs '{include: .}' <<< "$entries")
{
  echo "source_ref=$source_ref"
  echo "matrix=$matrix"
  echo "should_publish=$(jq -r 'any(.include[]; .publish)' <<< "$matrix")"
} >> "$GITHUB_OUTPUT"
jq . <<< "$matrix"
