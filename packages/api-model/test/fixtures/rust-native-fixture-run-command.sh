(
  set -eu
  reader=$(cargo build --quiet --message-format=json | python3 -c 'import json, sys; print(next(a["executable"] for a in map(json.loads, sys.stdin) if a.get("executable")))')
  fixture=$(cargo metadata --format-version 1 | python3 -c 'import json, sys; print(next(p["manifest_path"] for p in json.load(sys.stdin)["packages"] if p["name"] == "libtmux-blocking"))')
  cargo run --quiet --manifest-path "$fixture" --features test-support --example reader_fixture -- "$reader"
)
