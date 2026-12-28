---
title: Tool options
description: Look up every option of the tmux entry in mise.toml that mise-tmux reads, with its type, default and effect.
supportedPorts: []
sidebar:
  label: Tool options
  order: 2
tableOfContents: false
---

Options belong to the tmux entry in `mise.toml`. `version` is the only one an
install needs:

```toml title="mise.toml"
[tools.tmux]
version = "3.8"
compile = true
configure_args = ["--disable-utf8proc"]
```

| Option | Type | Default | Effect |
| --- | --- | --- | --- |
| `compile` | bool | `false` | Builds the release from source even when it has a prebuilt binary. |
| `base` | string | none | Names the release, such as `"3.8"`, that a custom version name builds from source. |
| `repo` | string | `https://github.com/tmux/tmux.git` | Sets the git repository for builds from a git ref. |
| `source` | string | none | Builds a local tmux checkout. The plugin copies the directory and never changes it. |
| `git_ref` | string | none | Names the branch, tag, commit or `refs/pull/<n>/head` in `repo` or `source` that a custom version name builds. |
| `patches` | string[] | `[]` | Applies local patch files in order before `./configure`. Builds from source. |
| `configure_args` | string[] | `[]` | Passes arguments to `./configure`. Flags that set an install directory are refused. Builds from source. |
| `bundle_libevent` | bool | `false` | Builds from source with a static libevent 2.1.12. This is automatic when the system has no libevent 2 or newer. |
| `skip_smoke_test` | bool | `false` | Skips starting an isolated tmux server after `tmux -V`. |

Relative paths in `patches` and `source` start at the directory of
`mise.toml`. To install from a subdirectory, begin the path with
`{{ config_root }}/`.

[Versions and builds](/mise-tmux/versions/) has an example for each kind of
build. In GitHub Actions, set the matching
[inputs of setup-tmux](/setup-tmux/inputs/), because the Action reads only the
version from `mise.toml`.
