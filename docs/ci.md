# CI and deployment

Port repositories build their version trees and publish to their own prefixes.
The shared shell publishes root pages, navigation and manifests. Java owns its
Kotlin and Scala prefixes; .NET owns F#. `site/src/lib/ports.ts` defines the
repositories, callers and ownership flags.

Each caller pins the builder and publisher to the same full commit SHA. The
builder resolves the requested source ref and assembles the version tree. The
publisher checks the artifact and its provenance before requesting AWS
credentials. A port's IAM role independently limits its writable prefixes and
accepted publisher revisions.

Callers pass the role and bucket secrets explicitly. The optional distribution
secret remains accepted for older callers; port publication does not use it.

## Which repos call `reusable-deploy.yml`

The current ownership split is:

| Port | Built by | Tree ownership (`ports.ts`) |
|---|---|---|
| Rust (`rs`) | `port-docs.yml` | `publishesOwnTree` |
| TypeScript (`ts`) | `port-docs.yml` | `publishesOwnTree` |
| Go (`go`) | `port-docs.yml` | `publishesOwnTree` |
| Java (`java`) | `port-docs.yml` | `publishesOwnTree` |
| .NET (`dotnet`) | `port-docs.yml` | `publishesOwnTree` |
| C++ (`cxx`) | `port-docs.yml`, with Doxygen XML | `publishesOwnTree` |
| Swift (`swift`) | `port-docs.yml`, with the symbol graph | `publishesOwnTree` |
| Ruby (`ruby`) | its own exporter | `publishesOwnTree` |
| Lua (`lua`) | its own exporter | `publishesOwnTree` |
| Elixir (`elixir`) | `port-docs.yml`, with the exporter in `packages/api-model` | `publishesOwnTree` |
| Python (`py`) | its own Sphinx build | `publishesOwnApi`; the shell publishes the rest |

Python's reviewed caller branch can build and publish a complete tree, but its
ownership flag still lets the shell publish the non-API pages. Migrating that
flag and the corresponding shell IAM policy remains necessary before Python
has exclusive ownership of its whole tree.

## Version, prefix and cache policy

`reusable-deploy.yml`'s `version-kind` input is a
`site/src/lib/versions.ts` `VersionKind`. It alone decides caching — a
caller states what it built, this workflow decides how it is served, so a
caller cannot hand an immutable tag a five-minute TTL by copy-paste:

| `version-kind` | Example `path-prefix` | Cache-Control |
|---|---|---|
| `tag` | `py/v0.46.2` | `public, max-age=31536000, immutable` |
| `trunk` | `py/latest` | `public, max-age=0, s-maxage=300` |
| `branch` | `py/v0.x` | `public, max-age=0, s-maxage=300` |
| `alias` | `py/next` | `public, max-age=0, s-maxage=300` |
| `pr` | `ruby/pr-42` | `public, max-age=0, s-maxage=300` |

No column for invalidation, because this workflow issues none. Every mutable
prefix above carries `s-maxage=300`, so the edge picks up a republish within
five minutes by itself, and an immutable tag prefix never changes at all —
an invalidation there would clear a cache entry that was already correct.
The one path still invalidated is each locale's landing page, by
`deploy-shell.yml`, because it is what a person reloads immediately after a
deploy. The origin root `/` is not among them: the edge function answers it
per request, so CloudFront never caches it — it returns
`x-cache: FunctionGeneratedResponse` every time — and invalidating a URL that
is generated rather than stored clears nothing.

A tag push on a port repo calls `reusable-deploy.yml` once with
`version-kind: tag` at the immutable prefix. A final release that is newer than
every other final release tag also passes `is-default: true`, so the manifest's
`defaultVersion` names it; an older backport tag never takes the default. A
prerelease adds a second call with `version-kind: alias` at `next`, which
carries `resolves-to` so the manifest entry has `VersionEntry.resolvesTo`:

```yaml
    with:
      path-prefix: py/next
      artifact: docs-html-next
      version-kind: alias
      port: py
      version: next
      resolves-to: v0.47.0a1
      environment: docs
```

The prefix a caller passes is its own — `py/next`, `py/v0.46.2` — and the
workflow prepends the locale before writing, so those objects land at
`en/py/next` and `en/py/v0.46.2`. That is applied on this side rather than
asked of the caller because the caller is each port's own repository, and
moving a segment would otherwise be a coordinated edit across ten of them. A
pull-request preview keeps its own shape: it owns its whole prefix and nests
the site inside it.

`path-prefix` is validated inside the reusable workflow: non-empty, no
leading or trailing slash, no `..` segment, and never a bare reserved name
(every slug in `site/src/lib/ports.ts`, `manifest` and `_shell`). A caller
cannot `sync --delete` an entire language root even by mistake, because that
path never validates.

## The manifest

Each self-hosted port owns exactly one manifest key,
`manifest/<port>.json`, written only by that port's own OIDC role — there is
nothing to race on across repositories, only within one repo's own retries.
`reusable-deploy.yml`'s manifest step (run when `port` is set) reads the
current document, upserts one `VersionEntry`-shaped record keyed by `slug`
into `.ports[port]` — adding `resolvesTo` when `version-kind` is `alias` and
the caller passed `resolves-to` — and writes it back with a conditional PUT:

```console
$ aws s3api put-object \
    --bucket libtmux-docs \
    --key manifest/py.json \
    --body fragment.json \
    --content-type application/json \
    --if-match "$ETAG"
```

The document and ETag come from the same GET. Only a 404 or `NoSuchKey`
response starts an empty manifest; permission, throttling, and network errors
fail the step with their original diagnostics and exit status.

`aws s3api put-object` is required here, not `aws s3 cp`/`sync` — neither
exposes `--if-match`/`--if-none-match`. A 412 means another run of the same
port's own workflow raced this one; the step re-reads and retries up to
three times before failing loudly. This is a backstop, not the correctness
mechanism — correctness comes from the manifest key being exclusive to one
port's role in the first place.

The next shell publication validates and merges all such fragments into each
locale's runtime `versions.json`. Both switchers read that file. A port upload
therefore makes a version eligible for the next shell/search publication; it
does not claim that shared Pagefind or the sitemap changed in the port job.

## Port build provenance

The shared `port-docs.yml` builder writes `build-provenance.json` inside each
version tree. Every HTML page links to it with `rel="describedby"`. The record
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

Install commands and version badges come from the package registry state. For
`latest`, `next` and a maintenance branch, outside a pull request, the shared
builder resolves that state against the live registries with
`scripts/resolve-registry.sh`, as `deploy-shell.yml` does, and writes it to
`$RUNNER_TEMP` rather than over `site/src/data/registry.json`, so the docs
checkout stays clean. `LIBTMUX_DOCS_REGISTRY` names the file to the build, and
the record's `registry.sha256` is its digest; assembly fails when the file it
reads differs from the one the snapshot recorded. An immutable tag tree and a
pull request build from the committed file at the docs pin, and the snapshot
refuses a resolved file for a tag. Ruby's and Lua's own builders still read
the committed file until their callers resolve it the same way.

The shared builder snapshots inputs before native generators run and rechecks
their Git HEADs when assembly starts. Source-bound local builds capture dirty
state **before** generators update API models. They can be previewed, but the publisher rejects dirty inputs. Full
local assemblies without a selected source checkout make no provenance claim.
Run IDs and timestamps are excluded from the version tree so an identical
immutable rerun can produce identical bytes.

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
port/version/locale, clean inputs, source SHA, every content byte, and equality
between the builder's docs SHA and the publisher's own workflow SHA. Native
shell URL normalization runs before hashing and again during verification;
any later byte change fails the inventory check.

This contract requires **GitHub Cloud**. Its documented
[`job.workflow_repository` and `job.workflow_sha` contexts](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#example-usage-of-job-context-workflow-identity)
identify the called reusable workflow. Both workflows reject absent contexts or
a non-full SHA before checkout; GitHub Enterprise Server is not supported by
this contract. `github.workflow_sha` identifies the caller and is unsuitable.

After a successful sync, `manifest/<port>.json` records the build-record digest
and URL, artifact ID/name/digest, builder run/attempt, publisher SHA, and site
destination. The next shell publish preserves these receipts in `versions.json`.
The artifact may expire; its ID and digest remain in the receipt, and the
version's file inventory remains on the site.

For an identical immutable rerun, the publisher preserves the original receipt
and reports verification in the job summary. If those same bytes have no prior
receipt, `operation: verified-existing` describes the **current verification**;
it does not identify the original publisher. An older immutable tree without
`build-provenance.json` differs from the new artifact and fails visibly. The
publisher never adds metadata to an existing immutable tree.

This is a build and publication trace, not an attestation of which workflow
produced a caller-supplied artifact. IAM's reviewed-workflow boundary is a
separate control. Ruby/Lua custom builders and shared-root artifacts still need
their own caller migration and run evidence before claiming this contract.

## Opting in a port repo

### With `port-docs.yml`

A port whose reference this repository can build from source calls two
reusable workflows, pinned to one commit approved by its IAM trust policy. `port-docs.yml` decides which
versions the event builds and builds each from the port's source, checking
out this repository at its own commit (`job.workflow_sha`), so the caller
never pins it twice. `reusable-deploy.yml` publishes each version:

```yaml
jobs:
  build:
    uses: libtmux/docs/.github/workflows/port-docs.yml@<sha>
    with:
      port: rs
      tag-prefix: libtmux@  # stripped from a release tag; omit when tags are bare
      source-ref: ${{ inputs.source-ref }}
      version: ${{ inputs.version }}
      version-kind: ${{ inputs.version-kind }}
      is-default: ${{ inputs.is-default == true }}
      resolves-to: ${{ inputs.resolves-to }}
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
      path-prefix: rs/${{ matrix.version }}
      artifact: docs-rs-${{ matrix.version }}
      version-kind: ${{ matrix.kind }}
      port: rs
      version: ${{ matrix.version }}
      is-default: ${{ matrix.isDefault }}
      resolves-to: ${{ matrix.resolvesTo }}
      environment: docs
    secrets:
      role-arn: ${{ secrets.LIBTMUX_DOCS_ROLE_ARN }}
      bucket: ${{ secrets.LIBTMUX_DOCS_BUCKET }}
```

The events it answers (`scripts/port-docs-identity.sh`):

- A pull request builds `latest` at its merge commit and publishes nothing.
- A push to the default branch publishes `latest`. It is the default only
  until the port's first final release tag.
- A Lua caller that sets `publish-maintenance-branches: true` builds a numbered
  `vN.x` branch at its own nondefault version. A manual build with
  `version-kind=branch` uses the same branch and version slug.
- A release tag publishes its version, plus `next` for a prerelease. A final
  release is the default only when no newer final release tag exists.
- A dispatch publishes exactly what it names, at any ref. From the port's
  checkout:

  ```console
  $ gh workflow run docs.yml \
      --ref master \
      -f source-ref=libtmux@v0.1.0-alpha.14 \
      -f version=v0.1.0-alpha.14 \
      -f version-kind=tag \
      -f publish=true
  ```

  Use the caller branch configured in `ports.ts`. Its `docs` environment must
  admit that branch; the selected source ref is independent of the caller ref.

Set `publishesOwnTree` for the port in `site/src/lib/ports.ts` once it
publishes this way, or every shell deploy overwrites its `latest` tree.

### Publishing several ports at once

`publish.yml` dispatches each selected port through the reviewed caller in
`ports.ts` and waits for it. The catalog selects the workflow file and caller
branch independently of the source ref. Python uses `docs.yml` on
`docs-site-deploy`; `latest` still builds the core repository's `master`.
Other ports use their default branch unless the catalog names a caller branch.
A caller branch must be allowed by the port's docs environment.

The dispatcher plans first and stops there by default:

| `ports` | `ref` | Publishes |
|---|---|---|
| `all` or a list | `latest` | each default branch as `latest` |
| `all` or a list | `release` | each port's newest final release tag as the default, plus a newer prerelease and `next`. A port with no final release publishes its newest prerelease and `next` and keeps `latest` as its default |
| one port | an exact ref | that ref, as `version` and `version-kind` name it |

A tag tree is immutable, and its `build-provenance.json` names the docs
revision that built it. Republishing a tag therefore fails the immutable-tag
check when the caller pins a different docs revision from the one that
published it; an unchanged pin can re-verify the tree and still set the
default. Otherwise a maintainer with bucket access moves the default by
rewriting `defaultVersion` in the port's manifest (the manifest key is
otherwise written only by that port's role); a dispatched or push-triggered
shell deploy then publishes the merged `versions.json` (a scheduled one
rebuilds only when the registry moved). The bare port root is unaffected: it
always opens `latest`.

```console
$ gh workflow run publish.yml \
    --repo libtmux/docs \
    -f ports=all \
    -f ref=release \
    -f dry-run=false
```

Kotlin and Scala dispatch through the Java repository; F# dispatches through
.NET. The dispatcher selects one language per leg, so `ports=kotlin` builds
only Kotlin and `ports=all` publishes each family member once. Siblings
share one repository lookup for their default branch and release tags.

For all ports in one run, install the `libtmux-docs-publisher` GitHub App on
the selected repositories in both `libtmux` and `tmux-python`. Set
`LIBTMUX_DOCS_APP_ID` and `LIBTMUX_DOCS_APP_KEY` on this repository. Each leg
requests an Actions-write installation token for its owner and one repository.
The dispatcher has no AWS identity. A `LIBTMUX_DOCS_DISPATCH_TOKEN` fallback
works for the repositories that token can access; a fine-grained token is
limited to one resource owner.

The workflow waits for each port's run and the final shell refresh, so success
includes the `versions.json` update. Its summary shows the caller, source and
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
2. Assemble `<locale>/<port>/<version>` with the selected source revision,
   including `build-provenance.json` and its complete file inventory.
3. Upload the version directory with hidden files included and empty uploads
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
  manifest or role. Do not combine queued publication with cancellation.
- An OIDC role whose trust policy admits the repository, environment and
  explicit reviewed publisher SHAs. Object writes and bucket listing must
  stay inside its locale/port or family prefixes and manifest keys. Port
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

The shell has no versioned URL space: the bucket root is always "whatever's
on trunk," never `/latest/` the way a port's prefix is. A tag
on this repo is a release marker for this repo's own history and deploys to
the same root a trunk push does — not a second prefix. Release branches are
a per-port version concept (`versions.ts`'s `'branch'` kind, e.g. `v0.x`)
with no shell equivalent, so `deploy-shell.yml` has no branch trigger beyond
the default branch.

Triggers and jobs:

| Trigger | Job | Target |
|---|---|---|
| push to `main` | `registry` → `build` → `publish-root` | bucket root, `docs` environment |
| push tag `v*` | `registry` → `build` → `publish-root` | bucket root (same as trunk) |
| `schedule` (four times an hour), `workflow_dispatch` | `registry`, then `build` → `publish-root` when the registry moved (dispatch always rebuilds) | bucket root |

`registry` resolves `site/src/data/registry.json` against the live package
registries with `scripts/resolve-registry.sh`, falling back to the
`/registry.json` the last deploy published, and hands the result to every
locale's build; `publish-root` then publishes it. Install commands therefore
follow a port's release within the hour with no commit here. A pull request
builds from the committed file, so its result depends only on the commit.

`publish-root` cannot simply call `reusable-deploy.yml`: production output
spans several top-level directories (the `docs` content collection's own
routes, and `/ja/` once translated shell prose lands), not one exclusive
prefix, and the bucket root is shared with all ten language prefixes this
repo must never touch. Instead it lists `dist/`'s top-level entries, fails
the run if any collides with a reserved language/manifest name, `sync
--delete`s each surviving directory individually, and `cp`s (no `--delete`)
the handful of root-level files — the workflow-level twin of the IAM
`NotResource` policy that should back it, so a bug here fails the run rather
than depending on IAM alone.

Both this job and `reusable-deploy.yml` keep a JSON file over CloudFront's
10,000,000-byte compression limit out of their `cp` and `sync` calls and upload
it last, gzip-encoded, through `scripts/large-json.sh`. The `publish-root`
artifact and the preview dry run carry that script beside `publish-root.sh`.
`infra/cache-policy.md` explains why.

## PR audit and preview (`test.yml`)

Every PR runs source checks before generators can refresh committed data,
then assembles one preview under `pr-<n>/`. The publication output tests,
link audit and preview isolation check read that exact tree. Fresh production
root renders for each locale retain sitemap, robots and product indexing
checks without rebuilding every port. Pushes to `main` retain the full
production assembly audit.

Run the same PR audit locally:

```console
$ pnpm test:publication --preview pr-42
```

The successful `test` job uploads `preview-dist` and passes its immutable
artifact ID to `check-publish-preview` and `publish-preview`. Both downloads
are confined to the same workflow run and fail on a digest mismatch. A missing
or replaced artifact cannot fall back to another artifact with the same name.
Publication depends on the audit and both publisher dry-runs succeeding.
The privileged job treats the artifact as files to publish; it executes no
script from that artifact. The scripts it does run, such as
`scripts/large-json.sh`, come from `job.workflow_sha`, which for a preview is
the pull request's merge commit: the same code that supplies the workflow
file, so they grant the pull request nothing its workflow could not.

`publish-preview` calls `reusable-deploy.yml` with `version-kind: pr`, the
artifact ID, and no `port`. Its exclusive prefix is `pr-<n>/`; it writes no
port manifest. Only callers from `libtmux/docs` or `tony/libtmux-docs` may omit
`port`. Port callers retain their source and artifact provenance checks.

Fork PRs run the same audit and dry-run with read-only repository access,
no OIDC and no secrets. Only a head in the same repository may enter the
`docs-preview` environment and publish. There is no `workflow_run` handoff
or checkout of PR code under `pull_request_target`.

The PR workflow shares `deploy-shell-pr-<n>` concurrency with preview cleanup.
A superseding PR commit cancels the old audit/preview; production publication
keeps its separate serialized, non-cancelling queue in `deploy-shell.yml`.

## `pr-preview-cleanup.yml`

Deletes `pr-<n>/` when its PR closes, merged or not — including for fork
PRs, which never had a preview published in the first place, making the
delete a harmless no-op. It triggers on `pull_request_target: types:
[closed]` and reads only `github.event.pull_request.number`, validated as
numeric before use; it never checks out PR content, so it is safe to run
unconditionally regardless of the PR's origin. It shares its concurrency
group (`deploy-shell-pr-<n>`) with `publish-preview` so a preview publish
in flight can't race a close event and leave stale files behind.

It runs under its own `docs-preview-cleanup` environment rather than reusing
`publish-preview`'s `docs-preview` — whether `pull_request_target`'s OIDC
`sub` claim matches `pull_request`'s documented
`repo:ORG/REPO:pull_request` format is unverified, so its trust-policy entry
is kept separate and reviewed on its own.

An S3 lifecycle rule expiring objects under `pr-*/` after roughly two weeks
is the backstop for any cleanup run that never fires (a workflow disabled,
a run that errors before the delete step) — that rule is `infra/`'s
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
wrappers) with the port's repository, the head commit of its default branch,
`publish: false` and the `latest` trunk identity. Every port therefore runs its
own exporters, toolchains and `build-site.sh` exactly as a release does, wrapper
legs set only the wrapper's `LIBTMUX_DOCS_CHECKOUT_<PORT>`, and no
`reusable-deploy.yml` job follows, so nothing is deployed. The matrix
(`scripts/check-port-heads.mjs matrix`) resolves each head with `git ls-remote`.

To allow this, `port-docs.yml` has one optional input, `source-repository`
(string, default empty). Empty keeps today's behavior, building the calling
repository. Set, it names the repository that is checked out, whose tags the
identity step lists and which the matrix checks against `ports.ts`.
`port-docs-identity.sh` also accepts a `schedule` event, treated like a dispatch
that names its inputs, and refuses it when `publish` is true.

The `badges` job runs `scripts/check-port-badges.mjs` over each family's staged
guides at the same head. It lists every unmapped badge with port, file and URL,
where the build stops at the first.

The `native` job builds Ruby and Lua, whose repositories run their own docs
workflows, with the steps those workflows run. It installs tmux with this
repository's `scripts/apt-get.sh`, because a port head carries no such helper,
and finds Ruby's exporter at `scripts/export-docs/export-docs` or, for a head
from before that move, at `scripts/export-docs`.

## Core data freshness check (`core-freshness.yml`)

Runs weekly and on demand, never on a pull request. A port's Core page reads
data committed here at one source revision: the home example in
`site/src/data/home-examples.json` and its recording in
`site/src/data/core-recordings/<port>.json`. A port publish copies that data
from its docs pin, so a release elsewhere leaves the page as it was.

The job resolves the live registry state with `scripts/resolve-registry.sh`
and runs `scripts/check-core-freshness.mjs` against it. A revision is current
when it contains the tag of the port's newest stable release, as GitHub's
compare API reports it. The job fails on any file that trails, and its summary
names the file, the recorded revision, the release tag and the number of
commits between them. Prereleases never count; a port with no stable release
is listed and not checked.

`scripts/core-freshness-exceptions.json` holds the deliberate exceptions, each
with its reason. C# follows the LibTmux release that PowerShell's
`Directory.Packages.props` pins at PowerShell's recorded revision, because
PowerShell reads its .NET types from the C# model. Haskell is kept out of the
check, because its Core data needs an x86_64 machine to record.

## Secrets this scheme expects

| Secret | Used by | Scope | Storage level |
|---|---|---|---|
| `LIBTMUX_DOCS_BUCKET` | every workflow above | bucket name, not prefix-scoped | repo or org |
| `LIBTMUX_DOCS_DISTRIBUTION` | shell publication; optional and unused by the port publisher | one CloudFront distribution | repo or org |
| `LIBTMUX_DOCS_ROLE_ARN` | `deploy-shell.yml`'s `publish-root` (direct job, may be Environment-scoped); each port's own `docs.yml` (passed through a `uses:` job, must be repo/org) | production write role, scoped to that caller's own prefix(es) | see "Used by" |
| `LIBTMUX_DOCS_PREVIEW_ROLE_ARN` | `test.yml`'s `publish-preview` (passed through a `uses:` job) | scoped to `pr-*/` only | repo or org |
| `LIBTMUX_DOCS_PREVIEW_CLEANUP_ROLE_ARN` | `pr-preview-cleanup.yml` (direct job, may be Environment-scoped) | scoped to `pr-*/` delete only | repo, org, or the `docs-preview-cleanup` Environment |

Any secret that flows through a `uses:`/`secrets:` pass-through — every
secret named in the "Opting in" recipe above, and `publish-preview`'s inputs
— must live at the repository or organization level, never on a GitHub
Environment: the job doing the passing can't declare `environment:`, so an
Environment-scoped secret resolves empty at that point (see "Opting in a
port repo"). Only secrets read inside a normal job that itself declares
`environment:` directly (`publish-root`, `pr-preview-cleanup.yml`'s
`cleanup`) may safely live on that Environment.

Per-port roles and bucket policies live wherever that port's own
infrastructure lives; this repo's own three roles are `infra/`'s concern,
not encoded here.

## External publication gates

Local workflow checks cannot establish the live GitHub and AWS policy. Before
the Ruby or Lua caller may publish, a maintainer must verify all of these:

- The selected site commit is public and both the docs checkout and reusable
  workflow use that identical full SHA.
- The port has repository- or organization-level bucket and role secrets. The `docs` and `docs-preview` environments admit only their
  intended refs and produce OIDC claims trusted by prefix-scoped roles.
- The production role owns only `en/<port>/*` and
  `manifest/<port>.json`; the preview role owns only
  `en/<port>/pr-*`. The cleanup role can delete only that preview space.
- The Ruby and Lua default trees publish successfully before the coordinated
  shell run that merges manifests and refreshes Pagefind, sitemap, shared
  assets, port landings, and redirects.
- The real preview is closed and its exact prefix is absent afterward, while
  trunk, aliases, immutable tags, other ports, and shared search remain.

Until those checks have live evidence, the integration is prepared but not
production-complete.
