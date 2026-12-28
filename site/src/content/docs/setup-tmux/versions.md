---
title: Versions and builds
description: Select a tmux release, preview or commit in GitHub Actions, build it with patches, install two versions in one job and control the cache.
supportedPorts: []
sidebar:
  label: Versions and builds
  order: 1
tableOfContents: true
---

`version` selects what setup-tmux installs, and the `mode` output says how:

| `version` | What it installs | `mode` |
| --- | --- | --- |
| `latest`, or no version | The newest stable release, never `preview` | `prebuilt` or `source` |
| `3.6a`, `3.6b`, `3.7a`, `3.7b`, `3.7c`, `3.8` | A binary from [tmux/tmux-builds](https://github.com/tmux/tmux-builds) | `prebuilt` |
| Newer than `3.8`, such as `3.8a` | A binary from tmux/tmux-builds, or a build of the release's source until a prebuilt binary exists | `prebuilt` or `source` |
| `preview` | The rolling build of upstream `master` | `prebuilt` |
| `3.0a`, `3.1c`, `3.2a`, `3.3`, `3.3a`, `3.4`, `3.5`, `3.5a`, `3.6`, `3.7` | A build of the release's source | `source` |
| `rev:<sha>`, `tag:<tag>`, `branch:<name>`, `ref:<ref>` or a full commit id | A build of that commit | `source` |

An older release that the table leaves out needs its tag, such as `tag:3.2`.

A prebuilt binary needs no compiler or system package. A build from source
installs what it is missing with `apt-get` or Homebrew.

The Action looks up `latest`, `preview` and releases newer than 3.8 through
GitHub's API.

## Build with flags or patches

`compile`, `configure-args` and `patches` build the release from source:

```yaml
- uses: libtmux/setup-tmux@v0
  with:
    version: "3.8"
    compile: "true"
    configure-args: "--disable-utf8proc"
    patches: |
      ./patches/01-banner.patch
      ./patches/02-extra.patch
```

The patches are files in your repository, applied in this order. Check it out
in an earlier step.

## Install two versions in one job

With `add-to-path: "false"`, the Action leaves `PATH` alone. Each step's
`binary` output is the path of its tmux:

```yaml
- id: tmux-37c
  uses: libtmux/setup-tmux@v0
  with:
    version: "3.7c"
    add-to-path: "false"

- id: tmux-38
  uses: libtmux/setup-tmux@v0
  with:
    version: "3.8"
    add-to-path: "false"

- run: |
    "${{ steps.tmux-37c.outputs.binary }}" -V
    "${{ steps.tmux-38.outputs.binary }}" -V
```

## What is cached

The Action saves tmux in the GitHub Actions cache as soon as it is installed, so
a later step that fails does not lose it. On the next run it restores the copy,
checks its SHA-256 and `tmux -V`, and starts a test server with it. A copy that
passes needs no download, compiler or system package. The `cache-hit` output is
then `true`.

- A prebuilt binary is cached for one operating system and architecture, and
  every version of that system shares it.
- A build from source is cached for one version of the operating system, one
  architecture, and one set of flags and patches.
- A branch or tag is resolved to its commit first, so a branch that moved is
  built again.

To install tmux again on every run, set `cache: "false"`.
