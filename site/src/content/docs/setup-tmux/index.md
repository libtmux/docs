---
title: setup-tmux
subtitle: Install a tmux release in a GitHub Actions workflow and cache it.
description: Install tmux in a GitHub Actions workflow, select a release, check the runner's version, or read the version from your project's mise.toml.
supportedPorts: []
sidebar:
  label: Overview
  order: 0
tableOfContents: false
cards:
  - label: Versions and builds
    href: /setup-tmux/versions/
    body: Select a release, a preview or a commit, install two versions in one job, and see what is cached.
  - label: Inputs and outputs
    href: /setup-tmux/inputs/
    body: Look up each input with its default, and each value that later steps can read.
  - label: mise-tmux
    href: /mise-tmux/
    body: Install the same tmux release on your computer, from the same mise.toml.
---

setup-tmux is a GitHub Action that installs tmux, adds it to `PATH` and caches
it for the next run. It runs on Linux and macOS, on `amd64` or `arm64`. It needs
Python 3.10 or newer, which GitHub's Ubuntu and macOS runners have.

## Install tmux in a workflow

Save this workflow in your repository:

```yaml title=".github/workflows/tmux.yml"
name: tmux

on: [push, pull_request]

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: libtmux/setup-tmux@v0
      - run: tmux -V
```

The last step prints the version in the job's log. Without a version, the Action
installs the latest stable release.

Inputs and defaults may change before setup-tmux 1.0. To stay on one version of
the Action, use `libtmux/setup-tmux@v0.1.0`. The
[changelog](https://github.com/libtmux/setup-tmux/blob/main/CHANGELOG.md) lists
the changes.

## Select a release

Set `version`, in quotes so that YAML keeps it as text:

```yaml
- uses: libtmux/setup-tmux@v0
  with:
    version: "3.8"
```

`version` also takes `preview` and [git refs](/setup-tmux/versions/).

## Check the runner's version

This step fails the job when `tmux` on the runner is another version:

```yaml
- run: test "$(tmux -V)" = "tmux 3.8"
```

## Use the version in mise.toml

A project that installs tmux with [mise-tmux](/mise-tmux/) names its version in
`mise.toml`:

```toml title="mise.toml"
[plugins]
tmux = "https://github.com/libtmux/mise-tmux"

[tools]
tmux = "3.8"
```

Point `version-file` at the same file. Then one edit changes tmux on your
computer and in the workflow:

```yaml
- uses: actions/checkout@v7
- uses: libtmux/setup-tmux@v0
  with:
    version-file: mise.toml
```

Check out the repository first. The path starts at the root of the workspace,
even in a job with a working directory of its own. The Action reads the file
itself, so the runner needs no mise.

- **It reads the version.** That is `tmux` under `[tools]`, or
  `"vfox:libtmux/mise-tmux"` when there is no `tmux`. The value can be text, a
  table with a `version`, or a list. From a list it takes the first entry that
  is text, and skips a table.
- **The version must be complete.** That is a release such as `3.8`, `latest`,
  `preview` or a git ref, and `rev:` needs the full commit id. mise also accepts
  the start of a version, such as `3`, but the Action does not.
- **It reads no other option.** To build with `compile`, `configure_args` or
  `patches` in the workflow too, set the Action's
  [own inputs](/setup-tmux/inputs/).
- **A name of your own is not a release.** For a version such as `3.8-patched`,
  set `version` to the release it builds on, and `patches`.

`version-file` also reads `.tmux-version` and `.tool-versions`. Set `version` or
`version-file`, not both: with both, the Action stops with an error.
