# A port's docs folder

Each port keeps its own documentation, in the `docs` folder of its repository.
This repository holds the site that draws it.

| Path | What it holds |
|---|---|
| `docs/libtmux-docs.toml` | the port's name, packages, install commands and other settings |
| `docs/pages/` | its written pages, at their place in the port's address |
| `docs/data/` | facts written or recorded by hand: featured examples, recordings, copy, the names each release added |
| `docs/overrides/` | files that replace or add to `site/src/` in this port's build alone |

A repository with several ports gives each its own folder one level down, such
as `docs/pages/kotlin/` and `docs/data/kotlin/`. One `libtmux-docs.toml`
describes them all.

Anything a build makes from source stays out of the folder: the API reference,
source guides, MCP tool lists and tmux coverage.

## Work on a port's pages

Run this in the port's checkout. It needs Node 24 or later, but neither a
copy of this repository nor the port's own toolchain:

```console
$ npx github:libtmux/docs dev
```

Name the port when the repository has several:

```console
$ npx github:libtmux/docs dev kotlin
```

The first start downloads the site and takes about a minute. npm can stall on
that download without a message: if nothing appears after two minutes, stop the
command and start it again.

From a clone of this repository, `node ../docs/scripts/libtmux-docs.mjs dev`
does the same with that clone's code.

Pages, data, settings and overrides come from the folder. The README and any
other guide the port keeps elsewhere come from the checkout too. An edit to any
of them shows in the browser. The API reference, and everything about the other
ports, comes from what each port last published. `--offline` uses the copy an earlier run kept.
One copy of this repository serves one port at a time.

This is also how to read a pull request's pages: check it out, then run the
command. No pull request puts pages online.

To see an API change, build the port as its workflow does. See
[With the docs action](ci.md#with-the-docs-action).

## Keep the port's own checks off the pages

A port's checks that read all Markdown under `docs/` find the site's pages too.
Leave `docs/pages` out of them: a page links by web address, so a check for
files in the repository calls its links broken, and its examples are not
registered with the port's test suite.

A test that reads `docs.yml` changes together with that workflow.

## Settings

```toml
schema = 1

[ports.go]
name = "Go"
repo = "libtmux/libtmux-go"
packageName = "github.com/libtmux/libtmux-go/tmux"
```

A port's settings are the fields of `Port` in
[`site/src/lib/ports.ts`](../site/src/lib/ports.ts), which explains each one.

Python's API is read from two more repositories. Its settings name the commit
of each:

```toml
[companions]
"tmux-python/tmuxp" = "<full commit>"
"tmux-python/libtmux-mcp" = "<full commit>"
```

## Overrides

`docs/overrides/components/Header.astro` replaces
`site/src/components/Header.astro` while this port builds. No other port and no
shared page sees it. The path must match the version of this repository that the
port's workflow is pinned to, so check overrides when moving the pin.

## Core examples and the CI that runs them

`docs/data/core-capabilities.json` lists the examples on the Core page. Each
entry names the workflow step that runs the example and the lines that check
its result. A build reads them all at the commit it documents, and stops when
one is no longer there. A change to that workflow or its scripts can therefore
need a change to the entry.

Some workflows plan a job's matrix with a script. The build then runs the
planning step in the checkout, as it runs on a push, and looks for the row that
`ci.matrix` names. Such an entry claims `"events": ["push"]`: what a pull
request plans depends on the files it changes.

- The docs job installs what the step needs, as the job that runs it in CI does.
- The step gets the `env` of its workflow, its job and itself, and the variables
  GitHub sets for the event, commit and branch. It gets no token.
- A build stops at a workflow it cannot follow, and names the part: a secret,
  another `github` value, a container, or a step that writes to `GITHUB_ENV`.
- The checkout has no uncommitted changes to tracked files.
- The build writes the plan, so a `core-example-matrices.json` in `docs/data/`
  stops it.

## How a build puts the folder in place

`scripts/port-docs.mjs lay` copies the folder to where the site reads it, beside
what every other port last published. It stops on a data file the site does not
read, and on a port that describes an address belonging to another repository.
[`site/src/data/ports.json`](../site/src/data/ports.json) says which repository
owns each address, and in which order the ports are listed.

Each port publishes its documentation again as `/<port>/port-data.json.gz`. The
shared pages and the other ports quote it from there. A port whose copy was
written by an incompatible version of this repository is left out, and the log
names it.
