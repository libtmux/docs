---
description: Use the optional Python runtime to inspect a workspace through the native command.
product: workspace
sidebar:
  group: CLI reference
  label: Evaluate in a workspace
  order: 17
tableOfContents: true
title: Evaluate in a workspace
---

<!-- port:py -->
Open a Python shell with tmux objects available, or pass `-c` to evaluate a
Python expression and exit.

After the [installation walkthrough](../../guides/installation/) creates its
dedicated server:

```console
$ tmuxp shell \
    -L workspace-guide \
    -c 'print(server.sessions)'
```

Optional session and window arguments select a narrower context. `--best`
chooses an available backend; explicit backends such as `--ipython` need their
packages installed in the same Python environment.

`--use-pythonrc` and `--no-startup` control startup loading. The last occurrence
wins. `--use-vi-mode` and `--no-vi-mode` follow the same ordering rule.

[Command source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/shell.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
`tmux-workspace shell` opens the optional Python inspection environment for a
loaded session. Code passed to `-c` executes in that environment, with tmux
objects such as `server`, `session`, `window` and `pane` available.

## Runtime requirement

<!-- port:ts -->
Install tmuxp 1.84.0 in a separate environment with Python 3.11 or newer, and
set `TMUX_WORKSPACE_PYTHON` to that environment's Python executable.
<!-- /port -->
<!-- port:go,csharp,cxx,swift -->
Install tmuxp 1.74.0 in a separate Python environment and set
`TMUX_WORKSPACE_PYTHON` to that environment's Python executable.
<!-- /port -->

<!-- port:rs,java -->
`shell` does not run with any released Python libtmux yet. It needs tmuxp
1.74.0 and a libtmux that requires tmux 3.3a and has
`TMUX_OPTIONAL_FEATURE_POLICY_VERSION` 2 or newer. That change is proposed in
[tmux-python/libtmux#780](https://github.com/tmux-python/libtmux/pull/780).
`TMUX_WORKSPACE_PYTHON` selects the environment's Python executable.
<!-- /port -->

The native CLI checks the runtime before evaluating code. Ordinary workspace
loading does not require this inspection runtime.

## Evaluate with a selected server

Continue the [installation walkthrough](../../guides/installation/) through its
detached load. Select its socket, session and window:

```console
$ tmux-workspace shell \
    -S "$WORKSPACE_TMP/tmux.sock" \
    -c 'print(pane.pane_id)' \
    --json \
    workspace-guide editor
```

The result includes captured output and child status. Check the command's exit
status before consuming it. An interactive shell needs a terminal; use `-c`
when stdout belongs to automation.

`shell --help` lists backend and startup choices. Optional shell backends must
be installed in the selected Python environment.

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
