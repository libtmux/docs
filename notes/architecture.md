# Architecture

This describes what `site/src/lib/ports.ts` and `site/src/lib/versions.ts`
actually implement today, not the fuller research proposal in
`notes/research/`. Where the two disagree, this file follows the code — see
"Where the tree disagrees with itself" at the end.

## The shell

One hand-owned Astro 7 site (`site/`) owns everything a reader sees: the
landing page, cross-language concepts, guides, examples, the parity
narrative, and the header/footer/switcher chrome. No documentation framework
— no Starlight, no Docusaurus. Astro is used purely as a build tool and a
component model; every layout and component under `site/src/` is ours to
change.

The site is one tree in English: shared pages at `/`, a port at `/<port>/`, and
tmux's manual, catalog and C reference at `/tmux/<version>/`. Each port's
repository holds that port's documentation, and builds and publishes its tree.
This repository publishes the shared pages and tmux's documents, and is where
the packages every build uses live. It holds no port's pages or data: see
[A port's docs folder](../docs/port-folder.md). A preview of a port's pull
request is at `/pr-<port>-<n>/`.

The shell renders a unified API reference at `/<port>/reference/` for all 24
entries in `PORTS` (20 core ports and 4 JVM and .NET companion libraries) from
extracted models in `site/src/lib/api-models.ts`. Ports with native HTML builds
(`sphinx` or `native-skinned`) can also bring their own generator's output into
the assembled tree, where the shell's header and footer are injected or
normalized so native pages share the same navigation chrome as Astro pages.

## The three renderers

`site/src/lib/ports.ts` defines
`Renderer = 'sphinx' | 'astro' | 'native-skinned'`. Every port declares one
renderer; there is no `'none'` value or off-site-only mode:

| Renderer | Ports | What feeds it |
|---|---|---|
| `sphinx` | Python, C++ | Python: upstream Sphinx + `sphinx-gp-theme` docs. C++: Doxygen XML -> Breathe -> the same Sphinx theme, so no Doxygen-produced HTML is published (running a GPL tool is fine, importing a GPL Sphinx extension is not; see `notes/research/00-DECISIONS.md` §2.6). Both ports also ship extracted API models at `/<port>/reference/`. |
| `astro` | Ruby, Lua, PowerShell, Julia, Erlang, Elixir, Haskell, Common Lisp, TypeScript, Rust, Go, Java, C#, OCaml, Perl, PHP, Raku, Lean, plus Clojure, Kotlin, Scala, and F# | Language-specific compiler, doc-chunk, AST, or metadata artifacts normalized by `packages/api-model/` into `site/src/data/api/<port>.json` and rendered directly by Astro at `/<port>/reference/`. |
| `native-skinned` | Swift | Apple's DocC (`swift-docc-plugin`), skinned with the site's CSS and shell fragments, alongside Swift's SymbolGraph model at `/swift/reference/`. |

Ports whose ecosystems also run a canonical external API host set optional
`ecosystemHost` metadata in `ports.ts` (`ECOSYSTEM_PORTS`): `docs.rs` for
Rust, `pkg.go.dev` for Go, `javadoc.io` for Java, `Dokka` and `Scaladoc` on
`javadoc.io` for Kotlin and Scala, `HexDocs` for Elixir, and `MetaCPAN POD`
for Perl (`port-inventory.ts` also links `Swift Package Index` DocC targets
for Swift). Those external links appear alongside each port's `libtmux.org`
reference in sidebars, headers, and reference cards, marked as leaving the
site rather than replacing the self-hosted reference.

`referenceUrl(port, version, product)` in `ports.ts` is the one function that
resolves a port's reference URL (`/<port>/reference/` for `core`, or
`/<port>/<product>/reference/` for `workspace` and `mcp`);
nothing else in the shell should special-case a port slug to decide where its
reference lives.

`<port>/api/` is the older path, and it answers differently by port.
Each assembly writes a `noindex` redirect there to the reference this site
renders, and the publisher uploads it — except under a port that declares
`publishesOwnApi`, whose own pipeline publishes that tree. Python is the only
one today: `/py/api/` is gp-sphinx rendering upstream's own
documentation, the oracle `site/scripts/check-style-parity.mjs` measures this
site against.

## One tree per port

A build is one Astro invocation for one tree, driven by environment variables
read in `site/astro.config.ts`, `site/src/lib/site-root.ts` and
`site/src/lib/versions.ts`:

- `LIBTMUX_DOCS_PORT`: the port being built; unset for the shared pages.
- `LIBTMUX_DOCS_VERSION`: `latest`, or `pr-N` for a preview.
- `LIBTMUX_DOCS_VERSION_KIND`: `trunk` or `pr`.
- `LIBTMUX_DOCS_ROOT`: the root the whole site is under: `/`, or `/pr-42/` for
  a preview of this repository.
- `LIBTMUX_DOCS_BASE`: the Astro `base`, so the build's own links and canonical
  tag land under the right prefix.
- `LIBTMUX_DOCS_PART`: `root` or `tmux`, for the two trees this repository
  publishes.
- `LIBTMUX_DOCS_SITE`: the absolute origin, for canonical and sitemap URLs.

`portTree(port, version)` in `ports.ts` is the one place that turns a port and a
version into an address: `go/`, or `pr-go-12/`.

A port's pages describe its default branch. A release tag builds the same tree
again from that branch, so its install commands name the new release. The pages
of an earlier release are in that release's tag, and the reference says which
release first had each name; see
[Record when a name was added](adding-a-port.md#record-when-a-name-was-added).
tmux is the one subject that
keeps an address per version, because readers run several of them:
`site/src/data/tmux/versions.json` lists which.

Every published tree carries `build-provenance.json`: the source and docs
revisions it was built from, and the digest of each file. There is no list of
versions to keep in step with the trees.

Its pages cite source at the last commit that changed the cited file or folder,
where the content is the same as in the build. A page therefore stays the same,
and is not uploaded again, until something it cites changes. An install
command names the last commit that changed anything outside `docs/` and
`.github/`, so it brings every change to the port, cited or not.
`scripts/source-commits.mjs` moves the citations once every page is written, so
generators and components name the commit being built.
The version in each reference page's sidebar covers only what a row shows, for
the same reason.

## How the shared pages know what the ports contain

A trunk build of a port writes `port-data.json.gz`, `search.ndjson.gz`,
`targets.json`, `objects.inv` and `docs.json` beside its pages.
`scripts/fetch-published.mjs` downloads them for the root build, which then
quotes each port at the revision that port published, makes one search index and
one full inventory, and checks its links into every port. `trees.json` at the
site root names the build of each port it used. See
[CI and deployment](../docs/ci.md#what-the-shared-pages-read-from-each-port).

## The SEO model

- **A page is its own canonical.** `canonicalUrl()` returns the page's own
  address, because there is no other version to point at. The exception is a
  shared page a port's build repeats, such as `/go/search/`: it names the
  shared one and is `noindex, follow`.
- **Indexable unless it says otherwise.** A preview is `noindex, nofollow`, and
  so is a page that opts out in its own head, such as an older tmux manual.
- **Sitemaps follow the page's own head.** `noindex`, a meta refresh and a
  canonical elsewhere keep a page out (`site/src/lib/sitemap-heads.ts`). The
  shell's `@astrojs/sitemap` filters by URL and asks that verdict through a
  build hook that runs before it. `scripts/gen-port-sitemap.mjs` writes
  `sitemap-0.xml` into each port's tree from the finished files, native pages
  included, and the root's index names it (`customSitemaps`). A preview lists
  nothing.
- **Titles.** `documentationTitle` in `site/src/lib/branding.ts` is the one
  scheme, for Astro pages and the native branding pass alike: the page's
  own name, then language, product and kind (`capabilities | TypeScript
  MCP resource | libtmux.org`), then the site name. A title that passes
  `TITLE_BUDGET` gives up the site name first and then the word
  "reference" in "API reference"; the page's name and its language are
  never cut. A language home keeps the title `portHomeTitle` sets. `og:title` and `twitter:title` are
  the same without the site name, and `og:site_name` is `libtmux.org` on
  every page.
- **`Seo.astro`** is where all of this actually lands in `<head>`: canonical
  link, `robots` meta, Open Graph tags, and a typed `schema-dts`
  JSON-LD graph — `WebSite` on the landing page, `TechArticle` (carrying
  `programmingLanguage` and `about.name`) on every port page.

## The machine-readable surface

Every page ends with its source path and links to five things: its own
Markdown, that source on GitHub, `docs.json`, `llms.txt` and `llms-full.txt`.
The Markdown is also advertised in the head as
`<link rel="alternate" type="text/markdown">`, and placed the way gp-sphinx
places it, `docname + ".md"`, so `/topics/panes/` pairs with
`/topics/panes.md` and an index page with `index.md` inside its own
directory. `site/src/lib/markdown-twins.ts` owns that one rule; the footer,
the head link, `docs.json` and every writer read it from there.

Where the text comes from depends on the page. Prose pages and API
declarations have a source, so their Markdown is generated from it — the same
resolved text `llms-full.txt` carries, which is why a section of that file and
a page's Markdown are one text rather than two. Pages assembled from
components and data have no source, so `site/src/integrations/markdown-twins.ts`
converts their rendered HTML after the build. A page that declares a source
twin and does not get one fails the build, which is the gap behind
`notes/upstream/sphinx-gp-llms-md-twins.md`.

## Search

One index covers the whole site. A port's build writes the records of its own
pages to `search.ndjson.gz`, read from the finished HTML, so it does not matter
which of the three renderers produced a page. The root build adds every port's
records and tmux's to its own and writes the Pagefind index from them
(`LIBTMUX_DOCS_PUBLISHED`). A build of several ports in one place indexes the
finished tree instead. `LIBTMUX_DOCS_SKIP_PAGEFIND=true` skips the pass, since a
single-page or near-empty tree isn't worth indexing.

A port's new pages are therefore readable as soon as it publishes and searchable
after the next root build, within the hour.

## Where the tree disagrees with itself

A few places in the already-committed code and its accompanying prose
disagree with `ports.ts`'s actual `PORTS` array, which is the one place this
matters — everything above follows the array, not the prose. Filed here
rather than silently fixed, since fixing these files is not this note's job:

- **Stale three-port comments in `content.config.ts` and `BaseLayout.astro`.**
  `site/src/content.config.ts`'s header comment ("Three ports render their
  reference through this Astro app from a generated model (TypeScript, .NET,
  Go)") and `site/src/layouts/BaseLayout.astro`'s header comment ("the three
  ports whose reference we render ourselves") still describe an earlier
  three-port split. `ports.ts` now sets `renderer: 'astro'` on 20 of the 23
  entries in `PORTS`, and `site/src/pages/reference/[...slug].astro` renders
  extracted `API_MODELS` through `BaseLayout.astro` for every port; the `api`
  collection in `content.config.ts` serves only the legacy
  `/<port>/api/` route, which redirects to `/reference/` everywhere
  except `publishesOwnApi` (`py`).
- **`ports.ts`'s top-of-file `Renderer` comment omits Perl's `ecosystemHost`.**
  The doc comment above `Renderer` names `(docs.rs, pkg.go.dev, javadoc.io,
  HexDocs, Dokka, Scaladoc)` as `ecosystemHost` examples, leaving out Perl's
  `MetaCPAN POD` entry in `CORE_PORTS` (`ECOSYSTEM_PORTS` has seven ports:
  `elixir`, `rs`, `go`, `java`, `perl`, `kotlin`, and `scala`). Swift's
  external `Swift Package Index` DocC targets are recorded in
  `port-inventory.ts` rather than `ecosystemHost`.
- **`notes/research/00-DECISIONS.md` §1 predates the unified `api-model`
  expansion.** Its September 2026 recommendation covers eight ports, sending
  only TypeScript, .NET, and Go through Astro while keeping skinned `rustdoc`
  and Dokka HTML for Rust and Java/Kotlin (scored against a "Thin Shell"
  fallback that delegated Rust, Go, and Java to `docs.rs`, `pkg.go.dev`, and
  `javadoc.io`). `ports.ts` instead grew to 21 core ports and 4 JVM and .NET
  companion libraries and converged on `packages/api-model/` plus
  `renderer: 'astro'` across 22 of the 25 ports, keeping `sphinx` for Python
  and C++, `native-skinned` DocC for Swift, and `ecosystemHost` as an external
  companion link beside the self-hosted reference.
