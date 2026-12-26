#!/usr/bin/env bash
# SPIKE. What `npx @libtmux/docs build` would do inside a port repository: unpack the renderer outside node_modules,
# install its locked dependencies, lay the port's docs over it, and run the normal build.
#   libtmux-docs.sh RENDERER_TGZ SLUG DOCS_ROOT CACHE OUT ENV_FILE [everyone]
# DOCS_ROOT holds SLUG's folder and every other port's libtmux-docs.toml; "everyone" also lays their data over it.
set -euo pipefail
tgz=$1 slug=$2 docs=$3 cache=$4 out=$5 envfile=$6 data=${7:-$2}
here=$(cd "$(dirname "$0")" && pwd)
mkdir -p "$cache" && tar -xzf "$tgz" -C "$cache"
(cd "$cache" && git init -q && pnpm install --frozen-lockfile --prefer-offline)
node "$here/port-docs.mjs" join "$cache" "$docs" "$([ "$data" = everyone ] && echo all || echo "$data")"
[ ! -d "$docs/$slug/overrides" ] || cp -r "$docs/$slug/overrides/." "$cache/site/src/"
(cd "$cache" && git add -A && git -c user.name=spike -c user.email=spike@invalid commit -qm renderer)
env -i bash "$envfile" "$cache" "$out"
