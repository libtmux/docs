import { CONCEPTS, conceptTarget, symbolsForProduct, type ApiModel, type ApiSymbol, type SymbolIndex } from '@libtmux/api-model/reference'
import { API_MODELS, createApiIndex, pageSlug, referenceAlternatives } from './api-models'
import { PORT_BY_SLUG, portPageUrl, productApiPath, referenceSegment, referenceUrl, type DocProduct } from './ports'
import type { SidebarItem, SidebarGroupItem } from './sidebar'
import { firstEntry, referenceTreeFor } from './api-tree'
import type { ApiTreeJson } from './api-search'
import { productApiBuckets, productApiSections } from './product-api-sections'

/** Public product declarations have their own routes; internal declarations stay in core. */
export function coreApiSymbols(model: ApiModel): ApiSymbol[] {
  const productIds = new Set([
    ...symbolsForProduct(model, 'mcp'),
    ...symbolsForProduct(model, 'workspace'),
  ].map((symbol) => symbol.id))
  return model.symbols.filter((symbol) => !productIds.has(symbol.id))
}

/** Keep core references stable while product declarations stay in their section. */
export function productApiHref(model: ApiModel, symbol: ApiSymbol, version: string): string {
  if (symbol.product && symbol.product !== 'core' && symbol.apiScope !== 'internal') {
    return portPageUrl(PORT_BY_SLUG[model.port], version, `${productApiPath(symbol.product)}/${symbol.slug}`)
  }
  return `${referenceUrl(PORT_BY_SLUG[model.port], version)}${symbol.slug}/`
}

/** Equivalent declarations stay in their product and target port's version. */
export function productApiAlternatives(model: ApiModel, symbol: ApiSymbol, version: string, defaults: Record<string, string>) {
  return referenceAlternatives(model.port, symbol.publicId ?? symbol.id).map((group) => ({
    ...group,
    ports: group.ports.map((entry) => {
      const target = API_MODELS[entry.port]
      const declaration = entry.publicId
        ? target?.symbols.find((candidate) => (candidate.publicId ?? candidate.id) === entry.publicId) : undefined
      return {
        ...entry,
        href: declaration
          ? productApiHref(target, declaration, entry.port === model.port ? version : (defaults[entry.port] ?? 'latest'))
          : entry.href,
      }
    }),
  }))
}

/** Product symbols share one route list between HTML and Markdown exports. */
export function productApiRoutes(
  models: Record<string, ApiModel>,
  buildPort: string | undefined,
  defaults: Record<string, string>,
  buildVersion: string,
): { path: string; model: ApiModel; symbol: ApiSymbol; version: string }[] {
  return Object.entries(models).filter(([port]) => !buildPort || port === buildPort)
    .flatMap(([port, model]) => {
      const version = buildPort ? buildVersion : (defaults[port] ?? 'latest')
      return [...symbolsForProduct(model, 'mcp'), ...symbolsForProduct(model, 'workspace')].map((symbol) => ({
        path: `${buildPort ? '' : `${port}/${version}/`}${productApiPath(symbol.product as DocProduct)}/${symbol.slug}`,
        model, symbol, version,
      }))
    })
}

/** Other ports can still link to Rust's old module names after the client crates move. */
export function rustApiRedirects(model: ApiModel, version: string, root: boolean) {
  const occupied = new Set(model.symbols.map((symbol) => symbol.slug ?? pageSlug(symbol.publicId ?? symbol.id)))
  const symbols = new Map(model.symbols.map((symbol) => [symbol.publicId ?? symbol.id, symbol]))
  const redirects = []
  for (const concept of Object.values(CONCEPTS)) {
    const id = concept.symbols.rs
    if (!id || symbols.has(id)) continue
    const slug = pageSlug(id)
    if (occupied.has(slug)) continue
    const target = conceptTarget(concept, 'rs', model.symbols)
    const symbol = target && symbols.get(target)
    if (!symbol || !symbol.slug) continue
    const product = symbol.apiScope === 'internal' ? 'core' : symbol.product ?? 'core'
    if (root && product === 'core') continue
    const section = `${root ? `rs/${version}/` : ''}${referenceSegment(product)}`
    redirects.push({ model, symbol, version, path: `${section}/${slug}`, target: `${section}/${symbol.slug}` })
    occupied.add(slug)
  }
  return redirects
}

/** Retired addresses lead to their current declaration, outside the API inventory. */
export function productApiRedirects(
  models: Record<string, ApiModel>,
  buildPort: string | undefined,
  defaults: Record<string, string>,
  buildVersion: string,
) {
  const redirects = models.rs && (!buildPort || buildPort === 'rs')
    ? rustApiRedirects(models.rs, buildPort ? buildVersion : defaults.rs ?? 'latest', !buildPort) : []
  // WorkspaceBuilderError now carries arbitrary callback errors and is no longer Equatable.
  const model = models.swift
  if (!model || (buildPort && buildPort !== 'swift') ||
      model.symbols.some((symbol) => symbol.id === 'WorkspaceBuilderError.!=(_:_:)')) return redirects
  const owner = productApiRoutes({ swift: model }, buildPort, defaults, buildVersion)
    .find((route) => route.symbol.id === 'WorkspaceBuilderError')
  if (owner) redirects.push({ ...owner, target: owner.path,
    path: owner.path.replace(/workspacebuildererror$/, 'workspacebuildererror-(_-_-)') })
  return redirects
}

/** Public declarations listed on a product's reference landing page. */
export function productApiRoots(model: ApiModel, product: DocProduct): ApiSymbol[] {
  const symbols = symbolsForProduct(model, product)
  const ids = new Set(symbols.map((symbol) => symbol.id))
  return symbols.filter((symbol) => !symbol.parent || !ids.has(symbol.parent))
    .sort((a, b) => a.name.localeCompare(b.name))
}

const referenceTrees = new WeakMap<ApiModel, Map<string, ApiTreeJson>>()

/** Product pages and their JSON endpoint share the product's exact declarations. */
export function productReferenceTree(model: ApiModel, product: DocProduct, version: string): ApiTreeJson {
  let cache = referenceTrees.get(model)
  if (!cache) { cache = new Map(); referenceTrees.set(model, cache) }
  const key = `${product}/${version}`
  const existing = cache.get(key)
  if (existing) return existing
  const symbols = symbolsForProduct(model, product)
  const roots = productApiRoots(model, product)
  const lispPackageMembers = model.port === 'lisp'
    ? new Map(roots.filter((root) => root.kind === 'module').map((root) => [
      root.id,
      symbols.filter((symbol) => symbol.parent === root.id).map((symbol) => ({
        id: symbol.id, name: symbol.name, slug: symbol.slug!,
      })),
    ]))
    : undefined
  const entry = (symbol: ApiSymbol) => ({ id: symbol.publicId ?? symbol.id, name: symbol.name, kind: symbol.kind, slug: symbol.slug! })
  const buckets = productApiBuckets(model, product, entry) ?? [{
    id: product, label: 'API reference', collapsed: false, children: [], entries: roots.map(entry),
  }]
  const tree = referenceTreeFor(`${model.port}:${product}`, { ...model, symbols }, buckets, { ...(lispPackageMembers ? { members: lispPackageMembers } : {}), hrefs: Object.fromEntries(symbols.flatMap((symbol) => [
    [symbol.id, productApiHref(model, symbol, version)], [symbol.publicId ?? symbol.id, productApiHref(model, symbol, version)],
  ])) })
  cache.set(key, tree)
  return tree
}

/** Preserve declaration ownership, including nested members, in product sidebars. */
export function productApiNavigation(model: ApiModel, product: DocProduct, version: string): SidebarItem[] {
  const symbols = symbolsForProduct(model, product)
  const children = new Map<string, ApiSymbol[]>()
  for (const symbol of symbols) if (symbol.parent) {
    const entries = children.get(symbol.parent) ?? []
    entries.push(symbol)
    children.set(symbol.parent, entries)
  }
  const entry = (symbol: ApiSymbol, label = symbol.name): SidebarItem => {
    const members = children.get(symbol.id) ?? []
    const link = { label, kind: symbol.command?.kind ?? symbol.kind, href: productApiHref(model, symbol, version) }
    return members.length ? { type: 'group', ...link, items: members.map((member) => entry(member)) }
      : { type: 'link', ...link }
  }
  const sections = productApiSections(model, product)
  const build = (roots: ApiSymbol[]): SidebarItem[] => {
    const rows: SidebarItem[] = []
    const namespaces = new Map<string, SidebarGroupItem>()
    for (const symbol of roots) {
      // Julia extends functions owned by other modules. Their qualified names
      // identify a grouping, not a new local module declaration or page.
      const qualified = model.port === 'julia' && symbol.kind === 'function' ? symbol.qualifiedName : undefined
      const separator = qualified?.lastIndexOf('.') ?? -1
      if (qualified && separator > 0) {
        const label = qualified.slice(0, separator)
        let group = namespaces.get(label)
        if (!group) {
          group = { type: 'group', label, kind: 'module', items: [] }
          namespaces.set(label, group)
          rows.push(group)
        }
        group.items.push(entry(symbol, qualified.slice(separator + 1)))
      } else rows.push(entry(symbol))
    }
    return rows
  }
  // Sections come from the product's shared vocabulary; a short product stays one list.
  if (!sections) return build(productApiRoots(model, product))
  return sections.map(({ section, symbols }): SidebarItem => {
    // The tree links a section row to the page its first entry names; a breadcrumb through the section links there too.
    const target = firstEntry({ id: section.id, label: section.label, collapsed: false, children: [],
      entries: symbols.map((symbol) => ({ id: symbol.publicId ?? symbol.id, name: symbol.name, kind: symbol.kind, slug: symbol.slug! })) })
    const owner = symbols.find((symbol) => (symbol.publicId ?? symbol.id) === target?.id)
    return { type: 'group', label: section.label, ...(owner ? { href: productApiHref(model, owner, version) } : {}), items: build(symbols) }
  })
}

const indexes = new WeakMap<ApiModel, Map<string, SymbolIndex>>()

/** Reuse a symbol index without mixing core and product URL builders. */
export function productApiIndex(model: ApiModel, version: string): SymbolIndex {
  let versions = indexes.get(model)
  if (!versions) { versions = new Map(); indexes.set(model, versions) }
  let index = versions.get(version)
  if (!index) {
    index = createApiIndex(model, (symbol) => productApiHref(model, symbol, version))
    versions.set(version, index)
  }
  return index
}
