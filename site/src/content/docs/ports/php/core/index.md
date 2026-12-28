---
port: php
route: core
title: tmux client library for PHP
description: tmux client library for PHP. Control tmux, connect to and create servers, navigate sessions, windows, and panes, send keys, watch for changes via control mode, capture pane contents
cards:
  - label: Getting started
    href: ../guides/getting-started/
    body: Install the package with Composer and start a private server.
  - label: Select a pane
    href: ../guides/select-a-pane/
    body: Follow a session's active window to its active pane.
  - label: Examples
    href: ../examples/
    body: Run complete programs and compare each with its expected output.
  - label: Observation fields
    href: ../topics/observation-fields/
    body: Find the tmux format behind each field and the filters it accepts.
  - label: API reference
    href: ../reference/
    body: Read the classes, methods and properties with their PHPDoc.
---

[`Server::snapshot()`](../reference/libtmux-server-snapshot/) reads the
sessions, windows, panes and clients of a server into one object. Filtering
it runs no tmux command, so the values stay as they were when tmux reported
them.

Pass an observed pane to
[`Server::pane()`](../reference/libtmux-server-pane/) to act on it. The
target it returns can
[send keys](../reference/libtmux-panetarget-sendkeys/),
[split](../reference/libtmux-panetarget-splithorizontal/) and
[capture](../reference/libtmux-panetarget-capture/), and it refuses a pane
that belongs to another server.

[`Server::watchOutput()`](../reference/libtmux-server-watchoutput/) follows
the output of a session's panes. It needs `revolt/event-loop` and tmux 3.7,
3.7a or 3.8 on both sides.
