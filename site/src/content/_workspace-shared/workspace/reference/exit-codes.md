---
title: Exit codes and errors
description: Use process status and structured error codes to handle workspace failures.
product: workspace
sidebar:
  label: Exit codes and errors
  group: "Reference"
  order: 28
tableOfContents: true
---

<!-- port:py -->
tmuxp generally uses `0` for success, `1` for operation failures and `2` for
argument errors. Some commands have exceptions at this documented revision.

## Exceptions to check

- `edit` does not propagate the editor child's status.
- Machine `search` can return normally with no output for an invalid pattern;
  a missing query can show human help.
- A missing import source exits with status `2`.
- A missing or unsupported tmux executable can print a diagnostic and return
  status `0` before argument parsing.
- `freeze` can catch a missing-session error, print it and return normally.

Read both the command's output and [reference page](../../cli/) before using
its status as the only success check.

[Command source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/__init__.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Check the process status before treating a result as complete. A failed load
can report retained effects; a later failure does not undo an earlier input.

| Exit status | Meaning |
| --- | --- |
| `0` | Command completed; an explicitly declined prompt can also finish without changes |
| `1` | Workspace validation or operation failure |
| `2` | Invalid arguments or execution context |
| `130` | Interrupted operation |

Child commands such as `edit` can propagate another nonzero child status.
<!-- port:csharp -->
Status `70` reports an internal error.
<!-- /port -->
<!-- port:java,cxx -->
Termination by SIGTERM can return `143`.
<!-- /port -->

## Machine errors

With `--json` or `--ndjson`, diagnostics identify a `code` and readable
`message`. Use the code for program decisions and keep the message for users.

| Code | Condition |
| --- | --- |
| `workspace_not_found` | Requested workspace was not found |
| `invalid_workspace` | Document shape or value is invalid |
| `unsupported_key` | An execution field is unsupported |
| `session_not_found` | The selected session does not exist |
| `session_mismatch` | Existing session does not match the requested document |
| `tmux_unavailable` | tmux cannot be found or used |
| `tmux_unsupported` | tmux is older than 3.3a |
| `tmux_failed` | A tmux operation failed |
| `script_failed` | A bootstrap process failed |
| `destination_exists` | A file would be replaced without authorization |
| `usage` | Arguments or execution context are invalid |
| `interrupted` | A signal stopped the operation |

<!-- port:cxx -->
A signal during `before_script` reports `script_failed`, with `130` or `143` as
the exit status.
<!-- /port -->

Additional codes describe implementation failures such as a closed output
stream, unavailable runtime or log-file failure. Keep unknown codes visible
instead of assuming they mean success. See [troubleshooting](../../guides/troubleshooting/)
for collecting a useful report.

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
