---
port: rs
route: guides/capturing-output
title: Capturing output
description: Read pane output with an explicit completion condition.
sidebar:
  label: Capturing output
  group: Guides
  order: 5
tableOfContents: true
---

`Pane::capture` returns the visible screen as a list of lines. Wait for the
output you expect before you capture it. The blocking client uses
`pane.capture()?` and the Tokio client uses `pane.capture().await?`.

## Capture with the blocking client

[libtmux 0.2.0](https://crates.io/crates/libtmux/0.2.0) includes the blocking
client by default. Enable the `tokio` feature to use the async client. The
[first script](https://github.com/libtmux/libtmux-rs/blob/f35a93d58170b530c36d90d1a6f35d08c93e7340/crates/libtmux/examples/first_script.rs)
below uses a newer revision that also exports `PaneWait` and `Server` at the
crate root. With 0.2.0, keep `use libtmux::NewSession;` and import the
[blocking types](https://github.com/libtmux/libtmux-rs/blob/c7b3e563a915fef16e2a6f2e0165508dd699c268/crates/libtmux/src/lib.rs#L65-L70)
with `use libtmux::blocking::{PaneWait, Server};`.

On Unix with Rust 1.85 or newer, Cargo and tmux 3.3a or newer, start in an
empty directory.

```console
$ cargo init --name libtmux-capture &&
  cargo add --git https://github.com/libtmux/libtmux-rs \
    --rev f35a93d58170b530c36d90d1a6f35d08c93e7340 libtmux
```

Replace the contents of the file below. The program waits up to five seconds for
`ready` before it reads the screen. `with_session` removes the session
when the closure returns, including on error.

```rust title="src/main.rs"
//! List sessions, create one with cleanup and read its pane, without a runtime.

use std::error::Error;
use std::time::Duration;

use libtmux::{NewSession, PaneWait, Server};

fn main() -> Result<(), Box<dyn Error>> {
    let socket = std::env::args_os()
        .nth(1)
        .ok_or("pass an absolute tmux socket path")?;
    let server = Server::at(socket)?;

    for session in server.sessions()? {
        println!("existing: {}", session.name().to_string_lossy());
    }

    let request =
        NewSession::new("first-script").command("printf 'ready\\n'; exec cat");
    let lines = server.with_session(
        request,
        |session| -> Result<_, Box<dyn Error>> {
            let pane =
                session.panes()?.pop().ok_or("the session has no pane")?;
            let seen = pane.wait_for_text("ready", Duration::from_secs(5))?;
            if seen != PaneWait::Arrived {
                return Err(
                    format!("waiting for output returned {seen:?}").into()
                );
            }
            Ok(pane.capture()?)
        },
    )?;

    let first = lines.first().ok_or("the pane printed nothing")?;
    println!("pane printed: {}", first.to_string_lossy());
    server.shutdown()?;
    Ok(())
}
```

Run the program on a private server. The shell stops the server on exit.

```console
$ (
  set -eu
  dir=$(mktemp -d /tmp/capture.XXXXXXXX)
  socket="$dir/tmux"
  trap 'tmux -S "$socket" kill-server; rm -f "$socket"; rmdir "$dir"' EXIT
  tmux -S "$socket" -f /dev/null new-session -ds fixture
  cargo run --quiet -- "$socket"
)
```

Expected output

```text
existing: fixture
pane printed: ready
```

<a id="run-the-complete-program"></a>

## Capture with Tokio

[Capture pane output](../../examples/capture-pane-output/) runs on `libtmux`
0.1.2 and uses [`tokio::time::timeout`](https://docs.rs/tokio/latest/tokio/time/fn.timeout.html)
to bound the task. It matches `libtmux capture ready` as a complete line,
so the echoed command cannot satisfy the check. It creates and cleans up
its own tmux server.

## Visible pane vs. scrollback

A capture reads terminal state. Lines that have scrolled beyond retained history
are unavailable, and repeated captures can miss intermediate output. Choose the
range your task needs and use a stream or completion signal when every output
event matters.

<a id="dont-poll-wait-for-the-text-instead"></a>

## Wait for the expected text

Use a deadline and a specific output predicate. The example's short polling
pause limits work between checks; it is the observed line that determines
completion. [Sending keys](../sending-keys/) explains why returning from the
input call is not a completion signal.

<a id="when-the-pane-can-announce-itself-wait-for-not-scraping"></a>

## Wait for a completion signal

A program can also signal a dedicated tmux channel. Use the same server endpoint
for the sender and waiter and a new channel name per task.
[Waiting and retrying](/topics/waiting-and-retry/) documents this port's waiting
APIs and failure handling.
