import type { ApiSymbol, DocBlock } from './model.ts'

/**
 * What each release of a port added to its public names, oldest first. The
 * first version is null where the package was published before its first tag,
 * so no source says which release added those names.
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

/** The paragraphs of a doc comment. A fenced example is one, whatever blank lines it has. */
function paragraphs(text: string): { text: string; code: boolean }[] {
  const found: { text: string; code: boolean }[] = []
  let fence: string | undefined
  for (const part of text.split(/\n[ \t]*\n/)) {
    if (fence !== undefined) found.at(-1)!.text += `\n\n${part}`
    else found.push({ text: part, code: false })
    for (const [, marker] of part.matchAll(/^[ \t]*(`{3,}|~{3,})/gm)) {
      if (fence === undefined) fence = marker
      else if (marker!.startsWith(fence)) fence = undefined
      found.at(-1)!.code = true
    }
  }
  return found
}

/**
 * The text without its version notes, and the notes. One stands at the start
 * of a paragraph, or on a line after a finished sentence or another note,
 * because some languages join a comment's lines into one paragraph. It runs to
 * the next note or to the end of its paragraph.
 */
export function takeVersionNotes(text: string): { text: string; notes: VersionNote[] } {
  const notes: VersionNote[] = []
  const rest = paragraphs(text).flatMap((paragraph) => {
    if (paragraph.code) return [paragraph.text]
    let open = true
    const kept = paragraph.text.split(/\n(?= {0,3}(?:\.\.[ \t]+)?version(?:added|changed)::?[ \t]+v?\d)/).filter((part) => {
      const note = open ? versionNote(part) : undefined
      if (note) notes.push(note)
      open = Boolean(note) || /[.!?:)\]`*]\s*$/.test(part)
      return !note
    })
    return kept.length ? [kept.join('\n')] : []
  })
  return { text: rest.join('\n\n'), notes }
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

/**
 * Write the release each name first appeared in to `added`: the comment's own
 * note, else the port's history, else an overload's note. Last comes the type
 * it belongs to: a change note there that names it, or a new type's own date.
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
    const own = versionOf(symbol.doc?.since) ?? (noted.length === 1 ? noted[0] : undefined) ??
      released.get(nameOf(symbol)) ?? noted.find(Boolean)
    if (own || released.has(nameOf(symbol))) return own ?? undefined
    const parent = symbol.parent === undefined || symbol.parent === symbol.id ? undefined : byId.get(symbol.parent)
    if (!parent) return undefined
    // A struct field or a record has no comment of its own in some languages.
    return versionOf(parent.doc?.changed?.split('\n\n').find((note) => note.includes(`\`${symbol.name}\``))) ??
      (released.has(nameOf(parent)) ? undefined : dateOf(parent))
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
