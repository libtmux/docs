#!/usr/bin/env bash
#
# Publish one locale's assembled shell to the documentation bucket.
#
# A file rather than a `run:` block in `.github/workflows/deploy-shell.yml`,
# because three readers need this text and only one of them is the deploy:
# `check-publish` exercises it against the artifact without uploading, and
# `site/test/publish-prefixes.test.ts` drives it with a recording `aws`. Both
# used to re-extract the block by splitting the workflow on a step name and a
# ten-space indent, so renaming or reindenting the step would have left them
# exercising a truncated script rather than failing.
#
# It ships inside the publication metadata artifact, so `publish-root` still
# runs without a checkout of its own: the script it runs is the one carried by
# the commit that built the tree it is publishing.
#
# Reads BUCKET, LOCALE and RUNNER_TEMP, and the metadata files beside `dist/`.
# Its sibling `large-json.sh` ships beside it, in the repository and in that
# artifact.

set -euo pipefail
export AWS_MAX_CONCURRENT_REQUESTS="${AWS_MAX_CONCURRENT_REQUESTS:-64}"
# shellcheck source=large-json.sh
. "$(dirname "${BASH_SOURCE[0]}")/large-json.sh"
# Filled by `large_json_excludes` before each copy and sync.
large_json_args=()
locale="${LOCALE:?LOCALE is required}"
# The artifact declares the shell-owned ports, products and paths. Missing
# metadata must never turn a reserved port into an unrestricted sync.
for metadata in reserved-prefixes.txt reserved-products.txt shell-paths.json; do
  if [[ ! -s "$metadata" ]]; then
    echo "::error::$metadata is missing or empty" >&2
    exit 1
  fi
done
mapfile -t reserved < reserved-prefixes.txt
mapfile -t products < reserved-products.txt
if ! jq -e '.schema == 1 and (.locale | type == "string") and (.directories | type == "array") and (.files | type == "array") and (all(.directories[], .files[]; type == "string"))' shell-paths.json > /dev/null; then
  echo '::error::invalid shell-paths.json ownership metadata' >&2
  exit 1
fi
port_locale=$(jq -r '.locale' shell-paths.json)
mapfile -t shell_dirs < <(jq -r '.directories[]' shell-paths.json)
mapfile -t shell_files < <(jq -r '.files[]' shell-paths.json)
# Ports that publish their own `api/`. Absent rather than empty means an
# artifact older than this check, which must not pass as "none of them".
if ! jq -e 'has("nativeApi") and has("portTrees")' shell-paths.json > /dev/null; then
  echo "::error::shell-paths.json does not declare nativeApi and portTrees" >&2
  exit 1
fi
mapfile -t native_api < <(jq -r '.nativeApi[]' shell-paths.json)
mapfile -t port_trees < <(jq -r '.portTrees[]' shell-paths.json)
for name in "${reserved[@]}" "${products[@]}" "$port_locale"; do
  if [[ ! "$name" =~ ^[a-z][a-z0-9-]*$ ]]; then
    echo "::error::invalid ownership name '$name'" >&2
    exit 1
  fi
done
reserved+=(manifest)
for owner in "${native_api[@]}" "${port_trees[@]}"; do
  known=false
  for candidate in "${reserved[@]}"; do
    [[ "$owner" == "$candidate" ]] && known=true && break
  done
  if [[ "$known" == false || "$owner" == manifest ]]; then
    echo "::error::unknown port ownership entry '$owner'" >&2
    exit 1
  fi
done
shopt -s nullglob dotglob globstar
# Validate the entire artifact before the first AWS operation.
# Following links could publish files outside the validated subtree.
for entry in dist dist/**; do
  if [[ -L "$entry" ]]; then
    echo "::error::symlink in publication artifact: $entry" >&2
    exit 1
  fi
done
for path in "${shell_dirs[@]}" "${shell_files[@]}"; do
  if [[ ! "$path" =~ ^([a-z][a-z0-9-]*)/latest/([a-zA-Z0-9_][a-zA-Z0-9_.-]*)$ ]]; then
    echo "::error::invalid shell-owned path: $path" >&2
    exit 1
  fi
  port=${BASH_REMATCH[1]}
  child=${BASH_REMATCH[2]}
  known=false
  for candidate in "${reserved[@]}"; do
    [[ "$port" == "$candidate" ]] && known=true && break
  done
  if [[ "$known" == false || "$port" == manifest ]]; then
    echo "::error::$path is outside shell-owned paths" >&2
    exit 1
  fi
  for candidate in "${port_trees[@]}"; do
    if [[ "$port" == "$candidate" ]]; then
      echo "::error::$path is published by the $port port itself" >&2
      exit 1
    fi
  done
  # `api` under a port that publishes its own belongs to that port whatever
  # the artifact declares. Under every other port it is this site's redirect
  # to the reference it renders, and refusing it left those URLs at 403.
  if [[ "$child" == api ]]; then
    for candidate in "${native_api[@]}"; do
      [[ "$port" == "$candidate" ]] || continue
      echo "::error::$path is published by the $port port itself" >&2
      exit 1
    done
  fi
done
if [[ "$locale" == "$port_locale" ]]; then
  for path in "${shell_dirs[@]}"; do
    [[ -d "dist/$path" ]] || { echo "::error::missing shell directory: $path" >&2; exit 1; }
  done
  for path in "${shell_files[@]}"; do
    [[ -f "dist/$path" ]] || { echo "::error::missing shell file: $path" >&2; exit 1; }
  done
  for port in "${reserved[@]}"; do
    [[ "$port" == manifest ]] && continue
    owns_tree=false
    for candidate in "${port_trees[@]}"; do
      [[ "$port" == "$candidate" ]] && owns_tree=true && break
    done
    [[ "$owns_tree" == true ]] && continue
    for path in index.html "${products[@]/%//index.html}"; do
      [[ -f "dist/$port/latest/$path" ]] || { echo "::error::missing version entry page: $port/latest/$path" >&2; exit 1; }
    done
  done
fi
dirs=()
reserved_index_dirs=()
version_files=()
for entry in dist/*; do
  name=${entry##*/}
  # `dotglob` is on so that nothing hides from these checks. A dot-entry at the
  # root is not something the assembly writes, and adopting one would sync it
  # to a prefix of its own, so it fails the run instead.
  if [[ "$name" == .* ]]; then
    echo "::error::$entry is a hidden entry at the artifact root" >&2
    exit 1
  fi
  [[ -d "$entry" ]] || continue
  is_reserved=false
  for port in "${reserved[@]}"; do
    [[ "$name" == "$port" ]] && is_reserved=true && break
  done
  if [[ "$is_reserved" == false ]]; then
    dirs+=("$name")
    continue
  fi
  if [[ "$name" == manifest || ! -f "$entry/index.html" ]]; then
    echo "::error::$entry is not a shell-owned port landing tree" >&2
    exit 1
  fi
  for child in "$entry"/*; do
    [[ "$child" == "$entry/index.html" || "$child" == "$entry/index.md" ]] && continue
    if [[ "$child" != "$entry/latest" || ! -d "$child" ]]; then
      echo "::error::$child is outside shell-owned latest paths" >&2
      exit 1
    fi
    for shell_entry in "$child"/*; do
      path=${shell_entry#dist/}
      allowed=false
      if [[ -d "$shell_entry" ]]; then
        for candidate in "${shell_dirs[@]}"; do
          [[ "$path" == "$candidate" ]] && allowed=true && break
        done
        dirs+=("$path")
      elif [[ -f "$shell_entry" ]]; then
        for candidate in "${shell_files[@]}"; do
          [[ "$path" == "$candidate" ]] && allowed=true && break
        done
        version_files+=("$path")
      fi
      if [[ "$allowed" == false ]]; then
        echo "::error::$shell_entry is outside declared shell-owned paths" >&2
        exit 1
      fi
    done
  done
  reserved_index_dirs+=("$name")
done

# Each deleting sync owns one shell subtree, never a locale, port,
# or version root shared with a native documentation publisher.
# A JSON file above CloudFront's compression limit is left out of every copy
# and sync here and published gzip-encoded last (large-json.sh).
# Upload immutable assets before any HTML that refers to them. Copy also
# updates metadata on existing hashes; sync alone skips unchanged objects.
run_pool() {
  local limit="$1"
  local pids=()
  shift
  for pid in "$@"; do
    pids+=("$pid")
    if (( ${#pids[@]} >= limit )); then
      wait "${pids[0]}"
      pids=("${pids[@]:1}")
    fi
  done
  for pid in "${pids[@]}"; do
    wait "$pid"
  done
}

astro_pids=()
for name in "${dirs[@]}"; do
  [[ "${name##*/}" == _astro ]] || continue
  (
    large_json_excludes "dist/$name"
    aws s3 cp "dist/$name/" "s3://$BUCKET/$locale/$name/" \
      --recursive "${large_json_args[@]}" --cache-control "public, max-age=31536000, immutable"
  ) &
  astro_pids+=($!)
done
if (( ${#astro_pids[@]} > 0 )); then
  run_pool 8 "${astro_pids[@]}"
fi

sync_pids=()
for name in "${dirs[@]}"; do
  [[ "${name##*/}" == _astro ]] && continue
  (
    large_json_excludes "dist/$name"
    aws s3 sync "dist/$name/" "s3://$BUCKET/$locale/$name/" \
      --delete "${large_json_args[@]}" --cache-control "public, max-age=0, s-maxage=300"
  ) &
  sync_pids+=($!)
  if (( ${#sync_pids[@]} >= 8 )); then
    wait "${sync_pids[0]}"
    sync_pids=("${sync_pids[@]:1}")
  fi
done
for pid in "${sync_pids[@]}"; do
  wait "$pid"
done

cp_pids=()
drain_cp() {
  while (( ${#cp_pids[@]} >= 16 )); do
    wait "${cp_pids[0]}"
    cp_pids=("${cp_pids[@]:1}")
  done
}
for name in "${reserved_index_dirs[@]}"; do
  aws s3 cp "dist/$name/index.html" "s3://$BUCKET/$locale/$name/index.html" \
    --cache-control "public, max-age=0, s-maxage=300" &
  cp_pids+=($!)
  drain_cp
  # The port home's Markdown twin, which its footer links.
  if [[ -f "dist/$name/index.md" ]]; then
    aws s3 cp "dist/$name/index.md" "s3://$BUCKET/$locale/$name/index.md" \
      --cache-control "public, max-age=0, s-maxage=300" &
    cp_pids+=($!)
    drain_cp
  fi
done
for path in "${version_files[@]}"; do
  large_json_is_large "dist/$path" && continue
  aws s3 cp "dist/$path" "s3://$BUCKET/$locale/$path" \
    --cache-control "public, max-age=0, s-maxage=300" &
  cp_pids+=($!)
  drain_cp
done
for file in dist/*; do
  [[ -f "$file" ]] || continue
  large_json_is_large "$file" && continue
  aws s3 cp "$file" "s3://$BUCKET/$locale/${file##*/}" \
    --cache-control "public, max-age=0, s-maxage=300" &
  cp_pids+=($!)
  drain_cp
done
if [[ "$locale" == "$port_locale" && -f dist/robots.txt ]]; then
  aws s3 cp dist/robots.txt "s3://$BUCKET/robots.txt" \
    --cache-control "public, max-age=0, s-maxage=300" &
  cp_pids+=($!)
fi
for pid in "${cp_pids[@]}"; do
  wait "$pid"
done
# Every key is its path under dist/, whichever loop above covers its parent.
large_json_upload dist "s3://$BUCKET/$locale" "public, max-age=0, s-maxage=300"

# Only the locale crosses into the next step now. The three lists
# that used to be written here fed the per-path invalidation and
# have no other reader.
printf '%s\n' "$locale" > "$RUNNER_TEMP/shell-locale.txt"
