---
description: Generate command references from the parser and verify task examples against the CLI.
product: workspace
sidebar:
  group: Internals
  label: Workspace reference generation
  order: 80
tableOfContents: true
title: Workspace reference generation
---

<!-- port:py -->
tmuxp uses argparse definitions from `tmuxp.cli.create_parser` for its command
reference. The optional `shtab` integration reads that parser for completion.

## Keep syntax and behavior aligned

Preserve required and mutually exclusive groups when exporting parser metadata.
An optional-looking positional in help can still belong to a required group.
Run examples against the corresponding tmuxp revision, including prompts,
machine formats, child failures and cleanup.

The CLI reference and [workspace builder API](../../internals/) serve different
tasks. Keep their example imports, prerequisites and behavior explicit.

[Parser source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/__init__.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
The executable's parser owns its command names, arguments and options. Keep
reference generation tied to those definitions.

## Command metadata

<!-- port:ts -->
Commander owns the command definitions. The package generates Markdown, a JSON command catalog and completion scripts from those definitions. `docs:check` checks their freshness.
<!-- /port -->
<!-- port:rs -->
clap owns the command definitions. `--generate schema` exports command metadata, `--generate man` writes the manual, and completion generation uses the same graph.
<!-- /port -->
<!-- port:go -->
Cobra owns the command tree. `--command-tree` exports JSON metadata; `--generate-docs` accepts `markdown`, `man` or `yaml`.
<!-- /port -->
<!-- port:java -->
picocli owns the command definitions. `--generate schema` exports metadata; `--generate` also accepts `bash`, `zsh` and `fish` for completion.
<!-- /port -->
<!-- port:csharp -->
System.CommandLine owns the command definitions. `--generate reference` exports metadata; `--generate man` writes the manual.
<!-- /port -->
<!-- port:cxx -->
CLI11 owns the command definitions. The CLI derives shell completion from that graph, and `--command-tree` exports it as JSON. The site task guides describe executable operations separately from the workspace library API.
<!-- /port -->
<!-- port:swift -->
ArgumentParser owns the command definitions and `--generate-completion-script` generates shell completion. The site task guides describe executable operations separately from the workspace library API.
<!-- /port -->


See [shell completion](../../cli/completion/) for end-user setup. A generated
parser reference describes syntax; task examples also need to exercise the
underlying services and their cleanup.

## Site integration

Document the CLI at its port's release. Keep commands, configuration and
examples specific to that release, and move its source links with them.
Use the same content selection for HTML, search, Markdown and machine exports.

Verify guides against a private tmux server, with cleanup limited to the objects
the test owns. Check failure cases as well as successful construction.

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
