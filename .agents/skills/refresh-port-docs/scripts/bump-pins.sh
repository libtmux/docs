#!/usr/bin/env bash
# Point port callers at a new libtmux/docs commit, one branch per clone.
#
# Usage: bump-pins.sh <old-sha> <new-sha> <message-file> <clone>[:<base>]...
#
# For each clone: fetch <base> (default: the remote's default branch), create
# ci/bump-docs-pin-<new8> from it, replace every <old-sha> in
# .github/workflows/docs.yml with <new-sha>, and commit with <message-file>.
# It stops at the first clone where the file does not name <old-sha>, where
# the counts before and after differ, or where any other file changed. It
# then lists other files that still name <old-sha> or link libtmux/docs at
# another commit, for a hand edit. It does not push. Use disposable clones,
# never a maintainer's checkout.
set -euo pipefail
[[ $# -ge 4 ]] || { sed -n 2,13p "$0" >&2; exit 2; }
old=$1 new=$2 message=$3
shift 3
for sha in "$old" "$new"; do
  [[ "$sha" =~ ^[0-9a-f]{40}$ ]] || { echo "not a full commit SHA: $sha" >&2; exit 2; }
done
[[ -s "$message" ]] || { echo "empty or missing message file: $message" >&2; exit 2; }
message=$(realpath "$message")
branch="ci/bump-docs-pin-${new:0:8}"
for spec in "$@"; do
  dir=${spec%%:*}
  base=${spec#*:}
  [[ "$base" == "$spec" ]] && base=$(git -C "$dir" remote show origin | awk '/HEAD branch/ {print $3}')
  git -C "$dir" fetch -q origin "$base"
  git -C "$dir" checkout -q -B "$branch" "origin/$base"
  file="$dir/.github/workflows/docs.yml"
  count=$(grep -c "$old" "$file" || true)
  [[ "$count" -ge 1 ]] || { echo "$dir: docs.yml does not pin $old" >&2; exit 1; }
  sed -i "s/$old/$new/g" "$file"
  [[ $(grep -c "$old" "$file" || true) -eq 0 && $(grep -c "$new" "$file") -eq "$count" ]] \
    || { echo "$dir: replaced a different number of pins than it found" >&2; exit 1; }
  [[ $(git -C "$dir" diff --name-only) == .github/workflows/docs.yml ]] \
    || { echo "$dir: files other than docs.yml changed" >&2; exit 1; }
  git -C "$dir" commit -q -a -F "$message"
  printf '%s\tbase=%s\tpins=%s\t%s\n' "$dir" "$base" "$count" "$(git -C "$dir" log -1 --format=%h)"
  # Some ports check other copies of the pin against docs.yml. Changelog history keeps the old one.
  others=$(git -C "$dir" grep -noE "$old|libtmux/docs/(blob|tree)/[0-9a-f]{40}" -- ':!CHANGELOG*' ':!CHANGES*' \
    | grep -v "/$new" | cut -d: -f1 | sort -u | paste -sd' ' - || true)
  [[ -z "$others" ]] || echo "$dir: also names another docs commit; move these by hand: $others" >&2
done
