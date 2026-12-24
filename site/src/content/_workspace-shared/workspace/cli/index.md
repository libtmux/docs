---
description: Use `tmux-workspace` to load, inspect and save workspace files.
product: workspace
sidebar:
  group: CLI reference
  label: CLI manual
  order: 21
tableOfContents: true
title: tmux-workspace CLI manual
ports:
  py:
    title: tmuxp CLI manual
    description: Use tmuxp to load, inspect and save workspace configurations.
---

<!-- port:py -->
Use `tmuxp` to load, inspect and save workspace configurations. [Install
tmuxp](../guides/installation/) separately from the core `libtmux` package.

## Sessions

<dl class="cli-command-list">
  <dt><a href="./load/"><code>load</code></a></dt>
  <dd>Build a session from files or saved workspace names.</dd>
  <dt><a href="./freeze/"><code>freeze</code></a></dt>
  <dd>Export a running session to a workspace configuration.</dd>
</dl>

## Workspace files

<dl class="cli-command-list">
  <dt><a href="./ls/"><code>ls</code></a></dt>
  <dd>List saved configurations.</dd>
  <dt><a href="./search/"><code>search</code></a></dt>
  <dd>Find configurations by name or content.</dd>
  <dt><a href="./edit/"><code>edit</code></a></dt>
  <dd>Open a workspace in an editor.</dd>
  <dt><a href="./convert/"><code>convert</code></a></dt>
  <dd>Change a workspace between YAML and JSON representation.</dd>
  <dt><a href="./import/"><code>import</code></a></dt>
  <dd>Translate Teamocil or tmuxinator configuration.</dd>
</dl>

## Diagnostics and shell

<dl class="cli-command-list">
  <dt><a href="./debug-info/"><code>debug-info</code></a></dt>
  <dd>Report runtime and tmux information.</dd>
  <dt><a href="./shell/"><code>shell</code></a></dt>
  <dd>Evaluate Python with tmux context.</dd>
</dl>

## Command options

Root options precede the subcommand:

```console
$ tmuxp --color never ls
```

Short flags belong to their command: `search -S` selects smart-case matching,
while `load -S` selects a socket path. Show the installed command options before
using a flag:

```console
$ tmuxp load --help
```

Machine output is command-specific. Read each command reference for its
supported formats and empty-result behavior.

[Command source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/__init__.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Use `tmux-workspace` to load, inspect and save workspace files. Complete
[installation](../guides/installation/) and put the executable on `PATH` before
using these commands.

## Sessions

<dl class="cli-command-list">
  <dt><a href="./load/"><code>load</code></a></dt>
  <dd>Create a session from a workspace file.</dd>
  <dt><a href="./freeze/"><code>freeze</code></a></dt>
  <dd>Capture a running session into a workspace document.</dd>
</dl>

## Workspace files

<dl class="cli-command-list">
  <dt><a href="./ls/"><code>ls</code></a></dt>
  <dd>List saved configurations.</dd>
  <dt><a href="./search/"><code>search</code></a></dt>
  <dd>Find saved configurations.</dd>
  <dt><a href="./edit/"><code>edit</code></a></dt>
  <dd>Open a configuration in your editor.</dd>
  <dt><a href="./convert/"><code>convert</code></a></dt>
  <dd>Change a document between YAML and JSON.</dd>
  <dt><a href="./import/"><code>import</code></a></dt>
  <dd>Translate Teamocil or tmuxinator configuration.</dd>
</dl>

## Diagnostics and completion

<dl class="cli-command-list">
  <dt><a href="./debug-info/"><code>debug-info</code></a></dt>
  <dd>Report runtime and tmux information.</dd>
  <dt><a href="./completion/"><code>completion</code></a></dt>
  <dd>Generate completion for your shell.</dd>
</dl>

## Command options

Show the options accepted by the installed command:

```console
$ tmux-workspace load --help
```

## Machine output

`--json` requests one JSON result. `--ndjson` requests a stream of records and
takes precedence when both are present. Select detached loading with `-d` when
automating session creation. Check the exit status as well as the result; a
failed load can leave completed tmux operations in place.

The [output reference](../reference/output/) describes the result records, and
[automation](../guides/automation/) covers scripts.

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
