---
description: Read JSON results, NDJSON events and diagnostics from the workspace command.
product: workspace
sidebar:
  group: Reference
  label: Output formats
  order: 29
tableOfContents: true
title: Output formats
---

<!-- port:py -->
Choose the output supported by each tmuxp command:

| Command | Machine output |
| --- | --- |
| `ls` | `--json` returns an object containing `workspaces`; `--ndjson` returns records |
| `search` | `--json` and `--ndjson`; read the command's empty-result caveats |
| `debug-info` | `--json` |
| `freeze`, `convert`, imports | YAML or JSON workspace document output, separate from a result protocol |

```console
$ tmuxp ls --json
```

Do not assume every command accepts a global JSON mode. Read the
[command reference](../../cli/) for flags, prompts and destinations, and
[exit codes](../exit-codes/) before interpreting an empty stream as success.

`--color auto|always|never`, `NO_COLOR` and `FORCE_COLOR` control human styling.
Use explicit output formats when a script reads the result.

[Command source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/__init__.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Every command accepts `--json` and `--ndjson`. JSON writes one document to
stdout. NDJSON writes one JSON record per line and takes precedence if both
flags are present. Machine output contains no terminal styling.

## Choose a stream

```console
$ tmux-workspace ls --json
```

The shape depends on the operation: listing and search describe workspace
records; conversion and import can return the translated document; loading
describes completed work and failures. Saving a document returns information
about that save. The file's YAML/JSON encoding is controlled separately by
`--workspace-format`.

Use [automation](../../guides/automation/) for a detached load and streamed
progress. Read stdout as results and stderr as diagnostics. Check the exit
status even when stdout contains valid data.

## Partial work and interrupted streams

Load results can contain completed inputs, created IDs and retained effects.
Treat a failed operation as partial until its result tells you what remains.
A creation event alone does not establish that the workspace finished.

An output failure or interruption can leave a final record unwritten or
incomplete. A consumer must handle EOF and parse errors. Preserve the exit
status and inspect the private server before retrying mutations.

## Child output and logging

Machine calls encode captured child text so it cannot be confused with result
records. The optional [inspection shell](../../cli/shell/) reports its child
status along with captured output. A nonzero editor status is propagated.

<!-- port:swift -->
Bootstrap output streams as warning records on stderr, which `--log-level error`
removes; fatal errors and results remain visible. The inspection shell's result
carries its captured text. Either command fails when one child stream exceeds
1 MiB.
<!-- /port -->
<!-- port:ts -->
Captured child results retain up to 64 KiB of source bytes per stream and mark
truncation. NDJSON forwards child output as it arrives.
<!-- /port -->
<!-- port:rs,go,java -->
Captured child results retain up to 1 MiB per stream and mark truncation.
<!-- /port -->
<!-- port:csharp -->
Captured child results retain up to 1 MiB per stream and mark truncation.
`load --json` leaves the bootstrap script's output out of its result; use
`--ndjson` to read it.
<!-- /port -->
<!-- port:cxx -->
A command fails with `output_limit` when one child stream exceeds 1 MiB.
<!-- /port -->
<!-- port:rs,go,java,csharp,cxx -->
NDJSON can carry child-output records while a command is running. Read the
terminal result and child status after those records.
<!-- /port -->

`load --log-file PATH` appends diagnostics to a separate file. `--log-level`
selects advisory detail. A later log-file failure reports a diagnostic and
preserves the operation's result; the log can end with an incomplete record.

## Human output

`--color auto|always|never` selects styling; nonempty `NO_COLOR` disables color.
Human progress uses the terminal. `--no-progress` disables drawing without
hiding errors. Redirected or machine output avoids the progress display.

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
