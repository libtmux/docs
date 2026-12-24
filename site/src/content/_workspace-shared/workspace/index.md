---
title: Workspace manager
description: Describe a tmux session in a file, then load, inspect and capture it.
product: workspace
ports:
  py:
    title: tmux workspace manager for Python
  ts:
    title: tmux workspace manager for TypeScript
  rs:
    title: tmux workspace manager for Rust
  go:
    title: tmux workspace manager for Go
  java:
    title: tmux workspace manager for Java
  csharp:
    title: tmux workspace manager for C#
  cxx:
    title: tmux workspace manager for C++
  swift:
    title: tmux workspace manager for Swift
sidebar:
  label: Workspace manager
  order: 0
tableOfContents: true
cards:
  - label: CLI manual
    href: ./cli/
    body: Commands, options and machine output.
  - label: Configuration
    href: ./configuration/
    body: Workspace fields, normalization and execution.
  - label: Install and load
    href: ./guides/installation/
    body: Load a workspace on a private socket, then capture it.
  - label: Example gallery
    href: ./examples/gallery/
    body: Workspace files to start from, with their prerequisites.
  - label: Runtime support
    href: ./reference/compatibility/
    body: Runtime requirements and supported behavior.
  - label: Internals
    href: ./internals/
    body: The workspace library, for building sessions from code.
---

<!-- port:py -->
[tmuxp](https://tmuxp.git-pull.com/) loads tmux sessions from YAML or JSON using
libtmux. A file describes windows, panes and commands. `tmuxp load` builds the
session and can attach to it or leave it detached.

## Start here

1. [Install tmuxp and load a workspace](./guides/installation/).
2. [Configure windows and panes](./configuration/).
3. [Capture and reload a session](./guides/export-session/).

The [CLI manual](./cli/) covers discovery, search, editing, conversion
and import. Use [examples](./examples/gallery/) for complete files and their
prerequisites.

Install tmuxp separately from the core libtmux package. Its dependency resolver
selects a compatible libtmux release. [Workspace internals](./internals/)
describe the builder and Python extension APIs.

[Quickstart source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/docs/quickstart.md).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
`tmux-workspace` creates tmux sessions from YAML or JSON. A file describes
windows, panes, commands, directories and environment. Load it from a terminal
or request machine output for automation.

## Load a workspace from the terminal

1. [Install the command and load a workspace](./guides/installation/).
2. [Configure windows and panes](./configuration/).
3. [Capture and reload a session](./guides/export-session/).

The [CLI manual](./cli/) covers discovery, search, editing, loading,
capture, conversion and import. [Examples](./examples/gallery/) provide
complete configurations with their prerequisites.

## Automate and inspect

Use `load -d` when the caller should return without attaching. `--json` returns
a result, and `--ndjson` supports a stream of records. Read
[automation](./guides/automation/) for retry and cleanup decisions and
[errors](./reference/exit-codes/) for failure handling.

Loaded workspaces are ordinary tmux sessions. Select the same socket when
inspecting them from tmux or the [MCP server](../mcp/).

## Build from application code

The [workspace library](./internals/) has its own API and configuration
contract. Use it when a program needs direct control over construction. The
CLI task guides here describe the released `tmux-workspace` executable and link
to its source.

<!-- port:ts -->
[CLI source](https://github.com/libtmux/libtmux-ts/blob/4739ae12ee6538429c0999ade354fe021e5594c8/packages/workspace-cli/README.md).
<!-- /port -->
<!-- port:rs -->
[CLI source](https://github.com/libtmux/libtmux-rs/blob/7927ba91d7566a7613fa2910993ac7a46c9f73db/crates/tmux-workspace/docs/cli.md).
<!-- /port -->
<!-- port:go -->
[CLI source](https://github.com/libtmux/libtmux-go/blob/0bcfcf8e4bb6b7d387cfc237e01e4dcb48ae0358/workspace/CLI.md).
<!-- /port -->
<!-- port:java -->
[CLI source](https://github.com/libtmux/libtmux-java/blob/4ad7f36f896f7af0b1c262bde64ab4f0af181fd3/libtmux-workspace-cli/README.md).
<!-- /port -->
<!-- port:csharp -->
[CLI source](https://github.com/libtmux/libtmux-dotnet/blob/872f001215c61998b31e806c0e11e7060b780c37/src/LibTmux.Workspace.Cli/README.md).
<!-- /port -->
<!-- port:cxx -->
[CLI source](https://github.com/libtmux/libtmux-cxx/blob/c24483697c34613dfd66ddb390aabdca12366807/apps/workspace/README.md).
<!-- /port -->
<!-- port:swift -->
[CLI source](https://github.com/libtmux/libtmux-swift/blob/e28b31d25dd9f3efcb7536de7930414f29b36e10/Sources/TmuxWorkspaceCLI/README.md).
<!-- /port -->
<!-- /port -->
