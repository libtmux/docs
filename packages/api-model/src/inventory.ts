import { closeSync, openSync, writeSync } from 'node:fs'
import { gunzipSync, inflateSync, deflateSync } from 'node:zlib'
import type { ApiModelBase, ApiSymbol, PortSlug, SymbolKind } from './model.ts'
import { qualifiedNameOf } from './modules.ts'

/**
 * Entries of a Sphinx inventory that name something other than an API symbol:
 * a page of the manual, a command-line option, a pdb command, an environment
 * variable, a bytecode opcode, a monitoring event or a grammar token. A code
 * span that happens to spell one (`ps`, `run`, `index`) is not a reference to
 * it, so a lookup never answers with one.
 */
export const NON_SYMBOL_ROLES: ReadonlySet<string> = new Set([
  'std:doc', 'std:cmdoption', 'std:pdbcommand', 'std:envvar', 'std:opcode', 'std:monitoring-event', 'std:token',
])

/** Whether an entry can be the destination of a name in code. */
export const isSymbolEntry = (entry: { type: string }): boolean => !NON_SYMBOL_ROLES.has(entry.type)

/**
 * The entries of one inventory that can be the destination of a name in code.
 *
 * An inventory that documents a language in a domain of its own (CPython's
 * `py:`, Julia's `jl:`) keeps its symbols there, and its `std:` entries are
 * the manual: headings, glossary terms, pages. `search` and `default` are
 * labels of CPython's manual, not functions. An inventory with no such domain,
 * as our own JDK one, writes its symbols as `std:label`, so those stay.
 */
export function symbolEntries<T extends { type: string }>(entries: T[]): T[] {
  const language = entries.some((entry) => !entry.type.startsWith('std:'))
  return entries.filter((entry) => isSymbolEntry(entry) && !(language && entry.type.startsWith('std:')))
}

/** Sphinx v2 uses object types in records; roles resolve those types. */
const DOMAIN: Record<PortSlug, string> = {
  perl: 'std',
  raku: 'std',
  php: 'std',
  py: 'py',
  ruby: 'std',
  lua: 'std',
  powershell: 'std',
  julia: 'std',
  elixir: 'std',
  haskell: 'std',
  lean: 'std',
  lisp: 'std',
  erlang: 'std',
  cxx: 'cpp',
  ts: 'js',
  rs: 'std',
  go: 'std',
  java: 'std',
  clojure: 'std',
  kotlin: 'std',
  scala: 'std',
  fsharp: 'std',
  ocaml: 'std',
  csharp: 'std',
  swift: 'std',
}

const PY_TYPE: Partial<Record<SymbolKind, string>> = {
  module: 'module',
  class: 'class',
  exception: 'exception',
  function: 'function',
  method: 'method',
  property: 'attribute',
  attribute: 'attribute',
  constant: 'data',
  typealias: 'data',
  interface: 'class',
  struct: 'class',
  enum: 'class',
  trait: 'class',
}

const CPP_TYPE: Partial<Record<SymbolKind, string>> = {
  class: 'class',
  struct: 'class',
  union: 'union',
  interface: 'class',
  enum: 'enum',
  function: 'function',
  method: 'function',
  attribute: 'member',
  property: 'member',
  constant: 'member',
  typealias: 'type',
}

const JS_TYPE: Partial<Record<SymbolKind, string>> = {
  class: 'class',
  interface: 'class',
  function: 'function',
  method: 'method',
  property: 'attribute',
  attribute: 'attribute',
  constant: 'data',
  module: 'module',
  enum: 'class',
  struct: 'class',
  typealias: 'data',
}

const C_TYPE: Partial<Record<SymbolKind, string>> = {
  struct: 'struct', union: 'union', enum: 'enum', function: 'function',
  typealias: 'type', attribute: 'var', constant: 'var',
}

function objectTypeFor(language: string, kind: SymbolKind): string {
  const domain = language === 'c' ? 'c' : DOMAIN[language as PortSlug] ?? 'std'
  const table = domain === 'py' ? PY_TYPE : domain === 'cpp' ? CPP_TYPE : domain === 'js' ? JS_TYPE : domain === 'c' ? C_TYPE : undefined
  // `std:label` is the honest home for a language Sphinx has no domain for.
  const type = table?.[kind]
  return type ? `${domain}:${type}` : 'std:label'
}

/** Built-in Sphinx object type, which can differ from the role's spelling. */
export function inventoryType(symbol: ApiSymbol, language: string, parentKind?: SymbolKind): string {
  if (language === 'c') {
    if (symbol.modifiers.includes('macro')) return 'c:macro'
    if (symbol.kind === 'constant' && parentKind === 'enum') return 'c:enumerator'
    if (symbol.parent && ['attribute', 'property'].includes(symbol.kind)) return 'c:member'
  }
  if (language === 'cxx' && symbol.kind === 'constant' && parentKind === 'enum') return 'cpp:enumerator'
  return objectTypeFor(language, symbol.kind)
}

export interface InventoryEntry {
  name: string
  /** `py:class`, `std:label`, … */
  type: string
  priority: number
  /** Relative to the inventory's own base URL. */
  uri: string
  dispname: string
  /** The kind of the symbol an entry made from a model names; an objects.inv entry has none. */
  kind?: SymbolKind
}

export interface InventoryOptions {
  project: string
  version: string
  /** Where a symbol's page lives, relative to the inventory's base URL. */
  uriFor: (symbol: ApiSymbol) => string
}

const BUILTIN_TYPES = new Set([
  ...['label', 'doc', 'term', 'token', 'envvar', 'cmdoption', 'confval'].map((type) => `std:${type}`),
  ...['module', 'class', 'exception', 'function', 'method', 'attribute', 'data'].map((type) => `py:${type}`),
  ...['class', 'union', 'enum', 'enumerator', 'function', 'member', 'type', 'concept'].map((type) => `cpp:${type}`),
  ...['module', 'class', 'function', 'method', 'attribute', 'data'].map((type) => `js:${type}`),
  ...['struct', 'union', 'enum', 'enumerator', 'function', 'member', 'var', 'type', 'macro'].map((type) => `c:${type}`),
])

/**
 * Write `{ ...header, targets }` to `file` with the bytes `JSON.stringify` gives it, and a newline, one target at a time.
 * The site-wide catalog of every port's targets is longer than the longest string V8 can hold, so it cannot be
 * stringified whole.
 */
export function writeTargetCatalog(file: string, header: Record<string, unknown>, targets: Iterable<object>): void {
  const head = JSON.stringify(header)
  const descriptor = openSync(file, 'w')
  try {
    let chunk = `${head.slice(0, -1)}${head === '{}' ? '' : ','}"targets":[`
    let first = true
    for (const target of targets) {
      chunk += `${first ? '' : ','}${JSON.stringify(target)}`
      first = false
      if (chunk.length >= 1 << 22) {
        writeSync(descriptor, chunk)
        chunk = ''
      }
    }
    writeSync(descriptor, `${chunk}]}\n`)
  } finally {
    closeSync(descriptor)
  }
}

type CatalogTarget = Record<string, unknown>

const TARGETS_KEY = Buffer.from('"targets":[')
const QUOTE = 0x22
const BACKSLASH = 0x5c
const COMMA = 0x2c
const OPEN_BRACE = 0x7b
const CLOSE_BRACE = 0x7d
const OPEN_BRACKET = 0x5b
const CLOSE_BRACKET = 0x5d

const isTarget = (value: unknown): value is CatalogTarget => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * Parse a target catalog from its bytes, keeping the targets `keep` accepts.
 *
 * A catalog laid out as `writeTargetCatalog` writes it is read one target at a time, without decoding the whole
 * buffer: the site-wide catalog is longer than the longest string V8 can build. That layout is compact JSON whose
 * header members come first and whose `targets` array, holding only objects, is the last member. Any other layout is
 * parsed whole with `JSON.parse`, so text that is not JSON is rejected as `JSON.parse` rejects it. A catalog without
 * `targets` has none.
 *
 * @throws {SyntaxError} When the catalog, or one of its targets, is not valid JSON.
 * @throws {TypeError} When the catalog is not an object, or `targets` is not an array of objects.
 */
export function parseTargetCatalog(bytes: Buffer, keep: (target: CatalogTarget) => boolean = () => true): Record<string, unknown> & { targets: CatalogTarget[] } {
  const whole = () => {
    const catalog: unknown = JSON.parse(bytes.toString())
    if (!isTarget(catalog)) throw new TypeError('Target catalog: the catalog is not a JSON object')
    const targets = 'targets' in catalog ? catalog.targets : []
    if (!Array.isArray(targets) || !targets.every(isTarget)) throw new TypeError('Target catalog: targets is not an array of objects')
    return { ...catalog, targets: targets.filter(keep) }
  }
  const start = bytes.indexOf(TARGETS_KEY)
  if (start < 0) return whole()
  // The match can be inside a nested object or inside a string, as in `{"x\"targets":[1]}`. The header bytes before
  // it then do not close into an object with the key appended.
  const prefix = bytes.subarray(0, start).toString()
  let header: Record<string, unknown>
  try {
    header = JSON.parse(`${prefix}"targets":[]}`)
  } catch {
    return whole()
  }
  const targets: CatalogTarget[] = []
  let depth = 0
  let from = -1
  let count = 0
  let inString = false
  let escaped = false
  let index = start + TARGETS_KEY.length
  // Where the bytes after the previous target begin: only one comma may follow it.
  let gap = index
  const separated = (end: number) => end - gap === (count ? 1 : 0) && (!count || bytes[gap] === COMMA)
  // UTF-8 continuation bytes are all above 0x7f, so these ASCII delimiters are never part of another character.
  for (; index < bytes.length; index++) {
    const byte = bytes[index]
    if (inString) {
      if (escaped) escaped = false
      else if (byte === BACKSLASH) escaped = true
      else if (byte === QUOTE) inString = false
    } else if (byte === QUOTE) {
      if (depth === 0) return whole()
      inString = true
    } else if (byte === OPEN_BRACE || byte === OPEN_BRACKET) {
      if (depth === 0) {
        if (byte !== OPEN_BRACE || !separated(index)) return whole()
        from = index
      }
      depth++
    } else if (byte === CLOSE_BRACE || byte === CLOSE_BRACKET) {
      if (depth === 0) {
        if (byte !== CLOSE_BRACKET || index !== gap) return whole()
        break
      }
      if (--depth === 0) {
        let target: CatalogTarget
        try {
          target = JSON.parse(bytes.subarray(from, index + 1).toString())
        } catch (error) {
          throw new SyntaxError(`Target catalog: invalid target at byte ${from}: ${(error as Error).message}`)
        }
        if (keep(target)) targets.push(target)
        count++
        gap = index + 1
      }
    }
  }
  // JSON allows only space, tab, line feed and carriage return after the closing brace.
  if (index === bytes.length || !/^\]\}[ \t\n\r]*$/.test(bytes.subarray(index).toString())) return whole()
  return { ...header, targets }
}

/** Serialize records understood by an unextended Sphinx installation. */
export function writeInventoryEntries(entries: readonly InventoryEntry[], options: Pick<InventoryOptions, 'project' | 'version'> & { legacyCaseSensitiveLabels?: boolean }): Buffer {
  const header = '# Sphinx inventory version 2\n' +
    `# Project: ${escape(options.project)}\n# Version: ${escape(options.version)}\n` +
    '# The remainder of this file is compressed using zlib.\n'
  const seen = new Set<string>()
  const lines = [...entries].sort((a, b) => compare(`${a.type}\0${a.name}`, `${b.type}\0${b.name}`)).map((entry) => {
    const { name, type, priority, dispname } = entry
    if (!name || /[\r\n\t]/.test(name) || /[\r\n]/.test(dispname)) throw new Error(`objects.inv: invalid record text: ${name}`)
    if (!BUILTIN_TYPES.has(type)) throw new Error(`objects.inv: unsupported object type: ${type}`)
    if (!Number.isInteger(priority)) throw new Error(`objects.inv: invalid priority: ${priority}`)
    if (/\s/.test(entry.uri)) throw new Error(`objects.inv: invalid URI: ${entry.uri}`)
    const key = `${type}\0${!options.legacyCaseSensitiveLabels && (type === 'std:label' || type === 'std:term') ? name.toLowerCase() : name}`
    if (seen.has(key)) throw new Error(`objects.inv: duplicate reference: ${type} ${name}`)
    seen.add(key)
    // A terminal dollar is substitution syntax even when it is a literal URI byte.
    let uri = entry.uri.replace(/\$$/, '%24')
    if (entry.uri.endsWith(`#${name}`) && !name.endsWith('$')) uri = `${entry.uri.slice(0, -name.length)}$`
    return `${name} ${type} ${priority} ${uri} ${dispname === name || !dispname.trim() ? '-' : dispname}\n`
  })
  return Buffer.concat([Buffer.from(header), deflateSync(Buffer.from(lines.join('')), { level: 9 })])
}

const compare = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0

/** Serialise a model as `objects.inv` bytes. */
export function writeInventory(model: ApiModelBase & { port?: string; language?: string }, options: InventoryOptions): Buffer {
  const entries: InventoryEntry[] = []
  const parentKinds = new Map(model.symbols.map((symbol) => [symbol.id, symbol.kind]))
  const symbolRole = (symbol: ApiSymbol) => inventoryType(symbol, model.language ?? model.port ?? '', symbol.parent ? parentKinds.get(symbol.parent) : undefined)
  const cName = (symbol: ApiSymbol) => symbolRole(symbol) === 'c:enumerator' ? symbol.name : qualifiedNameOf(symbol)
  const spellings = new Map<string, number>()
  if (model.language === 'c') for (const symbol of model.symbols) {
    const key = `${symbolRole(symbol)}:${cName(symbol)}`
    spellings.set(key, (spellings.get(key) ?? 0) + 1)
  }
  // Sorted, so the file is byte-stable across runs and a diff means a real
  // change rather than a map iteration order.
  const sorted = [...model.symbols].sort((a, b) =>
    (a.publicId ?? a.id).localeCompare(b.publicId ?? b.id),
  )
  for (const symbol of sorted) {
    const role = symbolRole(symbol)
    const spelling = cName(symbol)
    // Sphinx consumers ask for C spellings, not our declaration IDs. A
    // duplicated file-local name or an anonymous type keeps its scoped ID.
    const name = model.language === 'c' && !/\s/.test(spelling) && spellings.get(`${role}:${spelling}`) === 1
      ? spelling : symbol.publicId ?? symbol.id
    // Legacy model exports require declaration IDs. Spaces usually mean an
    // extractor captured a field initializer or a type expression as its name.
    if (/\s/.test(name)) {
      throw new Error(
        `objects.inv: symbol name contains whitespace and cannot be serialised: ${JSON.stringify(name)}. ` +
          'This is an extractor bug — a name should never contain a space.',
      )
    }
    entries.push({ name, type: role, priority: 1, uri: options.uriFor(symbol), dispname: qualifiedNameOf(symbol) })
  }
  return writeInventoryEntries(entries, { ...options, legacyCaseSensitiveLabels: true })
}

const escape = (s: string): string => s.replace(/\s+/g, ' ')

/**
 * Parse `objects.inv` bytes.
 *
 * Accepts both zlib and gzip bodies: some mirrors serve the file
 * content-encoded and a naive fetch hands you the gzip wrapper.
 */
export function readInventory(buffer: Buffer): {
  project: string
  version: string
  entries: InventoryEntry[]
} {
  const text = buffer.toString('latin1')
  const headerEnd = nthIndexOf(text, '\n', 4)
  if (!text.startsWith('# Sphinx inventory version 2')) {
    throw new Error('objects.inv: not a version 2 inventory')
  }
  const header = text.slice(0, headerEnd).split('\n')
  const project = header[1]?.replace(/^# Project:\s*/, '') ?? ''
  const version = header[2]?.replace(/^# Version:\s*/, '') ?? ''

  const body = buffer.subarray(headerEnd + 1)
  const raw = body[0] === 0x1f && body[1] === 0x8b ? gunzipSync(body) : inflateSync(body)

  const entries: InventoryEntry[] = []
  // Sphinx's own pattern. Names may contain spaces; the uri may not.
  const record = /^(.+?)\s+(\S+)\s+(-?\d+)\s+?(\S*)\s+(.*)$/
  for (const line of raw.toString('utf8').split('\n')) {
    const m = record.exec(line.trimEnd())
    if (!m) continue
    const [, name, type, priority, uri, dispname] = m
    if (!type.includes(':')) continue
    entries.push({
      name,
      type,
      priority: Number(priority),
      // `#$` expands back to the object's own name.
      uri: uri.endsWith('$') ? uri.slice(0, -1) + name : uri,
      dispname: dispname === '-' ? name : dispname,
    })
  }
  return { project, version, entries }
}

function nthIndexOf(text: string, needle: string, n: number): number {
  let index = -1
  for (let i = 0; i < n; i++) {
    index = text.indexOf(needle, index + 1)
    if (index === -1) return text.length
  }
  return index
}
