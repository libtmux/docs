---
description: Collect the workspace CLI runtime, configuration and tmux diagnostics..
product: workspace
sidebar:
  group: CLI reference
  label: Inspect runtime diagnostics
  order: 14
tableOfContents: true
title: Inspect runtime diagnostics
---

<!-- port:py -->
Collect tmuxp, Python, tmux, configuration and environment diagnostics.

## Collect a report

```console
$ tmuxp debug-info --json
```

The command writes one JSON object. Named path fields mask the home directory,
but raw tmux output arrays are preserved. Review diagnostics before sharing them
because names, commands and raw values may describe your environment.

See [troubleshooting](../../guides/troubleshooting/) for connection and
configuration failures.

[Command source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/debug_info.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Collect the workspace CLI runtime, configuration and tmux diagnostics.

## Collect a report

```console
$ tmux-workspace debug-info --json
```

Review the report before sharing it. Paths, session names and raw tmux values
can describe your environment even when home-directory prefixes are redacted.
Use the failed command exit status and stderr to diagnose its actual failure.

<!-- port:java,cxx -->
The report does not name the tmux version. Include the output of `tmux -V` with
it.
<!-- /port -->

See [troubleshooting](../../guides/troubleshooting/) and the [machine output
reference](../../reference/output/).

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
