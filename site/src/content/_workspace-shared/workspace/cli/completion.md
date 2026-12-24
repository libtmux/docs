---
description: Generate completion for the installed workspace command.
product: workspace
sidebar:
  group: CLI reference
  label: Shell completion
  order: 22
tableOfContents: true
title: Shell completion
---

<!-- port:py -->
tmuxp uses the optional `shtab` package to generate experimental shell completion
from its argparse definitions. Install it in the same Python environment as
tmuxp, then follow the [completion setup](https://tmuxp.git-pull.com/cli/completion/)
for your shell.

Generate the script again after upgrading tmuxp so it matches the installed
parser. The parser is available through `tmuxp.cli.create_parser`.

[Parser source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/__init__.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Generate completion using the installed `tmux-workspace` command. The script
matches that executable's command definitions.

## Enable Bash completion

<!-- port:ts -->
```console
$ tmux-workspace completion bash > tmux-workspace.bash
```
<!-- /port -->
<!-- port:rs -->
```console
$ tmux-workspace --generate bash > tmux-workspace.bash
```
<!-- /port -->
<!-- port:go -->
```console
$ tmux-workspace --generate-completion bash > tmux-workspace.bash
```
<!-- /port -->
<!-- port:java -->
```console
$ tmux-workspace --generate bash > tmux-workspace.bash
```
<!-- /port -->
<!-- port:csharp -->
```console
$ tmux-workspace --generate bash > tmux-workspace.bash
```
<!-- /port -->
<!-- port:cxx -->
```console
$ tmux-workspace --generate-completion bash > tmux-workspace.bash
```
<!-- /port -->
<!-- port:swift -->
```console
$ tmux-workspace --generate-completion-script bash > tmux-workspace.bash
```
<!-- /port -->

Check the generated script before loading it in your current Bash session:

```console
$ bash -n tmux-workspace.bash
```

```bash
source ./tmux-workspace.bash
```

Keep the script in your shell's completion directory to load it in later
sessions. Regenerate it after upgrading the CLI.

## Other shells

<!-- port:ts -->
`completion zsh` and `completion fish` generate the other supported shells.
<!-- /port -->
<!-- port:rs -->
`--generate` also accepts `zsh`, `fish`, `powershell` and `elvish`.
<!-- /port -->
<!-- port:go -->
`--generate-completion` also accepts `zsh`, `fish` and `powershell`.
<!-- /port -->
<!-- port:java -->
`--generate zsh` and `--generate fish` generate the other supported shells.
<!-- /port -->
<!-- port:csharp -->
`--generate zsh` and `--generate fish` generate the other supported shells.
<!-- /port -->
<!-- port:cxx -->
`--generate-completion` also accepts `zsh` and `fish`.
<!-- /port -->
<!-- port:swift -->
`--generate-completion-script` also accepts `zsh` and `fish`.
<!-- /port -->

Follow the selected shell's completion setup before sourcing its script.
Generating a script does not start tmux or load workspace files.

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
