/**
 * Result order when a query names a declaration or one of its members.
 *
 * Pagefind scores pages by the words they contain, so a type whose name holds
 * the whole query (`CapturePaneRequest` for "capture pane") and every
 * attribute under it outscore the one method a reader meant, `Pane.Capture`.
 * The panel reads the owner and the title from each result's metadata and
 * moves an exact name to the front. A type can follow dozens of fields that
 * name it, so a declared name has priority when choosing which pages to read.
 */

/** The fields of a result this order reads. */
export interface RankableResult {
  /** Pagefind can identify a matching metadata field before fetching any result text. */
  matchedMetaFields?: readonly string[]
  data: () => Promise<{ meta: Record<string, string | undefined> }>
}

/**
 * Maximum number of fragments to read when looking for an exact name.
 * Limit the work to a few pages of results.
 */
export const RANK_WINDOW = 48

/** The lowercase words of a name or a query, split at punctuation and at case changes: `CapturePaneRequest` is capture, pane, request. */
export function nameWords(text: string): string[] {
  return text
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
}

/** A page title with its owner's `Owner.` prefix removed, so `Pane.Capture` under owner `Pane` is `Capture`. */
export const leafOf = (title: string, owner: string) => (title.startsWith(`${owner}.`) ? title.slice(owner.length + 1) : title)

/**
 * Whether a member's owner and name together are exactly the words of the
 * query: "capture pane", "pane capture" and `Pane.Capture` all name
 * `Pane.Capture`, and none of them names a member of `CapturePaneRequest`,
 * whose owner brings a third word.
 */
export function namesMember(query: readonly string[], owner: string, leaf: string): boolean {
  const named = new Set([...nameWords(owner), ...nameWords(leaf)])
  return nameWords(leaf).length > 0 && named.size === new Set(query).size && query.every((word) => named.has(word))
}

/**
 * Prefer the spelling a reader typed, then a case-insensitive match, then
 * the same words in any order. Pagefind's order breaks ties. A plain word
 * needs no fragment reads unless Pagefind matched a declaration name.
 */
export async function boostExactMembers<T extends RankableResult>(query: string, results: T[], window = RANK_WINDOW): Promise<T[]> {
  const typed = query.trim()
  const spelling = typed.toLowerCase()
  const words = nameWords(typed)
  const markedLeaf = /^[\p{L}_][\p{L}\p{N}_]*[?!]$/u.test(spelling)
  // Connection can rank below every field or method that names it. Give
  // likely declarations first use of the same bounded number of reads.
  const names = results.filter((r) => r.matchedMetaFields?.includes('leanName')).slice(0, window)
  const head = words.length > 1 || markedLeaf ? results.slice(0, window) : []
  const candidates = [...new Set([...names, ...head])].slice(0, window)
  if (!candidates.length) return results
  const reads = new Map(await Promise.all(candidates.map(async (original) => {
    // Share each fragment with the panel when it paints the result.
    const data = original.data() as ReturnType<T['data']>
    const result = { ...original, data: () => data }
    return [original, { result, meta: (await data.catch(() => undefined))?.meta }] as const
  })))
  const literal: T[] = []
  const folded: T[] = []
  const byWords: T[] = []
  const rest: T[] = []
  for (const original of results) {
    const read = reads.get(original)
    if (!read) {
      rest.push(original)
      continue
    }
    const { result, meta } = read
    const owner = meta?.owner
    const title = meta?.title
    const alias = meta?.alias ?? (meta?.leanName ? title : undefined)
    const name = alias ?? (owner ? title : undefined)
    // Control.Options names the structure. Control.options reads a field.
    if (name && (typed === name || (meta?.module && typed === `${meta.module}.${name}`))) {
      literal.push(result)
    } else if (alias?.toLowerCase() === spelling || meta?.leanName === spelling) {
      folded.push(result)
    } else if (owner && title) {
      const leaf = leafOf(title, owner)
      const member = `${owner}.${leaf}`.toLowerCase()
      if (spelling === member || (meta.module && spelling === `${meta.module}.${member}`.toLowerCase()) ||
        (markedLeaf && spelling === leaf.toLowerCase())) {
        folded.push(result)
      } else if (namesMember(words, owner, leaf)) {
        byWords.push(result)
      } else {
        rest.push(result)
      }
    } else {
      rest.push(result)
    }
  }
  return [...literal, ...folded, ...byWords, ...rest]
}
