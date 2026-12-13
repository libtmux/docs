import perlModel from '../data/api/perl.json'
import perlNav from '../data/api/perl.nav.json'
import rakuModel from '../data/api/raku.json'
import rakuNav from '../data/api/raku.nav.json'
import { CONCEPTS, conceptTarget, conceptsFor, isMemberOwner, OWNER_KINDS, parameterId, parentInventory, sourceUrl, SymbolIndex, type ApiModel, type Concept, type ApiModelBase, type ApiSymbol, type InventoryEntry } from '@libtmux/api-model/reference'
import mentionIndex from '../data/mentions.json'
import domInv from '../data/inventories/dom.entries.json'
import jdkInv from '../data/inventories/jdk.entries.json'
import pythonInv from '../data/inventories/python.entries.json'
import juliaInv from '../data/inventories/julia.entries.json'
import dependencyInv from '../data/inventories/dependencies.entries.json'
import registryData from '../data/registry.json'
import { PORT_BY_SLUG, referenceUrl, type DocProduct, type RegistryData } from './ports'
import { buildTarget, defaultVersionFor, registryVersion } from './versions'
import { mcpToolSymbols } from './mcp-catalog'
import { nativeKind } from './api-labels'
import { apiDocLinkRewriter } from './port-documentation'
import powershellNav from '../data/api/powershell.nav.json'
import juliaNav from '../data/api/julia.nav.json'
import elixirNav from '../data/api/elixir.nav.json'
import leanNav from '../data/api/lean.nav.json'
import leanModel from '../data/api/lean.json'
import haskellNav from '../data/api/haskell.nav.json'
import lispNav from '../data/api/lisp.nav.json'
import powershellModel from '../data/api/powershell.json'
import juliaModel from '../data/api/julia.json'
import elixirModel from '../data/api/elixir.json'
import haskellModel from '../data/api/haskell.json'
import lispModel from '../data/api/lisp.json'
import erlangModel from '../data/api/erlang.json'
import erlangNav from '../data/api/erlang.nav.json'
import cxxNav from '../data/api/cxx.nav.json'
import csharpNav from '../data/api/csharp.nav.json'
import goNav from '../data/api/go.nav.json'
import javaNav from '../data/api/java.nav.json'
import pyNav from '../data/api/py.nav.json'
import rubyNav from '../data/api/ruby.nav.json'
import luaNav from '../data/api/lua.nav.json'
import rsNav from '../data/api/rs.nav.json'
import swiftNav from '../data/api/swift.nav.json'
import tsNav from '../data/api/ts.nav.json'
import cxxModel from '../data/api/cxx.json'
import csharpModel from '../data/api/csharp.json'
import goModel from '../data/api/go.json'
import leanBehavior from '../data/api/lean.behavior.json'
import goBehavior from '../data/api/go.behavior.json'
import rsBehavior from '../data/api/rs.behavior.json'
import { attachBehavior, type BehaviorSidecar } from './api-behavior'
import javaModel from '../data/api/java.json'
import pyModel from '../data/api/py.json'
import rubyModel from '../data/api/ruby.json'
import luaModel from '../data/api/lua.json'
import rsModel from '../data/api/rs.json'
import swiftModel from '../data/api/swift.json'
import tsModel from '../data/api/ts.json'
import kotlinModel from '../data/api/kotlin.json'
import scalaModel from '../data/api/scala.json'
import ocamlModel from '../data/api/ocaml.json'
import ocamlNav from '../data/api/ocaml.nav.json'
import fsharpModel from '../data/api/fsharp.json'
import kotlinNav from '../data/api/kotlin.nav.json'
import scalaNav from '../data/api/scala.nav.json'
import fsharpNav from '../data/api/fsharp.nav.json'
import clojureModel from '../data/api/clojure.json'
import clojureNav from '../data/api/clojure.nav.json'

/**
 * The extracted models, in one module rather than in the route.
 *
 * Astro hoists `getStaticPaths()` out of the component scope, so a constant
 * declared in the frontmatter and used in both `getStaticPaths()` and the
 * template is defined in neither at runtime — the route fails with
 * "MODELS is not defined" during static generation, long after type-checking
 * passed. Imports are visible to both.
 */
export const API_MODELS: Record<string, ApiModel> = {
  perl: perlModel as unknown as ApiModel,
  raku: rakuModel as unknown as ApiModel,
  erlang: erlangModel as unknown as ApiModel,
  powershell: powershellModel as unknown as ApiModel,
  julia: juliaModel as unknown as ApiModel,
  elixir: elixirModel as unknown as ApiModel,
  lean: leanModel as unknown as ApiModel,
  haskell: haskellModel as unknown as ApiModel,
  lisp: lispModel as unknown as ApiModel,
  py: pyModel as unknown as ApiModel,
  ruby: rubyModel as unknown as ApiModel,
  lua: luaModel as unknown as ApiModel,
  ts: tsModel as unknown as ApiModel,
  rs: rsModel as unknown as ApiModel,
  go: goModel as unknown as ApiModel,
  java: javaModel as unknown as ApiModel,
  csharp: csharpModel as unknown as ApiModel,
  cxx: cxxModel as unknown as ApiModel,
  swift: swiftModel as unknown as ApiModel,
  kotlin: kotlinModel as unknown as ApiModel,
  scala: scalaModel as unknown as ApiModel,
  ocaml: ocamlModel as unknown as ApiModel,
  fsharp: fsharpModel as unknown as ApiModel,
  clojure: clojureModel as unknown as ApiModel,
}

// Doc-comment facts for the ports whose comments state completion, ownership and errors.
attachBehavior(API_MODELS.lean, leanBehavior as unknown as BehaviorSidecar)
attachBehavior(API_MODELS.go, goBehavior as unknown as BehaviorSidecar)
attachBehavior(API_MODELS.rs, rsBehavior as unknown as BehaviorSidecar)

/** One entry in a curated sidebar bucket, carrying just enough to link it. */
export interface NavEntry {
  id: string
  name: string
  slug: string
  kind: string
  /** A contextual link outside the declaration's canonical category. */
  shortcut?: boolean
  /** The full path a colliding `name` was cut from, as a reader writes it. */
  path?: string
}

/** One bucket in a compiled sidebar, and the buckets it splits into. */
export interface NavBucket {
  id: string
  label: string
  collapsed: boolean
  shortcuts?: NavEntry[]
  target?: NavEntry
  /** Present when the bucket grew large enough to divide — see SPLITS in
   *  nav-config.ts. A child holds symbols of its own, so a renderer that
   *  walked only the top level would drop them. */
  children?: NavBucket[]
}

/** A port's sidebar, compiled by `scripts/gen-api-model.mjs`. */
export interface PortNavData {
  port: string
  buckets: NavBucket[]
  assignments: Record<string, NavEntry[]>
  /** Symbol id to the bucket holding it, so a page looks up rather than scans. */
  placement: Record<string, string>
  unplaced: NavEntry[]
}

/**
 * The curated sidebars, compiled once per port at model-generation time.
 *
 * A page reads its own branch out of this. Deciding which of twelve thousand
 * symbols belongs in which bucket is the same answer on every page of a port,
 * so it is decided beside `slug` in `gen-api-model.mjs` and written next to
 * the model rather than recomputed here.
 *
 * `scripts/check-nav.mjs` lints these same files, so what the lint checks and
 * what a page renders cannot disagree.
 */
export const API_NAV: Record<string, PortNavData> = {
  perl: perlNav as unknown as PortNavData,
  raku: rakuNav as unknown as PortNavData,
  erlang: erlangNav as unknown as PortNavData,
  powershell: powershellNav as unknown as PortNavData,
  julia: juliaNav as unknown as PortNavData,
  elixir: elixirNav as unknown as PortNavData,
  lean: leanNav as unknown as PortNavData,
  haskell: haskellNav as unknown as PortNavData,
  lisp: lispNav as unknown as PortNavData,
  py: pyNav as unknown as PortNavData,
  ruby: rubyNav as unknown as PortNavData,
  lua: luaNav as unknown as PortNavData,
  ts: tsNav as unknown as PortNavData,
  rs: rsNav as unknown as PortNavData,
  go: goNav as unknown as PortNavData,
  java: javaNav as unknown as PortNavData,
  csharp: csharpNav as unknown as PortNavData,
  cxx: cxxNav as unknown as PortNavData,
  swift: swiftNav as unknown as PortNavData,
  kotlin: kotlinNav as unknown as PortNavData,
  scala: scalaNav as unknown as PortNavData,
  ocaml: ocamlNav as unknown as PortNavData,
  fsharp: fsharpNav as unknown as PortNavData,
  clojure: clojureNav as unknown as PortNavData,
}

export { isMemberOwner, OWNER_KINDS } from '@libtmux/api-model/reference'

export const PORT_NAME: Record<string, string> = {
  perl: 'Perl',
  raku: 'Raku',
  erlang: 'Erlang',
  powershell: 'PowerShell',
  julia: 'Julia',
  elixir: 'Elixir',
  haskell: 'Haskell',
  lean: 'Lean',
  lisp: 'Common Lisp',
  py: 'Python',
  ruby: 'Ruby',
  lua: 'Lua',
  ts: 'TypeScript',
  rs: 'Rust',
  go: 'Go',
  java: 'Java',
  csharp: 'C#',
  cxx: 'C++',
  swift: 'Swift',
  kotlin: 'Kotlin',
  scala: 'Scala',
  fsharp: 'F#',
  ocaml: 'OCaml',
  clojure: 'Clojure',
}

/**
 * Types that get their own page: the ones with members to put on it.
 *
 * Three rules have been wrong here, each producing something invisible:
 *
 * - "has members" alone left 259 links to pages never generated, because
 *   `SymbolIndex` links every symbol and member-less types had no home.
 * - "no parent" excluded nested types like `FilterSchema.Field`, whose own
 *   members still linked to a page for them.
 * - "everything" fixed the links and produced 509 thin pages — a heading, a
 *   signature, and nothing else.
 *
 * The resolution is not a fourth filter on this function. A member-less type
 * does not need a *page*; it needs a *home*, and it already has one — nested
 * types render as entries on their parent's page, and top-level ones render
 * on the port index. `hrefFor` sends links to that anchor instead. Pages are
 * for types that have something under them.
 */
export function ownersOf(model: ApiModelBase) {
  const hasMembers = new Set(model.symbols.flatMap((s) => (s.parent ? [s.parent] : [])))
  return model.symbols.filter((s) => isMemberOwner(s) && hasMembers.has(s.id))
}

/** The types the port index lists: top-level only, so nesting reads as nesting. */
export function topLevelTypesOf(model: ApiModelBase) {
  const owners = new Set(ownersOf(model).map((symbol) => symbol.id))
  const packages = new Set(model.symbols.filter((symbol) => symbol.kind === 'module').map((symbol) => symbol.id))
  // Common Lisp and Raku declare their types under the public module that exports them.
  const underPackage = 'port' in model && (model.port === 'lisp' || model.port === 'raku')
  return model.symbols.filter((s) => (!s.parent || (underPackage && packages.has(s.parent))) && OWNER_KINDS.has(s.kind)
    && (s.kind !== 'typealias' || owners.has(s.id)))
}

/**
 * The URL segment for a type's page.
 *
 * Ids come from source and can hold anything the language allows: Rust's
 * `impl` blocks yield `formats.text.&str` and `hooks.&'values SparseValues`,
 * where `&` and `'` are legal in a type and hostile in a path. Three symbols
 * out of 13,753 — and three broken links, because the route and the linker
 * each did their own ad-hoc transform and disagreed on the result.
 *
 * One function, used by both, is what keeps them agreeing.
 */
export function pageSlug(id: string): string {
  return id
    .toLowerCase()
    .replaceAll('.', '-')
    .replace(/[^a-z0-9_:()[\]-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
}


/**
 * Inventories this site resolves external names against, intersphinx-style.
 *
 * Cached by `scripts/fetch-inventories.mjs` rather than fetched at build time:
 * the site builds fourteen times per assembly and a docs build should not need
 * the network. CPython's file alone carries 19,441 entries against the 22-name
 * table it replaces.
 */
/**
 * Imported, not read from disk.
 *
 * This resolved the `.inv` path from `import.meta.url` and skipped it when
 * `existsSync` said no. Under Vite that path moves, so the check failed
 * silently and the federation was dead in every build for as long as it
 * existed: Python's 6,253 external links were identical with the inventory
 * present and absent, all of them from a hand-written fallback table. A
 * static import is what the models beside it already use, and it fails the
 * build when the file is missing instead of quietly linking less.
 */
const INVENTORIES: {
  data: InventorySidecar
  baseUrl: string
  langs: string[]
  project: string
}[] = [
  { data: pythonInv, baseUrl: 'https://docs.python.org/3/', langs: ['py'], project: 'Python' },
  { data: juliaInv, baseUrl: 'https://docs.julialang.org/en/v1/', langs: ['julia'], project: 'Julia' },
  // Neither of these is published as an inventory; both are converted from
  // what their projects do publish — see scripts/build-inventories.mjs.
  {
    data: jdkInv,
    baseUrl: 'https://docs.oracle.com/en/java/javase/21/docs/api/',
    langs: ['java', 'kotlin', 'scala', 'clojure'],
    project: 'Java SE',
  },
  {
    data: domInv,
    baseUrl: 'https://developer.mozilla.org/',
    langs: ['ts'],
    project: 'MDN Web Docs',
  },
  ...dependencyInv.map((data) => ({
    data, baseUrl: data.baseUrl, langs: data.langs, project: data.project,
  })),
]

interface InventorySidecar {
  project: string
  version: string
  /** `[name, uri]` — the only two fields a lookup reads. */
  e: string[][]
}

/**
 * The sidecar back into entries.
 *
 * `type` and `dispname` are reconstructed rather than stored: a lookup uses
 * neither, and only the writer cares what domain a name belongs to.
 */
const entriesOf = (inv: InventorySidecar): InventoryEntry[] =>
  inv.e.map(([name, uri]) => ({
    name: name ?? '',
    type: 'std:label',
    priority: 1,
    uri: uri ?? '',
    dispname: '-',
  }))

/** Parent APIs used by a facade, at the parent's published default version. */
export function parentApiInventory(port: string): InventoryEntry[] {
  const parent = PORT_BY_SLUG[port]?.parentLibrary
  return parent ? parentInventory(API_MODELS[parent.slug],
    (symbol) => referenceHref(parent.slug, symbol.publicId ?? symbol.id)!) : []
}

/** Build an index with this site's language-scoped external inventories. */
export function createApiIndex(model: ApiModelBase & { port?: string; language?: string }, hrefFor: (s: ApiSymbol) => string): SymbolIndex {
  const language = model.port ?? model.language
  const docRoot = model.symbols[0] && /^(.*\/)reference\//.exec(hrefFor(model.symbols[0]))?.[1]
  const sourceVersion = model.sources?.find((source) => source.product === 'core')?.version
  const index = new SymbolIndex(model.symbols, hrefFor, language, apiDocLinkRewriter(language, docRoot, sourceVersion))
  for (const { data, baseUrl, langs, project } of INVENTORIES) {
    if (!language || !langs.includes(language)) continue
    index.addInventory(baseUrl, entriesOf(data), langs, project)
  }
  const parent = model.port ? PORT_BY_SLUG[model.port]?.parentLibrary : undefined
  if (parent && model.port) {
    index.addInventory('', parentApiInventory(model.port), [model.port], `libtmux ${PORT_NAME[parent.slug]}`)
  }
  for (const dependency of (model.port ? PORT_BY_SLUG[model.port]?.apiDependencies : undefined) ?? []) {
    index.addInventory('', parentInventory(API_MODELS[dependency],
      (symbol) => referenceHref(dependency, symbol.publicId ?? symbol.id)!), [model.port!], `libtmux ${PORT_NAME[dependency]}`)
  }
  const build = buildTarget(process.env)
  const tagged = (model.port ? PORT_BY_SLUG[model.port] : undefined) ?? { tagGrammar: 'semver' as const }
  index.addMcpTools(mcpToolSymbols(model.port ?? '', model.symbols).map((symbol) => symbol.id))
  index.addCargoFeatures(model.sources ?? [], (source) => {
    // What the generated registry state says its package carries; a crate it lists no package for has nothing to match.
    const entry = (registryData as RegistryData).ports[model.port ?? '']
    const own = entry?.packages?.[source.package] ?? (source.product === 'core' ? entry : undefined)
    return registryVersion(build, source.version, [own?.version, own?.release].filter((version): version is string => Boolean(version)), tagged)
  })
  const sourceFiles = new Map<string, Map<string, string>>()
  for (const symbol of model.symbols) {
    const file = symbol.source.file
    const referenceBase = hrefFor(symbol).replace(/(\/reference\/).*$/, '$1')
    const href = sourceUrl(model, { ...symbol, source: { ...symbol.source, line: undefined } }, referenceBase)
    if (!href || !file) continue
    for (const name of [file, file.split('/').at(-1)!]) {
      const targets = sourceFiles.get(name) ?? new Map<string, string>()
      targets.set(file, href)
      sourceFiles.set(name, targets)
    }
  }
  const filesByBase = new Map<string, InventoryEntry[]>()
  for (const [name, candidates] of sourceFiles) {
    if (candidates.size !== 1) continue
    const href = [...candidates.values()][0]!
    const base = href.startsWith('https://github.com/') ? 'https://github.com/' : ''
    const entries = filesByBase.get(base) ?? []
    entries.push({ name, uri: href.slice(base.length), type: 'std:label', priority: 1, dispname: '-' })
    filesByBase.set(base, entries)
  }
  for (const [base, entries] of filesByBase) index.addInventory(base, entries, [model.port ?? model.language ?? ''], 'Source')
  return index
}

const indexes = new Map<string, SymbolIndex>()

/**
 * A resolver for one port's model, with the external inventories attached.
 *
 * Built once per port, not once per page. The result is the same for every
 * page of a port — the index is a function of `model.symbols` and the three
 * inventories, none of which vary within a port — and every page of the
 * reference was paying to rebuild it. Across twelve thousand pages that
 * repetition was a large fraction of an assembly.
 *
 * Keyed by port rather than by the arguments, because `hrefFor` is a closure
 * built fresh on every page and would never compare equal. That is sound only
 * while every caller's `hrefFor` depends on nothing but the port, which is
 * true of the one caller: it closes over `model` and reads `model.port`. A
 * caller wanting different hrefs for the same port uses `createApiIndex`
 * with a separate cache.
 *
 * The miss logs, so a build says how many were built. More lines than ports
 * means the key stopped matching and the memo is silently doing nothing.
 *
 * A model with no symbols is never cached. The reference index route has no
 * model of its own and passes a stub to get an empty index; that stub used to
 * carry `port: 'py'`, so when it was built first it claimed the `py` key and
 * every Python page after it resolved against an index of nothing. The result
 * was 349 unlinked cross-references on `libtmux.Server` alone, with the other
 * seven ports fine — a caching bug that looks exactly like a Python
 * extraction bug.
 */
export function indexFor(model: ApiModel, hrefFor: (s: ApiSymbol) => string): SymbolIndex {
  if (model.symbols.length === 0) return createApiIndex(model, hrefFor)

  const cached = indexes.get(model.port)
  if (cached) return cached

  const index = createApiIndex(model, hrefFor)
  indexes.set(model.port, index)
  console.log(`[api-index] built ${model.port}`)
  return index
}

/**
 * Find a public symbol in the selected port's source layout.
 *
 * The route's own `hrefFor` closes over one model, which is right for a page
 * that shows one port. Anything crossing ports — the concept map's "in other
 * languages", the prose linker — needs to ask about a port it is not
 * rendering, so the rule lives here once rather than being restated with
 * slightly different edge cases in each caller.
 *
 * Returns undefined when the port or the symbol is unknown, so a stale entry
 * renders as text instead of a link to nothing.
 */
export function publicApiSymbol(port: string, publicId: string): ApiSymbol | undefined {
  const model = API_MODELS[port]
  if (!model) return undefined
  const target = port === 'rs' ? conceptTarget({ label: '', symbols: { rs: publicId } }, port, model.symbols) : publicId
  return model.symbols.find((entry) => (entry.publicId ?? entry.id) === target)
}

/** Resolve the symbol and its link together so labels follow the same API revision as the destination. */
export function referenceTarget(port: string, publicId: string, version?: string): { symbol: ApiSymbol; href: string } | undefined {
  let symbol = publicApiSymbol(port, publicId)
  if (!symbol && port === 'rs') {
    const symbols = API_MODELS[port]?.symbols ?? []
    const target = Object.values(CONCEPTS).filter((concept) => concept.symbols.rs === publicId)
      .map((concept) => conceptTarget(concept, port, symbols)).find(Boolean)
    symbol = symbols.find((entry) => (entry.publicId ?? entry.id) === target)
  }
  if (!symbol) return undefined
  const target = PORT_BY_SLUG[port]
  if (!target) return undefined
  // The version is the target port's own default unless a caller is rendering
  // that port and knows better: this is called from ApiEntry, which renders
  // inside shared prose and so runs in builds of every port and locale.
  const product = (symbol.product ?? 'core') === 'core' || symbol.apiScope === 'internal' ? 'core' : symbol.product
  const href = `${referenceUrl(target, version ?? defaultVersionFor(port), product as DocProduct | 'core')}${symbol.slug ?? pageSlug(symbol.publicId ?? symbol.id)}/`
  return { symbol, href }
}

/** Find the reference URL for a symbol in the selected port and version. */
export function referenceHref(port: string, publicId: string, version?: string): string | undefined {
  return referenceTarget(port, publicId, version)?.href
}

/** APIs for the same concept, preserving each port's native kind and behavior. */
function linksForConcept(concept: Concept) {
  return {
    label: concept.label,
    ports: Object.entries(PORT_NAME).map(([targetPort, name]) => {
      const targetId = targetPort === 'rs' ? conceptTarget(concept, targetPort, API_MODELS.rs?.symbols ?? []) ?? concept.symbols.rs : concept.symbols[targetPort]
      const target = API_MODELS[targetPort]?.symbols.find((symbol) => (symbol.publicId ?? symbol.id) === targetId)
      const href = targetId ? referenceHref(targetPort, targetId) : undefined
      // Switches name this cmdlet's parameters, not similarly named .NET types.
      const note = target?.command && href
        ? concept.notes?.[targetPort]?.replace(/`-([A-Za-z][A-Za-z0-9]*)`/g, (_, name: string) =>
          target.signatures.some((signature) => signature.params.some((param) => param.name === name))
            ? '[`-' + name + '`](' + href + '#' + encodeURIComponent(parameterId(target, name)) + ')' : `-${name}`)
        : concept.notes?.[targetPort]
      return {
        port: targetPort,
        name,
        publicId: targetId,
        href,
        kind: target?.command?.kind ?? (target && nativeKind(target, targetPort)),
        note,
        absent: concept.absent?.[targetPort],
      }
    }),
  }
}

/** A concept has the same links for each source alias within one manifest. */
export type ConceptLinks = Map<Concept, ReturnType<typeof linksForConcept>>

/** Resolve the groups for this symbol, retaining overloads and port-specific variants. */
export function referenceAlternatives(port: string, publicId: string, resolved?: ConceptLinks) {
  const sourceId = API_MODELS[port]?.symbols.find((symbol) => (symbol.publicId ?? symbol.id) === publicId)?.id
  return conceptsFor(port, publicId, sourceId).map((concept) => {
    const known = resolved?.get(concept)
    if (known) return known
    const result = linksForConcept(concept)
    resolved?.set(concept, result)
    return result
  })
}

interface MentionIndex {
  mentions: { port: string; symbol: string; page: string; title?: string; section?: string }[]
}

/**
 * Prose pages that mention a symbol, for the backlink on its entry.
 *
 * Built by `scripts/gen-mentions.mjs` before the build rather than recorded
 * while rendering: a render-time recorder sees nothing on a cached build and
 * reports that as "no mentions", which is indistinguishable from prose that
 * stopped referring to the API. With the assembly's cache hitting on every
 * unchanged run it would have been empty almost always.
 *
 * Keyed on `symbol.id`, not `publicId` — the id is what the resolver returns
 * and what the symbol tables are keyed on.
 */
const mentionsBySymbol = new Map<string, MentionIndex['mentions']>()
for (const m of (mentionIndex as MentionIndex).mentions) {
  const key = `${m.port} ${m.symbol}`
  const list = mentionsBySymbol.get(key) ?? []
  list.push(m)
  mentionsBySymbol.set(key, list)
}

export function mentionsOf(port: string, symbolId: string): MentionIndex['mentions'] {
  return mentionsBySymbol.get(`${port} ${symbolId}`) ?? []
}

const apiSymbolsById = new WeakMap<ApiModel, Map<string, ApiSymbol>>()

/** Resolve a symbol within a model by id in O(1), avoiding embedding model/symbol graphs in serialized route props. */
export function apiSymbolById(model: ApiModel, id: string): ApiSymbol | undefined {
  let byId = apiSymbolsById.get(model)
  if (!byId) {
    byId = new Map(model.symbols.map((symbol) => [symbol.id, symbol]))
    apiSymbolsById.set(model, byId)
  }
  return byId.get(id)
}

/** The letter a port's A-Z symbol index opens on, for the link from its reference index. */
export { firstLetter as symbolIndexLetter } from './symbol-index'
