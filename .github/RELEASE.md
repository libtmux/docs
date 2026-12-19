# Releasing port documentation

A port's pages reach libtmux.org when the port's own `docs` workflow
publishes them. This guide covers what that publish takes from this
repository and how to bring a port's pages up to date after the port ships a
release. [CI and deployment](../docs/ci.md) describes the workflows and the
publisher's provenance checks, and [CONTRIBUTING.md](CONTRIBUTING.md) covers
setup and the checks themselves.

## What a port publish rebuilds

Each port caller runs `port-docs.yml` and `reusable-deploy.yml` from this
repository at one pinned commit. `scripts/build-site.sh` regenerates the
port's API model, navigation, staged guides, API sources, behavior facts and
tmux capabilities from the port's source. Everything else comes from the
pinned commit as it was committed:

- The Core page: the home example in `site/src/data/home-examples.json`, its
  recorded run in `site/src/data/core-recordings/<port>.json`, and the
  capability examples in `site/src/data/example-sources.json`.
- The tmux command evidence in `scripts/tmux-usage/`.
- MCP tool data, product copy, the workspace showcase and the mention index.
- In a tag tree, and in every Ruby and Lua tree, the release registry
  `site/src/data/registry.json`, which sets each version badge and the version
  an install command names. The other ports' `latest` and `next` trees resolve
  it when they build, so a release reaches them at the port's next publish. The
  C# and F# commands name the version of the documented source instead, and the
  Julia, Haskell, Lean and Erlang Git commands name its revision.

As a result, a port can publish every day while its Core page describes a
revision from months ago. The weekly
[`core-freshness.yml`](workflows/core-freshness.yml) fails once a final
release's tagged commit is 14 days old and a port's home example or its
recording is older.

Bringing a port up to date takes five steps, in order: refresh its Core
data, regenerate the cross-port data and the registry, merge, approve the
merged commit as a publisher, and point every caller at it. The
`refresh-port-docs` skill in `.agents/skills/` carries the helper scripts
used below.

## Find what is behind

The staleness report lists, for each port, the revision its Core example
records, the tag on that revision, how far the port's default branch has
moved since, the release the install command names, and the release the
package registry carries. Give it the commit the callers pin to see what
libtmux.org serves:

```console
$ node .agents/skills/refresh-port-docs/scripts/staleness.mjs \
    --ref <pinned-docs-sha> \
    --probe
```

`installs` is the committed registry's version. The trees that resolve their own
state carry it as `registry.json`, for example
`https://libtmux.org/en/ts/latest/registry.json`.

`--probe` asks each package registry directly. Without it the report reads
the published `registry.json`, which can trail a release by hours. A port
needs a refresh when its `installs` and `released` columns differ, or when
its Core revision is neither a release tag nor near the branch head.

The `published` column is the newest final release with its own tree on
libtmux.org, and `default` is the version the site treats as the port's
current release: the version picker's default, and the version the site-wide
inventory composes. A `released` version with no tree of its own needs the
dispatch in [Publish a release's own tree](#publish-a-releases-own-tree),
whether or not its Core data is current.

A port's last publish also matters. A caller whose `docs` run fails keeps
serving its previous tree, reference included:

```console
$ gh run list \
    -R <owner/repo> \
    --workflow docs.yml \
    --limit 5
```

## Refresh each port's Core data

Pin a port's Core data to the release its home example installs, not to a
branch head past that release. Some ports have recorded reasons to stay
behind; the commit that pins a port explains its own:

- C#'s API model follows the `LibTmux` release that libtmux-powershell pins,
  because the PowerShell reference reads its .NET types from that model.
- A port whose newest tag is a prerelease keeps its last stable release.
- A program that can only run on another platform, such as Perl's supervised
  runs on x86-64 Linux or Haskell's exporter, stays at its old revision as a
  whole. The model, sources, navigation, behavior facts, tmux evidence and
  capabilities of one port must agree on one revision.

C#'s navigation and API sources stay with its model, and so does the data
generated against the model's revision: tmux usage, manifest packages,
product copy, example sources, the workspace showcase,
`tmux-capabilities.json` and the MCP tool and wrapped-call links. The Core
example, its recording and the MCP protocol snapshot and transcript follow
C#'s newest release, which the home page tells readers to install.

Work from clean clones of each port, never a maintainer's checkout, and point
the generators at them with `LIBTMUX_DOCS_CHECKOUT_<PORT>`
(`scripts/lib/port-checkout.mjs`). Python's server and workspace tool have
repositories of their own, set with `LIBTMUX_DOCS_MCP_PY` and
`LIBTMUX_DOCS_WORKSPACE_PY`. The five MCP scripts, `gen-mcp-protocol`,
`gen-mcp-tools`, `gen-mcp-transcript`, `check-mcp-source-links` and
`check-mcp-wraps`, read a port's server from `LIBTMUX_DOCS_MCP_<PORT>` when it
is set, else Python's from `~/work/python/libtmux-mcp` and every other port's
from its checkout above. When that variable names a path that does not exist,
they fail rather than skip the port or read another checkout. The other
scripts that read `LIBTMUX_DOCS_MCP_PY`, such as `gen-api-model` and
`gen-manifest-packages`, treat a missing path as a missing checkout and do not
fall back to `~/work/python/libtmux-mcp`. Check out the release tag with
`git worktree add --detach` when a tool needs that revision.

C# needs a checkout at each of its two revisions. Set
`LIBTMUX_DOCS_CHECKOUT_CSHARP` to one at the model's revision and
`LIBTMUX_DOCS_MCP_CSHARP` to one at the newest release: the C# steps of
`scripts/test-all.sh` pass only with both set this way. The MCP scripts read
the server from the release checkout, and `gen-mcp-tools` links each tool
registration at the model's revision, so the release checkout must also
hold that revision: use a full clone or a worktree of one; a shallow clone of
the tag fails. To record the Core example, point
`LIBTMUX_DOCS_CHECKOUT_CSHARP` at the release checkout instead, as step 7
does.

For each port, in this order, which follows `scripts/build-site.sh`:

1. Run the port's native exporter first if `scripts/gen-api-model.mjs` marks
   it `nativeArtifact`. The port's own `docs.yml` and the `native` job in
   `.github/workflows/port-heads.yml` give the commands.
2. Regenerate the model with `node scripts/gen-api-model.mjs --port <port>`,
   then again with `--nav`.
3. For a port with `site/src/data/port-guides/<port>.json`, restage its
   guides from source and refresh their cache:

   ```console
   $ node scripts/stage-port-docs.mjs \
       --port <port> \
       --from-source \
       --refresh-cache
   ```

4. Regenerate the source-bound data:
   `gen-api-sources.mjs --port <port> --source-bound`,
   `gen-api-behavior.mjs --source-bound <port>` and
   `gen-tmux-capabilities.mjs --port <port> --source-bound`.
5. Review the tmux command evidence with
   `node scripts/gen-tmux-usage.mjs --ports <port> --source`. It fails on new
   methods without a claim and on reviews whose cited source moved. Edit that
   port's entries in `scripts/tmux-usage/` after reading the library at the
   new revision. The scripts guide's section
   [Which library methods send a tmux command](../scripts/README.md#which-library-methods-send-a-tmux-command)
   explains the entry kinds.
6. For a port with an MCP server, regenerate its MCP data with
   `gen-mcp-protocol`, then `gen-mcp-tools` and `gen-mcp-transcript`. Those
   two refuse to run when the protocol snapshot names a revision other than
   the server checkout's `HEAD`. Then run `check-mcp-source-links` and
   `check-mcp-wraps`.
   For every port, run `gen-manifest-packages --port <port>`.
7. Move the home example's `sourceRevision` and `sourceTree` in
   `home-examples.json` to the release. Build and run the program as its
   `commands` say against that release, and change the program, its
   variants or `expectedOutput` only where the library changed. Then record
   it again:

   ```console
   $ LIBTMUX_DOCS_CHECKOUT_<PORT>=<clone-at-release> \
       node scripts/gen-core-recording.mjs \
       --port <port>
   ```

   Record each capability listed in `core-recordings/<port>.json` as well;
   [CONTRIBUTING.md](CONTRIBUTING.md) describes the recorder.
8. Search the repository for the old revision. Move a link in prose or a
   test fixture only after checking that the file, line and quoted text
   exist at the new revision.

Then move the port's owned pages to the release. This repository writes them,
under `site/src/content/docs/ports/<port>/`, and writes the workspace pages
that ports share, under `site/src/content/_workspace-shared/`. Move their
install commands, build files, source links and the versions their prose
names. Run each complete program again on the release, on the oldest and
newest tmux the port supports, and record each run in its row in the
`site/test/fixtures/*-examples.json` file that holds it.

Each port's refresh is independent, so ports can be refreshed in parallel on
separate branches. Keep each port's tmux evidence edits next to its existing
entries so the branches merge cleanly.

## Regenerate the cross-port data

Merge every port's refresh onto one branch, then regenerate the data that
spans ports. These generators read the port checkouts, so keep the same
`LIBTMUX_DOCS_CHECKOUT_<PORT>` variables set:

```console
$ node scripts/gen-example-sources.mjs
```

```console
$ node scripts/gen-product-copy.mjs
```

```console
$ node scripts/gen-workspace-showcase.mjs
```

The mention index reads the staged guides. A `site/src/content/docs/_staged`
left by an earlier local build holds old guides and produces an index that CI
rejects, so stage the guides from the committed cache first:

```console
$ node scripts/stage-port-docs.mjs --cached
```

```console
$ node scripts/gen-mentions.mjs
```

Regenerate the release registry from the package registries:

```console
$ node scripts/gen-registry.mjs
```

Read its diff. A package that
[`port-inventory.ts`](../site/src/lib/port-inventory.ts) still lists as
unpublished keeps its previous entry until the inventory changes. Tests that
compare a page with a release should read it from `registry.json` rather
than repeat a version.

Then list the owned and shared pages that still pin another release:

```console
$ pnpm --filter @libtmux/site exec vitest run test/owned-page-releases.test.ts
```

`FORMS` in that test holds each way of writing a pin that it reads, with
examples below it. Add a form when a page writes a pin another way. Move each
page the test names. List a pin in `KEPT`, with the reason, only when it
cannot move yet or is true of the older release, as in "On Python 3.10, uv
installs tmuxp 1.76.0".

The test does not read these, so search for the old version and the old commit
as well:

- a version without its package's name next to it, as in "the 0.1.1 release";
- a link to a commit of the port's own repository;
- a package that `port-inventory.ts` does not list for that port, such as
  tmuxp on the other ports' workspace pages;
- a way of writing a pin that `FORMS` does not have yet;
- a port with neither a version nor a final release tag in `registry.json`:
  Julia, Haskell, Lean, Common Lisp and OCaml.

```console
$ git grep -nF -e <old-version> -e <old-commit> -- \
    site/src/content/docs/ports/<port> \
    site/src/content/_workspace-shared
```

## Check and merge

Run the source checks in `scripts/test-all.sh` locally before pushing. CI's
`test` job runs them, then the unit tests, then the full build and the
post-build checks, and a failure in an early step hides every later one.
The build alone takes more than two hours in CI, so build locally with
`scripts/build-site.sh` and run the post-build steps of `test-all.sh`
against that build before the first push that can reach them.

Run that local build without `--skip-shell` or `--ports`. Only the root
shell builds check `maxDangling`, the ceiling on unresolved API mentions in
`site/src/integrations/dangling-report.ts`, so a build with `--skip-shell`
can pass where the `test` job's build fails. A `--ports` build skips the
link check.

A refresh changes what the checks see:

- Tests that list reviewed results, such as
  `site/test/fixtures/literal-links-dropped.json`, fail on each new row.
  Read the new rows, then rewrite the list as the test's comment describes.
- Output tests that quote a port's guides, such as `lean-pages.test.ts`,
  name the declarations those guides linked at the old revision. Update the
  names from the guide at the new revision, keeping what each test checks.
- `scripts/check-type-links.mjs` holds each port's count of type names that
  render as plain text under a ceiling in `scripts/type-links-ceiling.json`.
  A larger API raises the count. Fix resolution for library types first,
  and add standard types to `packages/api-model/src/builtins.ts` with a
  checked URL. Then record the remainder with `--update --force`, and say in
  the commit what the new plain names are and why each kind stays plain.
- The build fails when unresolved API mentions exceed `maxDangling`.

To find the new mentions, compare the per-port counts in the build's
`dangling API references` warning with main's last passing `test` job. Then
compare the mention index's unresolved list with main's. Lines that start
with `>` are new:

```console
$ names() {
    node -p 'JSON.parse(fs.readFileSync(0)).dangling
      .map((d) => `${d.port} ${d.text}`).sort().join("\n")'
  }
```

```console
$ diff \
    <(git show origin/main:site/src/data/mentions.json | names) \
    <(names < site/src/data/mentions.json)
```

The index and the build count slightly different mentions. If this adds
fewer for a port than its count rose by, read that port's lines in
`site/.astro/dangling-refs.json`, which a failed local build leaves until
the next Astro command. Start with the lines whose `source`, a path under
`site/src/content/`, is a page the refresh changed. A staged guide's
`source` starts with `docs/_staged/<port>/`, and its committed text is in
`site/src/data/port-guides/<port>.json`.

To fix them:

- Correct an owned page that names something the release renamed or removed.
  A staged guide is corrected in its port.
- Link library and standard names as the `check-type-links.mjs` item above
  describes. After adding a URL to `builtins.ts`, record its evidence with
  `node scripts/verify-api-destinations.mjs --missing`.
- Mark a non-API name, such as a test project, in `notApiReason` in
  `packages/api-model/src/prose.ts`.

Then run `node scripts/stage-port-docs.mjs --cached` and
`node scripts/gen-mentions.mjs`, and commit the index and any new evidence
with the fix. Only another root shell build confirms the new count.

Raise `maxDangling` only for API names that cannot link. Change its default
and comment in `site/src/integrations/dangling-report.ts` and the ceiling
that `site/test/dangling-report.test.ts` expects, and name each one in the
commit with why it cannot link.

A release that ships while the refresh is in review belongs in the same
pull request when its port has not merged yet. Move that port to the new
release before the local build, so one build measures the final state.

Merge with the subject and body that
[AGENTS.md](../AGENTS.md#merging-pull-requests) requires, and note the merge
commit's full SHA for the next steps.

## Approve the publisher

A port's publishing role accepts only reviewed publisher commits. Add the
merge commit to `approved_publisher_revisions` in the site's Terraform, which
is maintained outside this repository, and apply the role change before any
caller moves. Keep the previous commit until every caller has moved and its
publish has passed.

## Point every caller at the new commit

Every port repository has a `.github/workflows/docs.yml` that pins
`port-docs.yml` and `reusable-deploy.yml` to the same full SHA. A port's
`docsDispatch` in `site/src/lib/ports.ts` names its workflow and, when the
caller does not live on the default branch, the branch it lives on. A change
here is a change to the port repository, so follow
[Repository boundaries](../AGENTS.md#repository-boundaries): prepare the
branch, and open the pull request only when the port's maintainer has
authorized it.

`bump-pins.sh` makes one branch per clone, replaces every occurrence of the
old SHA in `docs.yml`, refuses a clone where anything else changes, and
commits without pushing. Give a clone's base branch after a colon when it is
not the default branch:

```console
$ .agents/skills/refresh-port-docs/scripts/bump-pins.sh \
    <old-sha> \
    <new-sha> \
    <commit-message-file> \
    <clone> \
    <python-clone>:docs-site-deploy
```

The script then lists other files in the clone that still name the old SHA
or link this repository at another commit. Some ports check those copies
against `docs.yml`. libtmux-rs keeps the recorder checkout in `ci.yml` and
`RECORDER_REVISION` in `installed_clients.py`, and its tests require both to
match the pin. libtmux-lean's `scripts/Check.lean` requires every link in
`docs/libtmux.org.md` to name the pin. Move those copies in the same branch
after checking that each linked file still exists at the new commit, and
leave changelog history as it is.

The pull request runs the port's documentation build without publishing, and
also runs the port's own CI. All of those runs share the organization's
runner pool, so opening every pull request at once queues each port's
publish behind the others' test suites. Open the ports whose pages matter
most first, and the rest once those have merged. A required check that fails
on a pull request that changes only `docs.yml` is a port issue: file it in
that port with the run link, re-run the failed jobs, and merge once the docs
build has passed.

Describe and merge each one as the `feature-level-merges` skill requires:
name the Core data and fixes the port adopts, and say when a shared fix does
not change that port's API.

A caller publishes `latest` when its pin change merges if its `docs.yml`
publishes on push. Some callers build on push but publish only from a
dispatch; their publish job's `if:` names `workflow_dispatch`:

```console
$ git -C <port-checkout> grep -n "if:.*workflow_dispatch" \
    -- .github/workflows/docs.yml
```

Those callers, and Python's caller on `docs-site-deploy`, need a dispatch on
their caller branch. A
dispatch builds without publishing unless it sets `publish`, and
`is-default` must repeat the port's last publish. Its build job's name lists
the inputs as `(version, kind, is-default, publish, port)`:

```console
$ gh workflow run docs.yml \
    -R <owner/repo> \
    --ref <caller-branch> \
    -f publish=true \
    -f is-default=<true-or-false>
```

A run that only built shows its `publish` job as skipped. Check that job,
not the run's conclusion.

## Publish a release's own tree

A release tag publishes `/en/<port>/<version>/` and, when no newer final
release is tagged, makes it the port's default. `latest` does not stand in
for it. A release misses its tree when:

- its tag was pushed with a workflow's `GITHUB_TOKEN`, which starts no
  workflow. libtmux-rs's Release workflow pushes `libtmux@v<version>` that
  way, and since libtmux/libtmux-rs#473 dispatches `docs.yml` itself;
- the caller publishes only from a dispatch, as Python's caller on
  `docs-site-deploy` does, so a tag on `master` never reaches libtmux.org;
- the tag's own publish failed, often against Core data recorded at another
  revision, and nobody re-ran it.

Check that the port's Core data at the pinned commit was recorded at the
tag: the staleness report's `tag` column. Then dispatch the tag on the
caller's branch. `is-default` is `true` only for the newest final release:

```console
$ gh workflow run docs.yml \
    -R <owner/repo> \
    --ref <caller-branch> \
    -f source-ref=<tag> \
    -f version=<version> \
    -f version-kind=tag \
    -f is-default=<true-or-false> \
    -f publish=true
```

`<version>` is the tag without the port's tag prefix: libtmux-rs's
`libtmux@v0.4.8` publishes `v0.4.8`.

A dispatch runs the caller branch's own tooling against the tag's source.
When that tooling has moved past what the tag can satisfy, the build fails:
Ruby's `master` audits RBS parameter names that `v0.1.3` leaves unnamed.
Build such a tag from a temporary branch the port's `docs` environment
deploys from (Ruby's allows `v*.x`), holding the tag's tree and the caller
branch's current `docs.yml`. Commit it with `[skip ci]` in the message, so
pushing the branch publishes no maintenance tree, dispatch on it, and delete
it once the publish passes.

The new default reaches the site-wide `versions.json`, the version picker
and the composed inventory at the next shell deploy, which reads every port's
manifest as it publishes. A push to `main` or a dispatch of
`deploy-shell.yml` starts one; the hourly run rebuilds only when the
registry has changed.

## Verify the live pages

Run the staleness report against the new commit; every port it lists should
be on its release, with that release published as its default, or have a
recorded reason not to be:

```console
$ node .agents/skills/refresh-port-docs/scripts/staleness.mjs \
    --ref <new-docs-sha> \
    --probe
```

A passed run is not proof of a publish. Each `latest` tree's `Last-Modified`
header should be later than its pin change's merge:

```console
$ curl -sI https://libtmux.org/en/<port>/latest/ | grep -i last-modified
```

CloudFront keeps a `latest` page for up to five minutes after a publish
(`s-maxage=300`) and ignores query strings, so wait that long before calling
a tree stale.

Then open each port's `/en/<port>/latest/` landing and `core/` page and
check the install command and the revision the example links to. Once every
caller's publish has passed, remove the previous commit from
`approved_publisher_revisions`.
