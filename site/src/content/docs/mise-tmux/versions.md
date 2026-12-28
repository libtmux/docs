---
title: Versions and builds
description: Install older tmux releases and previews with mise-tmux, or build a commit, a pull request, a fork, a patch or a local checkout.
supportedPorts: []
sidebar:
  label: Versions and builds
  order: 1
tableOfContents: true
---

A version is a release such as `3.8`, the rolling `preview` build, a git ref or
a name you choose for a build of your own. List the releases, from 3.0a onward:

```console
$ mise ls-remote tmux
```

| Version | How it installs |
| --- | --- |
| 3.6a and newer, except 3.7 | Prebuilt binary from [tmux/tmux-builds](https://github.com/tmux/tmux-builds) |
| `preview` | Prebuilt binary of upstream `master` |
| 3.0a to 3.6, and 3.7 | Built from the release's source |
| Git refs, patches and local checkouts | Built from source |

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

## Read `.tmux-version`

To keep the version in a `.tmux-version` file, turn on the setting for tmux:

```toml title="mise.toml"
[settings]
idiomatic_version_file_enable_tools = ["tmux"]
```

## Change how a release is built

`compile` builds a release that has a prebuilt binary, and `configure_args`
passes flags to `./configure`:

```toml title="mise.toml"
[tools.tmux]
version = "3.8"
compile = true
configure_args = ["--disable-utf8proc"]
```

To apply patches, give the build a version name of its own. It then installs
beside the stock release that `base` names:

```toml title="mise.toml"
[tools.tmux]
version = "3.8-patched"
base = "3.8"
patches = ["./patches/fix.patch"]
```

## Build a commit, branch or pull request

`rev:`, `ref:`, `branch:` and `tag:` build from tmux's git repository:

```console
$ mise install tmux@rev:ce276a1d26271725d8164967cccba4ed11fe2bec
```

`git_ref` gives such a build a name. This one is a pull request:

```toml title="mise.toml"
[tools.tmux]
version = "pr-4559"
git_ref = "refs/pull/4559/head"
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
source = "../tmux"
```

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
own copy. A missing requirement stops the install with an error, because the
plugin installs no system packages.

On Debian and Ubuntu:

```console
$ sudo apt-get install build-essential bison libncurses-dev pkg-config \
    autoconf automake
```

On Fedora and RHEL:

```console
$ sudo dnf install gcc make bison ncurses-devel pkgconf-pkg-config \
    autoconf automake
```

On macOS, install the compiler:

```console
$ xcode-select --install
```

Then, for git and local builds:

```console
$ brew install autoconf automake pkg-config
```
