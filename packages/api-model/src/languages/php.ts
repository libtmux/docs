import { createHash } from 'node:crypto'
import type { ApiModel, ApiSymbol } from '../model.ts'

const repository = 'libtmux/libtmux-php'
const producerPath = 'scripts/site/export.php'
const sha = /^[a-f0-9]{40}$/
const digest = /^[a-f0-9]{64}$/
const kinds = new Set(['class', 'interface', 'enum', 'trait', 'exception', 'method', 'property', 'constant'])
const object = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
function requireValue(value: unknown, reason: string): asserts value {
  if (!value) throw new Error(`Invalid PHP native document: ${reason}`)
}
const validPath = (file: unknown): file is string => typeof file === 'string' &&
  (file === 'capabilities.json' || /^(?:src|examples|docs)\/[A-Za-z0-9_./-]+$/.test(file)
    && !file.split('/').some((part) => !part || part === '.' || part === '..'))

/** Accept identities, headers, fields and source positions from the selected PHP export. */
export function extractPhp(input: unknown, head: string): ApiModel {
  requireValue(object(input) && input.schema === 1 && input.repository === repository, 'schema or repository')
  requireValue(sha.test(head) && input.revision === head, 'selected revision')
  const exporter = input.exporter
  requireValue(object(exporter) && exporter.path === producerPath && sha.test(String(exporter.revision))
    && digest.test(String(exporter.sha256)) && /^8\.\d+\.\d+/.test(String(exporter.php)), 'exporter identity')
  const sources = input.sources
  requireValue(object(sources) && Array.isArray(input.inputs), 'source map')
  const paths = new Set<string>()
  const files = input.inputs.map((file: unknown) => {
    requireValue(object(file) && validPath(file.path) && !paths.has(file.path), 'duplicate or unsafe input path')
    const content = sources[file.path]
    requireValue(typeof content === 'string' && typeof file.sha256 === 'string'
      && createHash('sha256').update(content).digest('hex') === file.sha256, `input contents ${file.path}`)
    paths.add(file.path)
    return { path: file.path, sha256: file.sha256 }
  })
  requireValue(Object.keys(sources).length === paths.size && ['src/Format/Catalogue.php', 'docs/fields.md', 'examples/recipes.json'].every((path) => paths.has(path)), 'source coverage')
  requireValue(Array.isArray(input.symbols) && input.symbols.length, 'declaration list')
  const ids = new Set<string>()
  const anchors = new Set<string>()
  const symbols = input.symbols.map((s: unknown) => {
    requireValue(object(s) && typeof s.id === 'string' && /^LibTmux\\/.test(s.id) && s.publicId === s.id
      && !ids.has(s.id) && typeof s.name === 'string' && kinds.has(String(s.kind)), 'duplicate or invalid declaration')
    requireValue(s.package === repository && s.product === 'core' && typeof s.anchor === 'string'
      && /^[a-z0-9-]+$/.test(s.anchor) && !anchors.has(s.anchor) && Array.isArray(s.modifiers), `identity ${s.id}`)
    requireValue(object(s.source) && validPath(s.source.file) && paths.has(s.source.file), `source path ${s.id}`)
    const content = String(sources[s.source.file])
    const line = s.source.line
    requireValue(typeof line === 'number' && Number.isInteger(line) && line >= 1 && line <= content.split('\n').length, `source line ${s.id}`)
    requireValue(Array.isArray(s.signatures) && s.signatures.length === 1 && object(s.signatures[0])
      && typeof s.signatures[0].raw === 'string' && s.signatures[0].raw.trim() && Array.isArray(s.signatures[0].params), `signature ${s.id}`)
    requireValue(content.includes(s.signatures[0].raw) && content.split('\n')[line - 1].includes(s.name), `source spelling or declaration line ${s.id}`)
    for (const p of s.signatures[0].params) requireValue(object(p) && typeof p.name === 'string'
      && s.signatures[0].raw.includes(`$${p.name}`), `parameter ${s.id}`)
    ids.add(s.id)
    anchors.add(s.anchor)
    const symbol = s as unknown as ApiSymbol & { anchor: string; documentedBy?: string; fieldGuideAnchor?: string }
    const sig = symbol.signatures[0]
    // A signature starts at its declaration, so only its later lines carry the class's indentation: the last line's.
    const margin = '\n' + (/\n( *).*$/.exec(sig.raw!)?.[1] ?? '')
    for (const ref of sig.references ?? []) {
      const removed = (margin.length - 1) * (sig.raw!.slice(0, ref.start).split(margin).length - 1)
      ref.start -= removed
      ref.end -= removed
    }
    const header = sig.raw = sig.raw!.replaceAll(margin, '\n')
    const params = new Map(sig.params.map((p, i) => [p.name, i]))
    sig.nativeSyntax = []
    for (const word of header.matchAll(/\$?[A-Za-z_][A-Za-z0-9_]*/g)) {
      const spelling = word[0]
      const start = word.index!
      const end = start + spelling.length
      const parameter = spelling.startsWith('$') ? params.get(spelling.slice(1)) : undefined
      if (parameter !== undefined) sig.nativeSyntax.push({ start, end, kind: 'parameter', parameter })
      else if (spelling === symbol.name || (symbol.kind === 'property' && spelling === '$' + symbol.name)) {
        sig.nativeSyntax.push({ start, end, kind: 'name' })
      }
    }
    return symbol
  })
  for (const symbol of symbols) {
    requireValue(!symbol.parent || ids.has(symbol.parent), `missing parent ${symbol.id}`)
    for (const ref of [...(symbol.references ?? []), ...(symbol.signatures[0].references ?? [])]) {
      requireValue(ids.has(ref.target), `missing referenced type ${ref.target}`)
    }
  }
  requireValue(typeof sources['docs/api.md'] === 'string', 'package reference input')
  const documented = [...sources['docs/api.md'].matchAll(/<a id="([a-z0-9-]+)"><\/a>/g)].map((match) => match[1])
  requireValue(documented.length === anchors.size && documented.every((id) => anchors.has(id)), 'package reference coverage')
  requireValue(Array.isArray(input.fields) && input.fields.length, 'catalogue')
  const fieldIds = new Set<string>()
  const fields = new Set([...String(sources['docs/fields.md']).matchAll(/id="(field-[a-z0-9-]+)"/g)].map((match) => match[1]))
  for (const field of input.fields) {
    requireValue(object(field) && typeof field.id === 'string' && ids.has(field.id) && !fieldIds.has(field.id)
      && typeof field.anchor === 'string' && fields.delete(field.anchor)
      && symbols.find((s) => s.id === field.id)?.fieldGuideAnchor === field.anchor, 'catalogue field mapping')
    fieldIds.add(field.id)
  }
  requireValue(fields.size === 0 && symbols.every((s) => !s.fieldGuideAnchor || fieldIds.has(s.id)), 'catalogue coverage')
  // The field guide links each field to its declaration, so the model does not carry the way back, and no page shows
  // which interface a method's text came from. `anchor` stays: guides link to the package's own reference by it.
  for (const symbol of symbols) {
    delete symbol.documentedBy
    delete symbol.fieldGuideAnchor
  }
  return { port: 'php', extractor: 'php-reflection-tokenizer/1', repo: repository, revision: head, symbols,
    sources: [{ product: 'core', package: repository, repo: repository, revision: head }],
    nativeProvenance: { files, exporter, library: { repository, revision: head, workingTree: false } } }
}
