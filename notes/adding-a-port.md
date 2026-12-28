# Adding a port

A port describes itself in `docs/libtmux-docs.toml` in its own repository: nav,
the port switcher, the sidebar scope, the parity table, sitemap generation, and
the build script all read it. Adding a port means writing that file, registering
the port here, and editing the handful of places that can't derive from it.
Nowhere else should need a per-port `if`.

## 1. Register the port and write its settings

Add the slug and its repository to `site/src/data/ports.json`, which decides who
owns the address and where the port is listed. Then write the port's docs folder,
described in [A port's docs folder](../docs/port-folder.md). Its
`[ports.<slug>]` table is a `Port` from `site/src/lib/ports.ts`, with every
required field:
`slug`, `name`, `language`, `packageName`, `repo`, `checkout`, `worktree`,
`tagGrammar`, `renderer`, `generator`, `installs`,
`initProject`, and `installForms`. Add `registry`, `packages`,
`productAvailability`, `ecosystemHost`, and `publishesOwnApi` only when their
contracts apply. Choose `renderer` and optional `ecosystemHost` first:

- **`renderer` (`'sphinx' | 'astro' | 'native-skinned'`)**: every port
  renders a self-hosted reference on `libtmux.org`; there is no `'none'`
  renderer. Reuse `astro` (an extracted `packages/api-model/` model, used by
  most ports), `sphinx` (`sphinx-gp-theme`, directly or via Doxygen XML and
  Breathe), or `native-skinned` (DocC skinned with shell chrome) before
  inventing a fourth. See `notes/architecture.md` for what each renderer
  expects as input.
- **Optional `ecosystemHost`**: set `ecosystemHost` (`{ name, url, rationale }`)
  when a canonical, free, package-indexed API host for that language's
  ecosystem already exists alongside `libtmux.org` (`docs.rs`, `pkg.go.dev`,
  `javadoc.io`, `Dokka` or `Scaladoc` on `javadoc.io`, `HexDocs`, or
  `MetaCPAN POD`). `ecosystemHost` adds a companion external link beside the
  port's `libtmux.org` reference rather than replacing it. Never link Read
  the Docs as an `ecosystemHost`; it is a generic hosting platform, not a
  canonical package index.

Set `docsDispatch` when the port has a reviewed workflow that accepts the
shared dispatch inputs. `workflow` names its YAML file; optional `ref` names
an approved caller branch instead of the repository's default branch.
The caller branch must be admitted by its docs environment. `source-ref`
selects the source to build independently and never changes that branch.
Family callers also declare a `language` selector; wrappers inherit the
workflow and select their own language.

`slug` becomes the URL segment (`/<slug>/...`). Pick it once, since changing it
later breaks every published address.

Mark a product the port has not published `excluded` in
`productAvailability`. A scaffold directory, a guide to another port's server
and a tool built only from source are not products. The build then creates no
page for it and no picker, switcher, manifest, sitemap or landing card lists
it. Add a `redirects` entry with an empty `target` for a product root that was
already public, so its URL leads to the language home. A product is available
or excluded; there is no placeholder page for one that is coming.

### Inventory the port's packages and destinations

The header links a port's repository and package host and lists every other
package, command, module and source directory it ships.
`site/src/lib/port-inventory.ts` holds that list, one entry per thing a reader
can depend on, run or read. Write each entry from the owning manifests and
release configuration, not from the documentation products: the library
first, then its repository, companions, commands, MCP server and testing
products. Leave out private workspaces and development tools.

Name a package page or API reference only where the host really serves one.
A port installed from Git, or from its own registry, names no host page. Set
an entry `planned` or `configured-unpublished` until its host serves it: only
`published` entries produce registry/API links. Set `sourceAvailable: true`
only for a verified public source directory or file; that source can be linked
while the distribution remains `configured-unpublished`. List a page an ecosystem suggests and its
host does not serve as `unavailable`.

Give a package that ships inside another distribution (a Go package, a
SwiftPM target, an export path) the id of the distribution in `within`, and
the ecosystem's word for it in `unit`. An entry that is one file of a
repository, such as a Julia package extension or a Python plugin module, names
the file in `path` and sets `file: true`, so it opens that file rather than a
directory it shares with its neighbours. An entry that is a command (an
executable product, a `cmd/` package, a CMake executable, or a package that
only installs one) is `cli` in every port, and its build target is a `target`.
A package that offers a library as well as a command is judged by its role, so
a workspace library with a CLI is a `companion`.

Add a reader for the port's manifests to `scripts/lib/manifest-packages.mjs`
and regenerate `site/src/data/manifest-packages.json`, which the inventory's
tests compare with in both directions:

```console
$ node scripts/gen-manifest-packages.mjs
```

Then run the verifier. It requests each URL once, read-only, from the live
hosts, checks that the manifest's version is on every host that lists versions,
and records what it found:

```console
$ node scripts/verify-destinations.mjs
```

The verifier requires a published library, or a configured but unpublished
has no library with a public distribution or explicitly available source:source repository and source installation instructions.
The latter names no registry or API host until those pages exist. A host the
inventory has not named before needs an identity rule in
`scripts/lib/destination-verification.mjs` and its cases in
`scripts/verify-destinations.negative.mjs`; without a rule its destinations are
recorded as `unverifiable` and fail.

The command exits 1 if a published destination fails or an unlinked one starts
to answer. Commit the updated `site/src/data/destination-evidence.json`; the
unit tests and the publication audit hold the inventory to it, and warn
when it is older than `EVIDENCE_MAX_AGE_DAYS`; the weekly
`verify-destinations.yml` re-verifies it and fails once a refresh is due. Add the port's expected links, with the
entries behind each row, to `site/test/fixtures/header-links.ts`.

## 2. Add the worktree

Every port keeps its docs-tooling changes on a dedicated worktree, branch
`docs-site`, checked out alongside (not inside) the port's normal checkout —
`checkout` and `worktree` in the new `Port` entry should point at real,
matching paths before anything else in this checklist is attempted:

```console
$ git -C ~/work/libtmux/libtmux-<lang> worktree add \
    ~/work/libtmux/libtmux-<lang>-docs \
    -b docs-site
```

(Python instead lives at `~/work/python/libtmux` and
`~/work/python/libtmux-python-docs` — see `AGENTS.md`'s worktree table.)

## 3. Wire the reference generator

In the new worktree, on `docs-site`:

- **`ecosystemHost` companion (optional)**: every port still wires one of the
  three renderers below for its `libtmux.org` reference. When `ecosystemHost`
  is set, confirm the live host serves the published package and record its
  API destination in `port-inventory.ts` (§1) so `verify-destinations.mjs`
  checks it.
- **`sphinx` port**: point the language's doc build at `sphinx-gp-theme`,
  same as the Python and C++ ports already do. C++ specifically routes
  through Doxygen `GENERATE_XML=YES` / `GENERATE_HTML=NO` → Breathe, so no
  Doxygen-produced HTML is ever published (see `notes/architecture.md`'s
  licensing note).
- **`astro` port**: export a deterministic native artifact from the selected
  source revision and add an adapter in `packages/api-model/src/languages/`.
  Wire `scripts/gen-api-model.mjs`, the static imports in
  `site/src/lib/api-models.ts`, and the generated model/nav/path sidecars.
  If the port owns guides, stage them from the same checkout with explicit
  routes and source provenance. Ruby's inventory/YARD/RBS adapter and Lua's
  LuaLS adapter are the current examples. Elixir's exporter lives in this
  repository, as F#'s does: `packages/api-model/scripts/export-elixir.exs` runs in the
  checkout through its own Mix toolchain, reads the compiled application's
  documentation chunks and typespecs, and formats each declaration with the
  language's formatter. `port-docs.yml` runs it in CI with the Erlang/OTP and
  Elixir versions that the selected source pins in `priv/tmux/support.json`.
  Run it locally, then extract the model:

  ```console
  $ (cd ~/work/libtmux/libtmux-elixir-docs-site && MIX_ENV=prod mix run --no-start \
      ~/work/libtmux/docs/packages/api-model/scripts/export-elixir.exs _build/docs/api.json)
  $ node scripts/gen-api-model.mjs --port elixir
  ```
- **`native-skinned` port**: point the language's own generator (DocC,
  rustdoc, Dokka, ...) at our CSS/token output and a header/footer injection
  point, following whichever of those generators is the closest precedent —
  see `notes/architecture.md`'s renderer table and the injection-mechanism
  notes in `notes/research/04-versioning.md` §5 for the pattern used by each
  existing skinned generator.

Haskell's [Haddock exporter](../packages/api-model/scripts/export-haskell.py)
builds a selected committed source archive. Its
[adapter](../packages/api-model/src/languages/haskell.ts) accepts these
profiles:

- Scalar v1 covers `LibTmux.Id`, `LibTmux.Value` and `LibTmux.Version`.
- Observation v2 adds `LibTmux`, `LibTmux.Server`, `LibTmux.Snapshot` and
  `LibTmux.Snapshot.Fixture`. Its [native fixture](../packages/api-model/test/fixtures/haskell-observations-native/README.md)
  records the library and producer revisions separately.
- Query v3 adds `LibTmux.Query` and its typed field/relationship modules. Its
  [native fixture](../packages/api-model/test/fixtures/haskell-query-native/README.md)
  preserves opaque type parameters and constrained signatures.
- Mutation v4 retains the query modules and adds checked rename, pane-title and
  recovery declarations. Its [native fixture](../packages/api-model/test/fixtures/haskell-mutations-native/README.md)
  qualifies the private defining source of the opaque recovery receipt.
- Creation v5 adds `LibTmux.Creation`, returned target references and correlated
  recovery. Its [native fixture](../packages/api-model/test/fixtures/haskell-creations-native/README.md)
  checks constructor-hidden record fields against GHC's source annotations.
  Their authored field types must match the compiled record owner and type.
- Program v6 adds `LibTmux.Program` and `LibTmux.Capabilities`. Its
  [native fixture](../packages/api-model/test/fixtures/haskell-programs-native/README.md)
  checks partial umbrella reexports against compiled owners and signatures.
- Pane text v7 adds `LibTmux.Pane` and native creation receipt synonyms. Its
  [native fixture](../packages/api-model/test/fixtures/haskell-pane-native/README.md)
  preserves aliases to the constructor-hidden `CreatedEntities` record.
- Environment v8 adds `LibTmux.Environment`, pane text waits and window-link
  operations. Its [native fixture](../packages/api-model/test/fixtures/haskell-environment-native/README.md)
  retains the private defining source of public named layouts.
- Options v9 adds `LibTmux.Options`, catalogue definitions and scoped settings.
  [Native fixture](../packages/api-model/test/fixtures/haskell-options-native/README.md)
- Control v10 adds `LibTmux.Control` and `LibTmux.Recovery`. The fixture checks
  STM event reads, stream outcomes and canonical recovery exports.
  [Native fixture](../packages/api-model/test/fixtures/haskell-control-native/README.md)
- Fields v11 consolidates query fields in `LibTmux.Query.Fields`. A second
  fixture covers private startup and explicit daemon retirement.
  [Consolidated fields](../packages/api-model/test/fixtures/haskell-fields-native/README.md) ·
  [Private daemon fixture](../packages/api-model/test/fixtures/haskell-owned-native/README.md)
- Errors v12 adds the `LibTmux.Error` facade, type classes and their methods.
  An instance may be declared beside its class rather than its type.
  [Native fixture](../packages/api-model/test/fixtures/haskell-errors-native/README.md)

Both accept only reviewed toolchains. `QUALIFIED_TOOLCHAINS` in the exporter
pairs each GHC with the Haddock it ships, and the adapter holds the same pairs.
CI runs [`read-haskell-toolchain.py`](../scripts/read-haskell-toolchain.py)
first, so an unreviewed pin fails before a compiler is installed. When the port
pins a new GHC, export its default branch with that GHC and compare the artifact
with the last one. If only the versions in links to bundled packages differ,
add the pair to both tables and a rebuild to the usage profile below.

All profiles retain native signatures, opaque data heads, constructors, record labels,
instance heads and authored export groups. Observation field identities include
their record owner; displayed Haskell names and field types remain native.
Source links use the actual defining files, including private files behind a
public reexport, without creating private reference pages. Native source text
and line markers are checked against the committed source.
Use unprepared Haddock source pages for export. Prepared documentation can
redirect ambiguous identifiers through a generated index. Hosted replays record
the immutable input downloads, source revision and committed producer; they
do not claim local compilation.

The stored model retains export groups and ordered module-reexport relations,
so sidebar regeneration needs no checkout or native toolchain. The sidebar uses
the shared Server, Session, Window and Pane buckets: `LibTmux.Server` is the
Server and the detached records of `LibTmux.Snapshot` are the other objects.
The reexport root and the modules that span several objects stay outside the
buckets, and none duplicates its targets' declarations. Each module with three
or more export groups lists them in a directory on its page. Field modules
without authored groups retain Haddock's default Documentation section. An
ambiguous native source identifier retains its defining file without an
invented line. Additional module and declaration forms need native fixtures and
qualification before the adapter accepts them.

Haskell's reader guides use the routes in
[`port-documentation.ts`](../site/src/lib/port-documentation.ts). Its section
profile currently offers Guides; navigation and landing pages use that same
profile. After regenerating the API model, refresh the committed guide cache:

```console
$ node scripts/stage-port-docs.mjs \
    --port haskell \
    --from-source \
    --refresh-cache
```

The command reads committed guide bytes at the API model's revision. Public
module links reach the shared reference. An inline link labelled with a unique
public declaration opens that declaration; a shared type/constructor name
opens the data head. Ambiguous record labels stay at the module. Source
fragments retain their pinned GitHub destinations. Add the pinned source
checkout to `test.yml` when a port
gains source-owned guides. Reading a guide checkout does not qualify native
export freshness; the port's publisher runs its selected native toolchain.

Haskell command usage is read from `src/` and `internal/` at the API model's
revision by the [source reader](../scripts/lib/tmux-usage-haskell.mjs).
The pinned WASM grammar is qualified against those inputs, not all GHC2024
syntax. The reader follows demanded same-file actions, lexical helpers and
literal argument builders. Unused lazy actions are not sends. Unsupported
command-bearing flows, including imported or higher-order helpers, CPP and
Template Haskell, fail generation; literate inputs are not qualified.
The initial argv profile accepts a separate command name and at most one
single-letter option. Combined flags and ambiguous option operands need
option-arity qualification. Custom `do` semantics, command-bearing pattern
bindings, tmux command separators and sends beyond the shared helper-depth
limit fail explicitly. Actual sends require a resolved scope and public
attribution; ambiguous or widely shared helpers need further qualification.

The queued native capture path uses a separate
[reviewed source profile](../scripts/tmux-usage/haskell-native.json).
Qualification checks the repository, the complete library and C-source
inventory, each file's digest, every public callable or field classification,
the full API model and native build metadata, and the
[reviewed claims](../scripts/tmux-usage/claims.json). Its parser indexes
declaration bounds for the shared evidence audit; it does not infer queued
execution from function names. A changed source, public export or claim fails
qualification until the profile is reviewed again.

The profile's `revision` is the commit it was reviewed at. Another commit
qualifies when its inventory and every file digest match, and its model equals
the reviewed model once the commit's own id, in the `revision` fields and the
`blob/<revision>/` source links, reads as the reviewed id. A merge commit or a
change outside `src/`, `internal/`, `cbits/`, `.tool-versions`,
`cabal.project` and the cabal file therefore needs no new review. A model that
also cites the reviewed id or a third id fails. The reviewed claims carry no
`revision` pin, so they hold at the model's revision.

A new GHC changes the pin, the cabal file's `tested-with` and the versions in
links to bundled packages, but no library code. The cabal digest leaves out
`tested-with` and the packaging file lists. Each entry in the profile's
`rebuilds` records one such reviewed commit with the digests of its
`.tool-versions` and its model. The pin selects the entry. All other files, the
classifications and the claims keep the profile's own digests, so a library or
dependency change still needs a new review. A new review starts with no
rebuilds.

Set `LIBTMUX_DOCS_PORT=haskell` and bind `LIBTMUX_DOCS_SOURCE_SHA` and
`LIBTMUX_DOCS_SOURCE_REF` to the selected commit when regenerating this model.
Qualify native command usage against that generated model. An unselected
authoring build can cite the public default branch and produce a different
full-model digest. The digest also reads key order, so write `haskell.json`
with `gen-api-model.mjs` from the exporter's artifact; a hand-patched copy
with the same data digests differently.

Capture selects `ReadSnapshot`, whose queue sends `display-message` and
`if-shell`; `list-clients` runs when sessions exist. Graph enumeration uses
tmux format loops. Server adoption probes the version with a hook-free
`run-shell -C` read. Session creation sends
`new-session`; renames and pane titles use `rename-session`, `rename-window`
and `select-pane`. Recovery inspects or retires existing owners without
redispatch. `withRuntime` and `tryTmux` run caller-supplied `IO`; pure snapshot
navigation sends no command. The older private scalar and graph readers are not
public capture paths. The scalar-only API retains the ordinary reader and has
no command entries.

### Lean compiler artifact

The [Lean setup](../.github/CONTRIBUTING.md#rebuild-the-lean-reference-and-the-lake-example)
pins two clean Git checkouts. A compiler query in the exporter reads
the selected library's public imports. The reader installs just the library.
The [build instructions](../scripts/README.md#lean-library-builds) cover
regeneration, declaration links, command evidence and the local preview.

### Erlang compiler artifact

The Erlang exporter builds a clean source checkout with its selected Rebar3
in a temporary build directory, then reads EEP-48 Markdown and abstract code.
Use the source project's OTP 29 and Rebar3 toolchain on `PATH`. With the
Erlang source checkout beside this docs worktree, export its core API:

```console
$ escript packages/api-model/scripts/export-erlang.escript \
    ../libtmux-erlang \
    libtmux_erlang \
    ../libtmux-erlang/_build/docs/api.json
```

The version-3 artifact records the source commit, tracked input hashes, OTP
version and exporter source digest.
It retains native module, function, type and callback documentation, typespecs,
nominal types, supporting non-exported types and exported native records.
Source locations follow included headers. Opaque declarations expose their
name and parameters. Hidden modules and members stay out. Dirty sources,
missing compiler chunks and ambiguous source paths fail the export.

The exporter parses formatted declarations to identify type and native-record
references, including their arities and UTF-16 ranges. It checks that formatting
preserves the syntax tree. OTP destinations require a compiler-known builtin or
an entry in that module's documentation; unknown types remain unresolved.
The exporter observes compiler file calls inside the temporary Rebar VM and
uses an identity parse transform to capture the actual compiler options before
OTP's deterministic build removes preprocessing context. OTP's preprocessor recovers
full paths in that same VM, preserving its library paths, environment and
working directory. The resulting forms must match the compiled
forms. This rejects external public headers even when their basenames and
declarations match tracked headers. Private OTP headers may supply implementation
records, but every documented declaration must resolve to a regular tracked
source file. Tracked source symlinks are rejected; temporary Rebar build links
back to those regular files are permitted.
An unreproducible preprocessing context fails the export. Explicit `-file`
source remapping is unsupported. Temporary compiler
context and build output are removed on completion or an export error.

`extractErlang` maps the artifact to the shared API model. The compiler supplies
callable parameters, return types, overload clauses and quoted atom spellings.
The model retains native arities, supporting types and distinct type/callback
identities. Native `m:`, `t:` and `c:` references resolve within their module.
API signatures and their Markdown copies retain Erlang syntax and use the
compiler's reference ranges for links. The site checks the 60-column display
limit after native formatting.
Erlang has no shared site routes or package destinations until the port's
delivery checks are complete. The compiler fixture runs in the outer test loop; it
requires OTP 29 and Rebar3 on CI and skips locally when that toolchain is absent.

The tmux-usage reader also requires OTP 29. It uses `erl_scan` for literal
decoding and canonical atom names, then attributes written calls by module
and arity, including static imports. Deferred fun bodies do not establish
that their enclosing function sends a command. Macro-generated declaration
heads fail rather than disappear from the scan. Variable-carried commands,
custom sigils and macro-expanded calls need reviewed usage claims. Native
scanner checks belong to the outer loop.

### Wrapper libraries

Kotlin and Scala share Java's repository and release version. F# shares
.NET's. Their `parentLibrary` entries in `ports.ts` keep source and publishing
ownership together while giving each package its own routes, artwork,
installation commands, and navigation position. They have no companion
MCP server or workspace CLI.

Each library has its own extracted API model. Kotlin includes public KDoc
declarations and generated coroutine extensions. Scala includes Scaladoc,
opaque types, companions and generated extensions. F# reads the public `.fsi`
files listed in its project through the pinned SDK's FSharp.Compiler.Service.
Private declarations stay out of the reference; malformed public syntax fails
extraction. Generated source files travel with the API model so their source
links resolve at the documented version.

Refresh the API model with its native tools available. Kotlin and Scala need
the source project's JDK and Gradle; F# needs its .NET SDK:

```console
$ node scripts/gen-api-model.mjs --port kotlin
```

`stage-port-docs.mjs` stages authored guides from `port-documentation.ts` and
records their source revision. Ordinary shell builds use committed caches;
source-bound builds extract both the API and guides from the selected checkout.
Refresh the guide cache after verifying its documentation and examples:

```console
$ node scripts/stage-port-docs.mjs --port kotlin --refresh-cache
```

Use `LIBTMUX_DOCS_CHECKOUT_KOTLIN` to select a checkout other than the configured
worktree. Scala and F# have corresponding checkout overrides. Keep the source
examples and the guide cache on the same reviewed revision.

Parent callers opt into `include-wrappers: true` in `port-docs.yml`. Use
`matrix.port` in the publish job's port, path prefix, artifact name and
concurrency group. A dispatch can select a wrapper directly to rebuild only that language. The
workflow checks that the calling repository owns the selected library.
Its publisher role must grant that family's prefixes.

### Record when a name was added

A port has one tree, so its reference says which release first had each public
name. A name says so in its own doc comment. Some languages have a tag for it:

| Port | Tag |
| ---- | --- |
| Java, Kotlin, OCaml, Scala, TypeScript | `@since 1.2.0` |
| Ruby | `@since 1.2.0` on a method |
| Elixir | `since` in the doc metadata |
| Erlang | `since` in the metadata of a function or a type |
| Clojure | `:added "1.2.0"` in the var metadata |
| Python | `.. versionadded:: 1.2.0` |

Everywhere else, end the comment with a paragraph of its own. This form works
in every port, and a sentence can follow the version:

```text
versionadded: 1.2.0
versionchanged: 1.3.0 Waits for the pane to exit.
```

A PowerShell command takes it in `DESCRIPTION`, and a C# record parameter in its
`<param>`. A struct field in Elixir, a record in Erlang and a record component
in Java have no comment of their own. Name a new one in a change note that
starts with "Adds", on the type or module that holds it:
``versionchanged: 1.3.0 Adds `timeout`.`` When the version is newer than the
port's newest release, the page says "Not released yet".

The port's `docs/data/api-history.json` dates the names that had no note when
the site stopped keeping a tree per release. It lists what each release added,
read from that release's tag. A package with tags of its own is dated by those.
A first version of `null` marks names that are older than the first tag and
stay undated. Names added since then need a note, not a new entry.

Python's workspace and MCP packages release from their own repositories. Their
releases follow libtmux's in the same file. A new name of theirs is not checked,
and its page says "Added in" only where a note does.

A pull request to the port fails when a public name is in neither place, and a
new type needs one note for itself and its members. Any other build only warns.
The port's `docs.yml` has to run for every source file, or the next pull
request it does run for fails on someone else's name.

A port that has released nothing has no history file, and nothing is checked.
After its first release, check out that tag, generate the port's model from it
in this repository and record its names in the port:

```bash
$ jq -c '[["0.1.0", ([.symbols[] | .publicId // .id] | unique)]]' \
    site/src/data/api/<port>.json > ../libtmux-<port>/docs/data/api-history.json
```

## 4. Publish the first tree

A port has one tree and no list of versions. Until its caller has published
once, the shared pages build without the port's data, and
`scripts/fetch-published.mjs` reports it as absent. After that,
`build-provenance.json` in the tree says what it was built from.

Publish the shared pages before the port. Every page's port picker loads its
icons from the shared `/brand/` folder, and a page stays hidden while one of
its images is missing. Wait for `deploy-shell` to finish on the commit that
adds the port, start the port's first publish, and then open one of its pages
in a browser: a check that reads only the HTML does not see a hidden page.

## 5. Add the CI caller

The publish workflow lives in the **port's own repository**
(`.github/workflows/docs.yml` there), calling a reusable workflow published
by this repo. That repository is public — an agent working from this repo
never pushes to it directly. Land the caller workflow as a commit on that
port's `docs-site` worktree branch and hand it to the maintainer as a PR
against the port repo; do not push it yourself, and never push anything to a
port repo's remote from an agent session. See `AGENTS.md`'s push policy.

The caller passes `path-prefix: ${{ matrix.tree }}`, which `port-docs.yml` sets
to `<slug>` for the port's tree or `pr-<slug>-<n>` for a preview. The called
workflow runs `aws s3 sync --delete` scoped to exactly that prefix and refuses
any other.

Native HTML and CSS use the shell assets under `/_shell/`. Both
`build-site.sh` and the reusable publish workflow normalize older
`/_shell/` URLs before publication. Callers pin the reusable workflow to a
commit; publishing this repository alone does not update those callers.
The maintainer must update the workflow pin to a revision containing this
normalization before republishing native documentation. Keep any docs
checkout pin at the same revision as the reusable workflow.

Every build must also pass the selected port, source ref, full source SHA and
checkout override to `build-site.sh`. The script verifies that the ref, checkout
HEAD, exported model, source guides, examples, links, canonicals and robots all
name that same source. A build without this binding is rejected.

A pull request's build has no credentials and publishes nothing.

## Checklist summary

After assembling the complete site, record the new port's resolved API
cross-references. The publication audit requires an entry for every port:

```console
$ node scripts/check-xrefs.mjs _site --update
```

Review `scripts/xref-floor.json`: the new port needs a positive measured count,
and existing floors must remain intact. A selected-port build measures only
that port; use its count without replacing other ports' entries.

Record the unresolved type-name count as well, including an explicit zero:

```console
$ node scripts/check-type-links.mjs _site --update
```

Review `scripts/type-links-ceiling.json` and retain every other port's entry.
If the new count is positive, inspect it with `--list` before recording it;
`--force` permits a deliberate nonzero initial ceiling.

- [ ] `ports.ts`: new `Port` entry, renderer and product availability decided
- [ ] `port-inventory.ts`: entries from the manifests, verified, with evidence committed
- [ ] Worktree added on branch `docs-site`, `checkout`/`worktree` paths match
- [ ] Native exporter and API-model adapter cover the public surface
- [ ] Source-owned prose/examples stage from the selected revision
- [ ] Registry, tag grammar, installs, prompts, and product routes agree
- [ ] Source-bound trunk and pull request builds are checked
- [ ] Measured cross-reference floor added without lowering existing floors
- [ ] Measured type-link ceiling added without changing other ports' ceilings
- [ ] CI caller is committed on `docs-site`
- [ ] Port and reusable-workflow pins use the same public full site SHA
- [ ] Maintainer opens the port PR and coordinates publication and shell search
