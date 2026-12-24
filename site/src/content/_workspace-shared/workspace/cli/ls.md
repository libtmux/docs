---
description: List the workspace files found in project and global configuration locations.
product: workspace
sidebar:
  group: CLI reference
  label: List saved workspaces
  order: 15
tableOfContents: true
title: List saved workspaces
---

<!-- port:py -->
List discovered project and saved workspace files, with optional grouping and
configuration content.

## List records

```console
$ tmuxp ls --json
```

JSON output is an object with `workspaces` and `global_workspace_dirs`. No
workspaces produces an empty `workspaces` array. `--ndjson` emits one record per
line and zero lines for an empty result; it takes precedence when both output
flags are present.

`--full` includes configuration content. `--tree` groups human output by
directory. [Discovery](../../guides/discovery/) explains the locations searched.

[Command source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/ls.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
List the workspace files found in project and global configuration locations.
Listing does not load sessions or run pane commands.

## List records

```console
$ tmux-workspace ls --json
```

Include each document configuration:

```console
$ tmux-workspace ls --full --json
```

For a human display grouped by directory, use `--tree`:

```console
$ tmux-workspace ls --tree
```

Machine output preserves record values and has its own structure; do not parse
the human tree. See [discovery](../../guides/discovery/) for the locations
searched and [output](../../reference/output/) for the result format.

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
