import type { ApiSymbol, DocBlock } from './model.ts'

/**
 * What each release of a port added to its public names, oldest first. A
 * package from another repository follows with its own releases. A package's
 * first version is null where the first tag came after earlier releases whose
 * names were not checked.
 */
export type ApiHistory = [version: string | null, names: string[]][]

/**
 * A note any language can write: `versionadded: 0.5` or reStructuredText's
 * `.. versionadded:: 0.5`. `versionchanged` says what changed after the
 * version. Four spaces of indent make an example of it, as in Markdown.
 */
const NOTE = /^ {0,3}(?:\.\.\s+)?version(added|changed)::?\s+v?(\d[\w.+-]*?)[.,:;]?(?:\s+([\s\S]*))?$/

/** A note's version, then what it says, in the field of the comment it belongs to. */
export interface VersionNote { kind: 'since' | 'changed'; text: string }

/** The note a paragraph or line of a doc comment is, if it is one. */
export function versionNote(text: string): VersionNote | undefined {
  const note = NOTE.exec(text)
  if (!note) return undefined
  const about = note[3]?.replace(/\s+/g, ' ').trim()
  return { kind: note[1] === 'added' ? 'since' : 'changed', text: about ? `${note[2]}: ${about}` : note[2]! }
}

/** The words and the version that open a note. Without a space after the version, they are text. */
const OPENING = String.raw`(?:\.\.\s+)?version(?:added|changed)::?\s+v?\d[\w.+-]*[.,:;]?(?!\S)`
const NOTE_START = new RegExp(`^ {0,3}${OPENING}`)
const FENCE_LINE = /^[ \t]*(`{3,}|~{3,})[^`]*$/

/**
 * Whether a note can stand on the line after this one: the line is blank,
 * closes a fence or finishes a sentence. After any other, the words are the
 * rest of a wrapped sentence.
 */
export const endsText = (line: string): boolean => !line.trim() || FENCE_LINE.test(line) || /[.!?)\]`*]\s*$/.test(line)

/** Two notes in one line, for exporters that join the lines of a paragraph. */
const JOINED = new RegExp(String.raw`(?<=[^.\s][.!?)\]\`*]|version(?:added|changed)::?\s+v?\d\S*)\s+(?=${OPENING})`)

/**
 * The text without its version notes, and the notes. A note runs to the next
 * one or to the end of its paragraph. Code is left alone.
 */
export function takeVersionNotes(text: string): { text: string; notes: VersionNote[] } {
  const notes: string[] = []
  const kept: string[] = []
  let fence: string | undefined
  let inNote = false
  for (const line of text.split('\n')) {
    const marker = FENCE_LINE.exec(line)?.[1]
    if (fence === undefined && (inNote || endsText(kept.at(-1) ?? '')) && NOTE_START.test(line)) {
      notes.push(line)
      inNote = true
      continue
    }
    if (inNote && line.trim() && !marker) {
      notes.push(`${notes.pop()}\n${line}`)
      continue
    }
    inNote = false
    // A note leaves the blank lines on both sides of it.
    if (fence === undefined && !line.trim() && !kept.at(-1)?.trim()) continue
    kept.push(line)
    if (marker) fence = fence === undefined ? marker : marker.startsWith(fence) ? undefined : fence
  }
  if (!notes.length) return { text, notes: [] }
  return { text: kept.join('\n').trimEnd(), notes: notes.flatMap((note) => note.split(JOINED)).map((note) => versionNote(note)!) }
}

/** The comment with its version notes, and any `more`, in `since` and `changed`. */
export function liftVersionNotes(doc: DocBlock, more: VersionNote[] = []): DocBlock {
  const summary = takeVersionNotes(doc.summary)
  const body = takeVersionNotes(doc.body ?? '')
  const notes = [...summary.notes, ...body.notes, ...more]
  if (!notes.length) return doc
  // An exporter can repeat the summary in the body.
  const said = (kind: string) => [...new Set(notes.filter((note) => note.kind === kind).map((note) => note.text))]
  const since = doc.since ?? said('since')[0]
  const changed = [doc.changed, ...said('changed')].filter(Boolean).join('\n\n')
  return { ...doc, summary: summary.text, body: body.text || undefined, ...(since ? { since } : {}), ...(changed ? { changed } : {}) }
}

/**
 * The symbol with the version notes of its comments lifted. A signature's own
 * comment shows only its text, so its notes stay there as sentences.
 */
export function liftSymbolNotes(symbol: ApiSymbol): ApiSymbol {
  const signatures = symbol.signatures.map((signature) => {
    const doc = signature.doc && liftVersionNotes(signature.doc)
    if (!doc || doc === signature.doc) return signature
    const added = doc.since && (symbol.signatures.length > 1 || /\s/.test(doc.since)) ? [`Added in ${doc.since}`] : []
    const said = [...added, ...(doc.changed?.split('\n\n').map((note) => `Changed in ${note}`) ?? [])]
    return { ...signature, doc: { ...doc, body: [doc.body, ...said.map((note) => /[.!?]$/.test(note) ? note : `${note}.`)].filter(Boolean).join('\n\n') || undefined } }
  })
  return { ...symbol, signatures, ...(symbol.doc ? { doc: liftVersionNotes(symbol.doc) } : {}) }
}

/** A name without its module or sigils: Erlang's `probe:row` and `#row{}` are both `row`. */
const plainName = (name: string) => name.replace(/^.*[:.#]/, '').replace(/\{\}$/, '')

/**
 * Write the release each name first appeared in to `added`: the comment's own
 * note, else the port's history, else an overload's note. Last comes the type
 * it belongs to: a change note there that adds it, or a new type's own date.
 *
 * @returns the names in no release that no comment dates. A new type is named
 * once, not again for each of its members.
 */
export function applyHistory(symbols: ApiSymbol[], history: ApiHistory): string[] {
  const released = new Map(history.flatMap(([version, names]) => names.map((name) => [name, version] as const)))
  const byId = new Map(symbols.map((symbol) => [symbol.id, symbol]))
  const nameOf = (symbol: ApiSymbol) => symbol.publicId ?? symbol.id
  // Python documents some private names; their underscore already says they come and go.
  const isPrivate = (symbol: ApiSymbol) => /(?:^|\.)_(?!_)/.test(nameOf(symbol))
  const versionOf = (note?: string) => /^v?(\d(?:[\w.+-]*\w)?)/.exec(note ?? '')?.[1]
  const dateOf = (symbol: ApiSymbol): string | undefined => {
    const noted = symbol.signatures.map((signature) => versionOf(signature.doc?.since))
    const own = versionOf(symbol.doc?.since) ?? (noted.length === 1 ? noted[0] : undefined)
    if (own) return own
    if (released.has(nameOf(symbol))) return released.get(nameOf(symbol)) ?? undefined
    const overload = noted.find(Boolean)
    if (overload) return overload
    const parent = symbol.parent === undefined || symbol.parent === symbol.id ? undefined : byId.get(symbol.parent)
    if (!parent) return undefined
    // A struct field, a record or a record's component has no comment of its own in some languages.
    const naming = parent.doc?.changed?.split('\n\n').find((note) => /^\S+: Adds /.test(note) &&
      [...note.matchAll(/`([^`]+)`/g)].some(([, said]) => plainName(said!) === plainName(symbol.name)))
    return versionOf(naming) ?? (released.has(nameOf(parent)) ? undefined : dateOf(parent))
  }
  const undated = symbols.filter((symbol) => {
    const added = dateOf(symbol)
    if (added) symbol.added = added
    return !added && !released.has(nameOf(symbol)) && !symbol.inheritedFrom && !isPrivate(symbol) &&
      (symbol.apiScope ?? 'exported') === 'exported'
  })
  const names = new Set(undated.map((symbol) => symbol.id))
  return undated.filter((symbol) => {
    const parent = symbol.parent === undefined ? undefined : byId.get(symbol.parent)
    return !parent || parent === symbol || !names.has(parent.id)
  }).map(nameOf).sort()
}
