# CI and deployment

Each port repository builds its documentation tree and publishes it to its own
prefix, `/<port>/`, with the action in this repository. This repository
publishes the shared pages at `/` and tmux's own documents at `/tmux/`. Nobody
writes another repository's tree. Java owns its Kotlin, Scala and Clojure
prefixes; .NET owns C# and F#. `site/src/data/ports.json` names the repository
that owns each address.

The site has one tree per port, in English, built from the port's default
branch. The versions it keeps are tmux's: `/tmux/3.2a/` and `/tmux/3.7c/` stay
beside `/tmux/latest/`.

Each port's workflow pins the action to a full commit SHA. The action builds the
port from its checkout, checks the finished tree, and only then signs in to AWS.
The port's IAM role admits its own repository and `docs` environment, and can
write only that port's prefixes.

## Prefix and cache policy

The action writes a port to `<port>/` and nowhere else.

Every page carries `public, max-age=0, s-maxage=300`, so the edge picks up a
republish within five minutes and a port publication issues no invalidation.
Content-hashed files under `_astro/` are the exception: they are cached for a
year, because a change gives them a new name. `deploy-shell.yml` invalidates the
front page alone, which is what a person reloads after a deploy.

The publisher syncs with `--delete` inside its own prefix, so a page the build
no longer writes is removed. The trees a port published when it had one per
release are at `en/<port>/`, outside that prefix, and no sync reaches them. The
edge forwards their addresses to the port's one tree.

## What the shared pages read from each port

The shared pages quote the ports, link into them, and hold the search index
over all of them, without building any port. Each trunk build therefore writes
these files beside its pages:

| File | Used for |
|---|---|
| `build-provenance.json` | which source and docs revision the tree came from |
| `port-data.json.gz` | the port's settings, pages, data, API model and guides, which the shared pages and the other ports quote |
| `search.ndjson.gz` | the port's search records |
| `targets.json` | the addresses other pages link to |
| `docs.json` | the port's page list |

Each tmux version, such as `/tmux/3.7c/`, is a published tree too. It carries
`build-provenance.json` and `targets.json`. Only `/tmux/latest/` also carries
`search.ndjson.gz`, because search covers the latest release alone.

`scripts/fetch-published.mjs` downloads them, and `trees.json` at the site root
records which build of each tree, and which docs commit, the shared pages were
made from. The hourly `deploy-shell.yml` run compares that file with the live
records and its own commit, and builds only when one of them or a package
registry moved. A port's new pages are readable as soon as the port publishes;
search and the shared pages follow within the hour.

Publishing uploads `build-provenance.json` and `trees.json` after every other
file. A run that starts during an upload therefore reads the previous record
beside some newer files. The downloader checks each file against the record,
waits up to six minutes for the two to agree, and then fails and names the
file. The site keeps its last deploy, and an hourly run tries again if a record
or the docs commit differs from `trees.json`. If a port's upload stopped
halfway, each run that builds fails until that port publishes again.

The hourly run builds the shared pages only. If `build-tmux` or `publish-tmux`
fails, re-run that job, or start `deploy-shell.yml` by hand.

A port may be built from an older docs commit than the shared pages, because its
workflow pins one. An example that port was built too early to publish keeps the
copy committed here, at the revision it was read from. So does an example that
no longer holds the lines a page quotes, with a warning in the log. A
link to a page the port does not have yet is a warning in the deploy log.

A tree that has not been published yet is left out of the inventory and search,
and the log names it. Trees can therefore be published in any order, and the
next hourly run adds the new one.

A page a port retires keeps its address: the build compares its pages with the
previous `build-provenance.json` and writes a redirect to the nearest page that
still exists.

## Port build provenance

The build writes `build-provenance.json` at the root of the port's tree. Every
HTML page links to it with `rel="describedby"`. The record contains the source
checkout's commit, this repository's commit, each checkout's dirty state, and a
sorted SHA-256 inventory of every regular file. Python also records the separate
workspace and MCP source checkouts. Only the record itself is excluded from the
inventory; symlinks are rejected.

Ruby, Lua, PowerShell, Julia, Perl and Lean also record `nativeGenerator`: the
native exporter's repository, commit and dirty state. The exporter is the one in
the selected source checkout, except Lean's, which is the reviewed commit named
here. A local build can take another with `LIBTMUX_DOCS_GENERATOR_CHECKOUT`.

A local build from a fork's checkout sets `LIBTMUX_DOCS_SOURCE_REPOSITORY` to
the fork. The record keeps that origin, and the action refuses to publish it.

Version badges, and the versions that install commands name, come from the
package registry state in `site/src/data/registry.json`. A build that publishes
asks the port's own registry through `scripts/resolve-registry.sh --port`. A
registry that does not answer leaves the port's entry in the `/registry.json`
the shell deploy last published.
`LIBTMUX_DOCS_REGISTRY` names the result, and `build-site.sh` puts it in place
of the committed file after the snapshot, so every page, integration and script
reads the same state. If the state cannot be resolved at all, the run warns and
keeps the releases the port last published. A port that has published none stops
instead.

The build also renders the guides of every port as this revision commits them,
and stops at a badge whose package the state does not have. So `--port` keeps
the committed entry of every other port, and the port's own entry keeps the
committed package names. A package that has no version left keeps its committed
one, with a warning.

No commit holds that state, so the tree carries it as `registry.json` and the
inventory records its digest. To rebuild such a tree, check out the recorded
revisions and set `LIBTMUX_DOCS_REGISTRY` to the published file. A pull request
depends on no other service, so it keeps the releases the port last published.

Some install commands do not read the registry state in the port's own tree. C#
and F# name the version of the documented source, and Julia, Haskell, Lean and
the Erlang Git form name its revision.

The build snapshots its inputs before native generators run and rechecks their
Git HEADs when assembly starts, so files a generator writes do not count as
edits. A build from a dirty checkout can be read locally, but the action does not
publish it. Full local assemblies without a selected source checkout make no provenance claim.
Run IDs and timestamps are excluded from the tree so an identical rerun can
produce identical bytes.

A source-bound build regenerates the port's API model from the selected
checkout, and in the same step the pinned source copies
(`site/src/data/api-sources/<port>.json`) and, for Go and Rust, the behaviour
sidecar (`site/src/data/api/<port>.behavior.json`). The source pages, the
source pane and BehaviorFacts cite the model's lines, so they are read from
that checkout at the model's revision. The build stops when a cited text file
cannot be read there, and the site refuses a model paired with copies or a
sidecar of another revision.

A selected-source build also captures MCP contracts from the selected product's
runtime, so the port's workflow installs what its MCP server needs before the
action runs. A missing tool or contract fails the build. Wrapper languages and
Lua have no MCP runtime and are excluded through the product catalog. The
capture requests advertised contracts only.

Before it signs in to AWS, the action verifies the record against the finished
tree: the port and the repository that owns it, clean inputs, the source commit,
this repository's commit, and every file's bytes. Native shell URL normalization
runs before hashing and again during verification, so a later change to any byte
stops the run.

The record is a build and publication trace, not an attestation of which
workflow produced it. The port's IAM role is the separate control over who may
publish.

## With the docs action

`action.yml` builds a port and publishes it from one job of the port's own
workflow. The port sets up its own toolchain first, so this repository needs no
step for that language. Go's whole job is:

```yaml
jobs:
  docs:
    runs-on: ubuntu-24.04
    environment: ${{ github.event_name != 'pull_request' && 'docs' || '' }}
    permissions: { contents: read, id-token: write }
    steps:
      - uses: actions/checkout@<sha>
        with: { fetch-depth: 0, persist-credentials: false }
      - uses: actions/setup-go@<sha>
        with: { go-version-file: mcp/go.mod }
      - uses: libtmux/setup-tmux@<sha>
      - uses: libtmux/docs@<sha>
        with:
          port: go
          publish: ${{ github.event_name != 'pull_request' }}
          role-arn: ${{ secrets.LIBTMUX_DOCS_ROLE_ARN }}
          bucket: ${{ secrets.LIBTMUX_DOCS_BUCKET }}
```

Go, Rust, TypeScript, Java's and .NET's families are read from source. Every
other port exports its API first, with commands passed as `prepare`:

```yaml
      - uses: libtmux/docs@<sha>
        with:
          port: haskell
          prepare: |
            python3 "$LIBTMUX_DOCS/packages/api-model/scripts/export-haskell.py" \
              --checkout "$PWD"
```

The commands run in the port's checkout and stop at the first failure.
`$LIBTMUX_DOCS` is this repository's folder, for the exporters kept here. The
action records the checkout before they run, so files they write do not count
as uncommitted changes. A port that skips its export fails the build instead of
publishing an older API.

The port's pages, data and settings come from its `docs` folder. See
[A port's docs folder](port-folder.md).

Two ports read a second repository, which the action downloads:

| Port | Variable | Repository | Commit named by |
|---|---|---|---|
| `py` | `LIBTMUX_DOCS_WORKSPACE_PY`, `LIBTMUX_DOCS_MCP_PY` | `tmuxp`, `libtmux-mcp` | the port's `libtmux-docs.toml` |
| `lean` | `LIBTMUX_DOCS_CHECKOUT_LEAN_EXPORTER` | the reviewed exporter commit | this revision |

Lean's compiler is still reviewed here. Before the port can publish with a new
Lean version, run the homepage program with it and add its commit to
`packages/api-model/src/languages/lean.ts`.

The action refuses to start unless it is pinned to a full commit, which the
published record then names. It publishes only from the port's own repository,
from a clean checkout, and never from a pull request. It checks the built tree
before it signs in to AWS: a link to a page or heading the port does not have
stops the run. A link that another port broke is a warning, since this port
cannot repair it, and so is one in the pages Sphinx writes for Python.

Two ports have more checks here, which run before the sign-in too. Lean's pages
must offer each example program and its output, and give every public name a
page and a source link. For Rust, the programs on the pages must equal their
source files, install from GitHub and print what the page says, so its job
needs Cargo and tmux.

### Pull requests

A pull request runs the same job without publishing. It needs no secret, so a
fork's pull request gets the same checks. Nothing it builds goes online or is
kept.

To see a pull request's pages, check it out and start the site on your own
machine. Here `12` is the pull request's number:

```console
$ gh pr checkout 12
```

```console
$ npx github:libtmux/docs dev
```

[Work on a port's pages](port-folder.md#work-on-a-ports-pages) says what that
shows and what it leaves out.

### Publish to Cloudflare

A port can go to a Cloudflare Worker instead of AWS, or to both. Name the
Worker, and give the action a token that may deploy it:

```yaml
      - uses: libtmux/docs@<sha>
        with:
          port: go
          publish: ${{ github.event_name != 'pull_request' }}
          cloudflare-worker: libtmux-org-go
          cloudflare-api-token: ${{ secrets.CLOUDFLARE_API_TOKEN }}
          cloudflare-account-id: ${{ secrets.CLOUDFLARE_ACCOUNT_ID }}
```

The Worker must already exist and have its address, `libtmux.org/go/*`. The
action only deploys to it, so the token can be limited to that one Worker with
the `Individual Workers Editor` role. A `cf` sign-in cannot create such a
token; an API token that may write account tokens can.

`scripts/publish-cloudflare.mjs` sends the files that Cloudflare does not hold,
then deploys them all at once. It differs from publishing to AWS in three ways:

- A Worker holds 20,000 files on Cloudflare's free plan and 100,000 on its paid
  one. The largest port has about 14,500.
- A file may be 25 MiB. A larger `.json` or `.inv` file is stored compressed;
  any other is left out, with a warning.
- A deploy removes the files of the one before it, so a page that was open
  during the deploy may ask for a script or style that is gone.

The shared pages and tmux have more files than one Worker holds.
`publish-cloudflare.mjs --shared` splits them as `infra/cloudflare-workers.json`
says. Keep that file in step with the routes, which are not in this repository.
libtmux.org is served from AWS, and no workflow here publishes to Cloudflare.

### What a port's repository needs

- A `docs` environment that admits the default branch and release tags, or the
  one branch the port publishes from.
- An OIDC role that trusts the repository's `docs` environment. Object writes and
  bucket listing stay inside the port's own prefixes, or its family's. The role
  needs no CloudFront permission. No list of approved commits is involved: the
  port's own pull request that moves the pin is the review.
- The secrets `LIBTMUX_DOCS_ROLE_ARN` and `LIBTMUX_DOCS_BUCKET`.
- A concurrency group that runs one publication at a time and does not cancel it.

A tag push can reach the build before the package registry lists the release.
The tree then names the previous version until the next publish. Run the
workflow again once the registry answers. Python's needs
`--ref docs-site-deploy` as well:

```console
$ gh workflow run docs.yml \
    -R <owner/repo> \
    -f publish=true
```

## This repo's own deploy (`deploy-shell.yml`)

This repository publishes two trees: the shared pages at `/`, and tmux's
manual, catalog and C reference at `/tmux/<version>/`. A tag on this repository
marks its own history and deploys to the same addresses a trunk push does.

Triggers and jobs:

| Trigger | Jobs |
|---|---|
| push to `main`, or a `v*` tag | `registry` → `build` → `publish-root`, and `build-tmux` → `publish-tmux` beside them |
| `schedule` (hourly) | `registry`; then `build` → `publish-root` when a package registry, a port or this repository moved since the last deploy |
| `workflow_dispatch` | the same jobs as a push |

The two are separate because they change for different reasons and take
different times: the shared pages build in about two minutes, and tmux's
versions, which change only with this repository, take about fifteen.

`registry` resolves `site/src/data/registry.json` against the live package
registries with `scripts/resolve-registry.sh`, falling back to the
`/registry.json` the last deploy published,
and hands the result to the build; `publish-root` then publishes it. Install commands therefore follow a port's release within the hour with
no commit here. A pull request builds from the committed file, so its result
depends only on the commit.

`publish-root` cannot use a port's publisher: its output spans several
top-level directories, and the bucket root is shared with every port. It lists
the top-level entries of `dist/`, fails if one is a port's prefix, syncs each
remaining directory with `--delete`, and copies the root-level files without it.
An IAM policy with `NotResource` backs the same rule, so a mistake here fails
the run rather than depending on IAM alone. `scripts/publish-root.sh tmux`
publishes the tmux tree by the same rules.

Both this job and the docs action keep a JSON file over CloudFront's
10,000,000-byte compression limit out of their `cp` and `sync` calls and upload
it last, gzip-encoded, through `scripts/large-json.sh`. The `publish-root`
artifact carries that script beside `publish-root.sh`.
`infra/cache-policy.md` explains why.

## Audit (`test.yml`)

Every pull request and every push to `main` runs the source checks before any
generator can refresh committed data, then assembles the whole site and reads
it with the publication output tests and the link audit.

Run the same audit locally:

```console
$ pnpm test:publication
```

No job in this workflow has OIDC, secrets or a GitHub Environment, so a pull
request uploads nothing, whether it comes from a fork or not. There is no
`workflow_run` handoff or checkout of its code under `pull_request_target`. To
see its pages, [build them locally](../.github/CONTRIBUTING.md#building-and-previewing).

A newer commit cancels the audit of the one before it. Publication keeps its
own queue in `deploy-shell.yml`, which nothing cancels.

## Header destination check (`verify-destinations.yml`)

Runs weekly and on demand. It asks each host the port header links to whether
the package, repository or API page still exists and still names what the
inventory says (`scripts/verify-destinations.mjs`), and holds the evidence
committed in `site/src/data/destination-evidence.json` to its age bound. It is
not a dependency of `test.yml` or `deploy-shell.yml`: a registry outage or an
old record must not block a docs change, and a change that touches none of this
does not fail because time passed.

The job installs the workspace with `pnpm install --frozen-lockfile` first,
because the standard-library and SDK check below
(`scripts/verify-api-destinations.mjs`) reads the doc comments through the
`api-model` parser, and a bare checkout stops at its first import.

The job has `contents: read`, no secrets and no way to push, so the live run
writes to a temporary file and the workflow uploads it as the
`destination-evidence` artifact. The second step runs even when the first
fails, so one run reports both a failing destination and stale evidence. To
clear either, run `node scripts/verify-destinations.mjs` locally (or download
the artifact), and commit the file with the inventory change that follows.
Plain `--check`, which `test.yml` runs through the publication audit, prints
stale records as `::warning::` annotations under GitHub Actions and still
passes.

The same workflow holds the standard-library and SDK links to the symbols they
name (`scripts/verify-api-destinations.mjs`): the identity a page declares, its
kind, package, name, operand count and parameters, must be the one the link was
made for. Its second pair of steps does for
`site/src/data/api-destination-evidence.json` what the first does for the
header evidence: the live run writes to a temporary file that the
`api-destination-evidence` artifact carries, and `--check --fresh` holds the
committed file to the age bound even after the live run failed. Pull request CI
only runs `--check` without `--fresh` through the publication audit, so a
change fails there for a link with no passing record, never for a host's
answer or the passage of time. A host that blocks the request or renders the
page in the browser is printed as unresolved and never counted as passing, and
a run that leaves more than a twentieth of the destinations unresolved fails,
because a run that asked almost nothing has checked almost nothing.

## Core data freshness check (`core-freshness.yml`)

Runs weekly and on demand. A port records its Core page at one source revision,
so a release does not move it. `scripts/check-core-freshness.mjs` reads what each
port last published, takes the newest final release of each port whose tagged commit is 14 days old
and fails when the home example, or a recording of it, is from an older commit.
It names the port, the data, the revision and the release. The 14 days leave
time for the refresh in [RELEASE.md](../.github/RELEASE.md); a newer release
does not restart them. A port with no final release tag has nothing to compare.
A port that cannot be read also fails the run, after the others are checked.

The capability examples in `example-sources.json`, the tmux evidence and the MCP
data are not checked.

## Time limits

A job that hangs holds everything queued behind it: `deploy-shell.yml` and each
port's publication run one at a time. GitHub ends a
job after six hours by default, so each job sets `timeout-minutes` at about
twice its longest normal run, and at least 10. `site/test/workflow-limits.test.ts`
fails for a job without one. `test` is the exception until its time on the
one-copy layout is known.

The AWS sign-in step has limits of its own, because
`aws-actions/configure-aws-credentials` sets none by default. A call that
gets no answer in 30 seconds fails and is tried again, and the step ends after
five minutes.

A limit counts running time only. A job waiting for a runner is cancelled after
24 hours. An action cannot limit the job it runs in, so each port's workflow sets
its own.

A publish that reaches its limit leaves the pages it had uploaded beside the
older ones. Run it again: the sync uploads what is missing. A port's
`build-provenance.json` goes up last, so it still names the previous build.

## Secrets this scheme expects

| Secret | Used by | What it names |
|---|---|---|
| `LIBTMUX_DOCS_BUCKET` | `deploy-shell.yml` and each port's `docs.yml` | the bucket |
| `LIBTMUX_DOCS_ROLE_ARN` | `deploy-shell.yml` and each port's `docs.yml` | the role that may write that repository's own prefixes |
| `LIBTMUX_DOCS_DISTRIBUTION` | `deploy-shell.yml` | the CloudFront distribution, to refresh the front page |

Every job that reads them declares `environment: docs`, so they can be kept on
the repository or on that environment. The roles and bucket policies are
maintained outside this repository.
