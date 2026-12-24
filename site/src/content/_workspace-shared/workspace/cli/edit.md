---
description: Resolve a workspace file or saved name and open it in an editor.
product: workspace
sidebar:
  group: CLI reference
  label: Edit a workspace
  order: 13
tableOfContents: true
title: Edit a workspace
---

<!-- port:py -->
Resolve a saved workspace or file and open it in the configured editor.

## Open a workspace

With [`workspace.yaml`](../../guides/installation/#create-the-input) saved and `vi` installed:

```console
$ EDITOR=vi tmuxp edit workspace.yaml
```

The command passes the entire `EDITOR` value as one executable name followed by
the file path. It does not split editor arguments. Use a wrapper executable when
arguments are needed.

The command waits for the editor but does not propagate its exit status. Inspect
the edited file before loading it. [Discovery](../../guides/discovery/) explains
saved workspace names.

[Command source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/edit.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Resolve a workspace file or saved name and open it in an editor. Use an explicit
path when editing a particular file.

## Open the file

With `vi` installed and [`workspace.yaml`](../../guides/installation/#create-the-input) saved:

```console
$ EDITOR=vi tmux-workspace edit workspace.yaml
```

<!-- port:cxx -->
`VISUAL` takes precedence over `EDITOR`. Unset it or select the same editor there when using the command above.
<!-- /port -->

The CLI waits for the editor and reports a failed child through its exit status.
Editor values can contain quoted arguments. They are parsed as an argument list;
shell pipelines and redirection require an explicit shell or wrapper.

[Discovery](../../guides/discovery/) explains saved workspace names.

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
