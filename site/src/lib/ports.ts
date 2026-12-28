/** Port identities, source locations, renderers, and documentation URLs. */

// build-site.sh imports this module with bare Node; local imports need `.ts`.
import { REGISTERED } from './registered-ports.ts'
import { withRoot } from './site-root.ts'
import { parseTag, type TagGrammar } from './versions.ts'

/**
 * Which renderer draws a port's reference on libtmux.org: the Astro model
 * renderer, a Sphinx build, or DocC inside the site's shell. Every port has
 * one; an ecosystem host (docs.rs, pkg.go.dev, javadoc.io, HexDocs, Dokka,
 * Scaladoc) is an alternative beside it, named by `ecosystemHost`.
 */
export type Renderer = 'sphinx' | 'astro' | 'native-skinned'

/** Documentation products layered on each language library. */
export const DOC_PRODUCTS = {
  workspace: { label: 'Workspace Manager', tabLabel: 'Workspace', description: 'Define and build tmux sessions from workspace configuration.' },
  mcp: { label: 'MCP', tabLabel: 'MCP', description: 'Connect an MCP client to tmux tools and inspect the server API.' },
} as const

export type DocProduct = keyof typeof DOC_PRODUCTS

/** The badge identifies the concept. Its notice explains what that means. */
export const CONCEPT_DESCRIPTIONS: Readonly<Record<DocProduct, string>> = {
  mcp: 'It can change without notice.',
  workspace: 'It can change without notice.',
}

/**
 * Where a port's package is published, for the links row on its pages.
 *
 * One entry per port, not a list: a reader looking for "where do I get this"
 * wants the registry their toolchain resolves from, and every port has exactly
 * one of those. C++ has none to link: it is served from this project's own
 * vcpkg git registry rather than the curated one, so the repository link
 * already is the registry URL — the install picker's vcpkg panel is where
 * that gets explained, because it takes a `vcpkg-configuration.json` to say.
 */
export interface PackageRegistry {
  /** Display name, e.g. "PyPI". */
  name: string
  /** This package's page on that registry. */
  url: string
  /** Which mark `components/icons/RegistryIcon.astro` draws. */
  icon: 'pypi' | 'npm' | 'crates' | 'go' | 'maven' | 'nuget' | 'swift' | 'rubygems' | 'luarocks' | 'powershell' | 'hex'
    | 'cpan'
    | 'raku-land'
    | 'packagist'
}

export type PortPackageId = 'core' | 'async' | DocProduct

/** A companion package or application documented inside one language port. */
export interface PortPackage {
  id: PortPackageId
  name: string
  /** What the registry or build tool resolves, when `name` is only the artifact. */
  coordinate?: string
  registry?: string
  /** The package's API reference on an off-site host. */
  reference?: string
  /** Package or CLI directory, with its default branch for latest pages. */
  source?: { path: string; ref: string; repo?: string }
  /** What a program imports; absent for a package that only ships a command. */
  require?: string
  executable?: string
  installs?: readonly InstallCommand[]
}

/**
 * `excluded` marks a product the port has not published: the site builds no
 * page for it, lists it nowhere and links to none. A product is available or
 * it is excluded; there is no placeholder in between.
 */
export type ProductAvailability = 'available' | 'excluded'

/**
 * One way to add a port's package to a project.
 *
 * Every port has more than one — a Python reader is on pip or uv, a
 * TypeScript reader on one of four, and Java, C++ and Swift cannot be
 * installed from a command line at all — and a single `install` string chose
 * for all of them. Worse, two of those strings had stopped resolving: npm has
 * `libtmux`, not `@libtmux/libtmux`, and C++ is served from this project's own
 * vcpkg git registry rather than the curated one, so `vcpkg install
 * libtmux-cxx` matched nothing.
 *
 * Versions appear only where the tool cannot find a prerelease without one.
 * `pip install libtmux`, `cargo add libtmux`, `go get …@latest` and
 * `npm install libtmux` all resolve the current release on their own, so
 * pinning them here would be a number to keep in step for no gain. Gradle,
 * Maven, SwiftPM and CMake each need the release named, so those snippets
 * carry one, and say where it came from.
 */
export interface InstallBlock {
  /** Language for highlighting. `console` commands are shown with a `$`. */
  lang: string
  /** The command or file fragment, without a shell prompt. */
  code: string
  /** Destination displayed above a separately copied file fragment. */
  filename?: string
}

export interface InstallCommand extends InstallBlock {
  /** Tab label — the tool, not the language. */
  label: string
  /**
   * Where the code goes, which the installer names above it: `Terminal`, a
   * file such as `pom.xml` or `Directory.Packages.props`, or a console such as
   * `Package Manager Console`. A `filename` is the same fact for one snippet.
   */
  target: string
  /** Extra fragments required by the same installation method. */
  additionalBlocks?: readonly InstallBlock[]
  /** A caveat shown under the block. */
  note?: string
  /** How this command changes when the reader turns on a dependency cooldown. */
  cooldown?: InstallCooldown
}

/**
 * One command's dependency-cooldown forms.
 *
 * A cooldown applies to what the command pulls in, not to the package the
 * reader asked for: `code` exempts that package, and the `libtmux` it pins, so
 * a release published this morning still installs while its dependencies wait
 * out the window. A tool that cannot exempt one package from its own cutoff —
 * pip, Bun, and npx, which ignores `--min-release-age-exclude` — has no
 * `code`; the widget keeps the plain command and shows `note` instead. Each
 * form was run against the live registries before it was written here.
 */
export interface InstallCooldown {
  /** The command with a cooldown; placeholders from `COOLDOWN_SLOTS` carry the day count. */
  code?: string
  /** The command ignoring a cooldown the reader's own configuration sets. */
  bypass?: string
  /** Why a mode this command cannot express runs without one. */
  note?: string
}

export interface EcosystemHost {
  /** Display name, e.g. "docs.rs". */
  name: string
  /** Landing URL for the port's docs on that host. */
  url: string
  /** Description shown beside the ecosystem reference link. */
  rationale: string
}

/**
 * One way to depend on a port, and what language it is written in.
 *
 * The language is not decoration. Half these forms are not shell commands at
 * all: Gradle and SwiftPM take a manifest line, and the C++ git form is a
 * CMake block. They were previously rendered with a `$ ` prompt in front of
 * them, which tells a reader to paste `implementation("...")` into a shell.
 * Carrying the language means the widget, the prompt and the highlighter all
 * make the same distinction instead of each guessing.
 */
export interface InstallForm {
  code: string
  /** Shiki language id. `console` means a shell command and takes the `$`. */
  lang: string
}

/** Where an install form's code goes, by its language; a shell command goes to the terminal. */
const FORM_TARGETS: Readonly<Record<string, string>> = {
  console: 'Terminal',
  powershell: 'PowerShell',
  julia: 'Julia REPL',
  erlang: 'rebar.config',
  elixir: 'mix.exs',
  cabal: 'cabal.project',
  toml: 'lakefile.toml',
  kotlin: 'build.gradle.kts',
  clojure: 'deps.edn',
  scala: 'build.sbt',
  cmake: 'CMakeLists.txt',
  swift: 'Package.swift',
}

/** What the installer names above a form's code: the terminal, or the file it goes in. */
export function formTarget(form: InstallForm): string {
  return FORM_TARGETS[form.lang] ?? form.lang
}

/** Returned dependency objects that belong in a port's reference navigation. */
export interface ApiDependencyNavigation {
  port: string
  label: string
  package: string
  version: string
  revision: string
  /** The consumer's extracted dependency declaration, reviewed with these pins. */
  declaration: { path: string; sha256: string }
  sections: Readonly<Record<string, readonly string[]>>
}

/** One client of a library that offers the same objects as several; see `Port.clientModes`. */
export interface ClientMode {
  /** The path segment after the crate: `tokio` in `libtmux::tokio::Server`. */
  id: string
  label: string
  /** The Cargo feature that turns the client on. */
  feature: string
}

export interface ClientModes {
  /** The crate whose public paths carry the client segment. */
  crate: string
  clients: ClientMode[]
  /** Features a plain dependency turns on. */
  defaultFeatures: string[]
  /** What each feature enables in the crate. */
  featureDescriptions: Record<string, string>
  /** A module that exists only behind a feature: `control` needs `control-mode`. */
  moduleFeatures: Record<string, string>
  /** Presets and internal features left out of the build menu. */
  hiddenFeatures: string[]
  /** Features a feature turns on with it, from the manifest's `[features]` table. */
  featureImplies: Record<string, string[]>
}

export interface Port {
  /** URL segment under the site root, e.g. `py` in /py/. */
  slug: string
  /** Artwork palette and compact navigation label. */
  logoLanguage: string
  shortName: string
  /** Wrapper language sharing its parent's source, release and publisher. */
  parentLibrary?: { slug: string; runtime: string }
  /** References returned by an independently released wrapper package. */
  apiDependencies?: readonly string[]
  /** Selected dependency types; their pages remain in the declaring port. */
  apiDependencyNavigation?: readonly ApiDependencyNavigation[]
  /** Human name for nav and headings. */
  name: string
  /** Language shown in the port switcher. */
  language: string
  /** Project title used in browser tabs and search/social metadata. */
  projectName: string
  /** Package name users install. */
  packageName: string
  /** Source repository, `owner/name`. */
  repo: string
  /** Reviewed caller for the central documentation dispatcher. */
  docsDispatch?: {
    workflow: string
    /** Fixed caller branch; absent selects the repository's default branch. */
    ref?: string
    /** Language selector accepted by a library family's caller. */
    language?: string
  }
  /** Library directory and default branch for browser links within a repository. */
  source?: PortPackage['source']
  /** Immutable Git dependency for a source-only project with a tested reference. */
  installRevision?: string
  /** Working checkout, for the build script. Tilde-relative. */
  checkout: string
  /** Where the docs-branch worktree lives. Tilde-relative. */
  worktree: string
  /** Command that loads a workspace file. */
  workspaceCli?: string
  /** The command a source checkout runs when `workspaceCli` starts a launcher such as `mise`, which is not the program. */
  workspaceCliRun?: string
  /** False for a port whose capabilities.json names things its API reference does not list, so no page can be made of it. */
  capabilityPage?: false
  /** The branch a reader edits the port's pages on, when it is not `master`. */
  defaultBranch?: string
  /** Whether companion products exist for this language port. */
  productAvailability?: Partial<Record<DocProduct, ProductAvailability>>
  /** Native product descriptions where the generic CLI wording does not apply. */
  productDescriptions?: Partial<Record<DocProduct, string>>
  /** Separately published packages whose APIs belong in this port's docs. */
  packages?: readonly PortPackage[]
  /**
   * `local` builds from a source checkout; `published` installs from the
   * registry but is still in development on the shared native
   * pages; `released` is a finished loader with its own authored pages.
   */
  workspaceCliAvailability?: 'local' | 'published' | 'released'
  /**
   * The ecosystem's source-tag grammar, including Cabal's numeric components.
   */
  tagGrammar: TagGrammar
  /**
   * What a release tag for *this library* is prefixed with, when the
   * repository tags more than one thing.
   *
   * Rust is a Cargo workspace and tags every crate separately, so its release
   * reads `libtmux@v0.1.0-alpha.10` and the grammar above rejects it outright.
   * Go is the mirror-image hazard: it is a multi-module repository whose
   * submodules tag as `mcp/v0.0.1-alpha.9` while the library itself tags bare,
   * so stripping an undeclared prefix would happily select the MCP server's
   * version as the library's.
   *
   * Absent means the library tags bare, and a tag carrying `/` or `@` is
   * something else in the same repository and is not a candidate.
   */
  tagPrefix?: string
  /** A native guide may link to a package-hosted reference without an API model. */
  referenceKind?: 'model' | 'guide'
  /** Generated Markdown reference with type pages and named member anchors. */
  sourceReferenceDirectory?: string
  /** Native single-file references, grouped by their owning package. */
  sourceReferenceFiles?: readonly { file: string; package: string }[]
  renderer: Renderer
  /**
   * Whether this port's own documentation pipeline publishes
   * `<slug>/api/`. This repository assembles that tree to measure
   * style parity against and must never publish it or anything over it. Every
   * other port answers that path with a redirect to the reference this site
   * renders, which it does publish.
   */
  publishesOwnApi?: boolean
  /** An ecosystem-hosted reference offered alongside the reference on this site. */
  ecosystemHost?: EcosystemHost
  /**
   * One library offered as several clients over the same objects, such as
   * Rust's blocking and Tokio clients. Declared, never inferred from names:
   * a port without it shows no client switch, comparison or build menu.
   */
  clientModes?: ClientModes
  /**
   * Where a self-hosted reference is generated from, as a short label for
   * the build script and the docs. Empty for ecosystem ports.
   */
  generator: string
  /** How to add this package to a project, in the tools its readers use. */
  installs: readonly InstallCommand[]
  /** Where this port's package is published. */
  registry?: PackageRegistry
  /**
   * What turns an empty directory into a project this port can be added to.
   *
   * The agent prompts need it because "add libtmux to this repository" has two
   * cases, and only one of them is an install command. A reader running the
   * prompt in an empty directory gets a manifest first; one running it in an
   * existing project skips this.
   *
   * An `InstallForm` rather than a string because C++ has no init command to
   * name. Its entry is an instruction, and `lang: 'text'` is what stops it
   * being indented into a code block that a reader would try to paste.
   */
  initProject: InstallForm
  /**
   * The three ways to depend on this port, so a prompt can name the one that
   * matches the registry rather than the one we wish were true.
   *
   * Which form applies is not a property of the port, it is the current state
   * of its registry, which `site/src/data/registry.json` records and
   * `scripts/gen-registry.mjs` refreshes. A port moves from `prerelease` to
   * `release` when its first final release reaches the registry.
   *
   * The prerelease forms pin explicitly. Not because the bare command fails:
   * measured against the live registries, `cargo add libtmux` resolves
   * 0.1.0-alpha.10 and `go get github.com/libtmux/libtmux-go` resolves
   * v0.0.1-alpha.6, because both resolvers fall back to a prerelease when a
   * package has no release at all. The pin is here because a prompt states the
   * version in prose a line above the command, so the two have to agree, and
   * because an eval that records what it installed needs the command to say
   * it. A bare command also changes what it installs the day a release lands,
   * silently; the generated pin changes visibly.
   *
   * Swift's prerelease form pins `exact:` because its alpha tags sort below
   * `0.1.0`, so a `from:` range had nothing in it; the release form uses
   * `from:`, as the package README does.
   *
   * `{version}` is the registry's newest matching release and `{tag}` the
   * git tag. `composePrompt` substitutes both; `prompts.test.ts` fails on any
   * that survive, which is what keeps a placeholder out of a copied prompt.
   */
  installForms: {
    /** A final release: unpinned, or pinned to `{version}` where the page names the release it installs. */
    release: InstallForm
    /** Names the prerelease explicitly, because these resolvers skip it otherwise. */
    prerelease: InstallForm
    /** Straight from the repository, for a port the registry does not carry. */
    git: InstallForm
  }
  /**
   * One caveat a reader cannot infer from the install command alone.
   *
   * Swift is the case that earned it: a target has to name the product
   * `LibTmux` and the package `libtmux-swift`, and neither is the `name:` its
   * package manifest declares. Getting it wrong fails at build time with
   * "unknown package", which is the error that corrected this line.
   */
  installNote?: string

  /** What the library asks of tmux beyond its oldest release, on its tmux capabilities page. */
  tmuxNote?: string
}

/** Each port's settings, from its repository's docs/libtmux-docs.toml. scripts/port-docs.mjs writes the module. */
export const PORTS = REGISTERED as readonly Port[]

export const API_MODEL_PORTS = PORTS.filter((port) => port.referenceKind !== 'guide')

export const PORT_BY_SLUG: Readonly<Record<string, Port>> = Object.fromEntries(
  PORTS.map((p) => [p.slug, p]),
)

/** What a port is, in one phrase: "Rust-based tmux client". */
export function portTagline(port: Port): string {
  return `${port.language}-based tmux client`
}

/**
 * The port home page's document title, "libtmux-rs: Rust-based tmux client".
 *
 * A core port is named by its repository. A facade shares its parent's
 * repository, so it keeps its own project name (`libtmux-kotlin`).
 */
export function portHomeTitle(port: Port): string {
  return `${portRepositoryName(port)}: ${portTagline(port)}`
}

/** A core port is named by its repository; a facade keeps its own project name. */
function portRepositoryName(port: Port): string {
  return port.parentLibrary ? port.projectName : port.repo.split('/')[1]
}

/**
 * What a port's home page says in a search result: the task, the language, and
 * the sections a reader finds there. Stable across versions, so a release does
 * not rewrite it.
 */
export function portHomeDescription(port: Port): string {
  return `Control tmux servers, sessions, windows and panes from ${port.language} with ${portRepositoryName(port)}: install, guides, examples and API reference.`
}

/** The tag a numeric docs version names, with the library's tag prefix. */
function releaseTag(port: Port, version: string): string | undefined {
  return /^v?\d/.test(version) ? `${port.tagPrefix ?? ''}${version}` : undefined
}

/** Where a library's directory is read: a revision, else its release tag, else its default branch. */
function portSourceRef(port: Port, version: string, revision?: string): string | undefined {
  return port.source && (revision ?? releaseTag(port, version) ?? port.installRevision ?? port.source.ref)
}

/** Open a library's directory at its documented revision, tag, or default branch. */
export function portSourceUrl(port: Port, version = 'latest', revision?: string): string {
  const root = `https://github.com/${port.repo}`
  const ref = portSourceRef(port, version, revision)
  return port.source && ref ? `${root}/tree/${encodeURIComponent(ref)}/${port.source.path}` : root
}

/** A project outside the port catalog, such as tmux, that a links row can name. */
export interface ProjectLinks {
  name: string
  /** Source repository, `owner/name`. */
  repo: string
  /** A website of its own, when it has one beside its repository and its pages here. */
  homepage?: string
}

export interface DestinationRequest {
  port?: Port
  /** Names the project's repository instead of a port's. */
  project?: ProjectLinks
  /** A companion product, whose own directory and package replace the library's. */
  product?: DocProduct
  version?: string
  /** Commit that the page's source citations are bound to. */
  revision?: string
}

export interface SourceDestination {
  url: string
  /** Repository the link opens, `owner/name`. */
  repo: string
  /** Directory within that repository, when the link opens one. */
  path?: string
  /** Branch, tag or commit of `path`. */
  ref?: string
}

/** Where a page's reader goes to read the source, install the package, or browse its API. */
export interface PortDestinations {
  source: SourceDestination
  /** The package's page on its registry, never a versioned release. */
  registry?: PackageRegistry
  /** An API host that is not the registry itself. */
  ecosystem?: EcosystemHost
}

/** A product's directory, or its repository when it has none of its own. */
function productSource(port: Port, source: PortPackage['source'], version: string, revision?: string): SourceDestination {
  const repo = source?.repo ?? port.repo
  if (!source) return { url: `https://github.com/${repo}`, repo }
  // An app in a separate repository has its own release history.
  const tag = repo === port.repo ? releaseTag(port, version) : undefined
  const ref = version === 'latest' ? source.ref : tag ?? revision ?? source.ref
  return { url: `https://github.com/${repo}/tree/${ref}/${source.path}`, repo, path: source.path, ref }
}

/**
 * The source, package and API destinations for a port, product or project.
 *
 * Every URL is external and carries no preview prefix, so it is the
 * same from `/` and `/pr-42/`. Registry and API URLs name the
 * package's page, not a release: the version this site documents is not
 * evidence that a package of that version exists.
 */
export function portDestinations({ port, project, product, version = 'latest', revision }: DestinationRequest): PortDestinations {
  if (!port && !project) throw new Error('portDestinations: a port or project is required')
  const pkg = product ? port?.packages?.find((entry) => entry.id === product) : undefined
  const source: SourceDestination = project ? { url: `https://github.com/${project.repo}`, repo: project.repo }
    : product ? productSource(port!, pkg?.source, version, revision)
      : { url: portSourceUrl(port!, version, revision), repo: port!.repo,
          ...(port!.source && { path: port!.source.path, ref: portSourceRef(port!, version, revision) }) }
  const registry = product
    ? pkg?.registry && port?.registry ? { ...port.registry, url: pkg.registry } : undefined
    : port?.registry

  return {
    source,
    registry,
    // Go's registry and reference host are the same destination.
    ecosystem: !product && port?.ecosystemHost && port.ecosystemHost.url !== registry?.url ? port.ecosystemHost : undefined,
  }
}

/** The companion product a page path belongs to: `mcp/guides/clients` is MCP, `reference/server` and `core` are the core library. */
export function pageProduct(pagePath: string): DocProduct | undefined {
  const first = pagePath.split('/').find(Boolean)
  return first === 'mcp' || first === 'workspace' ? first : undefined
}

/** What the header's repository and registry chips open on a product's page. */
export interface ProductChips {
  product: DocProduct
  source: SourceDestination
  /** The product's package, when it is on a registry. */
  package?: { registry: PackageRegistry; name: string }
}

/**
 * Where the header's repository and registry chips go on a page of a companion
 * product: the product's directory and package, not the core library's. A page
 * of the core library, and a port with no package of its own for the product,
 * return nothing and keep the core chips.
 */
export function productChips(port: Port, pagePath: string): ProductChips | undefined {
  const product = pageProduct(pagePath)
  const pkg = product && productAvailable(port, product) ? port.packages?.find((entry) => entry.id === product) : undefined
  if (!product || !pkg) return undefined
  const { source, registry } = portDestinations({ port, product })
  return { product, source, ...(registry && { package: { registry, name: pkg.name } }) }
}

export type PickerGroup = 'core' | DocProduct

export const PICKER_GROUP_LABEL: Readonly<Record<PickerGroup, string>> = {
  core: 'Core Library', mcp: DOC_PRODUCTS.mcp.label, workspace: DOC_PRODUCTS.workspace.label,
}
/** The line under a group's name in every picker, so a product reads the same in each. */
export const PICKER_GROUP_SUMMARY: Readonly<Record<PickerGroup, string>> = {
  core: 'API reference and guides', mcp: 'Tools for connected assistants', workspace: 'Repeatable development environments',
}

/** Whether a companion product is published for a port, so the site has pages for it. */
export function productAvailable(port: Port, product: DocProduct): boolean {
  return !port.parentLibrary && !productExcluded(port, product)
}

/** Whether a port declares it has not published a companion product, as opposed to a wrapper library that has none. */
export function productExcluded(port: Port, product: DocProduct): boolean {
  return port.productAvailability?.[product] === 'excluded'
}

/** Non-Python companions dogfood their core library as concept examples. */
export function productIsConcept(port: Port, product: DocProduct): boolean {
  return port.slug !== 'py' && productAvailable(port, product)
}

export function productConceptNotice(port: Port, product: DocProduct): { title: string; body: string } | undefined {
  return productIsConcept(port, product)
    ? { title: `${DOC_PRODUCTS[product].label} concept example`, body: CONCEPT_DESCRIPTIONS[product] }
    : undefined
}

/** Whether the package picker has a concrete install form for this package. */
export function hasPackageInstalls(port: Port, packageId: PortPackageId): boolean {
  if (packageId === 'core') return port.installs.length > 0
  return Boolean(port.packages?.find((entry) => entry.id === packageId)?.installs?.length)
}

/**
 * User-facing workspace loaders are distinct from unfinished builder
 * libraries, and local loader availability does not establish release
 * readiness.
 */
export function productInDevelopment(port: Port, product: DocProduct): boolean {
  if (!productAvailable(port, product)) return false
  return product === 'mcp' || port.workspaceCliAvailability !== 'released'
}

/**
 * How a port's workspace command is obtained, for the overview's install
 * section. Undefined when the port has no workspace CLI to build or pin.
 */
export function workspaceInstallGuidance(port: Port): string | undefined {
  if (!productAvailable(port, 'workspace') || !port.workspaceCli) return undefined
  const command = port.workspaceCliRun ?? port.workspaceCli.split(/\s+/)[0]
  if (port.workspaceCliAvailability === 'published') {
    return `The \`${command}\` CLI is published to ${port.registry?.name ?? 'the package registry'}. `
      + 'Pin its version when automation depends on its output.'
  }
  if (port.workspaceCliAvailability !== 'local') return undefined
  const cliPackage = port.packages?.find((pkg) => pkg.executable === command || pkg.executable === port.workspaceCli)
  return (port.workspaceCliRun
    ? `Run \`${command}\` from a source checkout; the installation guide lists the setup. `
    : `Build \`${command}\` from the source revision in the installation guide. `)
    + (cliPackage ? `The \`${cliPackage.name}\` package supplies this command. ` : '')
    + 'Follow the workspace guide for its configuration format.'
}

/** The overview's support scope with its install guidance, as one paragraph for the Markdown and LLM exports. */
export function workspaceOverviewNotice(port: Port): { title: string; body: string } | undefined {
  if (!productAvailable(port, 'workspace')) return undefined
  const concept = productConceptNotice(port, 'workspace')
  const guidance = workspaceInstallGuidance(port)
  if (!guidance) return concept
  return {
    title: concept?.title ?? `Workspace Manager for ${port.name} is in development.`,
    body: (concept ? `${concept.body} ` : '') + guidance,
  }
}

export function productDescription(port: Port, product: DocProduct): string {
  if (port.productAvailability?.[product] === 'excluded') return `${DOC_PRODUCTS[product].label} is excluded from this language port.`
  if (!productAvailable(port, product)) return 'Not available for this language port.'
  if (port.productDescriptions?.[product]) return port.productDescriptions[product]!
  if (product === 'workspace') {
    if (port.workspaceCliAvailability === 'local')
      return `Build the CLI from source and load workspace files with ${port.workspaceCli}.`
    if (port.workspaceCliAvailability === 'published')
      return `Load workspace files with the published ${port.workspaceCli} CLI.`
    return port.workspaceCli
      ? `Load workspace configuration files with ${port.workspaceCli}.`
      : 'In development. Workspace builder internals; no workspace loader CLI.'
  }
  return `In development. ${DOC_PRODUCTS.mcp.description}`
}

/**
 * Where a reference tree sits under a port and version.
 *
 * Three packages, three trees. The core library answers at `reference/`, and
 * the Workspace Manager and the MCP server — separately versioned packages
 * that happen to be documented beside it — answer under their own section.
 * One spelling for all three, because a reader who has found one should be
 * able to guess the others.
 */
export function referenceSegment(product: DocProduct | 'core'): string {
  return product === 'core' ? 'reference' : `${product}/reference`
}

/** Language APIs for workspace builders belong to implementation documentation. */
export function productApiPath(product: DocProduct): string {
  return referenceSegment(product)
}

/** Ports whose language has a canonical reference of its own, too. */
export const ECOSYSTEM_PORTS = PORTS.filter((p) => p.ecosystemHost)

/**
 * URL of the reference extracted and rendered by this site.
 *
 * Under the port like every other page of it: `/go/reference/` is the Go core library's
 * API, and its Workspace Manager and MCP server answer beside it rather than
 * inside it.
 */
export function referenceUrl(port: Port, version: string, product: DocProduct | 'core' = 'core'): string {
  return portPageUrl(port, version, referenceSegment(product))
}

/** A port's folder: `go/` in the published site, or `pr-go-12/` for a pull request's preview of it. */
export function portTree(slug: string, version: string): string {
  const preview = /^pr-(\d+)$/.exec(version)
  return preview ? `pr-${slug}-${preview[1]}/` : `${slug}/`
}

/** A page's path inside its port's folder, or undefined for a path outside it. */
export function pathInPort(slug: string, pathname: string): string | undefined {
  return new RegExp(`/(?:${slug}|pr-${slug}-\\d+)/(.*?)/?$`).exec(pathname)?.[1]
}

/** Matches a port's folder in an address, published (`go`) or previewed (`pr-go-12`). Its one group is the port. */
export const PORT_TREE = `(?:pr-)?(${PORTS.map((port) => port.slug).join('|')})(?:-\\d+)?`

/** URL of a prose page within a port and version; callers check availability. */
export function portPageUrl(port: Port, version: string, pagePath = ''): string {
  const rest = pagePath.replace(/^\/+|\/+$/g, '')

  // A port's own `api` page is the reference it now sits beside.
  if (rest === 'api' || rest.startsWith('api/')) return referenceUrl(port, version)

  const tail = rest ? `${rest}/` : ''
  return withRoot(`/${portTree(port.slug, version)}${tail}`)
}

/** Whether the port publishes a unified reference. */
export function hasReference(_port: Port): boolean {
  return true
}

/** The tags a port releases from, whose source is what each release contained. A port that has not tagged one has none. */
export function releaseTagsUrl(port: Port, entry: RegistryEntry): string | undefined {
  return entry.tag === null ? undefined : `https://github.com/${port.repo}/tags`
}

/** Landing page for a port and version. */
export function portHomeUrl(port: Port, version: string): string {
  return withRoot(`/${portTree(port.slug, version)}`)
}

/**
 * Where a port tree's sitemap index is served: beside the pages it lists, so
 * the publisher that owns the tree writes it (scripts/gen-port-sitemap.mjs).
 */
export function portSitemapUrl(port: Port, version: string): string {
  return `${portHomeUrl(port, version)}sitemap-index.xml`
}

/**
 * What a port's registry carries, as `scripts/gen-registry.mjs` recorded it.
 *
 * `site/src/data/registry.json` is the instance. The type lives here because
 * `installCommand` below is the only thing that reads it, and because this
 * module must stay importable by bare Node for `build-site.sh` — so it takes
 * the entry as an argument rather than importing the JSON itself.
 */
export type RegistryStatus = 'release' | 'prerelease' | 'unpublished'

/**
 * A final release's series: its major number and `.x`, such as `0.x`. Any
 * libtmux release may change the API, so a badge names the series a release
 * belongs to and promises nothing about it.
 */
export type ReleaseSeries = `${number}.x`

/** How far along a package's releases are, as its registry or its version names the stage. */
export type Maturity = 'pre-alpha' | 'alpha' | 'beta' | 'rc' | ReleaseSeries | 'unreleased'

export interface RegistryEntry {
  status: RegistryStatus
  /** Newest installable version, or null when the registry has no package. */
  version: string | null
  /** Newest final release, or null when there has never been one. */
  release: string | null
  /** Newest release tag in the repository, prefix included where one is used. */
  tag: string | null
  /** The stage the registry itself declares, such as PyPI's Development Status classifier. */
  maturity?: Maturity
  /** Independently published packages documented under this port. */
  packages?: Record<string, RegistryEntry>
}

export interface RegistryData {
  schema: 2
  ports: Record<string, RegistryEntry>
}

/**
 * A final release name: `MAJOR.MINOR.PATCH` without leading zeros, an optional
 * `v`, and an optional package label ending in `@` or `/`, as in
 * `libtmux@v0.1.0` or `workspace/v0.1.0`. Nothing may follow the patch number,
 * so a prerelease, dev, post or build marker never matches.
 */
const FINAL_RELEASE = /^(?:[A-Za-z][\w.-]*[@/])?v?(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*)){2}$/

/** A final release's major number, label and `v` allowed, as in `libtmux@v0.1.0` or `0.1.0-1`. */
const MAJOR = /^(?:[A-Za-z][\w.-]*[@/])?v?(\d+)(?:\.|$)/

/** The series a final release belongs to, `0.x` for `0.1.0`. */
const releaseSeries = (name: string | null): ReleaseSeries => `${Number(MAJOR.exec(name ?? '')?.[1] ?? 0)}.x`

/** Whether a maturity names a final release's series rather than a prerelease stage. */
export const isReleaseSeries = (maturity: Maturity): maturity is ReleaseSeries => /^\d+\.x$/.test(maturity)

/**
 * A package's release maturity: the stage its registry declares, else the one
 * its version or repository tag names. A final release reads as its series,
 * such as `0.x`, whether or not a registry carries it yet. A package with no
 * release and no tag is unreleased. Throws on a name whose marker is neither a
 * stage nor absent, so a new spelling fails a test rather than a reader's badge.
 */
export function releaseMaturity(entry: RegistryEntry, grammar?: TagGrammar): Maturity {
  if (grammar === 'cabal') {
    for (const name of [entry.version, entry.release, entry.tag]) {
      if (name === null) continue
      const version = name.replace(/^(?:[A-Za-z][\w.-]*[@/])?v?/, 'v')
      if (!parseTag(version, grammar)) throw new Error(`releaseMaturity: invalid Cabal version "${name}"`)
    }
  }
  if (entry.maturity) return entry.maturity
  if (entry.status === 'release') return releaseSeries(entry.release ?? entry.version ?? entry.tag)
  const name = entry.version ?? entry.tag
  if (!name) return 'unreleased'
  if (grammar === 'cabal') return releaseSeries(name)
  // Before the stage search, so a stage word in a package label is not the release's stage.
  if (FINAL_RELEASE.test(name)) return releaseSeries(name)
  const stage = /alpha|beta|rc(?=[\d.-]|$)|(?<=\d)[ab](?=\d)/i.exec(name)?.[0].toLowerCase()
  if (stage === 'alpha' || stage === 'a') return 'alpha'
  if (stage === 'beta' || stage === 'b') return 'beta'
  if (stage === 'rc') return 'rc'
  throw new Error(`releaseMaturity: no release stage in "${name}"`)
}

/** What a product's badge states: its release maturity, or `concept` for a working example. */
export type ProductStatus = 'concept' | Maturity

const STAGE_LINE: Readonly<Record<Exclude<ProductStatus, ReleaseSeries>, string>> = {
  concept: 'Working example; may change without notice.',
  'pre-alpha': 'Early development; expect breaking changes.',
  alpha: 'Alpha release; the API may change.',
  beta: 'Beta release; the API may still change.',
  rc: 'Release candidate; close to final.',
  unreleased: 'Not published yet; install from source.',
}

/**
 * The one short line under each badge's toggletip and in the picker's
 * description. The full explanation lives on the page that the toggletip links to.
 */
export function productStatusLine(status: ProductStatus): string {
  return status === 'concept' || !isReleaseSeries(status) ? STAGE_LINE[status as keyof typeof STAGE_LINE] : 'Released; the API may change.'
}

/** The link under every toggletip line. */
export const PRODUCT_STATUS_LINK = 'Read more'

/** The page that explains each badge, and the section that does. */
export const PRODUCT_STATUS_GUIDE = '/meta/support/#concept-and-alpha'

/**
 * The badge a product row carries, from the same data as its install command.
 *
 * A companion in a port other than Python is a concept example, so `concept`
 * leads its release stage. Python's own companions state the stage their PyPI
 * project declares. The core library states its registry stage.
 */
export function productStatus(port: Port, product: 'core' | DocProduct, registry: RegistryData): ProductStatus | undefined {
  if (product !== 'core' && productIsConcept(port, product)) return 'concept'
  const entry = registry.ports[port.slug]
  const found = product === 'core' ? entry : entry?.packages?.[port.packages?.find((item) => item.id === product)?.name ?? '']
  return found ? releaseMaturity(found, port.tagGrammar) : undefined
}

/**
 * The install command that actually resolves today.
 *
 * Derived rather than stored. The literal this replaces had gone wrong three
 * different ways at once: C++ advertised `vcpkg install libtmux-cxx` against a
 * vcpkg port that does not exist, Swift advertised `from: "0.1.0"` against a
 * version that was never tagged and a range that excludes prereleases anyway,
 * and Java shipped the word `VERSION` to readers as if it were a command.
 * Each was correct when typed and silently stopped being so; nothing in the
 * build could tell, because a string is always a valid string.
 *
 * Composing the spelling (`ports.ts`) with the state (`registry.json`) means
 * the only way to be wrong now is for the generated data to be stale, which
 * `gen-registry.mjs --check` reports.
 */
export function installCommand(port: Port, entry: RegistryEntry): InstallForm {
  const { installForms: forms } = port
  const fill = (form: InstallForm, token: string, value: string): InstallForm => ({
    code: form.code.replaceAll(token, value),
    lang: form.lang,
  })
  if (entry.status === 'release' && entry.release) return fill(forms.release, '{version}', entry.release)
  if (entry.status === 'prerelease' && entry.version) {
    return fill(forms.prerelease, '{version}', entry.version)
  }
  // Unpublished, or published with nothing resolvable. The repository is the
  // only place the code exists, so the tag is the version.
  if (!entry.tag) {
    // A repository with no release tag installs its default branch, and the
    // git form then names that branch instead of taking a `{tag}`.
    if (!forms.git.code.includes('{tag}')) return forms.git
    throw new Error(
      `installCommand: ${port.slug} has no registry version and no release tag; ` +
        'run node scripts/gen-registry.mjs',
    )
  }
  return fill(forms.git, '{tag}', entry.tag)
}

/** How to say what the reader is installing, for a prompt that must not overclaim. */
export function releaseWording(port: Port, entry: RegistryEntry): string {
  if (entry.status === 'release') {
    return `${port.packageName} ${entry.release} is the current release on ${port.registry?.name ?? 'its registry'}.`
  }
  if (entry.status === 'prerelease') {
    return `${port.packageName} has no final release. ${entry.version} is the newest prerelease on ${port.registry?.name ?? 'its registry'}, and the command below names it because the resolver skips prereleases otherwise.`
  }
  const registry = port.registry?.name ?? 'its registry'
  if (port.installRevision) return `${port.packageName} is available from Git. This installs the revision used for the reference.`
  if (!entry.tag) {
    return `${port.packageName} is not published to ${registry} yet and the repository has no release tag, so this installs from its default branch.`
  }
  // A git form with no `{tag}` installs a fixed ref, so the tag is not what runs.
  if (!port.installForms.git.code.includes('{tag}')) {
    return `${port.packageName} is not published to ${registry} yet, so this installs from the repository's default branch. The newest release tag is ${entry.tag}.`
  }
  return `${port.packageName} is not published to ${registry} yet, so this installs from the repository at tag ${entry.tag}.`
}

/** Artwork identity for a port page, reference, or shared product landing. */
export function pageBrand(portSlug?: string, pagePath = ''): { language: string; variant: 'library' | 'workspace' | 'mcp' } {
  const segments = pagePath.toLowerCase().split('/').filter(Boolean)
  const port = PORT_BY_SLUG[portSlug ?? ''] ?? PORT_BY_SLUG[segments[0] === 'reference' ? segments[1] ?? '' : '']
  let language = port?.logoLanguage ?? 'python'
  if (port?.slug === 'java') {
    if (segments.some((segment) => /(^|[-.])kotlin($|[-.])/.test(segment))) language = 'kotlin'
    else if (segments.some((segment) => /(^|[-.])scala($|[-.])/.test(segment))) language = 'scala'
  } else if (port?.slug === 'csharp' && segments.some((segment) => /(^|[-.])fsharp($|[-.])/.test(segment))) {
    language = 'fsharp'
  }
  const variant = segments.some((segment) => /^(?:libtmux[-.]|tmux-)?mcp(?:[.-]|$)/.test(segment)) ? 'mcp'
    : segments.some((segment) => /^(?:libtmux[-.]|tmux-)?workspace(?:[.-]|$)/.test(segment)) ? 'workspace' : 'library'
  return { language, variant }
}
