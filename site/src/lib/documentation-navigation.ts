import { getSidebar, portAreas, sharesOneKind, type SidebarItem, type SidebarLinkItem } from './sidebar'
import { documentationAreas } from './port-documentation'
import { PORT_BY_SLUG, portPageUrl, productIsConcept, productStatus, referenceUrl, type DocProduct, type ProductStatus } from './ports'
import { REGISTRY } from './registry'
import { API_MODELS } from './api-models'
import { productApiNavigation } from './product-api'
import { API_GLOSSARY_TITLE } from './api-glossary'
import { withRoot } from './site-root'
import type { Tool } from './tools'
import { tmuxReferenceUrl } from './tmux-reference'
import { tmuxManualUrl } from './tmux-manual-data'
import { CATALOG_TITLE, tmuxCatalogUrl } from './tmux-catalog'
import { mcpSectionGroups, MCP_SECTIONS, type McpSection } from './mcp-reference'
import { CAPABILITIES_TITLE, capabilitiesUrl, capabilityPorts, recordingPorts } from './tmux-capabilities'

export interface DocumentationSection {
  id: string
  label: string
  shortLabel?: string
  disabled?: boolean
  href?: string
  items: SidebarItem[]
  alternatives?: SidebarLinkItem[]
}

export interface DocumentationSurface {
  id: string
  label: string
  href: string
  /**
   * The path prefix whose pages belong to this surface. Only the Core Library
   * differs from `href`: its home is `core/`, while its guides, topics and
   * reference sit beside it under the version root.
   */
  scope?: string
  sections: DocumentationSection[]
  /** Example support scope; release maturity is documented separately. */
  concept?: boolean
  /** The badge this product carries: `concept` for an example, else its release stage. */
  status?: ProductStatus
}

const labels: Record<string, string> = {
  home: 'Home', guides: 'Guides', tutorials: 'Tutorials', topics: 'Topics', concepts: 'Concepts',
  examples: 'Examples', reference: 'API reference', configuration: 'Configuration', internals: 'Internals',
  async: 'Async', runtimes: 'Runtimes', manual: 'CLI manual',
  ...MCP_SECTIONS,
}
const standardSections = ['home', 'guides', 'tutorials', 'topics', 'concepts', 'examples', 'manual', 'tools', 'prompts', 'resources', 'capabilities', 'reference']
/** A section of the one page it holds, whose sidebar lists that page. */
const pageSection = (label: string, href: string): DocumentationSection => ({ id: 'capabilities', label, href, items: [{ type: 'link', label, href }] })
const linksOf = (items: SidebarItem[]): SidebarLinkItem[] => items.flatMap((item) => item.type === 'link'
  ? [item] : [...(item.href ? [{ type: 'link' as const, label: item.label, href: item.href }] : []), ...linksOf(item.items)])

/** Group actual published destinations, not a guessed matrix of app routes. */
export function buildDocumentationSurfaces(
  port: string, version: string, menus: Partial<Record<'core' | DocProduct, SidebarItem[]>>,
): DocumentationSurface[] {
  const info = PORT_BY_SLUG[port]
  const base = portPageUrl(info, version)
  return documentationAreas(port).filter((domain) => domain.id === 'core' || domain.product)
    .sort((a, b) => ['core', 'mcp', 'workspace'].indexOf(a.product ?? 'core') - ['core', 'mcp', 'workspace'].indexOf(b.product ?? 'core'))
    .map((domain) => {
    const id = domain.product ?? 'core'
    const prefix = domain.product ? `${domain.product}/` : ''
    const href = portPageUrl(info, version, domain.route)
    const scope = domain.product ? href : base
    const home: DocumentationSection = { id: 'home', label: 'Home', href, items: [] }
    const sections = new Map<string, DocumentationSection>([['home', home]])
    const seen = new Set<string>()
    for (const link of linksOf(menus[id] ?? [])) {
      if (seen.has(link.href)) continue
      seen.add(link.href)
      const route = link.href.startsWith(base) ? link.href.slice(base.length).replace(/\/$/, '') : undefined
      const relative = route === domain.route ? '' : route?.startsWith(prefix) ? route.slice(prefix.length) : undefined
      let key = relative?.split('/')[0] || 'home'
      if (key === 'meta') continue
      if (key === 'source-guide') key = 'guides'
      if (id === 'workspace' && (key === 'cli' || /^reference\/(?:exit-codes|output)$/.test(relative ?? ''))) key = 'manual'
      else if (link.external || key === 'cli' || key === 'api') key = 'reference'
      const section = sections.get(key) ?? { id: key, label: labels[key] ?? link.label, items: [] }
      if (!section.href && (relative === key || (key === 'manual' && relative === 'cli')) && !link.external) section.href = link.href
      section.items.push(link)
      sections.set(key, section)
    }
    // The tmux capabilities page sits above the API reference in the Core Library, for a port whose manifest is documented.
    if (!domain.product && capabilityPorts().includes(port)) sections.set('capabilities', pageSection(CAPABILITIES_TITLE, capabilitiesUrl(port, version)))
    const reference: DocumentationSection = sections.get('reference') ?? { id: 'reference', label: 'API reference', items: [] }
    reference.href = referenceUrl(info, version, id)
    if (domain.product) {
      // Protocol tools and the implementation API retain their native URLs.
      const groups = new Map<string, SidebarItem[]>([['Language API', []]])
      for (const item of linksOf(reference.items)) {
        if (item.href === reference.href) continue
        const route = item.href.slice(base.length)
        const label = route.startsWith(`${prefix}cli/`) ? 'CLI reference'
          : route.startsWith(`${prefix}tools/`) ? 'Tools'
          : domain.product === 'workspace' && item.href !== reference.href ? 'CLI contracts' : 'Language API'
        const entries = groups.get(label) ?? []
        entries.push(item)
        groups.set(label, entries)
      }
      const api = groups.get('Language API') ?? []
      if (API_MODELS[port]) {
        const symbols = productApiNavigation(API_MODELS[port], domain.product, version)
        api.push(...symbols)
        // Keep glossary visits in the same expanded reference tree, with their
        // own active entry rather than falsely selecting the reference index.
        if (symbols.length) api.push({ type: 'link', label: API_GLOSSARY_TITLE, href: `${reference.href}glossary/` })
      }
      groups.set('Language API', api)
      reference.items = [...groups].map(([label, items]) => ({ type: 'group', label,
        ...(label === 'Language API' ? { href: reference.href } : {}), items }))
    } else {
      reference.alternatives = linksOf(reference.items).filter((item) => item.href !== reference.href)
    }
    sections.set('reference', reference)
    if (id === 'mcp') for (const [key, label] of Object.entries(MCP_SECTIONS)) {
      const section = sections.get(key)
      if (!section) continue
      section.label = label
      const groups = mcpSectionGroups(port, key as McpSection)
      section.disabled = groups.length === 0
      // A group names its kind, so its rows need no mark; one that mixes kinds keeps them.
      section.items.push(...groups.map((group): SidebarItem => {
        const quiet = sharesOneKind(group.objects.map((object) => object.kind))
        // The tmux object a tool acts on is a label over its rows, not a page: it links to its place on the index and cannot be selected.
        return { type: 'group', overline: true, label: group.label, href: `${portPageUrl(info, version, `${prefix}${key}`)}#${group.id}`, items: group.objects.map((object) => ({
          type: 'link' as const, label: object.name, kind: object.kind, href: portPageUrl(info, version, object.path), ...(quiet ? { quiet } : {}),
        })) }
      }))
    }
    // Some named areas have no overview. Their first real page is a useful
    // destination without inventing an overview route.
    for (const section of sections.values()) section.href ??= linksOf(section.items)[0]?.href
    const ordered = [...sections.values()].filter((section) => section.href).sort((a, b) => {
      const rank = (key: string) => standardSections.includes(key) ? standardSections.indexOf(key) : standardSections.length
      return rank(a.id) - rank(b.id)
    })
    home.items = [
      { type: 'link', label: 'Overview', href },
      ...ordered.filter((section) => section.id !== 'home' && section.href)
        .map((section): SidebarLinkItem => ({ type: 'link', label: section.label, href: section.href!,
          ...(section.disabled ? { disabled: true } : {}) })),
    ]
    const status = productStatus(info, id, REGISTRY)
    return { id, label: domain.id === 'core' ? 'Core Library' : domain.label, href, scope, sections: ordered,
      ...(domain.product && productIsConcept(info, domain.product) ? { concept: true } : {}),
      ...(status ? { status } : {}) }
  })
}

/**
 * The language page above the products: its hero and the Core, MCP and
 * Workspace selector. Only the page itself selects this surface; everything
 * below it belongs to a product.
 */
export function withLanguageHome(port: string, version: string, products: DocumentationSurface[]): DocumentationSurface[] {
  const info = PORT_BY_SLUG[port]
  const base = portPageUrl(info, version)
  return [{
    id: 'home', label: info.name, href: base,
    sections: [{
      id: 'home', label: 'Home', href: base,
      items: [
        ...products.map((surface): SidebarLinkItem => ({ type: 'link', label: surface.label, href: surface.href })),
        portAreas(port, version),
      ],
    }],
  }, ...products]
}

const cache = new Map<string, Promise<DocumentationSurface[]>>()

/**
 * What the bar under the header leads to: a port's products, or for a root page its tool's site or tmux's.
 *
 * Collection queries are reused across every declaration in a static port build.
 */
export function getDocumentationSurfaces(port: string | undefined, version: string, tool?: Tool) {
  const key = `${port ?? tool?.slug}/${version}`
  const build = async (): Promise<DocumentationSurface[]> => {
    if (tool && !port) {
      const href = withRoot(`/${tool.slug}/`)
      const pages = linksOf(await getSidebar(undefined, version, undefined, tool.slug))
      return [{ id: tool.slug, label: tool.name, href, sections: pages.map((page) => (
        { id: page.href.slice(href.length).split('/')[0] || 'home', label: page.label, href: page.href, items: [] }
      )) }]
    }
    if (!port) {
      const menus = await getSidebar(undefined, version)
      const current = version === 'latest'
      const sections: DocumentationSection[] = [
        { id: 'home', label: current ? 'Home' : 'Current docs →', href: withRoot('/tmux/'), items: [] },
        ...(current ? menus : []).flatMap((item) => item.type === 'group' && item.href
          ? [{ id: item.label.toLowerCase(), label: item.label, href: item.href, items: item.items }] : []),
        ...(current && recordingPorts().length ? [pageSection(CAPABILITIES_TITLE, capabilitiesUrl())] : []),
        { id: 'manual', label: 'CLI manual', href: tmuxManualUrl(version), items: [] },
        { id: 'catalog', label: CATALOG_TITLE, shortLabel: 'Catalog', href: tmuxCatalogUrl(version), items: [] },
        { id: 'reference', label: 'C source reference', shortLabel: 'C reference', href: tmuxReferenceUrl(version), items: [] },
      ]
      sections[0].items = sections.filter((section) => section.href).map((section) => ({
        type: 'link', label: section.label, href: section.href!,
      }))
      return [{ id: 'tmux', label: 'tmux', href: withRoot('/tmux/'), sections }]
    }
    const products = documentationAreas(port).flatMap((domain) => domain.product ? [domain.product] : [])
    const menus = await Promise.all(['core' as const, ...products].map(async (product) =>
      [product, await getSidebar(port, version, product === 'core' ? undefined : product)] as const))
    return withLanguageHome(port, version, buildDocumentationSurfaces(port, version, Object.fromEntries(menus)))
  }
  if (import.meta.env.DEV) return build()
  if (!cache.has(key)) cache.set(key, build())
  return cache.get(key)!
}

/** URL-derived selection also works on direct loads, reloads and browser history. */
export function currentDocumentation(allSurfaces: DocumentationSurface[], currentPath: string) {
  let surfaces = allSurfaces
  const scopeOf = (entry: DocumentationSurface) => entry.scope ?? entry.href
  // The language page itself, and nothing below it, belongs to the Home surface.
  const home = surfaces.find((entry) => entry.id === 'home')
  if (home && currentPath.replace(/\/$/, '') === home.href.replace(/\/$/, '')) {
    return { surface: home, section: home.sections[0], alternative: undefined }
  }
  surfaces = surfaces.filter((entry) => entry.id !== 'home')
  const surface = surfaces.filter((entry) => currentPath.startsWith(scopeOf(entry)))
    .sort((a, b) => scopeOf(b).length - scopeOf(a).length)[0] ?? surfaces[0]
  const path = currentPath.slice(scopeOf(surface).length).split('/')[0] || 'home'
  const key = path === 'source-guide' ? 'guides'
    : path === 'cli' && surface.id === 'workspace' ? 'manual'
    : path === 'cli' || path === 'api' ? 'reference' : path
  const section = surface.sections.filter((entry) => entry.id !== 'home').flatMap((entry) =>
    [entry.href, ...linksOf(entry.items).map((item) => item.href)]
      .filter((href): href is string => Boolean(href && currentPath.startsWith(href)))
      .map((href) => ({ entry, href })))
    .sort((a, b) => b.href.length - a.href.length)[0]?.entry
    ?? surface.sections.find((entry) => entry.id === key) ?? surface.sections[0]
  const alternative = section.alternatives?.filter((item) => !item.external && currentPath.startsWith(item.href))
    .sort((a, b) => b.href.length - a.href.length)[0]
  return { surface, section, alternative }
}
