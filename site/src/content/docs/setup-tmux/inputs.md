---
title: Inputs and outputs
description: Look up every input of the setup-tmux GitHub Action with its default, the inputs that do not combine, and every output for later steps.
supportedPorts: []
sidebar:
  label: Inputs and outputs
  order: 2
tableOfContents: true
---

Every input is optional. This step sets one input, and the next reads an output:

```yaml
- id: tmux
  uses: libtmux/setup-tmux@v0
  with:
    version: "3.8"
- run: echo "${{ steps.tmux.outputs.version }}"
```

## Inputs

| Input | Default | Effect |
| --- | --- | --- |
| `version` | empty, which means `latest` | Selects a release (`3.8`, `3.5a`), `latest`, `preview` or a git ref (`rev:`, `tag:`, `branch:`, `ref:`). |
| `version-file` | empty | Reads the version from a `.tmux-version`, `.tool-versions` or `mise.toml` file. |
| `prefix` | empty | Installs to `<prefix>/bin/tmux`. Name a new or empty directory, because the Action deletes what is in it. The default is a directory below `RUNNER_TEMP`. |
| `add-to-path` | `true` | Adds `<prefix>/bin` to `PATH` for later steps. |
| `compile` | `false` | Builds from source even when the release has a prebuilt binary. |
| `configure-args` | empty | Passes arguments to `./configure`. Flags that set an install directory are refused. Builds from source. |
| `patches` | empty | Applies local patch files, one on each line, in order. Builds from source. |
| `repo` | `https://github.com/tmux/tmux.git` | Sets the git repository for builds from a git ref. |
| `bundle-libevent` | `auto` | Chooses libevent. `auto` links a static libevent 2.1.12 into builds from source, `true` also forces such a build, and `false` uses the system's libevent. |
| `cache` | `true` | Restores and saves the install with `actions/cache`. |
| `install-dependencies` | `true` | Installs missing build packages with `apt-get` or Homebrew when a build from source is not in the cache. |
| `skip-smoke-test` | `false` | Skips starting an isolated tmux server after `tmux -V`. |
| `github-token` | the job's `github.token` | Looks up releases through GitHub's API. The Action never writes the token to `GITHUB_ENV`. |

## Inputs that do not combine

The Action stops with an error for these:

- `version` with `version-file`.
- The version `preview` with `compile`, `configure-args`, `patches` or
  `bundle-libevent: "true"`. Build `branch:master` instead.
- `repo` without a branch, tag or commit of that repository in `version`. The
  Action looks up `latest` and `preview` only for tmux's own repository.

`configure-args` takes one line, so a YAML `|` block fails. `patches` takes
paths, not URLs.

## Outputs

| Output | Value |
| --- | --- |
| `version` | The version that `tmux -V` reports, without `tmux` in front. |
| `binary` | The absolute path of the `tmux` program. |
| `prefix` | The absolute path of the install directory. |
| `mode` | `prebuilt` or `source`. |
| `source` | The archive's SHA-256 for a release or preview, or the full commit id for a git build. |
| `cache-key` | The key of this install in the cache. |
| `cache-hit` | `true` when the install came from the cache, otherwise `false`. |
