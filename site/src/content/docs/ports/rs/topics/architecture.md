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
in [`snapshot.rs`][released-snapshots]. The native clients share the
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

[`libtmux-core`][native-core] owns shared values,
snapshots, [option schemas][native-options], and [hook values][native-hooks].
The [`libtmux::blocking`][blocking] and [`libtmux::tokio`][tokio] clients
own their handles, I/O and [options and hooks](../options-and-hooks/).
Enable `tokio` for the asynchronous calls above. That client's handles are
`tokio::Server`, `tokio::Session`, `tokio::Window`, and `tokio::Pane`. The [application crate][native-app]
contains both clients in the unified layout. In the 0.2.0 split-crate release,
the [blocking package][native-blocking] and [Tokio package][native-tokio]
contain the implementations.

Workspaces and the MCP server are separate crates under
`crates/tmux-workspace/` and `crates/tmux-mcp/`.

[released-formats]: https://github.com/libtmux/libtmux-rs/blob/15cfa2b1845d9894c93d8025d8b83e75d756f073/crates/libtmux/src/formats.rs
[released-snapshots]: https://github.com/libtmux/libtmux-rs/blob/15cfa2b1845d9894c93d8025d8b83e75d756f073/crates/libtmux/src/snapshot.rs
[released-source]: https://github.com/libtmux/libtmux-rs/tree/15cfa2b1845d9894c93d8025d8b83e75d756f073/crates/libtmux/src
[native-formats]: https://github.com/libtmux/libtmux-rs/blob/master/crates/libtmux-core/src/formats/catalog.rs
[native-snapshots]: https://github.com/libtmux/libtmux-rs/blob/master/crates/libtmux-core/src/snapshot.rs
[native-core]: https://github.com/libtmux/libtmux-rs/tree/master/crates/libtmux-core/src
[native-options]: https://github.com/libtmux/libtmux-rs/blob/master/crates/libtmux-core/src/options.rs
[native-hooks]: https://github.com/libtmux/libtmux-rs/blob/master/crates/libtmux-core/src/hooks.rs
[native-app]: https://github.com/libtmux/libtmux-rs/tree/master/crates/libtmux/src
[blocking]: https://github.com/libtmux/libtmux-rs/tree/master/crates/libtmux/src/blocking
[tokio]: https://github.com/libtmux/libtmux-rs/tree/master/crates/libtmux/src/tokio
[native-blocking]: https://github.com/libtmux/libtmux-rs/tree/c7b3e563a915fef16e2a6f2e0165508dd699c268/crates/libtmux-blocking/src
[native-tokio]: https://github.com/libtmux/libtmux-rs/tree/c7b3e563a915fef16e2a6f2e0165508dd699c268/crates/libtmux-tokio/src
