---
description: Choose a source format and translate it into a workspace document.
product: workspace
sidebar:
  group: CLI reference
  label: Import a workspace
  order: 18
tableOfContents: true
title: Import a workspace
---

<!-- port:py -->
Use `tmuxp import teamocil` or `tmuxp import tmuxinator` to translate a saved
workspace. Each child command requires a source. The parent groups the
importers and accepts `--help`.

- [Teamocil](../import-teamocil/) imports its session and window structure.
- [tmuxinator](../import-tmuxinator/) imports its project structure.

Review the converted commands and directories before loading the result.

[Command source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/import_config.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Translate a saved Teamocil or tmuxinator configuration into a native workspace
document. Import reads and translates the file without creating tmux sessions
or running its pane commands.

- [Teamocil](../import-teamocil/) translates a session with named windows and panes.
- [tmuxinator](../import-tmuxinator/) translates a project with ordered windows.

```console
$ tmux-workspace import --help
```

Select a child command and an explicit source path. Preview with `--json` before
choosing `--save-to`. An existing destination requires `--force`.

Review commands, directories and layout in the translated document before
loading it. Source features the importer cannot preserve fail visibly. Use
[convert](../convert/) to change YAML/JSON encoding without translating fields.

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
