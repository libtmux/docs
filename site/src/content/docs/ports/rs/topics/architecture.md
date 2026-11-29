---
port: rs
route: topics/architecture
title: Architecture
description: Locate operations, distinguish snapshots from live commands, and find their implementation.
sidebar:
  label: Architecture
  group: Topics
  order: 2
tableOfContents: true
---

A server handle selects a tmux server. Object IDs select sessions, windows, and
panes within it. For the object hierarchy and stable IDs, start with [Server,
session, window, pane](/concepts/server-session-window-pane/).

<a id="where-behavior-lives-on-the-object-or-through-the-server"></a>

## Calling operations

Session, window, and pane handles carry their ID and server context. Call an
operation on the object you want to change. The examples below send input and
kill that pane.

```rust
pane.send_line("echo hi").await?;
pane.kill().await?; // consumes the handle: see Context managers
```

<a id="a-generated-data-table-under-a-hand-written-surface"></a>

## Reading tmux fields

Object IDs become tmux targets (`-t`). Format variables (`#{...}`) provide
the state returned by tmux.

The format catalogue records each token's tmux name, required context, first
supported release, decoder, and handling of empty values. Released `libtmux`
0.1.2 keeps it in [`formats.rs`][released-formats] and decodes captured fields
in [`snapshot.rs`][released-snapshots]. The native split shares the
[`libtmux-core` catalogue][native-formats] and
[`snapshot` decoders][native-snapshots] between both clients.

Handle accessors such as `Pane.current_command` return `Option<T>` when a
value can be absent. Typed field queries return `Availability`, which also
distinguishes an unsupported field from an absent value. See
[Format-token fields](../format-tokens/) for field availability.

<a id="module-layout-by-port"></a>

## Source layout

Released `libtmux` 0.1.2 defines its asynchronous `Server`, `Session`, `Window`,
and `Pane` in [`crates/libtmux/src/`][released-source], with additional
operations in each object's subdirectory.

In the native split, [`libtmux-core`][native-core] owns shared values,
snapshots, [option schemas][native-options], and [hook values][native-hooks].
[`libtmux-blocking`][native-blocking] and [`libtmux-tokio`][native-tokio] own
their handles, I/O, and per-object [options and hooks](../options-and-hooks/)
methods. The `libtmux` facade exports the `blocking` and `tokio` namespaces;
enable `tokio` for the asynchronous calls above. The
[architecture decision][architecture-decision] explains those boundaries.

Workspaces and the MCP server are separate crates under
`crates/tmux-workspace/` and `crates/tmux-mcp/`.

[released-formats]: https://github.com/libtmux/libtmux-rs/blob/15cfa2b1845d9894c93d8025d8b83e75d756f073/crates/libtmux/src/formats.rs
[released-snapshots]: https://github.com/libtmux/libtmux-rs/blob/15cfa2b1845d9894c93d8025d8b83e75d756f073/crates/libtmux/src/snapshot.rs
[released-source]: https://github.com/libtmux/libtmux-rs/tree/15cfa2b1845d9894c93d8025d8b83e75d756f073/crates/libtmux/src
[native-formats]: https://github.com/libtmux/libtmux-rs/blob/8d2cbe49439bdfa58336919d75f8876811e779a6/crates/libtmux-core/src/formats/catalog.rs
[native-snapshots]: https://github.com/libtmux/libtmux-rs/blob/8d2cbe49439bdfa58336919d75f8876811e779a6/crates/libtmux-core/src/snapshot.rs
[native-core]: https://github.com/libtmux/libtmux-rs/tree/8d2cbe49439bdfa58336919d75f8876811e779a6/crates/libtmux-core/src
[native-options]: https://github.com/libtmux/libtmux-rs/blob/8d2cbe49439bdfa58336919d75f8876811e779a6/crates/libtmux-core/src/options.rs
[native-hooks]: https://github.com/libtmux/libtmux-rs/blob/8d2cbe49439bdfa58336919d75f8876811e779a6/crates/libtmux-core/src/hooks.rs
[native-blocking]: https://github.com/libtmux/libtmux-rs/tree/8d2cbe49439bdfa58336919d75f8876811e779a6/crates/libtmux-blocking/src
[native-tokio]: https://github.com/libtmux/libtmux-rs/tree/8d2cbe49439bdfa58336919d75f8876811e779a6/crates/libtmux-tokio/src
[architecture-decision]: https://github.com/libtmux/libtmux-rs/blob/e04faf678cb3fe68fba2b1ec67affc0f76e8378c/crates/libtmux/docs/adr/0001-native-blocking-and-tokio.md
