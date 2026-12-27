#!/usr/bin/env bash
# Which source one event builds a port's docs from, and whether it publishes
# them: the identity job of .github/workflows/port-docs.yml.
#
# A port has one published tree, built from its default branch. A pull
# request's preview, pr-N, is the only other thing there is to build.
#
# - A pull request builds the merge commit GitHub tests, as `latest`, and
#   publishes nothing by default. A caller with preview hosting may opt in
#   to publishing same-repository PRs as pr-N; forks remain build-only.
#   Rust and Lean use the exact PR head. Rust joins the native archive
#   proof of that source. Lean readers install that commit with Lake and
#   follow links to the same files. Other ports retain the merge commit.
#   This workflow does not restore or save a cross-run dependency cache.
# - A push to the default branch publishes.
# - A release tag publishes too, from the default branch and not from the tag:
#   the pages do not change, and their install commands name the new release.
# - A dispatch builds the source its input names, or the default branch.
#   A Lua PR dispatch with previews enabled verifies the requested PR and
#   builds its pinned merge commit. Forks remain build-only.
# - A schedule builds the source its input names and never publishes: the
#   docs repository's port-heads.yml builds each port's head this way.
#
# Reads the event from the environment and writes source_ref, matrix and
# should_publish to $GITHUB_OUTPUT.
set -euo pipefail

version=latest
kind=trunk
publish=false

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
      [[ "${PR_NUMBER:-}" =~ ^[1-9][0-9]*$ ]] || {
        echo 'preview requires a numeric pull request number' >&2
        exit 1
      }
      version="pr-$PR_NUMBER"
      kind='pr'
      [[ "${SAME_REPOSITORY_PR:-false}" == true ]] && publish=true
    fi
    ;;
  push)
    if [[ "$REF_TYPE" == tag ]]; then
      source_ref="refs/heads/$DEFAULT_BRANCH"
    elif [[ "$REF_NAME" == "$DEFAULT_BRANCH" ]]; then
      source_ref="$SHA"
    else
      echo "unsupported documentation branch: $REF_NAME" >&2
      exit 1
    fi
    publish=true
    ;;
  workflow_dispatch | schedule)
    [[ "$EVENT" == workflow_dispatch || "${INPUT_PUBLISH:-false}" != true ]] || {
      echo 'a scheduled build cannot publish' >&2
      exit 1
    }
    source_ref="${INPUT_SOURCE_REF:-refs/heads/$DEFAULT_BRANCH}"
    publish=${INPUT_PUBLISH:-false}
    case "${INPUT_VERSION:-latest}" in
      latest) ;;
      pr-*)
        [[ "$EVENT" == workflow_dispatch && "${PORT:-}" == lua && "${PUBLISH_PREVIEWS:-false}" == true &&
          "${GITHUB_REPOSITORY:-}" == libtmux/libtmux-lua && "${SOURCE_REPOSITORY:-}" == "$GITHUB_REPOSITORY" ]] || {
          echo "only a Lua dispatch may build $INPUT_VERSION" >&2
          exit 1
        }
        preview=$(bash "$(dirname "$0")/lua-preview-source.sh" "$INPUT_VERSION" "$source_ref")
        source_ref=$(jq -r '.merge' <<< "$preview")
        [[ $(jq -r '.sameRepository' <<< "$preview") == true ]] || publish=false
        version="$INPUT_VERSION"
        kind='pr'
        ;;
      *) echo "a port is built as latest or pr-N, not $INPUT_VERSION" >&2; exit 1 ;;
    esac
    ;;
  *)
    echo "unsupported event: $EVENT" >&2
    exit 1
    ;;
esac

matrix=$(jq -cn --arg version "$version" --arg kind "$kind" --argjson publish "$publish" \
  '{include: [{version: $version, kind: $kind, publish: $publish}]}')
{
  echo "source_ref=$source_ref"
  echo "matrix=$matrix"
  echo "should_publish=$publish"
} >> "$GITHUB_OUTPUT"
jq . <<< "$matrix"
