# CI and deployment

Each port repository builds its documentation tree and publishes it to its own
prefix, `/<port>/`. This repository publishes the shared pages at `/` and
tmux's own documents at `/tmux/`. Nobody writes another repository's tree. Java
owns its Kotlin, Scala and Clojure prefixes; .NET owns C# and F#.
`site/src/lib/ports.ts` defines the repositories and callers.

The site has one tree per port, in English, built from the port's default
branch. The versions it keeps are tmux's: `/tmux/3.2a/` and `/tmux/3.7c/` stay
beside `/tmux/latest/`.

Each caller pins the builder and publisher to the same full commit SHA. The
builder resolves the source ref and assembles the tree. The publisher checks
the artifact and its provenance before requesting AWS credentials. A port's IAM
role independently limits its writable prefixes and accepted publisher
revisions.

Callers pass the role and bucket secrets explicitly. The optional distribution
secret remains accepted for older callers; port publication does not use it.

## Prefix and cache policy

`reusable-deploy.yml` writes one of three prefixes. The port and version select
it, and any other combination fails before the job asks for credentials:

| `version-kind` | `version` | `path-prefix` | What it is |
|---|---|---|---|
| `trunk` | `latest` | `py` | the port's one tree |
| `pr` | `pr-42` | `pr-py-42` | a preview of that port's pull request |
| `pr` | (no port) | `pr-42` | this repository's own preview |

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

The `docs-action` branch publishes the shared pages and tmux to the test sites,
dev.libtmux.org and cf-dev.libtmux.org, with the same workflow. Pushing to it
starts a run. The hourly schedule covers only `main`, so start another by hand
once a port has published there:

```console
$ gh workflow run deploy-shell.yml \
    --ref docs-action
```

On Cloudflare the shared files are too many for one Worker.
`infra/cloudflare-workers.json` says which Worker holds which addresses. Keep it
in step with the routes, which are not in this repository.

A tree that has not been published yet is left out of the inventory and search,
and the log names it. Trees can therefore be published in any order, and the
next hourly run adds the new one.

A page a port retires keeps its address: the build compares its pages with the
previous `build-provenance.json` and writes a redirect to the nearest page that
still exists.

## Port build provenance

The shared `port-docs.yml` builder writes `build-provenance.json` at the root of
the port's tree. Every HTML page links to it with `rel="describedby"`. The record
contains the actual source checkout HEAD, the docs checkout HEAD, each
checkout's dirty state, and a sorted SHA-256 inventory of every regular file.
Python also records the separate workspace and MCP source checkouts. Only the
record itself is excluded from the inventory; symlinks are rejected.

Ruby and Lua also record `nativeGenerator`: the native exporter's repository,
commit, and dirty state. Their custom callers keep the source, exporter, and
shared docs in separate checkouts and set `LIBTMUX_DOCS_GENERATOR_CHECKOUT`.
The reusable `port-docs.yml` Lua job uses the same layout. A Lua caller can
build an older revision with the exporter from its own workflow commit. To
build a release that used a shell launcher, select a Lua tooling revision
whose exporter accepts that release's manifest.
Local native builds default to the exporter in the selected source checkout.
The publisher requires a clean exporter from the port's owning repository.

Fork pull requests can set `LIBTMUX_DOCS_SOURCE_REPOSITORY` to the selected
fork's origin for build-only previews. The record retains that origin; the
publisher still rejects source inputs from outside the catalogued owner.

Version badges, and the versions that install commands name, come from the
package registry state in `site/src/data/registry.json`. Outside a pull
request, `port-docs.yml` asks the port's own registry
through `scripts/resolve-registry.sh --port`. A registry that does not answer
leaves the port's entry in the `/registry.json` the shell deploy last published.
`LIBTMUX_DOCS_REGISTRY` names the result, and `build-site.sh` puts it in place
of the committed file after the snapshot, so every page, integration and script
reads the same state. If the state cannot be resolved at all, the run warns and
builds from the committed file.

The build also renders the guides of every port as this revision commits them,
and stops at a badge whose package the state does not have. So `--port` keeps
the committed entry of every other port, and the port's own entry keeps the
committed package names. A package that has no version left keeps its committed
one, with a warning.

No commit holds that state, so the tree carries it as `registry.json` and the
inventory records its digest. To rebuild such a tree, check out the recorded
revisions and set `LIBTMUX_DOCS_REGISTRY` to the published file. A pull request
uses the committed file. Ruby and Lua publish through workflows
of their own that call `build-site.sh` directly, so their trees also use the
committed file until those workflows set the variable.

Some install commands do not read the registry state in the port's own tree. C#
and F# name the version of the documented source, and Julia, Haskell, Lean and
the Erlang Git form name its revision.

The shared builder snapshots inputs before native generators run and rechecks
their Git HEADs when assembly starts. Source-bound local builds capture dirty
state **before** generators update API models. They can be previewed, but the publisher rejects dirty inputs. Full
local assemblies without a selected source checkout make no provenance claim.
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

Selected-source builds also capture MCP contracts from the selected product's
runtime. The shared job installs its language tools before assembly: Rust and
Swift use the checkout's exact toolchain version, Go its MCP module, Bun its
package manifest, and .NET its `global.json`. Java uses the repository's JDK 25
baseline and validates the Gradle wrapper. Python installs the separate MCP
checkout's frozen lock into that checkout's virtual environment. Ruby installs
its selected locked bundle. These installations follow the input snapshot;
missing tools or contracts fail the build. Wrapper languages and Lua have no
MCP runtime and are excluded through the product catalog.

The job runs on Ubuntu 24.04 with a 30-minute limit and no restored dependency
caches. C++ uses that distribution's Clang 18/libc++ packages and the source's
compiler checks. Locked dependencies and selected toolchains constrain the
build, but the hosted image and system package updates are not byte-pinned.
Runtime capture requests advertised contracts only; the builder has no AWS
credentials or OIDC permission. Each port still needs a cold hosted build to
establish its runtime cost and compatibility.

After uploading the content artifact, the builder uploads a separate
`<artifact>-publication` descriptor containing its artifact ID, archive digest,
source SHA, repository, run ID, and attempt. The publisher uses the existing
same-run artifact token; callers do not need `actions: read`. It downloads the
exact ID, fails on GitHub digest mismatches, checks the downloaded ZIP against
the descriptor digest, and rejects unsafe archive paths before extraction.
The current run may reuse a completed earlier build attempt.

Before requesting AWS credentials, the publisher verifies repository ownership,
port and version, clean inputs, source SHA, every content byte, and equality
between the builder's docs SHA and the publisher's own workflow SHA. Native
shell URL normalization runs before hashing and again during verification;
any later byte change fails the inventory check.

This contract requires **GitHub Cloud**. Its documented
[`job.workflow_repository` and `job.workflow_sha` contexts](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#example-usage-of-job-context-workflow-identity)
identify the called reusable workflow. Both workflows reject absent contexts or
a non-full SHA before checkout; GitHub Enterprise Server is not supported by
this contract. `github.workflow_sha` identifies the caller and is unsuitable.

After a successful sync, the job summary records the build-record digest and
URL, artifact ID, name and digest, builder run and attempt, publisher SHA, and
site destination. The artifact may expire; the tree's own file inventory
remains on the site.

This is a build and publication trace, not an attestation of which workflow
produced a caller-supplied artifact. IAM's reviewed-workflow boundary is a
separate control. Ruby/Lua custom builders and shared-root artifacts still need
their own caller migration and run evidence before claiming this contract.

## Opting in a port repo

### With `port-docs.yml`

A port whose reference this repository can build from source calls two
reusable workflows, pinned to one commit approved by its IAM trust policy.
`port-docs.yml` decides what the event builds and builds it from the port's
source, checking out this repository at its own commit (`job.workflow_sha`), so
the caller never pins it twice. `reusable-deploy.yml` publishes the result:

```yaml
jobs:
  build:
    uses: libtmux/docs/.github/workflows/port-docs.yml@<sha>
    with:
      port: rs
      source-ref: ${{ inputs.source-ref }}
      publish: ${{ inputs.publish == true }}

  publish:
    needs: build
    if: needs.build.outputs.should-publish == 'true'
    concurrency: { group: 'docs-deploy-${{ github.repository }}', queue: max }
    strategy:
      fail-fast: false
      matrix: ${{ fromJSON(needs.build.outputs.matrix) }}
    permissions: { contents: read, id-token: write }
    uses: libtmux/docs/.github/workflows/reusable-deploy.yml@<sha>
    with:
      path-prefix: ${{ matrix.tree }}
      artifact: docs-rs-${{ matrix.version }}
      version-kind: ${{ matrix.kind }}
      port: rs
      version: ${{ matrix.version }}
      environment: docs
    secrets:
      role-arn: ${{ secrets.LIBTMUX_DOCS_ROLE_ARN }}
      bucket: ${{ secrets.LIBTMUX_DOCS_BUCKET }}
```

The events it answers (`scripts/port-docs-identity.sh`):

- A pull request builds the port's tree at its merge commit and publishes
  nothing. A caller that sets `publish-previews: true` publishes a
  same-repository pull request at `/pr-<port>-<n>/`; a fork's stays build-only.
- A push to the default branch publishes.
- A release tag publishes too, from the default branch and not from the tag.
  The pages stay the same and their install commands name the new release.
- A dispatch builds the ref it names, or the default branch, and publishes only
  when it sets `publish`. From the port's checkout:

  ```console
  $ gh workflow run docs.yml \
      --ref master \
      -f publish=true
  ```

  Use the caller branch configured in `ports.ts`. Its `docs` environment must
  admit that branch; the selected source ref is independent of the caller ref.

A tag push can reach the build before the package registry lists the release.
The tree then names the previous version until the next publish. Dispatch the
workflow again once the registry answers.

### With the docs action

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

#### Pull requests

A pull request runs the same job without publishing. It needs no secret, so a
fork's pull request gets the same checks. Its pages are built for the address
of a preview, such as `/pr-go-12/`, and the finished site is kept for a week as
the artifact `docs-go`.

A maintainer can put that site online by starting the port's workflow with the
number of the pull request:

```console
$ gh workflow run docs.yml \
    -f pr=12
```

The workflow needs the input, and a second job:

```yaml
on:
  push: { branches: [main] }
  pull_request:
  workflow_dispatch:
    inputs:
      pr: { type: string, description: Pull request to preview }

jobs:
  docs:
    if: ${{ !inputs.pr }}
    # The job above.
  preview:
    if: inputs.pr
    runs-on: ubuntu-24.04
    environment: docs-preview
    permissions: { contents: read, actions: read, pull-requests: read, id-token: write }
    steps:
      - uses: libtmux/docs/preview@<sha>
        with:
          port: go
          pull-request: ${{ inputs.pr }}
          role-arn: ${{ secrets.LIBTMUX_DOCS_PREVIEW_ROLE_ARN }}
          bucket: ${{ secrets.LIBTMUX_DOCS_BUCKET }}
```

This job runs none of the pull request's code. It publishes only when:

- whoever started it has the maintain or admin role in the port's repository
- the pull request is open and does not come from a fork
- the workflow has passed at the pull request's newest commit

The role writes only `pr-<port>-*`. The bucket's own rule deletes a preview,
counting from its upload, so nothing has to run on time. The job's summary says
when. A bucket without such a rule gets no preview. Cloudflare has no previews.

#### Publish to Cloudflare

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

A port on this path needs a different trust rule. An action runs inside the
port's job, so its token does not name `reusable-deploy.yml`. The role must
admit the port's repository, its `docs` environment and its default branch or
release tags instead. No list of approved revisions is involved: the port's own
pull request that moves the pin is the review.

### Publishing several ports at once

`publish.yml` dispatches each selected port through the reviewed caller in
`ports.ts` and waits for it. The catalog selects the workflow file and caller
branch independently of the source ref. Python uses `docs.yml` on
`docs-site-deploy`, which still builds the core repository's `master`.
Other ports use their default branch unless the catalog names a caller branch.
A caller branch must be allowed by the port's docs environment.

The dispatcher plans first and stops there by default:

| `ports` | `ref` | Publishes |
|---|---|---|
| `all` or a list | `latest` | each port's tree, from its default branch |
| one port | an exact ref | that port's tree, from that ref |

```console
$ gh workflow run publish.yml \
    --repo libtmux/docs \
    -f ports=all \
    -f ref=latest \
    -f dry-run=false
```

Kotlin and Scala dispatch through the Java repository; F# dispatches through
.NET. The dispatcher selects one language per leg, so `ports=kotlin` builds
only Kotlin and `ports=all` publishes each family member once. Siblings
share one repository lookup for their default branch.

For all ports in one run, install the `libtmux-docs-publisher` GitHub App on
the selected repositories in both `libtmux` and `tmux-python`. Set
`LIBTMUX_DOCS_APP_ID` and `LIBTMUX_DOCS_APP_KEY` on this repository. Each leg
requests an Actions-write installation token for its owner and one repository.
The dispatcher has no AWS identity. A `LIBTMUX_DOCS_DISPATCH_TOKEN` fallback
works for the repositories that token can access; a fine-grained token is
limited to one resource owner.

The workflow waits for each port's run and the final shell refresh, so success
includes search and the shared pages. Its summary shows the caller, source and
child run. A failed dispatch, port publication or shell refresh fails the
initiating run and prints the failed steps. Each waiting job has a 45-minute
limit.

### With its own toolchain

A custom builder must produce the same assembled tree and publication
metadata as `port-docs.yml`. Its native exporter output alone is insufficient.
Ruby and Lua still use their existing custom-builder contract; migrate their
callers before selecting this publisher revision.

The required sequence is:

1. Check out the approved docs SHA and the selected port source. Snapshot
   their identities before generators write files.
2. Assemble `<port>/` with the selected source revision,
   including `build-provenance.json` and its complete file inventory.
3. Upload that directory with hidden files included and empty uploads
   rejected. Create a separate publication descriptor from the upload's
   artifact ID and digest, source SHA, run ID and attempt.
4. Upload that descriptor as `<artifact>-publication`, then call
   `reusable-deploy.yml` at the same approved docs SHA.

The shared builder is the executable example for this sequence. Custom
builders must verify their output through the publisher before migration.
Python's native Sphinx reference must be included; other ports whose `api/`
route redirects to the shared reference can use `--skip-refs`.

### Caller configuration

Each caller needs:

- A concurrency group covering its repository's publications, with
  `queue: max`. Keep family publications serialized where they share a
  role. Do not combine queued publication with cancellation.
- An OIDC role whose trust policy admits the repository, environment and
  explicit reviewed publisher SHAs. Object writes and bucket listing must
  stay inside its `<port>/` and `pr-<port>-*` prefixes, or its family's. Port
  roles do not need CloudFront invalidation permission.
- A `docs` environment whose deployment policy admits the intended caller
  branches and tags. Pass its name through the reusable workflow's
  `environment` input: the called publishing job obtains the OIDC token.
- Repository- or organization-level role and bucket secrets. A calling
  `uses:` job cannot declare `environment:`, so Environment-scoped secrets
  are unavailable when that job passes them to the reusable workflow.

Add a new publisher SHA to the IAM allowlist before updating caller pins.
Retain the previous SHA until its callers have migrated and their runs pass.
A branch or tag containing the publisher is insufficient for role assumption.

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

`publish-root` cannot call `reusable-deploy.yml`: its output spans several
top-level directories, and the bucket root is shared with every port. It lists
the top-level entries of `dist/`, fails if one is a port's prefix, syncs each
remaining directory with `--delete`, and copies the root-level files without it.
An IAM policy with `NotResource` backs the same rule, so a mistake here fails
the run rather than depending on IAM alone. `scripts/publish-root.sh tmux`
publishes the tmux tree by the same rules.

Both this job and `reusable-deploy.yml` keep a JSON file over CloudFront's
10,000,000-byte compression limit out of their `cp` and `sync` calls and upload
it last, gzip-encoded, through `scripts/large-json.sh`. The `publish-root`
artifact and the preview dry run carry that script beside `publish-root.sh`.
`infra/cache-policy.md` explains why.

## PR audit and preview (`test.yml`)

Every PR runs source checks before generators can refresh committed data,
then assembles one preview under `pr-<n>/`. The publication output tests,
link audit and preview isolation check read that exact tree. A fresh production
root render retains the sitemap, robots and product indexing checks without
rebuilding every port. Pushes to `main` retain the full
production assembly audit.

Run the same PR audit locally:

```console
$ pnpm test:publication --preview pr-42
```

The successful `test` job uploads `preview-dist` and passes its immutable
artifact ID to `check-publish-preview`, which runs the publisher against it with
a stand-in for the AWS CLI. The download is confined to the same workflow run
and fails on a digest mismatch. A missing or replaced artifact cannot fall back
to another artifact with the same name.

No job in this workflow has OIDC, secrets or a GitHub Environment, so a PR
uploads nothing, whether it comes from a fork or not. There is no
`workflow_run` handoff or checkout of PR code under `pull_request_target`.
A maintainer publishes the artifact, when someone needs to read it, with
[`preview.yml`](#website-previews-previewyml).

A superseding PR commit cancels the old audit; production publication
keeps its separate serialized, non-cancelling queue in `deploy-shell.yml`.

## Website previews (`preview.yml`)

A maintainer can publish a PR's site at `https://libtmux.org/pr-<n>/` for one to
seven days, three unless told otherwise:

```console
$ gh workflow run preview.yml \
    --repo libtmux/docs \
    -f pr=42 \
    -f days=3
```

Add `-f port=go` to publish only that port and the shared pages; links to other
ports then lead nowhere. The run's summary gives the address and the time the
preview ends. Starting it again replaces the preview and restarts its time.

Nothing is built. The run takes the `preview-dist` artifact of the passing
`test` run for the PR's current head, which is kept for a week, and stops if
there is none. It refuses a fork's PR and one that is closed.

GitHub lets anyone with write access start a workflow, so the first job reads
the role of whoever did and stops unless it is `maintain` or `admin`. It has no
OIDC and no secrets. The `docs-preview` environment has to admit only the
default branch: otherwise a copy of the workflow edited on another branch could
publish without that check.

## Preview cleanup (`pr-preview-cleanup.yml`)

Deletes a preview when its PR closes, and every six hours deletes the ones whose
time is up or whose PR is closed. The scheduled run also covers a PR closed
while it has a merge conflict, for which GitHub runs no `pull_request` workflow.
Dispatch it with a PR's number to delete that preview at once.

A preview's end is the name of an object in it,
`pr-<n>/_preview/expires-<unix seconds>.json`, because the cleanup role can list
the bucket but not read from it. The object goes up before the pages, so an
upload that stops halfway expires too.

It triggers on `pull_request: types: [closed]`, because GitHub refuses to
start this job on `pull_request_target` (#508). An unmerged PR runs its own copy
of the workflow, so the boundary is the cleanup role, which can only list and
delete under `pr-<n>/`. The scripts it runs come from the default branch.
Uploading and deleting one preview share a queue, `site-preview-<n>`.

It runs under its own `docs-preview-cleanup` environment, and the cleanup
role trusts only that environment's subject claim.

An S3 lifecycle rule expiring objects under `pr-` after 30 days is the
backstop for any cleanup run that never fires. It covers a port's previews
too, because their prefix is `pr-<port>-<n>/`. That rule is `infra/`'s
concern, not this workflow's.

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

## Port heads check (`port-heads.yml`)

Runs weekly and on demand, never on a pull request. A port's own docs workflow
regenerates its API model and guides from the port's head, so a new package or
README badge service in the port can break that build while this repository's
CI, which reads committed models and guides, stays green.

The `build` job calls [`port-docs.yml`](../.github/workflows/port-docs.yml), the
workflow every port publish calls, once per library family (a core port and its
wrappers) with the port's repository, the head commit of its default branch
and `publish: false`. Every port therefore runs its
own exporters, toolchains and `build-site.sh` exactly as a release does, wrapper
legs set only the wrapper's `LIBTMUX_DOCS_CHECKOUT_<PORT>`, and no
`reusable-deploy.yml` job follows, so nothing is deployed. The matrix
(`scripts/check-port-heads.mjs matrix`) resolves each head with `git ls-remote`.

To allow this, `port-docs.yml` has one optional input, `source-repository`
(string, default empty). Empty keeps today's behavior, building the calling
repository. Set, it names the repository that is checked out, which the matrix
checks against `ports.ts`.
`port-docs-identity.sh` also accepts a `schedule` event, treated like a dispatch
that names its inputs, and refuses it when `publish` is true.

The `badges` job runs `scripts/check-port-badges.mjs` over each family's staged
guides at the same head. It lists every unmapped badge with port, file and URL,
where the build stops at the first.

The `shared` job then builds the shared pages from those trees, the way
`deploy-shell.yml` builds them from the published ones. A pull request builds
the shared pages from committed models and guides, so only this job reads a
port's newer ones before a deploy does.

## Core data freshness check (`core-freshness.yml`)

Runs weekly and on demand. A port's Core page is committed here at one source
revision, so a release does not move it. `scripts/check-core-freshness.mjs`
takes the newest final release of each port whose tagged commit is 14 days old
and fails when the home example, or a recording of it, is from an older commit.
It names the port, the data, the revision and the release. The 14 days leave
time for the refresh in [RELEASE.md](../.github/RELEASE.md); a newer release
does not restart them. A port with no final release tag has nothing to compare.
A port that cannot be read also fails the run, after the others are checked.

The capability examples in `example-sources.json`, the tmux evidence and the MCP
data are not checked.

## Time limits

A job that hangs holds everything queued behind it: `deploy-shell.yml` and most
ports' publish jobs run one at a time and keep every waiting run. GitHub ends a
job after six hours by default, so each job sets `timeout-minutes` at about
twice its longest normal run, and at least 10. `site/test/workflow-limits.test.ts`
fails for a job without one. `test` is the exception until its time on the
one-copy layout is known.

The AWS sign-in step has limits of its own, because
`aws-actions/configure-aws-credentials` sets none by default. A call that
gets no answer in 30 seconds fails and is tried again, and the step ends after
five minutes.

A limit counts running time only. A job waiting for a runner is cancelled after
24 hours. A job that calls a reusable workflow cannot set a limit, so a port's
publish job takes the one in `reusable-deploy.yml` at the commit it pins.

A publish that reaches its limit leaves the pages it had uploaded beside the
older ones. Run it again: the sync uploads what is missing. A port's
`build-provenance.json` goes up last, so it still names the previous build.

## Secrets this scheme expects

| Secret | Used by | Scope | Storage level |
|---|---|---|---|
| `LIBTMUX_DOCS_BUCKET` | every workflow above | bucket name, not prefix-scoped | repo or org |
| `LIBTMUX_DOCS_DISTRIBUTION` | shell publication; optional and unused by the port publisher | one CloudFront distribution | repo or org |
| `LIBTMUX_DOCS_ROLE_ARN` | `deploy-shell.yml`'s `publish-root` (direct job, may be Environment-scoped); each port's own `docs.yml` (passed through a `uses:` job, must be repo/org) | production write role, scoped to that caller's own prefix(es) | see "Used by" |
| `LIBTMUX_DOCS_PREVIEW_ROLE_ARN` | `preview.yml`'s `publish` (direct job, may be Environment-scoped); a port that publishes previews (passed through a `uses:` job, must be repo/org) | scoped to `pr-<n>/`, or to a port's `pr-<port>-*` | see "Used by" |
| `LIBTMUX_DOCS_PREVIEW_CLEANUP_ROLE_ARN` | `pr-preview-cleanup.yml` (direct jobs, may be Environment-scoped) | scoped to `pr-<n>/` list and delete only | repo, org, or the `docs-preview-cleanup` Environment |

Any secret that flows through a `uses:`/`secrets:` pass-through — every
secret named in the "Opting in" recipe above — must live at the repository or
organization level, never on a GitHub
Environment: the job doing the passing can't declare `environment:`, so an
Environment-scoped secret resolves empty at that point (see "Opting in a
port repo"). Only secrets read inside a normal job that itself declares
`environment:` directly (`publish-root`, and the jobs of `preview.yml` and
`pr-preview-cleanup.yml`) may safely live on that Environment.

Per-port roles and bucket policies live wherever that port's own
infrastructure lives; this repo's own three roles are `infra/`'s concern,
not encoded here.

## External publication gates

Local workflow checks cannot establish the live GitHub and AWS policy. Before
the Ruby or Lua caller may publish, a maintainer must verify all of these:

- The selected site commit is public and both the docs checkout and reusable
  workflow use that identical full SHA.
- The port has repository- or organization-level bucket and role secrets. The
  `docs` and `docs-preview` environments admit only their intended refs and
  produce OIDC claims trusted by prefix-scoped roles.
- The production role owns only `<port>/*`; the preview role owns only
  `pr-<port>-*`. The cleanup role can delete only that preview space.
- The Ruby and Lua trees publish successfully before the shell run that
  refreshes Pagefind, the sitemap and the shared pages.
- The real preview is closed and its exact prefix is absent afterward, while
  the port's tree, other ports and shared search remain.

Until those checks have live evidence, the integration is prepared but not
production-complete.
