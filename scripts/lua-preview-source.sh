#!/usr/bin/env bash
# Resolve an open Lua PR's GitHub test merge for a manual preview. The builder
# and publisher call this independently so an older artifact cannot be reused
# after the PR closes or its test merge changes.
set -euo pipefail

version=$1
source_ref=$2
repository=libtmux/libtmux-lua

[[ "$version" =~ ^pr-([1-9][0-9]*)$ ]] || {
  echo '::error::a manual Lua preview requires version pr-N' >&2
  exit 1
}
number=${BASH_REMATCH[1]}
merge_ref="refs/pull/$number/merge"
[[ "$source_ref" == "$merge_ref" || "$source_ref" =~ ^[0-9a-f]{40}$ ]] || {
  echo "::error::source-ref must be $merge_ref or its exact commit SHA" >&2
  exit 1
}

# Both endpoints are public for Lua. The reusable callers need no new token permissions.
github_get() {
  curl --fail --silent --show-error --connect-timeout 10 --max-time 30 \
    --header 'Accept: application/vnd.github+json' --header 'Cache-Control: no-cache' \
    "https://api.github.com/repos/$repository/$1"
}

pull=$(github_get "pulls/$number" | jq -ces --arg number "$number" --arg repo "$repository" '
  def sha: type == "string" and test("^[0-9a-f]{40}$");
  select(length == 1) | .[0] | select(
    (.number | type == "number" and tostring == $number) and
    .state == "open" and .mergeable == true and .base.repo.full_name == $repo and
    (.head.repo.full_name | type == "string" and length > 0) and
    (.head.sha | sha) and (.base.sha | sha) and (.merge_commit_sha | sha)
  ) | {merge: .merge_commit_sha, head: .head.sha, base: .base.sha, sameRepository: (.head.repo.full_name == $repo)}
') || {
  echo "::error::cannot verify an open, mergeable Lua PR $number" >&2
  exit 1
}

merge=$(jq -r '.merge' <<< "$pull")
[[ "$source_ref" == "$merge_ref" || "$source_ref" == "$merge" ]] || {
  echo "::error::source-ref differs from Lua PR $number's current tested merge" >&2
  exit 1
}

# GitHub can report the previous merge while it recomputes one for a new head
# or base. Verify both parents before accepting the reported merge.
github_get "git/commits/$merge" | jq -es --argjson pull "$pull" '
  length == 1 and (.[0] | .sha == $pull.merge and [.parents[].sha] == [$pull.base, $pull.head])
' > /dev/null || {
  echo "::error::Lua PR $number has no tested merge of its current base and head" >&2
  exit 1
}

jq -c '{merge, sameRepository}' <<< "$pull"
