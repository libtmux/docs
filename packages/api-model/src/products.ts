import type { ApiModelBase, ApiProduct, ApiSymbol } from './model.ts'

/** Select a product without assigning legacy core declarations to a new package. */
export function symbolsForProduct(model: ApiModelBase, product: ApiProduct): ApiSymbol[] {
  return model.symbols.filter((symbol) => (symbol.product ?? 'core') === product && symbol.apiScope !== 'internal')
}

/** Generated members without files belong to the product declaring their owner. */
export function inheritProductFromOwners(symbols: ApiSymbol[]): void {
  const byId = new Map(symbols.map((symbol) => [symbol.id, symbol]))
  for (const symbol of symbols) {
    if (symbol.source.file || !symbol.parent) continue
    let owner = byId.get(symbol.parent)
    const seen = new Set([symbol.id])
    while (owner && !seen.has(owner.id)) {
      seen.add(owner.id)
      if (owner.source.file || !owner.parent) {
        if (owner.product) symbol.product = owner.product
        break
      }
      owner = byId.get(owner.parent)
    }
  }
}

/** A relative path inside a repository: no escape, no query, no hidden separator. */
export const isCanonicalPath = (file: unknown): file is string => typeof file === 'string' && file !== '' && !file.startsWith('/')
  && !/[\\?#%\0\n\r]/.test(file) && !/^[a-z]:/i.test(file)
  && file.split('/').every((part) => part !== '' && part !== '.' && part !== '..')

/**
 * Build a source link from the declaration's repository before the port fallback.
 * A file the model embeds links to its source page, `<reference>/sources/<file>/`.
 */
export function sourceUrl(model: ApiModelBase, symbol: ApiSymbol, referenceBase?: string): string | undefined {
  const { file, line } = symbol.source
  if (model.generatedSources?.[file] !== undefined) {
    return referenceBase ? `${referenceBase}sources/${file}/${line ? `#L${line}` : ''}` : undefined
  }
  const repo = symbol.source.repo ?? model.repo
  const revision = symbol.source.revision ?? model.revision
  if (!file || !repo || !revision) return undefined
  const end = symbol.source.endLine
  const range = end && line && end > line ? `-L${end}` : ''
  return `https://github.com/${repo}/blob/${revision}/${file}${line ? `#L${line}${range}` : ''}`
}
