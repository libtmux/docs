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

The [first script](https://github.com/libtmux/libtmux-rs/blob/f35a93d58170b530c36d90d1a6f35d08c93e7340/crates/libtmux/examples/first_script.rs)
waits up to five seconds for a pane to print `ready`, then reads its first
line. It uses the blocking client in the unified crate. On Unix with Git,
rustup and tmux 3.3a or newer, check out the example and run it on a private
server. The shell stops that server on exit.

```console
$ git clone https://github.com/libtmux/libtmux-rs libtmux-source &&
  cd libtmux-source &&
  git checkout --detach f35a93d58170b530c36d90d1a6f35d08c93e7340
$ (
  set -eu
  dir=$(mktemp -d /tmp/capture.XXXXXXXX)
  socket="$dir/tmux"
  trap 'tmux -S "$socket" kill-server; rm -f "$socket"; rmdir "$dir"' EXIT
  tmux -S "$socket" -f /dev/null new-session -ds fixture
  cargo run --quiet --locked -p libtmux --example first_script -- "$socket"
)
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
