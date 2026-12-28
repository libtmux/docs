---
title: Versions and builds
description: Install older tmux releases and previews with mise-tmux, or build a commit, a pull request, a fork, a patch or a local checkout.
supportedPorts: []
sidebar:
  label: Versions and builds
  order: 1
tableOfContents: true
---

The examples on this page need the
[`[plugins]` entry](/mise-tmux/#pin-a-tmux-release) in `mise.toml`. Run
`mise install` once first, so that mise has the plugin.

A version is a release such as `3.8`, the rolling `preview` build, a git ref or
a name you choose for a build of your own. List the releases that the plugin
knows:

```console
$ mise ls-remote tmux
```

| Version | How it installs |
| --- | --- |
| `3.6a`, `3.6b`, `3.7a`, `3.7b`, `3.7c`, `3.8`, `3.8a` | Prebuilt binary from [tmux/tmux-builds](https://github.com/tmux/tmux-builds) |
| Newer than `3.8a` | Prebuilt binary from tmux/tmux-builds, or built from the release's source until there is one |
| `preview` | Prebuilt binary of upstream `master` |
| `3.0a`, `3.1c`, `3.2a`, `3.3`, `3.3a`, `3.4`, `3.5`, `3.5a`, `3.6`, `3.7` | Built from the release's source |
| Git refs, patches and local checkouts | Built from source |

An older release that the table leaves out needs its tag, such as
`tmux@tag:3.2`.

Builds from source need [a compiler and a few libraries](#install-build-requirements).

## Install several releases

Releases install side by side:

```console
$ mise install tmux@3.3a tmux@3.5a tmux@3.8
```

Run one without changing the project's version:

```console
$ mise exec tmux@3.5a -- tmux -V
tmux 3.5a
```

Each release has a directory of its own, and its program is
`installs/tmux/<version>/bin/tmux` in mise's data directory.

## Follow upstream development

`preview` is built from tmux's `master` branch and changes as it does:

```console
$ mise install tmux@preview
```

Get the newest build later. This leaves the version in `mise.toml` as it is:

```console
$ mise install --force tmux@preview
```

## Read `.tmux-version`

Put the version in a `.tmux-version` file beside `mise.toml`:

```text title=".tmux-version"
3.8
```

mise reads it when `mise.toml` has this setting. The plugin still needs its
`[plugins]` entry:

```toml title="mise.toml"
[settings]
idiomatic_version_file_enable_tools = ["tmux"]

[plugins]
tmux = "https://github.com/libtmux/mise-tmux"
```

Leave `tmux` out of `[tools]`, because a version there wins over the file.

## Change how a release is built

`compile` builds a release that has a prebuilt binary, and `configure_args`
passes flags to `./configure`:

```toml title="mise.toml"
[tools.tmux]
version = "3.8"
compile = true
configure_args = ["--disable-utf8proc"]
```

mise skips a version that is already installed. To rebuild it after you change
these settings, a patch or a [local checkout](#build-a-local-checkout), add
`--force`:

```console
$ mise install --force tmux
```

To apply patches, give the build a version name of its own. It then installs
beside the stock release that `base` names:

```toml title="mise.toml"
[tools.tmux]
version = "3.8-patched"
base = "3.8"
patches = ["{{ config_root }}/patches/fix.patch"]
```

`{{ config_root }}` is the directory of `mise.toml`.

## Build a commit, branch or pull request

`rev:`, `ref:`, `branch:` and `tag:` build from tmux's git repository:

```console
$ mise install tmux@rev:ce276a1d26271725d8164967cccba4ed11fe2bec
```

`git_ref` gives such a build a name. This one is
[pull request 5615](https://github.com/tmux/tmux/pull/5615), which adds the
Kitty keyboard protocol:

```toml title="mise.toml"
[tools.tmux]
version = "pr-5615"
git_ref = "refs/pull/5615/head"
```

`repo` builds from a fork:

```toml title="mise.toml"
[tools.tmux]
version = "my-fork"
repo = "https://github.com/user/tmux.git"
git_ref = "topic-branch"
```

## Build a local checkout

`source` copies a checkout to a temporary directory and builds it there. The
build has your uncommitted edits, and your checkout stays as it was:

```toml title="mise.toml"
[tools.tmux]
version = "local-wip"
source = "{{ config_root }}/../tmux"
```

After more edits, build it again with `mise install --force tmux`.

If you already built the checkout, use its program as it is. The path is a
directory that has `tmux` or `bin/tmux` in it:

```toml title="mise.toml"
[tools]
tmux = "path:../tmux"
```

## Use one version with different options

mise keeps one install for each version name. To have a stock and a changed
3.8 under the same name, turn on mise's experimental identity layout:

```toml title="mise.toml"
[settings]
experimental = true
install_layout = "identity"
```

Move the installs you already have to that layout:

```console
$ mise installs migrate tmux
```

## Install build requirements

A build from source needs a C compiler, `make`, `pkg-config`, `bison` or `yacc`,
and the ncurses headers. Git and local builds also need `git`, `autoconf` and
`automake`. When the system has no libevent 2 or newer, the plugin builds its
own copy. The plugin installs no system packages, so a missing requirement stops
the install with an error.

On Debian and Ubuntu:

```console
$ sudo apt-get update
$ sudo apt-get install build-essential bison libncurses-dev pkg-config \
    git autoconf automake
```

On Fedora and RHEL:

```console
$ sudo dnf install gcc make bison ncurses-devel pkgconf-pkg-config \
    git autoconf automake
```

As root in a container without `sudo`, leave `sudo` out. An image build also
needs `-y` after `install`.

On macOS, install the compiler, and `pkg-config` with
[Homebrew](https://brew.sh/):

```console
$ xcode-select --install
$ brew install pkg-config
```

Then, for git and local builds:

```console
$ brew install autoconf automake
```
