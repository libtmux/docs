---
title: Capture a workspace
description: Capture a running tmux session as a starting point for a workspace file.
product: workspace
sidebar:
  label: Capture a workspace
  group: "CLI reference"
  order: 11
tableOfContents: true
---

<!-- port:py -->
Capture a running tmux session as a starting workspace file. A capture cannot
recover original scripts, plugin intent, comments or every application state.

## Export a named session

After the [installation walkthrough](../../guides/installation/) creates
`workspace-guide`, choose a new destination:

```console
$ tmuxp freeze \
    -L workspace-guide \
    --workspace-format yaml \
    --save-to captured-workspace.yaml \
    --yes \
    workspace-guide
```

Without a session, format or destination, the command can ask for missing
choices. `--yes` answers yes/no questions; it does not supply every choice.
`--quiet` suppresses explanatory status but can still allow prompts.

An explicit `--save-to` path bypasses the overwrite confirmation used by the
prompted path. Select a new path deliberately. A successful export writes a
file; declining a confirmation can return without saving.

Inspect the captured commands and paths before following [export and
reload](../../guides/export-session/).

[Command source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/freeze.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Capture a running tmux session as a starting point for a workspace file. Capture
reads live state. It cannot recover original command arguments, command history,
script definitions or plugin intent.

## Inspect a session

After the [installation walkthrough](../../guides/installation/) creates
`workspace-guide`, request a machine result from its private socket:

```console
$ tmux-workspace freeze \
    -S "$WORKSPACE_TMP/tmux.sock" \
    --json \
    workspace-guide
```

## Save the captured document

Name the destination and format explicitly:

```console
$ tmux-workspace freeze \
    -S "$WORKSPACE_TMP/tmux.sock" \
    --json \
    --workspace-format yaml \
    --save-to captured-workspace.yaml \
    workspace-guide
```

Use a new destination, or pass `--force` to authorize replacement. Review
captured commands and directories before loading the file on another machine.
The saved document encoding is separate from the CLI result format selected by
`--json` or `--ndjson`.

See [export and reload](../../guides/export-session/) for the complete workflow.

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
