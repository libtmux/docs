---
port: rs
route: topics/socket-and-servers
title: Socket and servers
description: Select a server socket, check liveness, and detect a replacement daemon.
sidebar:
  label: Socket and servers
  group: Topics
  order: 10
tableOfContents: true
---

A tmux server is selected by its Unix-domain socket. Use different sockets for
independent servers, such as a development session and an isolated test server.
Choose the default socket, a named socket (`-L`), or an explicit path (`-S`).

## Naming a server

The examples use the Tokio `Server`: `libtmux::Server` in version 0.1.2, or
`libtmux::tokio::Server` with the `tokio` feature in the native split. Direct
users of `libtmux-tokio` import `libtmux_tokio::Server`.

An explicit builder socket path or name wins over environment selection.
Without one, `Server::new()` uses `LIBTMUX_SOCKET_PATH`, then `LIBTMUX_SOCKET`;
empty or whitespace-only values count as unset. With neither set, tmux uses
the server named by `TMUX` inside a pane, or its default socket otherwise.
The [released builder][released-builder] and [native builder][native-builder]
describe the same order.

Use `Server::builder().socket_name("work").build()?` for a named socket or
`Server::builder().socket_path(path).build()?` for an explicit path.

```rust
let named = Server::builder().socket_name("work").build()?;
```

Choose either a socket name or a socket path. tmux uses `TMUX_TMPDIR` to
resolve the directory for default and named sockets.

## Is the server actually there?

A server handle does not prove that the target server is running. Use a liveness
check when your program needs to distinguish a live server from an unavailable
socket:

`Server.is_alive` returns a boolean. Use `Server.check_alive` when
you also need to distinguish a failed check from a server that is not alive.

```rust
if server.is_alive().await {
    server.sessions().await?;
}
```

`is_alive()` returns a boolean. Use `check_alive()` when you need failure details.

## Killing a server, and telling two apart

Killing a server ends all its sessions. Use this only for a server your program
owns; for narrower cleanup, kill the session or pane you created.

Call `server.kill().await?` and handle a cleanup failure before returning.

A restarted server can reuse a socket path while having different state. Do
not treat a matching path as proof that a cached object still exists.

[released-builder]: https://github.com/libtmux/libtmux-rs/blob/15cfa2b1845d9894c93d8025d8b83e75d756f073/crates/libtmux/src/server/builder.rs
[native-builder]: https://github.com/libtmux/libtmux-rs/blob/8d2cbe49439bdfa58336919d75f8876811e779a6/crates/libtmux-tokio/src/server/builder.rs
