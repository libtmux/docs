/**
 * Locate sends inside the public Lean definitions identified by the compiler.
 * Only a literal at the dispatcher's command position counts. Calls through
 * schemas, plans or typed builders need reviewed evidence in claims.json.
 */
import { createHash } from 'node:crypto'
import { tokenize } from './tmux-usage-lexical.mjs'

/** Argument prefixes of direct dispatches. A null slot accepts one identifier. */
const dispatchers = {
  execute: [null, null, '#', '[', '#', '['],
  targetUnit: [null, null],
  listing: ['#', '['],
}

/** Match only complete token sequences. A quoted command in a diagnostic never starts a call. */
function literalAt(tokens, at) {
  const token = tokens[at]
  if (token.t !== 'id' || !Object.hasOwn(dispatchers, token.v)) return
  const before = dispatchers[token.v]
  if (!before.every((value, n) => {
    const next = tokens[at + n + 1]
    return value === null ? next?.t === 'id' : next?.t === 'sym' && next.v === value
  })) return
  const pos = at + 1 + before.length
  if (tokens[pos]?.t === 'str') return pos
}

/** Bind the public signature and its declaration range to the exact Git blob before reading its body. */
export function scanLean(text, native, commands) {
  if (!text) return { functions: [], types: [], orphans: [] }
  const functions = []
  if (!native?.declarations || (native.declarations.length && native.digest !== createHash('sha256').update(text).digest('hex'))) {
    throw new Error('Lean command usage requires compiler ranges for this revision')
  }
  const lines = text.split('\n')
  for (const { name, namespace, signatures, source } of native.declarations) {
    const signature = signatures?.[0]
    if (signature?.leanKind !== 'def' || !/\b(TmuxIO|BaseIO)\b/.test(signature.returns)) continue
    const { line: start, selectionLine: nameLine, endLine: end } = source
    const tokens = tokenize(lines.slice(nameLine - 1, end).join('\n'), 'lean')
    const sites = []
    for (let i = 0; i < tokens.length; i++) {
      const pos = literalAt(tokens, i)
      if (pos === undefined || !commands.has(tokens[pos].v)) continue
      const command = tokens[pos].v
      const flag = tokens[pos + 2]
      const flags = tokens[pos + 1]?.v === ',' && flag?.t === 'str' && /^-[a-zA-Z]+$/.test(flag.v)
        ? flag.v.slice(1) : ''
      sites.push({ command, line: nameLine + tokens[pos].line - 1, flags,
        dispatch: { name: tokens[i].v, line: nameLine + tokens[i].line - 1 } })
    }
    functions.push({ name, owner: namespace.split('.').at(-1), start, nameLine, end, kind: 'def', sites,
      calls: new Map(), receivers: new Map() })
  }
  return { functions, types: [], orphans: [] }
}
