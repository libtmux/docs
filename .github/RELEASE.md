# Releasing port documentation

A port's pages reach libtmux.org when the port's own `docs` workflow
publishes them. This guide covers what that publish takes from this
repository and how to bring a port's pages up to date after the port ships a
release. [CI and deployment](../docs/ci.md) describes the workflows and what the
action checks before it publishes, and [CONTRIBUTING.md](CONTRIBUTING.md) covers
setup and the checks themselves.

## What a port publish rebuilds

Each port's workflow runs this repository's action at one pinned commit.
`scripts/build-site.sh` regenerates the port's API model, navigation, staged
guides, API sources, behavior facts, MCP tool data and tmux capabilities from the
port's source, and asks the port's package registry which release its install
commands name. Everything else comes from the `docs` folder in the port's own
repository as it was committed:

- The Core page: the home example in `docs/data/home-examples.json` and its
  recorded runs in `docs/data/core-recordings.json`.
- The tmux command evidence in `docs/data/tmux-usage-rules/`.
- The port's written pages in `docs/pages/`, its product copy and its workspace
  showcase.

A release tag publishes the port again, from its default branch, so the tag's own
publish names the new release. The C# and F# commands name the version of the
documented source instead, and the Julia, Haskell, Lean and Erlang Git commands
name its revision.

As a result, a port can publish every day while its Core page describes a
revision from months ago. The weekly
[`core-freshness.yml`](workflows/core-freshness.yml) fails once a final
release's tagged commit is 14 days old and a port's home example or its
recording is older.

Bringing a port up to date is a change to the port's repository: refresh the data
in its `docs` folder, check the build, and merge it there. A change to the site
itself is a pull request here, and reaches a port when that port's pin moves. The
`refresh-port-docs` skill in `.agents/skills/` carries the helper scripts used
below.

### Where the generators read and write

The generators work on this repository's tree, which commits no port's data. Lay
the port's folder over the tree before running them, with what every other port
last published:

```console
$ node scripts/fetch-published.mjs published --data
```

```console
$ node scripts/port-docs.mjs lay \
    --own <port> <port-checkout>/docs \
    --bundles published
```

The paths below, such as `site/src/data/home-examples.json` and
`site/src/content/docs/ports/<port>/`, are the laid copies. Write them back when
the refresh is done, and commit them in the port's repository:

```console
$ node scripts/port-docs.mjs eject <port> <port-checkout>/docs
```

For a repository with several ports, name each one: `eject java,clojure,kotlin,scala`.
`eject` writes `api-history.json` with other line breaks and the same content, so
leave that file out of the commit unless the refresh changed it.

## Find what is behind

The staleness report lists, for each port, the revision its Core example
records, the tag on that revision, how far the port's default branch has
moved since, the release the install command names, and the release the
package registry carries. It reads the laid data, so run the two commands above
first; leave out `--own` to see what libtmux.org serves:

```console
$ node .agents/skills/refresh-port-docs/scripts/staleness.mjs --probe
```

`installs` is the version the port's last published pages name. Each tree carries
it as `registry.json`, for example `https://libtmux.org/ts/registry.json`.

`--probe` asks each package registry directly. Without it the report reads
the published `registry.json`, which can trail a release by hours. A port
needs a refresh when its `installs` and `released` columns differ, or when
its Core revision is neither a release tag nor near the branch head.

The `serves` column is the port commit libtmux.org's tree was built from, read
from the tree's `build-provenance.json`, and `docs` is the revision of this
repository that built it. A port whose `serves` commit is older than its newest
release needs the dispatch in
[Publish a port again](#publish-a-port-again), whether or not its Core data is
current.

A port's last publish also matters. A port whose `docs` run fails keeps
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
   it `nativeArtifact`. The action's `prepare` commands in the port's
   `.github/workflows/docs.yml` give it.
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

Then move the port's written pages to the release. They are in the port's
`docs/pages/`, laid at `site/src/content/docs/ports/<port>/`. This repository
keeps the workspace pages that ports share, in
`site/src/content/_workspace-shared/`. Move their
install commands, build files, source links and the versions their prose
names. Run each complete program again on the release, on the oldest and
newest tmux the port supports, and record each run in its row in the
`site/test/fixtures/*-examples.json` file that holds it.

Each port's refresh is a pull request in its own repository, so ports can be
refreshed in parallel.

## Finish the port's data

Two generators read several ports' checkouts, so keep the same
`LIBTMUX_DOCS_CHECKOUT_<PORT>` variables set. A port without a checkout keeps the
entry it last published:

```console
$ node scripts/gen-product-copy.mjs
```

```console
$ node scripts/gen-workspace-showcase.mjs
```

A build makes the example sources, the mention index and the release registry
itself, so none of them is committed. Tests that compare a page with a release
should read it from `registry.json` rather than repeat a version.

Then list the pages that still pin another release:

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
$ git -C <port-checkout> grep -nF \
    -e <old-version> \
    -e <old-commit> \
    -- docs
```

Write the laid data back with `eject`, as
[Where the generators read and write](#where-the-generators-read-and-write) shows.

## Check and merge

The port's pull request builds its pages as a publication does, without
publishing.

This repository's tests read a saved copy of every port's data, which a port's
publication does not move. To hold them to the refreshed data, save a new copy as
[CONTRIBUTING.md](CONTRIBUTING.md) describes, run the source checks in
`scripts/test-all.sh`, and send the copy with its fixes in a pull request here.

Only the root shell builds check `maxDangling`, the ceiling on unresolved API
mentions in `site/src/integrations/dangling-report.ts`. To measure it, build
locally with `scripts/build-site.sh`, without `--skip-shell` or `--ports`. A
`--ports` build also skips the link check.

A new copy changes what the checks see:

- Tests that list reviewed results, such as
  `site/test/fixtures/literal-links-dropped.json`, fail on each new row.
  Read the new rows, then rewrite the list as the test's comment describes.
- Output tests that quote a port's guides, such as `lean-pages.test.ts`,
  name the declarations those guides linked at the old revision. Update the
  names from the guide at the new revision, keeping what each test checks.
- `scripts/check-type-links.mjs` holds each port's count of type names that
  render as plain text under a ceiling in the port's
  `docs/data/type-links-ceiling.json`.
  A larger API raises the count. Fix resolution for library types first,
  and add standard types to `packages/api-model/src/builtins.ts` with a
  checked URL. Then record the remainder with `--update --force`, and say in
  the commit what the new plain names are and why each kind stays plain.
- The build fails when unresolved API mentions exceed `maxDangling`.

To find the new mentions, compare the per-port counts in the build's
`dangling API references` warning with main's last passing `test` job. Then read
that port's lines in `site/.astro/dangling-refs.json`, which a failed local build
leaves until the next Astro command. Start with the lines whose `source`, a path
under `site/src/content/`, is a page the refresh changed. A staged guide's
`source` starts with `docs/_staged/<port>/`.

To fix them:

- Correct a page or guide that names something the release renamed or removed.
- Link library and standard names as the `check-type-links.mjs` item above
  describes. After adding a URL to `builtins.ts`, record its evidence with
  `node scripts/verify-api-destinations.mjs --missing`.
- Mark a non-API name, such as a test project, in `notApiReason` in
  `packages/api-model/src/prose.ts`.

Changes to `builtins.ts`, its evidence and `prose.ts` are made here, in a pull
request of their own. Only another root shell build confirms the new count.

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

## Move each port to a new commit

Every port repository has a `.github/workflows/docs.yml` that pins this
repository's action to a full commit SHA. The pull request that moves the pin is
the review of what the port adopts; nothing outside the port has to approve the
commit first. It is a change to the port repository, so follow
[Repository boundaries](../AGENTS.md#repository-boundaries): prepare the branch,
and open the pull request only when the port's maintainer has authorized it.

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

A port publishes when its pin change merges. For Python that is a merge into
`docs-site-deploy`: its `master` publishes the git-pull.com site.

## Publish a port again

A port has one tree, `/<port>/`, built from its default branch. A release tag
publishes it again, so its install commands and version badges name the release.
A release does not reach the pages when:

- its tag was pushed with a workflow's `GITHUB_TOKEN`, which starts no
  workflow. libtmux-rs's Release workflow pushes `libtmux@v<version>` that
  way, and since libtmux/libtmux-rs#473 dispatches `docs.yml` itself;
- the port is Python, which publishes from `docs-site-deploy`, so a tag on
  `master` does not reach libtmux.org until that branch moves;
- the package registry did not list the release yet when the tag's build asked;
- the publish failed, often against Core data recorded at another revision, and
  nobody re-ran it.

Once the registry lists the release, dispatch the port's workflow. A dispatch
builds without publishing unless it sets `publish`:

```console
$ gh workflow run docs.yml \
    -R <owner/repo> \
    --ref <publishing-branch> \
    -f publish=true
```

Search and the shared pages follow at the next shell deploy. The hourly run of
`deploy-shell.yml` starts one when a port's tree or a package registry has
moved; a dispatch starts one at once.

The pages for an earlier release are in that release's tag, in the port's own
repository.

## Verify the live pages

Fetch and lay what the ports published again, then run the staleness report. Every
port it lists should be on its release, or have a recorded reason not to be, and
its `docs` column should name the new commit:

```console
$ node .agents/skills/refresh-port-docs/scripts/staleness.mjs --probe
```

A passed run is not proof of a publish. Each tree's `Last-Modified` header should be later than its pin change's merge:

```console
$ curl -sI https://libtmux.org/<port>/ | grep -i last-modified
```

CloudFront keeps a page for up to five minutes after a publish
(`s-maxage=300`) and ignores query strings, so wait that long before calling
a tree stale.

Then open each port's `/<port>/` landing and `core/` page and
check the install command and the revision the example links to.
