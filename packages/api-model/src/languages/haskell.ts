import type { ApiModel, ApiSymbol, DocBlock, Signature } from '../model.ts'
import { exportGroupsNav } from '../nav-sidecar.ts'
import { sourceUrl } from '../products.ts'

interface NativeSource { file: string; revision: string; line?: number }
interface NativeLink { text: string; href: string; target?: string }
interface NativeInstance {
  raw: string
  markdown: string
  doc: string | null
  references: NativeLink[]
  source: NativeSource
}
interface NativeSymbol extends Omit<ApiSymbol, 'doc' | 'parent' | 'source'> {
  doc: DocBlock | null
  parent: string | null
  source: NativeSource
  instances?: NativeInstance[]
  nativeLocation?: { module: string; anchor?: string }
  definingModule?: string
}
interface HashedInput { path: string; sha256: string }
interface HaskellArtifact {
  schema: string
  profile?: string
  port: string
  repo: string
  revision: string
  compiler: string
  haddock: string
  component: string
  package: { name: string; version: string; exposedModules: string[] }
  nativeProvenance: {
    files: HashedInput[]
    exporter: {
      name: string; version: number; repository: string; revision: string; path: string; sha256: string
      build: { compiler: string; cabal: string; unit: string; platform: string }
      interfaceStream: string
      nativeArtifacts: HashedInput[]
    }
  }
  modules: { name: string; groups: { title: string; members: string[] }[];
    reexports?: { module: string; href: string; members?: string[] }[] }[]
  symbols: NativeSymbol[]
}

/** Each reviewed compiler and the Haddock it ships, as `QUALIFIED_TOOLCHAINS` in `scripts/export-haskell.py` pairs them. */
const QUALIFIED_TOOLCHAINS = [{ ghc: '9.14.1', haddock: '2.33.0' }, { ghc: '9.14.2', haddock: '2.33.1' }]
const toolchainName = (tools: { ghc: string; haddock: string }) => `GHC ${tools.ghc} with Haddock ${tools.haddock}`

const COMMIT = /^[a-f0-9]{40}$/
const HASH = /^[a-f0-9]{64}$/
const QUALIFIED_MODULES = ['LibTmux.Id', 'LibTmux.Value', 'LibTmux.Version']
const OBSERVATION_MODULES = ['LibTmux', 'LibTmux.Id', 'LibTmux.Server', 'LibTmux.Snapshot',
  'LibTmux.Snapshot.Fixture', 'LibTmux.Value', 'LibTmux.Version']
const OBSERVATION_ORIGINS = [...OBSERVATION_MODULES,
  ...['Capture', 'Graph', 'Runtime', 'Scheduler', 'Scope', 'TmuxText'].map((name) => `LibTmux.Internal.${name}`)]
const QUERY_MODULES = [...OBSERVATION_MODULES, 'LibTmux.Query',
  ...['Client', 'ClientAttachment', 'Link', 'Occurrence', 'Pane', 'ServerInfo', 'Session', 'Window']
    .map((name) => `LibTmux.Query.${name}`)].toSorted()
const QUERY_ORIGINS = [...QUERY_MODULES,
  ...['Capture', 'Field', 'Graph', 'Query', 'Runtime', 'Scheduler', 'Scope', 'TmuxText']
    .map((name) => `LibTmux.Internal.${name}`)]
const MUTATION_ORIGINS = [...QUERY_ORIGINS, 'LibTmux.Internal.Mutation']
const CREATION_MODULES = [...QUERY_MODULES, 'LibTmux.Creation'].toSorted()
const CREATION_ORIGINS = [...CREATION_MODULES,
  ...MUTATION_ORIGINS.filter((module) => !QUERY_MODULES.includes(module)), 'LibTmux.Internal.Creation']
const PROGRAM_MODULES = [...CREATION_MODULES, 'LibTmux.Capabilities', 'LibTmux.Program'].toSorted()
const PROGRAM_ORIGINS = [...PROGRAM_MODULES,
  ...CREATION_ORIGINS.filter((module) => !CREATION_MODULES.includes(module)), 'LibTmux.Internal.Program']
const PANE_MODULES = [...PROGRAM_MODULES, 'LibTmux.Pane'].toSorted()
const PANE_ORIGINS = [...PANE_MODULES,
  ...PROGRAM_ORIGINS.filter((module) => !PROGRAM_MODULES.includes(module))]
const ENVIRONMENT_MODULES = [...PANE_MODULES, 'LibTmux.Environment'].toSorted()
const ENVIRONMENT_ORIGINS = [...ENVIRONMENT_MODULES,
  ...PANE_ORIGINS.filter((module) => !PANE_MODULES.includes(module)), 'LibTmux.Internal.Command']
const OPTIONS_MODULES = [...ENVIRONMENT_MODULES, 'LibTmux.Options'].toSorted()
const OPTIONS_ORIGINS = [...OPTIONS_MODULES,
  ...ENVIRONMENT_ORIGINS.filter((module) => !ENVIRONMENT_MODULES.includes(module)), 'LibTmux.Internal.OptionTable']
const CONTROL_MODULES = [...OPTIONS_MODULES, 'LibTmux.Control', 'LibTmux.Recovery'].toSorted()
const CONTROL_ORIGINS = [...CONTROL_MODULES,
  ...OPTIONS_ORIGINS.filter((module) => !OPTIONS_MODULES.includes(module)), 'LibTmux.Internal.Control']
const FIELDS_MODULES = [...CONTROL_MODULES.filter((module) => !module.startsWith('LibTmux.Query.')), 'LibTmux.Query.Fields'].toSorted()
const FIELDS_ORIGINS = [...FIELDS_MODULES, ...CONTROL_ORIGINS.filter((module) => !CONTROL_MODULES.includes(module))]
const ERRORS_MODULES = [...FIELDS_MODULES, 'LibTmux.Error'].toSorted()
const ERRORS_ORIGINS = [...ERRORS_MODULES, ...FIELDS_ORIGINS.filter((module) => !FIELDS_MODULES.includes(module)),
  ...['Capabilities', 'ControlEvent', 'Server.Core', 'Server.PaneOps', 'Server.Settings', 'Server.Wait', 'Version']
    .map((name) => `LibTmux.Internal.${name}`)]
/** Public modules whose declarations a facade module may repeat; the home module keeps the row. */
const ERROR_REEXPORTS = ['LibTmux.Capabilities', 'LibTmux.Control', 'LibTmux.Program', 'LibTmux.Server']
const TYPE_PARAMETERS = String.raw`(?: (?:[a-z][\w']*|\([a-z][\w']* :: [a-z][\w']*\)))`
const VERSION = /^(?:0|[1-9]\d*)(?:\.(?:0|[1-9]\d*))+$/

/** The shell reads fewer than three bold-led rows as prose, so a smaller export list gets no directory. */
const DIRECTORY_MIN_GROUPS = 3

/**
 * A module's export groups in the shape the shell folds into a capability
 * directory: a bold row title, then a paragraph that holds only references.
 * Haddock groups carry a title and no guidance, so each row is its names.
 */
export function exportDirectory(groups: { title: string; members: string[] }[], byId: Map<string, { name: string }>): string | undefined {
  if (groups.length < DIRECTORY_MIN_GROUPS) return undefined
  const rows = groups.map((group) => {
    const names = group.members.map((id) => {
      const member = byId.get(id)
      check(member, `export group ${group.title} names unknown declaration ${id}`)
      return `:obj:\`${member.name} <${id}>\``
    })
    return `**${group.title.replaceAll('*', '')}**\n\n${names.join(', ')}`
  })
  return ['# What is on here', 'Its exports fall into these groups, in export-list order:', ...rows].join('\n\n')
}

function check(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new Error(`Invalid Haskell documentation artifact: ${reason}`)
}

function hashedInputs(inputs: HashedInput[], expected: string[], label: string): void {
  check(Array.isArray(inputs) && inputs.length === expected.length, `incomplete ${label}`)
  const remaining = new Set(expected)
  for (const input of inputs) {
    check(input && typeof input.path === 'string' && remaining.delete(input.path) &&
      typeof input.sha256 === 'string' && HASH.test(input.sha256), `invalid or repeated ${label}`)
  }
}

/** Preserve the native destination; resolve only explicitly identified public declarations. */
function validateLink(link: NativeLink, byId: Map<string, NativeSymbol>, destinations: Map<string, string[]>): void {
  check(link && typeof link.text === 'string' && link.text.length && typeof link.href === 'string', 'missing native link')
  if (link.target !== undefined) {
    const target = byId.get(link.target)
    check(target, `unknown public link target ${link.target}`)
    const targets = destinations.get(link.href)
    check(targets?.length === 1 && targets[0] === link.target, `native destination differs or is ambiguous for ${link.target}`)
  } else {
    let url: URL
    try { url = new URL(link.href) } catch { throw new Error(`Invalid Haskell native URL: ${link.href}`) }
    check(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password, `unsafe native URL ${link.href}`)
  }
}

function validateSignature(signature: Signature, symbol: NativeSymbol, byId: Map<string, NativeSymbol>,
  destinations: Map<string, string[]>): void {
  check(typeof signature.raw === 'string' && signature.raw.length && Array.isArray(signature.params) &&
    signature.params.length === 0 && Array.isArray(signature.nativeSpans) && signature.nativeSpans.length, `missing native signature for ${symbol.id}`)
  const spans = signature.nativeSpans
  check(spans.every((span) => span && typeof span.text === 'string' && span.text.length &&
    (span.declaration === undefined || span.declaration === true) && (span.keyword === undefined || span.keyword === true)),
  `invalid native signature spans for ${symbol.id}`)
  check(spans.map((span) => span.text).join('') === signature.raw, `native signature text differs for ${symbol.id}`)
  const declarations = spans.filter((span) => span.declaration)
  check(declarations.length === 1 && declarations[0].text === symbol.name && !declarations[0].href && !declarations[0].target,
    `missing declaration marker for ${symbol.id}`)
  for (const span of spans) {
    check(span.target === undefined || span.href !== undefined, `link target has no destination in ${symbol.id}`)
    if (span.href !== undefined) validateLink(span as NativeLink, byId, destinations)
  }
  check(signature.methodKind === undefined || signature.methodKind === 'constructor', `unsupported method kind for ${symbol.id}`)
}

/** Adapt qualified native Haskell profiles without parsing implementation text. */
export function extractHaskellArtifact(input: unknown, expectedRevision?: string): ApiModel {
  check(input && typeof input === 'object', 'missing document')
  const artifact = structuredClone(input) as HaskellArtifact
  const errors = artifact.schema === 'libtmux.haskell-api/12' && artifact.profile === 'errors/1'
  const fields = errors || (artifact.schema === 'libtmux.haskell-api/11' && artifact.profile === 'fields/1')
  const controls = fields || (artifact.schema === 'libtmux.haskell-api/10' && artifact.profile === 'control/1')
  const options = controls || (artifact.schema === 'libtmux.haskell-api/9' && artifact.profile === 'options/1')
  const environments = options || (artifact.schema === 'libtmux.haskell-api/8' && artifact.profile === 'environment/1')
  const paneText = environments || (artifact.schema === 'libtmux.haskell-api/7' && artifact.profile === 'pane-text/1')
  const programs = paneText || (artifact.schema === 'libtmux.haskell-api/6' && artifact.profile === 'programs/1')
  const creations = programs || (artifact.schema === 'libtmux.haskell-api/5' && artifact.profile === 'creations/1')
  const mutations = creations || (artifact.schema === 'libtmux.haskell-api/4' && artifact.profile === 'mutations/1')
  const queries = mutations || (artifact.schema === 'libtmux.haskell-api/3' && artifact.profile === 'queries/1')
  const observations = queries || (artifact.schema === 'libtmux.haskell-api/2' && artifact.profile === 'observations/1')
  check((artifact.schema === 'libtmux.haskell-api/1' || observations) && artifact.port === 'haskell' &&
    artifact.repo === 'libtmux/libtmux-haskell' && typeof artifact.revision === 'string' && COMMIT.test(artifact.revision),
  'unsupported schema or source identity')
  check(!expectedRevision || artifact.revision === expectedRevision, 'source revision differs from the selected checkout')
  check(QUALIFIED_TOOLCHAINS.some((tools) => tools.ghc === artifact.compiler && tools.haddock === artifact.haddock),
    `unsupported toolchain ${toolchainName({ ghc: artifact.compiler, haddock: artifact.haddock })}; accepted: ${QUALIFIED_TOOLCHAINS.map(toolchainName).join(' or ')}`)
  check(artifact.component === 'lib:libtmux-haskell', 'unsupported native component')
  check(artifact.package?.name === 'libtmux-haskell' && VERSION.test(artifact.package.version) &&
    Array.isArray(artifact.package.exposedModules) && artifact.package.exposedModules.length, 'invalid Cabal package identity')
  const modules = artifact.package.exposedModules
  const qualified = errors ? ERRORS_MODULES : fields ? FIELDS_MODULES : controls ? CONTROL_MODULES : options ? OPTIONS_MODULES : environments ? ENVIRONMENT_MODULES : paneText ? PANE_MODULES : programs ? PROGRAM_MODULES : creations ? CREATION_MODULES : queries ? QUERY_MODULES : observations ? OBSERVATION_MODULES : QUALIFIED_MODULES
  check(modules.length === qualified.length && modules.every((module, index) => module === qualified[index]),
    'unqualified exposed module profile')
  check(Array.isArray(artifact.modules) && artifact.modules.length === modules.length &&
    artifact.modules.every((module, index) => module?.name === modules[index] && Array.isArray(module.groups)),
  'native modules differ from the configured public modules')
  check(artifact.modules.every((module) => observations && module.name === 'LibTmux'
    ? module.groups.length === 0 : module.groups.length > 0), 'missing or unexpected native export groups')
  if (observations) {
    for (const module of artifact.modules) {
      const seen = new Set<string>()
      const recoveryAliases = controls && module.name === 'LibTmux.Recovery'
      const errorAliases = errors && module.name === 'LibTmux.Error'
      const partial = module.name === 'LibTmux' ? ['LibTmux.Program', ...(errors ? ['LibTmux.Error'] : [])]
        : recoveryAliases ? ['LibTmux.Program'] : errorAliases ? ERROR_REEXPORTS : []
      check(Array.isArray(module.reexports) && (module.name === 'LibTmux' ? module.reexports.length > 0
        : recoveryAliases ? module.reexports.length === 1 && module.reexports[0]?.module === 'LibTmux.Program' && module.reexports[0].members !== undefined
          : errorAliases ? module.reexports.length > 0 && module.reexports.every((item) => item?.members !== undefined) : !module.reexports.length) &&
        module.reexports.every((item) => item && modules.includes(item.module) && item.module !== module.name &&
          !seen.has(item.module) && seen.add(item.module) &&
          item.href === `${item.module.replaceAll('.', '-')}.html` &&
          (item.members === undefined || (programs && partial.includes(item.module) &&
            Array.isArray(item.members) && item.members.length > 0 && new Set(item.members).size === item.members.length))),
      `invalid module reexports for ${module.name}`)
    }
  }
  const exporter = artifact.nativeProvenance?.exporter
  check(exporter?.name === 'Haddock public interface export' && exporter.version === (errors ? 12 : fields ? 11 : controls ? 10 : options ? 9 : environments ? 8 : paneText ? 7 : programs ? 6 : creations ? 5 : mutations ? 4 : queries ? 3 : observations ? 2 : 1) && exporter.repository === 'libtmux/docs' &&
    typeof exporter.revision === 'string' && COMMIT.test(exporter.revision) &&
    exporter.path === 'packages/api-model/scripts/export-haskell.py' && HASH.test(exporter.sha256), 'missing committed producer identity')
  check(exporter.build?.compiler === `ghc-${artifact.compiler}` && exporter.build.cabal === '3.18.2.0' &&
    exporter.build.unit === `${artifact.package.name}-${artifact.package.version}-inplace` &&
    typeof exporter.build.platform === 'string' && /^[\w]+-[\w]+$/.test(exporter.build.platform) &&
    ['stdout', 'stderr'].includes(exporter.interfaceStream), 'invalid configured native build')
  const origins = errors ? ERRORS_ORIGINS : fields ? FIELDS_ORIGINS : controls ? CONTROL_ORIGINS : options ? OPTIONS_ORIGINS : environments ? ENVIRONMENT_ORIGINS : paneText ? PANE_ORIGINS : programs ? PROGRAM_ORIGINS : creations ? CREATION_ORIGINS : mutations ? MUTATION_ORIGINS : queries ? QUERY_ORIGINS : observations ? OBSERVATION_ORIGINS : modules
  const sourceFile = (module: string) => `${module.startsWith('LibTmux.Internal.') ? 'internal' : 'src'}/${module.replaceAll('.', '/')}.hs`
  const sourceFiles = origins.map(sourceFile)
  hashedInputs(artifact.nativeProvenance.files, ['.tool-versions', 'cabal.project', 'libtmux-haskell.cabal', ...sourceFiles], 'source inputs')
  hashedInputs(exporter.nativeArtifacts, ['interface.haddock', 'interface.json',
    ...modules.map((module) => `${module.replaceAll('.', '-')}.html`),
    ...origins.map((module) => `src/${module}.html`)], 'native inputs')
  check(Array.isArray(artifact.symbols) && artifact.symbols.length, 'no public declarations')
  const byId = new Map<string, NativeSymbol>()
  const destinations = new Map<string, string[]>()
  for (const symbol of artifact.symbols) {
    check(symbol && typeof symbol.id === 'string' && !byId.has(symbol.id), 'missing or repeated public identity')
    check(symbol.apiScope === 'exported' && symbol.product === 'core' && symbol.package === artifact.package.name,
      `nonpublic or unrecognized package declaration ${symbol.id}`)
    check(['module', 'typealias', 'function', 'property', ...(errors ? ['class', 'method'] : [])].includes(symbol.kind) && typeof symbol.name === 'string' &&
      Array.isArray(symbol.modifiers) && symbol.modifiers.every((modifier) => modifier === 'opaque') &&
      symbol.modifiers.length <= 1 && Array.isArray(symbol.signatures), `unsupported declaration shape ${symbol.id}`)
    if (symbol.kind === 'module') {
      check(modules.includes(symbol.id) && symbol.name === symbol.id && symbol.parent === null &&
        symbol.signatures.length === 0 && symbol.modifiers.length === 0 &&
        (symbol.publicId === undefined || symbol.publicId === symbol.id) &&
        (symbol.qualifiedName === undefined || symbol.qualifiedName === symbol.id) &&
        (symbol.namespace === undefined || symbol.namespace === symbol.id), `invalid public module ${symbol.id}`)
    } else {
      const fieldName = observations && symbol.kind === 'property'
        ? `${symbol.parent?.split('#t:')[1]}.${symbol.name}` : symbol.name
      check(typeof symbol.namespace === 'string' && modules.includes(symbol.namespace) &&
        /^[A-Za-z_][\w']*$/.test(symbol.name) && symbol.qualifiedName === `${symbol.namespace}.${symbol.name}` &&
        symbol.id === `${symbol.namespace}#${symbol.kind === 'typealias' || symbol.kind === 'class' ? 't' : 'v'}:${fieldName}` &&
        symbol.publicId === symbol.id && symbol.signatures.length === 1, `invalid public declaration identity ${symbol.id}`)
    }
    const module = symbol.kind === 'module' ? symbol.id : symbol.namespace!
    const anchor = symbol.kind === 'module' ? undefined : `${symbol.kind === 'typealias' || symbol.kind === 'class' ? 't' : 'v'}:${symbol.name}`
    if (observations) {
      check(symbol.nativeLocation?.module === module && symbol.nativeLocation.anchor === anchor &&
        typeof symbol.definingModule === 'string' && origins.includes(symbol.definingModule) &&
        (symbol.kind !== 'module' || symbol.definingModule === module),
      `invalid native location or defining origin for ${symbol.id}`)
    }
    const href = `${module.replaceAll('.', '-')}.html${anchor ? `#${anchor}` : ''}`
    const targets = destinations.get(href) ?? []
    targets.push(symbol.id)
    destinations.set(href, targets)
    check(symbol.source?.file === sourceFile(observations ? symbol.definingModule! : module) && symbol.source.revision === artifact.revision &&
      (symbol.source.line === undefined || (Number.isSafeInteger(symbol.source.line) && symbol.source.line > 0)),
    `source differs from the public declaration ${symbol.id}`)
    check(symbol.doc === null || (symbol.doc && typeof symbol.doc.summary === 'string' &&
      (symbol.doc.body === undefined || typeof symbol.doc.body === 'string')), `invalid authored documentation ${symbol.id}`)
    byId.set(symbol.id, symbol)
  }
  check(modules.every((module) => byId.get(module)?.kind === 'module'), 'missing public module declaration')
  for (const module of artifact.modules) {
    for (const reexport of module.reexports ?? []) {
      for (const id of reexport.members ?? []) {
        const target = byId.get(id)
        check(target?.namespace === reexport.module && target.nativeLocation?.anchor,
          `invalid partial reexport ${id} in ${module.name}`)
        const href = `${module.name.replaceAll('.', '-')}.html#${target.nativeLocation.anchor}`
        const targets = destinations.get(href) ?? []
        if (!targets.includes(id)) targets.push(id)
        destinations.set(href, targets)
      }
    }
  }
  const constructorOwners = new Set(artifact.symbols.filter((symbol) => symbol.kind === 'function' &&
    symbol.signatures[0]?.methodKind === 'constructor').map((symbol) => symbol.parent))
  for (const symbol of artifact.symbols) {
    if (symbol.kind === 'module') continue
    const parent = byId.get(symbol.parent ?? '')
    const constructor = symbol.signatures[0].methodKind === 'constructor'
    const opaqueField = creations && symbol.kind === 'property' && !constructor
    check(parent && (parent.kind === 'module' ? parent.id === symbol.namespace && !['property', 'method'].includes(symbol.kind) && !constructor
      : parent.kind === 'class' ? parent.namespace === symbol.namespace && symbol.kind === 'method' && !constructor
        : parent.kind === 'typealias' && (!parent.modifiers.includes('opaque') || opaqueField) && parent.namespace === symbol.namespace &&
        ((symbol.kind === 'property' && !constructor) || (symbol.kind === 'function' && constructor))), `invalid public parent for ${symbol.id}`)
    if (observations && parent.kind !== 'module') {
      check(symbol.definingModule === parent.definingModule, `child defining origin differs for ${symbol.id}`)
    }
    if (symbol.kind === 'typealias') {
      const head = symbol.signatures[0].raw
      const alias = paneText && typeof head === 'string' && new RegExp(`^type ${symbol.name} = ([A-Z][\\w']*)$`).exec(head)
      const qualifiedHead = alias || (typeof head === 'string' && (errors
        ? new RegExp(`^(?:data|newtype) ${symbol.name}${TYPE_PARAMETERS}*$`).test(head)
        : queries
          ? new RegExp(`^data ${symbol.name}(?: [a-z][\\w']*)*$`).test(head)
          : head === `data ${symbol.name}`))
      check(qualifiedHead && Array.isArray(symbol.instances),
        `unsupported type representation or missing instances for ${symbol.id}`)
      if (alias) {
        const targets = symbol.signatures[0].nativeSpans!.filter((span) => span.target)
        check(targets.length === 1 && byId.get(targets[0]!.target!)?.kind === 'typealias' &&
          byId.get(targets[0]!.target!)?.name === alias[1] && !symbol.modifiers.length && !constructorOwners.has(symbol.id),
        `invalid native type synonym for ${symbol.id}`)
      } else check(symbol.modifiers.includes('opaque') === !constructorOwners.has(symbol.id), `opaque status differs for ${symbol.id}`)
    } else if (symbol.kind === 'class') {
      check(new RegExp(`^class ${symbol.name}${TYPE_PARAMETERS}+ where$`).test(symbol.signatures[0].raw ?? '') &&
        Array.isArray(symbol.instances) && !symbol.modifiers.length && !constructorOwners.has(symbol.id),
      `unsupported type class representation or missing instances for ${symbol.id}`)
    } else check(symbol.modifiers.length === 0, `opaque non-type ${symbol.id}`)
    validateSignature(symbol.signatures[0], symbol, byId, destinations)
  }
  const model: ApiModel = {
    port: 'haskell', repo: artifact.repo, revision: artifact.revision,
    extractor: `@libtmux/api-model@0.0.1 (${exporter.name} v${exporter.version})`,
    nativeProvenance: artifact.nativeProvenance,
    sources: [{ product: 'core', package: artifact.package.name, version: artifact.package.version,
      repo: artifact.repo, revision: artifact.revision, extractedRevision: artifact.revision }],
    exportGroups: artifact.modules.flatMap((module) => module.groups.map((group) => ({ owner: module.name, ...group }))),
    symbols: [],
  }
  model.symbols = artifact.symbols.map((native): ApiSymbol => {
    const source = { ...native.source, repo: artifact.repo, extractedRevision: artifact.revision }
    const references: NonNullable<ApiSymbol['references']> = []
    const refer = (target: string) => {
      if (!references.some((reference) => reference.target === target)) {
        references.push({ target, kind: ['typealias', 'class'].includes(byId.get(target)!.kind) ? 'type' : 'reference' })
      }
    }
    for (const span of native.signatures.flatMap((signature) => signature.nativeSpans ?? [])) if (span.target) refer(span.target)
    let doc = native.doc ?? undefined
    if (observations && native.kind === 'module') {
      const reexports = artifact.modules.find((module) => module.name === native.id)!.reexports!
      if (reexports.length) {
        for (const item of reexports) refer(item.module)
        doc = { summary: doc?.summary ?? '', body: [doc?.body, '## Reexports',
          reexports.map((item) => `- :obj:\`${item.module} <${item.module}>\`${item.members ? ' (selected exports)' : ''}`).join('\n')].filter(Boolean).join('\n\n') }
      }
    }
    if (native.kind === 'module') {
      const directory = exportDirectory(artifact.modules.find((module) => module.name === native.id)!.groups, byId)
      if (directory) doc = { summary: doc?.summary ?? '', body: [doc?.body, directory].filter(Boolean).join('\n\n') }
    }
    if (native.instances !== undefined) {
      check((native.kind === 'typealias' || native.kind === 'class') && Array.isArray(native.instances), `instances on a non-type ${native.id}`)
      const heads = new Set<string>()
      const items = native.instances.map((instance) => {
        check(instance && typeof instance.raw === 'string' && instance.raw.startsWith('instance ') && !heads.has(instance.raw) &&
          typeof instance.markdown === 'string' && instance.markdown.startsWith('instance ') &&
          (instance.doc === null || typeof instance.doc === 'string') && Array.isArray(instance.references),
        `invalid native instance for ${native.id}`)
        heads.add(instance.raw)
        // An instance is declared beside its class or one of its types: never an orphan.
        const declaringFiles = errors
          ? instance.references.flatMap((link) => link.target ? [sourceFile(byId.get(link.target)?.definingModule ?? '')] : [])
          : [native.source.file]
        check(declaringFiles.includes(instance.source?.file) && instance.source.revision === artifact.revision &&
          (instance.source.line === undefined || (Number.isSafeInteger(instance.source.line) && instance.source.line > 0)),
        `instance source differs for ${native.id}`)
        for (const link of instance.references) {
          validateLink(link, byId, destinations)
          if (link.target) refer(link.target)
        }
        // Only class heads applied to type names are qualified; owner and display must agree.
        const [typeclass, ...types] = instance.references
        const render = (link: NativeLink) => link.target ? `:obj:\`${link.text} <${link.target}>\`` : `[${link.text}](${link.href})`
        check(errors
          ? types.length > 0 && instance.references.every((link) => /^[A-Z][\w']*$/.test(link.text) &&
            (!link.target || ['typealias', 'class'].includes(byId.get(link.target)!.kind))) &&
            (!typeclass.target || byId.get(typeclass.target)!.kind === 'class') &&
            instance.references.some((link) => link.target === native.id && link.text === native.name) &&
            instance.raw === `instance ${instance.references.map((link) => link.text).join(' ')}` &&
            instance.markdown === `instance ${instance.references.map(render).join(' ')}`
          : types.length === 1 && !typeclass.target && /^[A-Z][\w']*$/.test(typeclass.text) &&
            types[0].target === native.id && types[0].text === native.name &&
            instance.raw === `instance ${typeclass.text} ${native.name}` &&
            instance.markdown === `instance ${render(typeclass)} ${render(types[0])}`,
        `instance head, links or owner differ for ${native.id}`)
        const href = sourceUrl(model, { ...native, source: instance.source } as ApiSymbol)!
        return `- ${instance.markdown} ([Source](${href}))${instance.doc ? `\n\n  ${instance.doc.replaceAll('\n', '\n  ')}` : ''}`
      })
      if (items.length) doc = { summary: doc?.summary ?? '',
        body: [doc?.body, '## Instances', items.join('\n\n')].filter(Boolean).join('\n\n') }
    }
    return {
      id: native.id, publicId: native.publicId ?? native.id, name: native.name,
      ...(native.qualifiedName ? { qualifiedName: native.qualifiedName } : {}),
      ...(native.namespace ? { namespace: native.namespace } : {}),
      ...(native.parent ? { parent: native.parent } : {}),
      kind: native.kind, modifiers: native.modifiers, signatures: native.signatures,
      package: native.package, product: 'core', apiScope: 'exported', source,
      ...(doc ? { doc } : {}), ...(references.length ? { references } : {}),
    }
  })
  exportGroupsNav(model)
  return model
}
