---
description: Search the fields of discovered workspace documents.
product: workspace
sidebar:
  group: CLI reference
  label: Search workspaces
  order: 16
tableOfContents: true
title: Search workspaces
---

<!-- port:py -->
Search discovered workspace fields with regular expressions or literal strings.
Query terms combine with AND unless `--any` selects OR.

## Find a session name

```console
$ tmuxp search \
    --json \
    --fixed-strings \
    --field session \
    workspace
```

Field prefixes and repeated `--field` restrictions select name, session (`s`),
path (`p`), window (`w`) or pane data. `--ignore-case` ignores case;
`--smart-case` does so only when a pattern has no uppercase. `--word-regexp`
requires whole words and `--invert-match` selects nonmatches.

## Empty and invalid queries

The documented implementation emits no bytes for an empty search result,
including with `--json`. With no query, machine search can print human help and
return normally. An invalid regular expression can also produce no machine
output. Account for these outcomes before parsing stdout as JSON.

[Command source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/search.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Search the fields of discovered workspace documents. Use literal matching when
the input should be treated as text rather than a regular expression.

## Find a session name

```console
$ tmux-workspace search \
    --json \
    --fixed-strings \
    --field session \
    workspace
```

Repeat `--field` to restrict additional fields. Query terms combine with AND;
`--any` selects OR. `--ignore-case`, `--smart-case`, `--word-regexp`, and
`--invert-match` control matching. Inspect the installed `search --help` for
supported field names and aliases.

<!-- port:go -->
## Regular expressions

The default engine uses Go regular expressions and ASCII word boundaries. Structured pane commands are searched as JSON text. Unsupported regex syntax fails; it does not start another runtime automatically.

`--regex-engine python` explicitly enables lookaround, backreferences and Unicode word boundaries through an installed Python 3.10 or newer interpreter. Ordinary searches do not need that optional runtime.
<!-- /port -->

Check both the exit status and [machine result](../../reference/output/). An
empty successful search and a failed pattern are different outcomes.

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
