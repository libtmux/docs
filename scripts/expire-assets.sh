#!/usr/bin/env bash
# Remove the assets that no publish has sent for 30 days.
#
# A page names its styles and scripts by content hash, and a publish leaves the
# older ones for a reader who still holds the page before it. An S3 lifecycle
# rule cannot clear them: it goes by age alone, and a port that has not
# published for a month still uses files that old. Every publish sends all of
# its assets again (skip-unchanged.mjs), so an old date on a file that this
# build does not hold means that no page needs it.
#
# Sourced by `publish-root.sh` and `publish-tree.sh`, which call it once the
# pages of the build have replaced the ones before them.

# expire_assets DIR FOLDER
# Remove from FOLDER, an `_astro` folder of $BUCKET, each old file DIR lacks.
expire_assets() {
  local dir=${1%/} folder=${2%/}/ since listing key
  local old=()
  since=$(date -u -d '30 days ago' +%Y-%m-%dT%H:%M:%SZ)
  listing=$(aws s3api list-objects-v2 --bucket "$BUCKET" --prefix "$folder" \
    --query "Contents[?LastModified<'$since'].[Key]" --output text)
  # A folder with nothing in it lists as `None`.
  while IFS= read -r key; do
    if [[ "$key" == "$folder"* && ! -e "$dir/${key#"$folder"}" ]]; then
      old+=(--include "${key#"$folder"}")
    fi
  done <<< "$listing"
  if ((${#old[@]})); then
    aws s3 rm "s3://$BUCKET/$folder" --recursive --exclude '*' "${old[@]}"
  fi
}
