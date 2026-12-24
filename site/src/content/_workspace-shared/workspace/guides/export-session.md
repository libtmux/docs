---
description: Capture a running session, inspect the document and load a second copy.
product: workspace
sidebar:
  group: Guides
  label: Export and reload a session
  order: 26
tableOfContents: true
title: Export and reload a session
---

<!-- port:py -->
Use the session created by the [installation walkthrough](../installation/).
Capture it to a new YAML destination:

```console
$ tmuxp freeze \
    -L workspace-guide \
    --workspace-format yaml \
    --save-to captured-workspace.yaml \
    --yes \
    workspace-guide
```

Review the output file. Capture cannot reconstruct original scripts, shell
history, plugin decisions, comments, or every application's state. Compare
window and pane topology, directories, layouts, environment, and options
explicitly.

Replay under a new name on the same dedicated server:

```console
$ tmuxp load \
    -L workspace-guide \
    -d \
    -s workspace-replay \
    captured-workspace.yaml
```

Inspect the replay:

```console
$ tmux -L workspace-guide list-panes -t '=workspace-replay'
```

Remove the replay when finished:

```console
$ tmux -L workspace-guide kill-session -t '=workspace-replay'
```

The [freeze reference](../../cli/freeze/) explains prompts and overwrite
behavior. [convert](../../cli/convert/) changes document representation without
validating whether a workspace can be loaded.

[tmuxp reference source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/__init__.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Capture the session created by the [installation walkthrough](../installation/)
to a new YAML file:

```console
$ tmux-workspace freeze \
    -S "$WORKSPACE_TMP/tmux.sock" \
    --json \
    --workspace-format yaml \
    --save-to workspace-export.yaml \
    workspace-guide
```

Review the saved commands, directories and layout. Capture reads current tmux
state; it cannot recover original arguments, shell history, scripts, comments
or application state. A captured command may need editing before replay.

## Load a second copy

Use a fresh session name on the same private server:

```console
$ tmux-workspace load \
    -S "$WORKSPACE_TMP/tmux.sock" \
    -d \
    -s workspace-replayed \
    --json \
    workspace-export.yaml
```

Inspect the second copy's panes:

```console
$ tmux -S "$WORKSPACE_TMP/tmux.sock" list-panes -t '=workspace-replayed'
```

Remove that copy when finished:

```console
$ tmux -S "$WORKSPACE_TMP/tmux.sock" kill-session -t '=workspace-replayed'
```

[Capture](../../cli/freeze/) explains destination handling.
[Conversion](../../cli/convert/) changes file encoding without proving the
document can be loaded.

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
