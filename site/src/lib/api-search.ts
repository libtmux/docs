/** The same inventory feeds lazy navigation and scoped symbol search. */
export interface ApiTreeEntry {
  id: string
  name: string
  symbolName?: string
  qualifiedName?: string
  shortName?: string
  slug: string
  m: 0 | 1
  shortcut?: boolean
  kind?: string
  category?: string
  summary?: string
  /** The full path a colliding `name` was cut from. */
  path?: string
}

export interface ApiTreeBucket {
  id: string
  label: string
  count: number
  slug: string | null
  types: ApiTreeEntry[]
  children: ApiTreeBucket[]
}

export interface ApiTreeJson {
  port: string
  /** Public client namespaces in the order the switch presents them. */
  clientPaths?: string[]
  /** A reference may browse pages as well as language declarations. */
  ownerLabel?: string
  ownerPlural?: string
  buckets: ApiTreeBucket[]
  members: Record<string, [string, string, string?, string?, string?, string?, string?, string?][]>
  /** Canonical destinations for declarations documented in another port. */
  hrefs?: Record<string, string>
  relationships?: Record<string, { target: string; kind: 'type' | 'call' | 'reference'; sites?: { file: string; line: number }[] }[]>
}

/** Initial markup, lazy branches and search use the same declaration URL. */
export function apiTreeHref(base: string, entry: { id?: string; slug: string }, hrefs?: Record<string, string>): string {
  const href = entry.id ? hrefs?.[entry.id] : undefined
  return href ? /^(?:\/|[a-z]+:)/i.test(href) ? href : `${base}${href}` : `${base}${entry.slug}/`
}

export interface ApiSearchResult {
  id: string
  name: string
  symbolName: string
  qualifiedName: string
  shortName?: string
  slug: string
  kind: string
  category: string
  summary: string
  /** The full path a colliding `name` was cut from. */
  path?: string
}

const words = (value: string) => value
  .replace(/([a-z\d])([A-Z])/g, '$1 $2')
  .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2')
  .toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)

/** Exact symbols lead. Among client twins, prefer the type and runtime the reader is viewing. */
export function searchApi(json: ApiTreeJson, query: string, category = 'all', currentId?: string): ApiSearchResult[] {
  const records: ApiSearchResult[] = []
  const seen = new Set<string>()
  const append = (entry: ApiSearchResult) => {
    if (seen.has(entry.id)) return
    seen.add(entry.id)
    records.push(entry)
    for (const [name, slug, id, kind, category, summary, qualifiedName, shortName] of json.members[entry.id] ?? []) {
      append({ name, symbolName: name, slug, id: id ?? `${entry.id}.${name}`, kind: kind ?? 'member',
        category: category ?? 'members', summary: summary ?? '', qualifiedName: qualifiedName ?? id ?? `${entry.id}.${name}`, shortName })
    }
  }
  const visit = (buckets: ApiTreeBucket[]) => {
    for (const bucket of buckets) {
      for (const entry of bucket.types) append({ ...entry, symbolName: entry.symbolName ?? entry.name, kind: entry.kind ?? 'symbol',
        category: entry.category ?? 'types', summary: entry.summary ?? '', qualifiedName: entry.qualifiedName ?? entry.id })
      visit(bucket.children)
    }
  }
  visit(json.buckets)
  const literal = query.trim().toLowerCase()
  // Without a query every name matches alike, so the tree's own order stands.
  if (!literal) return category === 'all' ? records : records.filter((entry) => entry.category === category)
  const terms = words(query)
  const phrase = terms.join(' ')
  const symbolic = /[.:/]/.test(query)
  const current = currentId && json.clientPaths ? records.find((record) => record.id === currentId) : undefined
  const owner = current?.category === 'members' ? current.qualifiedName.slice(0, current.qualifiedName.lastIndexOf('::')) : current?.qualifiedName
  const client = json.clientPaths?.find((path) => owner?.startsWith(path))
  const proximity = (entry: ApiSearchResult) => {
    if (owner && entry.qualifiedName.startsWith(`${owner}::`)) return 0
    return client && entry.qualifiedName.startsWith(client) ? 1 : 2
  }
  const nameTokens = (entry: ApiSearchResult) => {
    const tokens = words(`${entry.qualifiedName} ${entry.id} ${entry.name} ${entry.symbolName}`)
    const identity = words(entry.qualifiedName).join('')
    return terms.every((term) => tokens.some((token) => token.startsWith(term)) || identity.includes(term))
  }
  const rank = (entry: ApiSearchResult) => {
    if (entry.symbolName === query.trim() || entry.qualifiedName === query.trim() || entry.id === query.trim()) return -1
    if (entry.symbolName.toLowerCase() === literal || entry.qualifiedName.toLowerCase() === literal || entry.id.toLowerCase() === literal) return 0
    if (phrase && words(entry.symbolName).join(' ') === phrase) return 1
    const identity = words(entry.qualifiedName).join(' ')
    if (terms.length > 1 && (identity === phrase || identity.endsWith(` ${phrase}`))) return 2
    if (!symbolic && !nameTokens(entry)) return 4
    return 3
  }
  return records.filter((entry) => {
    if (category !== 'all' && category !== entry.category) return false
    if (literal && !terms.length) return `${entry.symbolName} ${entry.qualifiedName} ${entry.id}`.toLowerCase().includes(literal)
    const tokens = words(`${entry.qualifiedName} ${entry.id} ${entry.name} ${entry.symbolName} ${symbolic ? '' : entry.summary}`)
    const identity = words(entry.qualifiedName).join('')
    return terms.every((term) => tokens.some((token) => token.startsWith(term)) || identity.includes(term))
  }).sort((left, right) => {
    const leftRank = rank(left)
    const order = leftRank - rank(right)
    if (order) return order
    if (leftRank <= 1) {
      const kindOrder = (left.category === 'types' ? 0 : 1) - (right.category === 'types' ? 0 : 1)
      if (kindOrder) return kindOrder
    }
    if (!json.clientPaths || !literal || left.symbolName.toLowerCase() !== literal || right.symbolName.toLowerCase() !== literal) return 0
    return proximity(left) - proximity(right) || (left.shortName ?? left.name).localeCompare(right.shortName ?? right.name, 'en')
  })
}
