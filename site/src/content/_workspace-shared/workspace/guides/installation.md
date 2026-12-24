---
description: Install the workspace command and load a session on a private tmux socket.
product: workspace
sidebar:
  group: Guides
  label: Install and load a workspace
  order: 23
tableOfContents: true
title: Install and load a workspace
---

<!-- port:py -->
The runnable terminal loader is the separate Python application tmuxp. It
needs Python 3.10 or newer and, through its libtmux dependency, tmux 3.3a or
newer. Install it in an isolated tool environment with uv:
```console
$ uv tool install tmuxp
```

On Python 3.10, uv installs tmuxp 1.76.0 with `libtmux` 0.62.0, which also
supports tmux 3.2a.

The tool environment owns tmuxp's Python dependencies, including libtmux.

## Create the input

Save this file as [`workspace.yaml`](./#create-the-input) in a writable directory:

```yaml
session_name: workspace-guide
windows:
  - window_name: editor
    layout: even-horizontal
    panes:
      - echo ready
      - echo second
```

Load the session detached. Reserve the socket name for this walkthrough:

```console
$ tmuxp load \
    -L workspace-guide \
    -d \
    workspace.yaml
```

Inspect the two panes:

```console
$ tmux -L workspace-guide list-panes -t '=workspace-guide:editor'
```

Attach when ready:

```console
$ tmux -L workspace-guide attach-session -t '=workspace-guide'
```

Detach with your configured tmux detach binding. Before cleanup, optionally try
[export and reload](../export-session/). Remove only this walkthrough's session
when finished:

```console
$ tmux -L workspace-guide kill-session -t '=workspace-guide'
```
## Continue

[Discovery](../discovery/) explains project files and saved names. [Configuration](../../configuration/) describes accepted fields, and [load](../../cli/load/) documents all flags.
[tmuxp reference source](https://github.com/tmux-python/tmuxp/blob/v1.84.0/src/tmuxp/cli/__init__.py).
<!-- /port -->

<!-- port:ts,rs,go,java,csharp,cxx,swift -->
Install the released `tmux-workspace`, then load a small session on a private
socket. Use a Unix shell with tmux 3.3a or newer on `PATH`.

<a id="build-the-command"></a>

## Install the command

<!-- port:ts -->
Use Node.js 22.12 or newer. Install the command from npm:

```console
$ npm install --global @libtmux/workspace-cli@0.1.9
```

npm links `tmux-workspace` into the `bin` directory of its global prefix. If
your shell cannot find the command, add that directory to `PATH`:

```console
$ export PATH="$(npm prefix --global)/bin:$PATH"
```
<!-- /port -->
<!-- port:rs -->
Use Rust 1.85 or newer. Install the command from crates.io:

```console
$ cargo install --locked tmux-workspace@0.4.8
```

Put Cargo's binary directory on `PATH`, unless you have configured another
place for installed commands:

```console
$ export PATH="$HOME/.cargo/bin:$PATH"
```
<!-- /port -->
<!-- port:go -->
Use Go 1.26 or newer. Install the command from its module:

```console
$ go install \
    github.com/libtmux/libtmux-go/workspace/cmd/tmux-workspace@v0.2.0
```

Go installs `tmux-workspace` in `GOBIN`, or in `bin` under `GOPATH` when
`GOBIN` is unset. Put that directory on `PATH`:

```console
$ export PATH="$(go env GOPATH)/bin:$PATH"
```
<!-- /port -->
<!-- port:java -->
The release has no prebuilt launcher, so build the command from the release's
tag. Use JDK 25 or newer.

```console
$ git clone \
    --depth=1 \
    --branch v0.1.5 \
    https://github.com/libtmux/libtmux-java.git
```

```console
$ cd libtmux-java
```

Build it with the repository's Gradle wrapper:

```console
$ ./gradlew --no-daemon --max-workers=2 :libtmux-workspace-cli:installDist
```

```console
$ export PATH="$PWD/libtmux-workspace-cli/build/install/tmux-workspace/bin:$PATH"
```

Keep the distribution's `bin` and `lib` directories together. Set `JAVA_HOME`
to the JDK if Java is not already on `PATH`.
<!-- /port -->
<!-- port:csharp -->
Use the .NET 10 or .NET 11 SDK. Install the command from NuGet:

```console
$ dotnet tool install \
    --global \
    --version 0.5.1 \
    LibTmux.Workspace.Cli
```

.NET installs `tmux-workspace` in
[`$HOME/.dotnet/tools`](https://learn.microsoft.com/en-us/dotnet/core/tools/dotnet-tool-install#global-tools).
Put that directory on `PATH`:

```console
$ export PATH="$HOME/.dotnet/tools:$PATH"
```
<!-- /port -->
<!-- port:cxx -->
The release has no prebuilt `tmux-workspace`, so build the command from the
release's tag:

```console
$ git clone \
    --depth=1 \
    --branch v0.2.0 \
    https://github.com/libtmux/libtmux-cxx.git
```

```console
$ cd libtmux-cxx
```

The `cxx-dev` preset needs Clang 18.1.3, libc++ 18.1, CMake 3.25 or newer, and
Ninja:

```console
$ cmake --preset cxx-dev \
    -DLIBTMUX_BUILD_TESTS=OFF \
    -DLIBTMUX_BUILD_EXAMPLES=OFF \
    -DLIBTMUX_BUILD_MCP_SERVER=OFF
```

```console
$ cmake --build --preset cxx-dev --target tmux-workspace -j2
```

```console
$ export PATH="$PWD/build/cxx-dev/apps/workspace:$PATH"
```
<!-- /port -->
<!-- port:swift -->
The release has no prebuilt command, so build it from the release's tag:

```console
$ git clone \
    --depth=1 \
    --branch 0.1.1 \
    https://github.com/libtmux/libtmux-swift.git
```

```console
$ cd libtmux-swift
```

Use Swift 6.2 and enable YAML decoding for this walkthrough:

```console
$ swift build \
    --force-resolved-versions \
    --traits YAMLWorkspaces \
    --product tmux-workspace
```

```console
$ export PATH="$PWD/.build/debug:$PATH"
```

A Linux executable still needs its Swift runtime libraries. Keep the matching
toolchain available when running it.
<!-- /port -->

Check that this shell finds the command:

```console
$ tmux-workspace --help
```

## Create the input

Keep this shell open for the rest of the walkthrough, so it keeps the exported
`PATH`. Create a temporary working directory on a filesystem that
supports Unix sockets, then enter it:

```console
$ WORKSPACE_TMP="$(mktemp -d)"
```

```console
$ cd "$WORKSPACE_TMP"
```

Save this as `workspace.yaml`:

```yaml title="workspace.yaml"
session_name: workspace-guide
windows:
  - window_name: editor
    layout: even-horizontal
    panes: [null, null]
```

## Load and inspect

```console
$ tmux-workspace load \
    -S "$WORKSPACE_TMP/tmux.sock" \
    -f /dev/null \
    -d \
    --json \
    workspace.yaml
```

`-d` leaves the session detached. Inspect its panes using the same socket:

```console
$ tmux -S "$WORKSPACE_TMP/tmux.sock" list-panes -t '=workspace-guide:editor'
```

Attach interactively with `tmux -S "$WORKSPACE_TMP/tmux.sock" attach-session -t
'=workspace-guide'`. Detach with your tmux detach binding before continuing.

## Capture and clean up

```console
$ tmux-workspace freeze -S "$WORKSPACE_TMP/tmux.sock" --json workspace-guide
```

Try [export and reload](../export-session/) before cleanup. Capture cannot
recover original scripts, command history or application state.

Remove only the session created by this walkthrough when finished:

```console
$ tmux -S "$WORKSPACE_TMP/tmux.sock" kill-session -t '=workspace-guide'
```

The configuration remains in the temporary directory. Keep the session running
when following guides that continue this example.

## Continue

[Configuration](../../configuration/) describes execution fields;
[discovery](../discovery/) finds saved files. Read the [load reference](../../cli/load/)
and [automation](../automation/) for attachment, output and failure handling.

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
