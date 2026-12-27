/**
 * Import the public environment produced by libtmux-lean's docbuild/Export.lean.
 * The compiler decides visibility, binder types and source ranges. Keep the
 * full Name as identity even when two namespaces use the same short spelling.
 */
import type { ApiModel, ApiSymbol, Param, Signature, SymbolKind } from '../model.ts'
import { builtinHref } from '../builtins.ts'
import { leanRules } from './lean-claims.ts'

type Kind = NonNullable<Signature['leanKind']>
interface Expression { text: string; references: string[] }
interface Binder {
  name: string
  type: Expression
  binding: NonNullable<Param['leanBinding']>
  default: string | null
}
interface Declaration {
  name: string
  namespace: string
  module: string
  imports: string[]
  kind: Kind
  doc: string
  signature: { raw: string; binders: Binder[]; result: Expression; universes: string[] }
  source: Required<Omit<ApiSymbol['source'], 'repo' | 'revision' | 'extractedRevision'>>
}
interface Evidence { path: string; sha256: string }
interface Artifact {
  schema: string
  port: string
  repo: string
  revision: string
  compiler: string
  compilerRevision: string
  excluded: Record<string, number>
  nativeProvenance: {
    files: Evidence[]
    library: { repository: string; revision: string; workingTree: boolean }
    exporter: { repository: string; revision: string; files: Evidence[] }
  }
  claims: unknown
  symbols: Declaration[]
}

const repository = 'libtmux/libtmux-lean'
const roots = new Set(['Tmux', 'Tmux.Pure', 'Tmux.Control', 'Tmux.Proofs'])
const kinds: Record<Kind, SymbolKind> = {
  structure: 'struct', inductive: 'enum', field: 'property', constructor: 'function', theorem: 'function',
  abbrev: 'typealias', def: 'function', opaque: 'constant', instance: 'constant',
}

function check(value: unknown, problem: string): asserts value {
  if (!value) throw new Error(`Invalid Lean artifact: ${problem}`)
}

function strings(xs: unknown): xs is string[] {
  return Array.isArray(xs) && xs.every((x) => typeof x === 'string' && x.length > 0) && new Set(xs).size === xs.length
}

/** Only relative tracked paths can resolve under a selected checkout. */
function inputs(files: Evidence[], required: string[]): Set<string> {
  check(Array.isArray(files), 'absent file inventory')
  const paths = new Set<string>()
  for (const entry of files) {
    check(typeof entry?.path === 'string' && !paths.has(entry.path) && entry.path.split('/').every((part) =>
      /^[\w.-]+$/.test(part) && part !== '.' && part !== '..') && /^[0-9a-f]{64}$/.test(entry.sha256), 'invalid file or digest')
    paths.add(entry.path)
  }
  for (const path of required) check(paths.has(path), `missing input ${path}`)
  return paths
}

/** Preserve the terminal punctuation before the shared route collision check. */
export function leanSlugBasis(id: string): string {
  return id.replace(/\?$/, '-question').replace(/!$/, '-bang')
}

/**
 * The renderer reads compiler output. A string default can contain a public
 * name, and an escaped name can contain a dot, space or question mark.
 */
export function leanNames(text: string) {
  return text.matchAll(/"(?:\\.|[^"\\])*"|(?<![\p{L}\p{M}\p{N}_'.])(?:«[^»]+»|[\p{L}_][\p{L}\p{M}\p{N}_'?!]*)(?:\.(?:«[^»]+»|[\p{L}\p{M}\p{N}_'?!]+))*/gu)
}

/** A prose span can name one declaration, including any escaped components. */
export function isLeanName(text: string): boolean {
  return !text.startsWith('"') && leanNames(text).next().value?.[0] === text
}

/**
 * Link only exported library names from this declaration's dependencies.
 * Reviewed standard types have separate destinations in the pinned manual.
 */
export function leanSpans(raw: string, id: string, targets: ReadonlySet<string>, bound: ReadonlySet<string> = new Set()): NonNullable<Signature['nativeSpans']> {
  check(raw.startsWith(id) && /^[\s.]/.test(raw.slice(id.length)), `wrong declaration text for ${id}`)
  const spans: NonNullable<Signature['nativeSpans']> = [{ text: id, declaration: true }]
  let at = id.length
  for (const match of leanNames(raw)) {
    const text = match[0]
    if (match.index < at || bound.has(text.split('.')[0]!)) continue
    const href = builtinHref('lean', text)
    if (!href && !targets.has(text)) continue
    if (match.index > at) spans.push({ text: raw.slice(at, match.index) })
    spans.push(href ? { text, href } : { text, target: text })
    at = match.index + match[0].length
  }
  if (at < raw.length) spans.push({ text: raw.slice(at) })
  return spans
}

/** Keep argument order, local dependencies, default terms and binder visibility. */
function translate(row: Declaration, byName: Map<string, Declaration>): ApiSymbol {
  const { name: id, namespace, source, signature: sig } = row
  const parent = byName.get(namespace)
  const owned = parent && ['structure', 'inductive', 'abbrev'].includes(parent.kind)
  check(owned || !['field', 'constructor'].includes(row.kind), `unknown parent of ${id}`)
  check(typeof sig?.raw === 'string' && Array.isArray(sig.binders) && strings(sig.universes), `signature of ${id}`)
  const targets = new Set<string>()
  const expression = (value: Expression): string => {
    check(typeof value?.text === 'string' && value.text.length && strings(value.references), `type of ${id}`)
    for (const name of value.references) if (byName.has(name)) targets.add(name)
    return value.text
  }
  const params = sig.binders.map((binder): Param => {
    check(typeof binder?.name === 'string' && binder.name.length &&
      ['explicit', 'implicit', 'strictImplicit', 'instance'].includes(binder.binding) &&
      (binder.default === null || typeof binder.default === 'string'), `binder of ${id}`)
    return { name: binder.name, type: expression(binder.type), leanBinding: binder.binding,
      ...(binder.default === null ? {} : { default: binder.default, optional: true }) }
  })
  const returns = expression(sig.result)
  const [lead, ...rest] = row.doc.split(/\n\n+/)
  const signature: Signature = {
    leanKind: row.kind, raw: sig.raw, params, returns,
    nativeSpans: leanSpans(sig.raw, id, targets, new Set(params.map((param) => param.name))),
    ...(sig.universes.length ? { typeParams: sig.universes } : {}),
    ...(row.kind === 'constructor' ? { methodKind: 'constructor' } : {}),
  }
  return {
    id, name: id.slice(namespace.length + 1), namespace, kind: kinds[row.kind],
    exportedFrom: row.module, namespaceImports: row.imports,
    product: 'core', package: 'libtmux', apiScope: 'exported',
    ...(owned ? { parent: namespace } : {}),
    signatures: [signature], modifiers: row.kind === 'opaque' ? ['opaque'] : [],
    doc: { summary: lead!.replaceAll('\n', ' '), ...(rest.length ? { body: rest.join('\n\n') } : {}) },
    references: [...targets].filter((name) => name !== id).map((target) => ({ target, kind: 'type' })),
    source,
  }
}

/** Compiler builds this reader and the homepage program have been tested with, by version. */
export const reviewedCompilers = new Map([
  ['4.37.0', '8ace68f13a4e75a6379035dc8cb6366221ca8c1d'],
  ['4.37.1', '6be762c4573d467cf3159beda61a8e74cc269a36'],
])

/** Read one native artifact. The generator checks file contents and replays the exporter independently. */
export function extractLeanArtifact(input: unknown, expectedRevision?: string): ApiModel {
  const data = input as Artifact
  check(data?.schema === 'libtmux-lean-api/1' && data.port === 'lean' && data.repo === repository, 'wrong schema, port or repository')
  const { revision, compiler, compilerRevision, excluded, nativeProvenance: proof } = data
  check(/^[a-f0-9]{40}$/.test(revision) && (expectedRevision === undefined || expectedRevision === revision), 'library revision mismatch')
  check(reviewedCompilers.get(compiler) === compilerRevision && compilerRevision !== undefined, 'unreviewed compiler')
  check(proof?.library?.revision === revision && proof.library.repository === repository && proof.library.workingTree === false, 'library identity')
  check(proof.exporter?.repository === repository && /^[a-f0-9]{40}$/.test(proof.exporter.revision), 'exporter identity')
  check(inputs(proof.exporter.files, ['docbuild/Export.lean', 'scripts/Reference.lean']).size === 2, 'unexpected exporter files')
  const files = inputs(proof.files, ['lean-toolchain', 'lakefile.toml', 'Tmux.lean', 'capabilities.json', 'scripts/tmux-versions.txt'])
  check(Array.isArray(data.symbols) && data.symbols.length, 'missing declarations')
  const declarations = new Map<string, Declaration>()
  for (const row of data.symbols) {
    const id = row?.name
    check(typeof id === 'string' && id.startsWith('Tmux.') && !id.startsWith('Tmux.Internal.') &&
      !declarations.has(id) && id.startsWith(`${row.namespace}.`) && Object.hasOwn(kinds, row.kind), `duplicate or invalid name ${id}`)
    check(strings(row.imports) && row.imports.length && row.imports.every((root) => roots.has(root)), `public imports of ${id}`)
    const s = row.source
    check(typeof row.module === 'string' && files.has(s?.file) && s.file === row.module.replaceAll('.', '/') + '.lean' &&
      [s.line, s.column, s.endLine, s.endColumn, s.selectionLine, s.selectionColumn].every((n) => Number.isSafeInteger(n) && n >= 0) &&
      s.line > 0 && s.line <= s.selectionLine && s.selectionLine <= s.endLine &&
      (s.line < s.selectionLine || s.column <= s.selectionColumn) &&
      (s.selectionLine < s.endLine || s.selectionColumn < s.endColumn), `source range of ${id}`)
    check(typeof row.doc === 'string' && row.doc.trim().length, `missing docstring for ${id}`)
    declarations.set(id, row)
  }
  leanRules(data.claims, new Set(declarations.keys()))
  const counts = Object.values(excluded)
  check(counts.length && counts.every((n) => Number.isSafeInteger(n) && n >= 0), 'exclusion counts')
  return {
    port: 'lean', repo: repository, revision, extractor: `Lean ${compiler} · libtmux-lean-api/1`,
    nativeProvenance: { ...proof, exporter: { ...proof.exporter, compiler, compilerRevision, excluded } },
    sources: [{ product: 'core', package: 'libtmux', repo: repository, revision, extractedRevision: revision }],
    pruned: { kept: declarations.size, dropped: counts.reduce((a, b) => a + b, 0), rules: Object.keys(excluded) },
    symbols: data.symbols.map((row) => translate(row, declarations)),
  }
}
