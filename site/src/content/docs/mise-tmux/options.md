---
title: Tool options
description: Look up every option of the tmux entry in mise.toml that mise-tmux reads, with its default and effect, and the options that do not combine.
supportedPorts: []
sidebar:
  label: Tool options
  order: 2
tableOfContents: false
---

Options go in the `[tools.tmux]` table of `mise.toml`, beside `version`, as in
[Change how a release is built](/mise-tmux/versions/#change-how-a-release-is-built).
They need the [`[plugins]` entry](/mise-tmux/#pin-a-tmux-release) in the file.
An option with the default `[]` takes a list of strings.

| Option | Default | Effect |
| --- | --- | --- |
| `compile` | `false` | Builds the release from source even when it has a prebuilt binary. |
| `base` | none | Names the release, such as `"3.8"`, that a custom version name builds from source. |
| `repo` | `https://github.com/tmux/tmux.git` | Sets the git repository for builds from a git ref. |
| `source` | none | Builds a local tmux checkout. The plugin copies the directory and never changes it. |
| `git_ref` | none | Names the branch, tag, commit or `refs/pull/<n>/head` in `repo` or `source` that a custom version name builds. |
| `patches` | `[]` | Applies local patch files in order before `./configure`. Builds from source. |
| `configure_args` | `[]` | Passes arguments to `./configure`. Flags that set an install directory are refused. Builds from source. |
| `bundle_libevent` | `false` | Builds from source with a static libevent 2.1.12. This is automatic when the system has no libevent 2 or newer. |
| `skip_smoke_test` | `false` | Skips starting an isolated tmux server after `tmux -V`. |

A relative path in `patches` or `source` starts at the directory where you run
mise. To start at the directory of `mise.toml`, write
`{{ config_root }}/patches/fix.patch`. Neither option takes a URL.

## Options that do not combine

The install stops with an error for these:

- `source` with `repo`.
- `base` with `source`, `repo` or a git ref.
- `git_ref` with a version that is a git ref already, such as `rev:<sha>`.
- The version `preview` with `compile`, `patches`, `configure_args` or
  `bundle_libevent`. Build `ref:master` instead.

[Versions and builds](/mise-tmux/versions/) has an example for each kind of
build. In GitHub Actions, set the matching
[inputs of setup-tmux](/setup-tmux/inputs/), because the Action reads only the
version from `mise.toml`.
