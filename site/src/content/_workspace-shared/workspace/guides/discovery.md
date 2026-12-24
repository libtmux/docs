---
description: Resolve explicit files, project directories and saved workspace names.
product: workspace
sidebar:
  group: Guides
  label: Find saved workspaces
  order: 24
tableOfContents: true
title: Find saved workspaces
---

<!-- port:py -->
Use an explicit YAML or JSON file path when you need an unambiguous input. A
directory resolves its project configuration, and a saved name resolves through
the tmuxp configuration roots.

## Global directories

An existing `TMUXP_CONFIGDIR` takes precedence, followed by the XDG
configuration directory and then the legacy [`~/.tmuxp`](./) directory. A nonexistent
explicit directory does not automatically win discovery. See
[environment](../../configuration/environment/) for the relevant variables.

## Project files

Project discovery walks from the current directory toward its ancestors,
stopping at home or the filesystem root. It selects at most one candidate per
directory, preferring `.tmuxp.yaml`, then [`.tmuxp.yml`](./), then [`.tmuxp.json`](./).
Nearer directories come first. It does not recursively enumerate child projects.

Load the current project's configuration:

```console
$ tmuxp load .
```

The normal command can attach or prompt. Use `-d` when you want detached
execution and select `-L` or `-S` for an isolated server. [ls](../../cli/ls/),
[search](../../cli/search/), and [edit](../../cli/edit/) use the same discovery
concepts with their own result and error behavior.

[tmuxp reference source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/__init__.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Use an explicit path, such as [`./workspace.yaml`](../installation/#create-the-input), to select one document.
Pass a project directory such as `.` to use its [`.tmuxp.yaml`](#list-available-files), [`.tmuxp.yml`](#list-available-files) or
[`.tmuxp.json`](#list-available-files) configuration. A bare saved name uses the global workspace
directory.

## List available files

```console
$ tmux-workspace ls --json
```

Discovery includes project configurations in the current directory and its
parents, plus saved global workspaces. The first existing global directory
wins, in this order:

1. `TMUXP_CONFIGDIR`.
2. `$XDG_CONFIG_HOME/tmuxp`, with [`~/.config`](#list-available-files) as the XDG default.
3. [`~/.tmuxp`](#list-available-files).

An existing empty directory remains selected. A missing directory does not
override an existing fallback merely because its environment variable is set.

## Search by content

```console
$ tmux-workspace search --json window:editor
```

Use [search](../../cli/search/) for field prefixes and pattern rules. Use
[edit](../../cli/edit/) to open a discovered workspace, or
[load](../../cli/load/) with an explicit path when a name is ambiguous.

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
