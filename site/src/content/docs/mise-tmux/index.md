---
title: mise-tmux
subtitle: Pin a tmux release for each project and install it with mise.
description: Pin a tmux release in mise.toml, install it with mise and check the version. Use the same file to install tmux in GitHub Actions.
supportedPorts: []
sidebar:
  label: Overview
  order: 0
tableOfContents: false
cards:
  - label: Versions and builds
    href: /mise-tmux/versions/
    body: Install older releases and previews, or build a commit, a fork, a patch or a local checkout.
  - label: Tool options
    href: /mise-tmux/options/
    body: Look up each setting of the tmux entry in mise.toml, with its default.
  - label: setup-tmux
    href: /setup-tmux/
    body: Install the version from your mise.toml in GitHub Actions, and cache it between runs.
---

mise-tmux is a plugin for [mise](https://mise.jdx.dev/), which installs the
tools a project names in its `mise.toml`. The plugin needs mise 2026.11.13 or
newer on Linux or macOS, on `amd64` or `arm64`. tmux 3.8 installs as a prebuilt
binary, so you need no compiler.

Without the plugin, mise installs `tmux` 3.6a and newer, except 3.7, from
[tmux/tmux-builds](https://github.com/tmux/tmux-builds). The plugin adds the
other releases, previews, build flags, patches, commits and forks.

## Pin a tmux release

Add the plugin and a tmux version to your project's `mise.toml`:

```toml title="mise.toml"
[plugins]
tmux = "https://github.com/libtmux/mise-tmux"

[tools]
tmux = "3.8"
```

Install what the file names:

```console
$ mise install
```

Check the version that the project uses:

```console
$ mise exec -- tmux -V
tmux 3.8
```

Start it the same way:

```console
$ mise exec -- tmux
```

To type only `tmux`,
[activate mise in your shell](https://mise.jdx.dev/getting-started.html#activate-mise).
Without that, `tmux` starts the system's copy, if there is one.

Commit `mise.toml`, and everyone who runs `mise install` in the project gets
the same tmux.

## Pin a release from the command line

One command writes the plugin and the version to `mise.toml`, and installs both:

```console
$ mise use vfox:libtmux/mise-tmux@3.8
```

`vfox:` tells mise to install a plugin from the GitHub repository that follows
it. mise asks whether to install this community plugin and preselects `No`, so
choose `Yes`. The name is now in the file, and your teammates get the same
plugin:

```toml title="mise.toml"
[tools]
"vfox:libtmux/mise-tmux" = "3.8"
```

Their first `mise install` asks the same question. An image build has no terminal
to answer in, so pass `--yes` there:

```console
$ mise install --yes
```

With the [`[plugins]` entry](#pin-a-tmux-release), `mise install` does not ask.
The other examples on these pages use its name, `tmux`.

## Pin or update the plugin

These steps are for the `[plugins]` entry, which names the plugin `tmux`.
Options and defaults may change before mise-tmux 1.0. To stay on one version of
the plugin, add its tag to the address:

```toml title="mise.toml"
[plugins]
tmux = "https://github.com/libtmux/mise-tmux#v0.1.0"
```

mise reads `[plugins]` only when it installs a plugin. If you already have
mise-tmux, install it again from the file:

```console
$ mise plugins install --force tmux
```

Without a tag in the address, get the plugin's newest version with:

```console
$ mise plugins update tmux
```

The [changelog](https://github.com/libtmux/mise-tmux/blob/main/CHANGELOG.md)
marks each change that breaks an earlier version.

## Use the same version in GitHub Actions

[setup-tmux](/setup-tmux/) reads the tmux version from this `mise.toml`, so a
workflow tests the release you have locally. Add these steps to a job:

```yaml
- uses: actions/checkout@v7
- uses: libtmux/setup-tmux@v0
  with:
    version-file: mise.toml
- run: tmux -V
```

The Action takes only the version from the file, and the runner needs no mise.
See [what the Action reads](/setup-tmux/#use-the-version-in-misetoml).
