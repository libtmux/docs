/**
 * A library that offers one interface as several clients, such as Rust's
 * blocking and Tokio clients: which client a symbol belongs to, its twin in
 * the other client, how the two differ, and which Cargo features it needs.
 *
 * Paths key on the public id, the path a reader imports
 * (`libtmux::tokio::Server`) rather than the declaring module
 * (`libtmux::tokio::server::Server`). A port opts in through
 * `Port.clientModes`; nothing here guesses a client from a name.
 */
import type { ApiModel, ApiSymbol } from '@libtmux/api-model'
import { qualifiedNameOf } from '@libtmux/api-model/modules'
import type { ClientMode, ClientModes } from './ports'

const publicPath = (symbol: ApiSymbol) => (symbol.publicId ?? symbol.id).split('.')

/** Every page asks the same model, so its lookups are built once. */
interface ModelIndex { byPublic: Map<string, ApiSymbol>; members: Map<string, ApiSymbol[]> }
const indexes = new WeakMap<ApiModel, ModelIndex>()
const indexOf = (model: ApiModel): ModelIndex => {
  let index = indexes.get(model)
  if (!index) {
    index = { byPublic: new Map(), members: new Map() }
    for (const symbol of model.symbols) {
      index.byPublic.set(symbol.publicId ?? symbol.id, symbol)
      if (symbol.parent) index.members.set(symbol.parent, [...index.members.get(symbol.parent) ?? [], symbol])
    }
    indexes.set(model, index)
  }
  return index
}

/** The client a symbol belongs to, from the segment after the crate; a shared type belongs to none. */
export const clientOf = (modes: ClientModes, symbol: ApiSymbol): ClientMode | undefined => {
  const [crate, segment] = publicPath(symbol)
  return crate === modes.crate ? modes.clients.find((client) => client.id === segment) : undefined
}

/** Whether a symbol is the crate's own, the crate whose features the build menu offers. */
export const inCrate = (modes: ClientModes, symbol: ApiSymbol) => publicPath(symbol)[0] === modes.crate

export interface Twin { client: ClientMode; symbol?: ApiSymbol }

/** The same public path in each other client, with the symbol when that client has one. */
export const twinsOf = (modes: ClientModes, model: ApiModel, symbol: ApiSymbol): Twin[] => {
  const own = clientOf(modes, symbol)
  if (!own) return []
  const [crate, , ...rest] = publicPath(symbol)
  const { byPublic } = indexOf(model)
  return modes.clients.filter((client) => client.id !== own.id)
    .map((client) => ({ client, symbol: byPublic.get([crate, client.id, ...rest].join('.')) }))
}

/** `libtmux::tokio::Server`: the path a reader writes in a `use` line. */
export const rustPublicPath = (symbol: ApiSymbol) => publicPath(symbol).join('::')

/** A client's symbol is named by the path a reader imports, as its own page names it; any other keeps its qualified name. */
export const readerName = (modes: ClientModes | undefined, symbol: ApiSymbol) =>
  modes && clientOf(modes, symbol) ? rustPublicPath(symbol) : qualifiedNameOf(symbol)

/** The segments of a path that name modules: not the symbol itself, nor the type that owns it. */
const modulePath = (path: string[], symbol: ApiSymbol) => path.slice(0, symbol.parent ? -2 : -1)

/** The module a symbol is declared in, when it differs from the one it is imported through. */
export const declaringModule = (symbol: ApiSymbol) => {
  const declared = modulePath(symbol.id.split('.'), symbol).join('::')
  const imported = modulePath(publicPath(symbol), symbol).join('::')
  return declared && declared !== imported ? declared : undefined
}

/**
 * A signature reduced to its types: no attributes, visibility, `async`,
 * module paths, parameter names or layout. Twins that differ only in those
 * compare equal; another return or error type still shows.
 */
const typesOnly = (symbol: ApiSymbol) =>
  (symbol.signatures?.[0]?.raw ?? '')
    .replace(/#\[[^\]]*\]\s*/g, '')
    .replace(/\bpub(\([^)]*\))?\s+/g, '')
    .replace(/\basync\s+/g, '')
    .replace(/\b(?:[a-z_][a-z0-9_]*::)+/g, '')
    .replace(/\b[a-z_][a-z0-9_]*\s*:(?!:)\s*/g, '')
    .replace(/\s+/g, '')
    .replace(/,([)>\]])/g, '$1')

/** Only the error in a returned Result can stand for the client's usual error. */
function resultError(types: string): string | undefined {
  const arrow = types.lastIndexOf(')->')
  return arrow < 0 ? undefined : /^Result<.+,(ObjectError|OperationError|Error)>$/.exec(types.slice(arrow + 3))?.[1]
}

export interface MemberDiffRow {
  name: string
  here?: ApiSymbol
  there?: ApiSymbol
  /** `async` on one side only. */
  async: boolean
  /** A difference beyond `async`: another return or error type, or other parameters. */
  shape: boolean
}

export interface MemberDiff {
  shared: number
  onlyHere: MemberDiffRow[]
  onlyThere: MemberDiffRow[]
  /** Shared members whose only difference is `async`. */
  asyncOnly: number
  /** Repeated changes to the Result error, possibly alongside `async`. */
  errorChanges: { here: string; there: string; count: number }[]
  /** Shared members with other changes to the signature. */
  reshaped: MemberDiffRow[]
}

const isAsync = (symbol?: ApiSymbol) => Boolean(symbol?.modifiers?.includes('async'))

/** How a type's members line up with its twin's, by member name. */
export const memberDiff = (model: ApiModel, owner: ApiSymbol, twin: ApiSymbol): MemberDiff => {
  const { members } = indexOf(model)
  const named = (type: ApiSymbol) => new Map((members.get(type.id) ?? []).map((member) => [member.name, member]))
  const here = named(owner)
  const there = named(twin)
  const onlyHere: MemberDiffRow[] = []
  const reshaped: MemberDiffRow[] = []
  const errorChanges: MemberDiff['errorChanges'] = []
  let shared = 0
  let asyncOnly = 0
  for (const [name, member] of here) {
    const other = there.get(name)
    if (!other) { onlyHere.push({ name, here: member, async: false, shape: false }); continue }
    shared++
    const asyncDiffers = isAsync(member) !== isAsync(other)
    const left = typesOnly(member)
    const right = typesOnly(other)
    if (left === right) {
      if (asyncDiffers) asyncOnly++
      continue
    }
    const from = resultError(left)
    const to = resultError(right)
    if (from && to && left.slice(0, -from.length - 1) === right.slice(0, -to.length - 1)) {
      const pair = errorChanges.find((change) => change.here === from && change.there === to)
      if (pair) pair.count++
      else errorChanges.push({ here: from, there: to, count: 1 })
      continue
    }
    reshaped.push({ name, here: member, there: other, async: asyncDiffers, shape: true })
  }
  const onlyThere = [...there].filter(([name]) => !here.has(name)).map(([name, member]) => ({ name, there: member, async: false, shape: false }))
  const byName = (a: MemberDiffRow, b: MemberDiffRow) => a.name.localeCompare(b.name, 'en')
  return { shared, onlyHere: onlyHere.sort(byName), onlyThere: onlyThere.sort(byName), asyncOnly, errorChanges, reshaped: reshaped.sort(byName) }
}

function signatureTokens(symbol?: ApiSymbol) {
  const raw = (symbol?.signatures?.[0]?.raw ?? symbol?.name ?? '')
    .replace(/^(?:#\[[^\]]*\]\s*)+/, '').replace(/^pub(\([^)]*\))?\s+/, '')
    .replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/, \)/g, ')')
  return (raw.match(/\w+|::|->|./gu) ?? []).map((text) => ({ text, changed: false }))
}

/** Align whole tokens so an inserted `async` leaves the rest of the signature in step. */
export function comparisonTokens(row: MemberDiffRow) {
  const left = signatureTokens(row.here)
  const right = signatureTokens(row.there)
  if (!row.shape) return { here: left, there: right }

  // Length of the longest common subsequence from each pair of positions.
  const common = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1))
  for (let i = left.length - 1; i >= 0; i--) {
    for (let j = right.length - 1; j >= 0; j--) {
      common[i][j] = left[i].text === right[j].text
        ? 1 + common[i + 1][j + 1] : Math.max(common[i + 1][j], common[i][j + 1])
    }
  }
  let i = 0
  let j = 0
  while (i < left.length || j < right.length) {
    if (left[i]?.text === right[j]?.text) { i++; j++ }
    else if (j === right.length || (i < left.length && common[i + 1][j] >= common[i][j + 1])) left[i++].changed = true
    else right[j++].changed = true
  }
  return { here: left, there: right }
}

/** The text inside the parenthesis that opens at `open`, skipping strings. */
const inside = (text: string, open: number) => {
  let depth = 0
  let quoted = false
  for (let at = open; at < text.length; at++) {
    const char = text[at]
    if (quoted) {
      if (char === '\\') at++
      else if (char === '"') quoted = false
    } else if (char === '"') quoted = true
    else if (char === '(') depth++
    else if (char === ')' && --depth === 0) return text.slice(open + 1, at)
  }
  return ''
}

/** The comma-separated terms of a `cfg` expression, outside any nested parenthesis. */
const terms = (text: string) => {
  const found: string[] = []
  let depth = 0
  let start = 0
  for (let at = 0; at < text.length; at++) {
    if (text[at] === '(') depth++
    else if (text[at] === ')') depth--
    else if (text[at] === ',' && depth === 0) { found.push(text.slice(start, at)); start = at + 1 }
  }
  return [...found, text.slice(start)]
}

/**
 * The features a `cfg` expression requires: a lone `feature = "x"`, or those
 * inside `all(...)`. `any(...)` and `not(...)` require none, so
 * `#[cfg(any(test, feature = "x"))]` is not "needs x".
 */
const cfgRequires = (expression: string): string[] => {
  const text = expression.trim()
  const feature = /^feature\s*=\s*"([^"]+)"$/.exec(text)
  if (feature) return [feature[1]!]
  const all = /^all\s*\(/.exec(text)
  return all ? terms(inside(text, all[0].length - 1)).flatMap(cfgRequires) : []
}

/** A change beyond `async` warrants a comparison, even when one sentence covers it. */
export const hasComparisonRows = (diff: MemberDiff) => diff.onlyHere.length + diff.onlyThere.length + diff.reshaped.length + diff.errorChanges.length > 0

/**
 * The Cargo features a symbol needs: its client's, the feature behind any
 * module on its path, and an item-level `#[cfg(...)]` that requires one.
 * Defaults are included; `extraFeatures` leaves them out.
 */
export const requiredFeatures = (modes: ClientModes, symbol: ApiSymbol): string[] => {
  const features = new Set<string>()
  const client = clientOf(modes, symbol)
  if (client) features.add(client.feature)
  const [crate, ...rest] = publicPath(symbol)
  if (crate === modes.crate) {
    for (const segment of modulePath(rest, symbol)) {
      if (modes.moduleFeatures[segment]) features.add(modes.moduleFeatures[segment])
    }
  }
  for (const signature of symbol.signatures ?? []) {
    const raw = signature.raw ?? ''
    for (const attribute of raw.matchAll(/#\[cfg\(/g)) {
      for (const feature of cfgRequires(inside(raw, attribute.index + attribute[0].length - 1))) features.add(feature)
    }
  }
  return [...features]
}

/** The features beyond a plain dependency's that a symbol needs. */
export const extraFeatures = (modes: ClientModes, symbol: ApiSymbol) =>
  requiredFeatures(modes, symbol).filter((feature) => !modes.defaultFeatures.includes(feature))

/**
 * The features a member's row dims by: what it needs beyond its page's own, that a build can turn on.
 * A hidden feature (`test-support`, `conformance`) is named on the row but never dims it, since no build in the menu has it.
 */
export const dimmedBy = (modes: ClientModes, symbol: ApiSymbol, pageFeatures: string[]) =>
  extraFeatures(modes, symbol).filter((feature) => !pageFeatures.includes(feature) && !modes.hiddenFeatures.includes(feature))

/** The crate that carries the clients is the source whose features name one. */
const clientSource = (modes: ClientModes, model: ApiModel) => (model.sources ?? []).find((source) =>
  source.features?.some((feature) => modes.clients.some((client) => client.feature === feature)))

/** The features a reader can turn on in the build menu, in the manifest's order. */
export const menuFeatures = (modes: ClientModes, model: ApiModel): string[] =>
  (clientSource(modes, model)?.features ?? []).filter((feature) => !modes.hiddenFeatures.includes(feature))

/** The crate's version as a dependency line writes it: major and minor. */
export const crateVersion = (modes: ClientModes, model: ApiModel): string =>
  (clientSource(modes, model)?.version ?? '').split('.').slice(0, 2).join('.')
