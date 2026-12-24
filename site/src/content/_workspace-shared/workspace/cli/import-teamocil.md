---
inventoryTables:
  arguments-and-flags:
    type: std:cmdoption
    identity: cli/import-teamocil
    prefix: "tmuxp import teamocil "
description: Translate Teamocil windows and pane commands into a workspace document.
product: workspace
sidebar:
  group: CLI reference
  label: Import from Teamocil
  order: 19
tableOfContents: true
title: Import from Teamocil
---

<!-- port:py -->
Translate a Teamocil workspace into tmuxp configuration, review the result, and
select its saved representation.

## Select an existing source

With [`project.yml`](../../guides/discovery/) already present in the Teamocil configuration directory:

```console
$ tmuxp import teamocil project
```

The source lookup uses [`~/.teamocil`](./). A source argument is effectively required:
although its positional action has optional arity, it belongs to a required
exclusive group, and omission exits 2. The reference previews and saves the
transformed document interactively.

Inspect translated commands and directories before loading the result. See
[output](../../reference/output/) for the command's formats.

An extensionless name searches the configured source directory. A filename
with an extension is resolved relative to the current directory unless you
provide an explicit path.

## Arguments and flags

| Argument or flags | Arity / default | Choices or meaning |
| --- | --- | --- |
| `workspace_file` | effectively required | `nargs="?"` belongs to a required exclusive group; omission exits 2. Source lookup uses [`~/.teamocil`](./). |

All commands accept `-h` / `--help`. Root options precede the command; see the
[CLI overview](../). The [output reference](../../reference/output/)
describes the formats supported by each command.
[Parser and implementation source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/import_config.py).

[tmuxp reference source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/__init__.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Import a Teamocil file without starting tmux. Save this source as `teamocil.yaml`:

```yaml title="teamocil.yaml"
session:
  name: imported-team
  windows:
    - name: editor
      layout: even-horizontal
      panes:
        - commands: [printf ready]
        - commands: [printf second]
```

## Preview the translation

```console
$ tmux-workspace import teamocil --json ./teamocil.yaml
```

The translated document preserves window and pane order. Several commands in
one Teamocil `commands` list become one semicolon-separated shell input in that
pane. Review the absolute working directories selected by the import.

## Save the workspace

```console
$ tmux-workspace import teamocil \
    --json \
    --workspace-format yaml \
    --save-to imported-teamocil.yaml \
    ./teamocil.yaml
```

Use `--force` only to replace an existing destination deliberately. Unsupported
fields, such as pane widths and filters, fail before saving. Conversion does
not prove that a command or directory will be available when you
[load](../load/) the result.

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
