---
title: "Swift workspace internals"
description: "Architecture and development interfaces of the Swift workspace builder."
port: swift
product: workspace
sidebar:
  label: Overview
  group: Internals
  order: 0
tableOfContents: true
---

Build and inspect tmux sessions from application code with the workspace
library. To load files from a terminal, start with the
[native CLI walkthrough](../guides/installation/).

## Builder pipeline

`Workspace` holds typed configuration or decodes JSON and optional YAML.
`WorkspaceBuilder.build` applies that description through an async core
`Server`. The caller supplies file reading, the server and its configuration,
command-line handling, and attachment.

## Read the implementation

- [Guides](./guides/) show builder setup and application code.
- [Topics](./topics/) explain configuration, behavior, and failures.
- [Examples](./examples/) exercise the builder through the language API.
- [API](../reference/) links the configuration and construction interfaces.

## Implementation scope

`TmuxWorkspace` builds a tmux session from Swift values or a
file configuration. It is a SwiftPM
library product beside the core [`LibTmux`](../../reference/) product.

Swift and JSON descriptions work without a YAML dependency. Enable the
`YAMLWorkspaces` package trait to add YAML decoding. Building uses the same
async core server API under either format.

## Existing sessions and versions

The builder refuses an existing session with the requested name. On a later
failure, it attempts to remove the exact session it created and reports both
errors if cleanup also fails. A cancelled build removes nothing.

The internals guide, topics, example and [API page](../reference/) describe
0.1.1, the release the [example](./examples/) checks out. The symbol pages the
API page links are generated from
[development source after 0.1.2-alpha.2](https://github.com/libtmux/libtmux-swift/tree/40445ac187aa014ad6ad2308687475dd34806910).
Consult a release's own README when pinning another version.

[Product and version guidance](https://github.com/libtmux/libtmux-swift/blob/e28b31d25dd9f3efcb7536de7930414f29b36e10/README.md)
