/**
 * Sidebar query logic, shared by Sidebar.astro and DocsLayout.astro.
 *
 * Port pages use their language's navigation. Root pages separate tmux
 * documentation from site metadata, using the same grouping and ordering.
 *
 * `entryPath` is the seam for `[...slug].astro` (or whatever else builds
 * `getStaticPaths()` for the docs collection) to stay in sync with: it must
 * derive the same URL from an entry that this file uses for the entry's
 * sidebar `href`, or a page's own link and its sidebar entry disagree.
 */
import { getCollection } from 'astro:content'
import { MCP_REFERENCE, MCP_SECTIONS } from './mcp-reference'
import type { CollectionEntry } from 'astro:content'
import { PORT_BY_SLUG, portPageUrl, productAvailable, referenceUrl, type DocProduct } from './ports'
import { withPortRoot, withRoot } from './site-root'
import { DEFAULT_LOCALE, type Locale } from '../i18n/locales'
import { localeOf, sourceIdOf } from '../i18n/resolve'
import { docsPath, docsRoutePath } from './docs-paths'
import { docsEntriesAvailable } from './page-port-links'
import { documentationSectionsFor } from './port-documentation'
import { API_MODELS, API_NAV } from './api-models'
import { navTree, referenceBreadcrumbs } from './api-tree'
import { productApiHref } from './product-api'
import { tmuxManualUrl } from './tmux-manual-data'
import { tmuxReferenceUrl } from './tmux-reference'
import { CATALOG_TITLE, tmuxCatalogUrl } from './tmux-catalog'
import { CAPABILITIES_TITLE, capabilitiesUrl, recordingPorts } from './tmux-capabilities'

export interface BreadcrumbItem {
  name: string
  /** Grouping-only ancestors remain readable without inventing a page. */
  url?: string
  symbol?: boolean
}

export interface SidebarLinkItem {
  type: 'link'
  label: string
  href: string
  /** True when the link leaves libtmux.org (an ecosystem reference host). */
  external?: boolean
  disabled?: boolean
  kind?: string
  /** The kind stays on the row for assistive technology, and its mark is not drawn: the group names it. */
  quiet?: boolean
  /** Pages the row's section holds, muted at the row's end. Never zero: an empty section shows none. */
  count?: number
  /** The row jumps to the product's installer; like every row, it draws no icon (record 0060). */
  install?: boolean
}

export interface SidebarGroupItem {
  type: 'group'
  label: string
  /** The section overview belongs on the group row, not in a duplicate child. */
  href?: string
  kind?: string
  items: SidebarItem[]
  /** The group starts open, as a product does in a port's own column. */
  open?: boolean
  /** The group is a label over its rows, not a row: it cannot be selected, as the tmux objects over MCP tools. */
  overline?: boolean
}

export type SidebarItem = SidebarLinkItem | SidebarGroupItem

/** A group whose rows all share one kind says nothing with a mark per row: the group's own name already says it. */
export const sharesOneKind = (kinds: Iterable<string | undefined>): boolean => new Set([...kinds].filter(Boolean)).size <= 1

/** Find a page's actual navigation ancestry, retaining groups without destinations. */
export function sidebarBreadcrumbs(items: SidebarItem[], currentUrl: string): BreadcrumbItem[] {
  const location = new URL(currentUrl, 'https://libtmux.org')
  const matches = (href: string) => {
    const target = new URL(href, location)
    return target.origin === location.origin && target.pathname.replace(/\/$/, '') === location.pathname.replace(/\/$/, '')
  }
  for (const item of items) {
    if (item.type === 'link' && (item.disabled || item.external)) continue
    const crumb = { name: item.label, url: item.href, ...(item.kind ? { symbol: true } : {}) }
    // A group may link to the page of one of its own rows, as a sectioned reference does; the row is the deeper match.
    // A group drawn as a label over its rows, as the tmux object over an MCP tool, is not a place: the trail passes through it.
    if (item.type === 'group') {
      const children = sidebarBreadcrumbs(item.items, currentUrl)
      if (children.length) return item.overline ? children : [crumb, ...children]
    }
    if (item.href && matches(item.href)) return [crumb]
  }
  return []
}

/** Keep documentation scope while replacing the leaf with its sidebar ancestry. */
export function withSidebarBreadcrumbs(crumbs: BreadcrumbItem[], items: SidebarItem[], currentUrl: string): BreadcrumbItem[] {
  if (!crumbs.length) return crumbs
  const path = sidebarBreadcrumbs(items, currentUrl)
  if (!path.length) return crumbs
  if (path.length === 1 && path[0].name === 'Overview') return crumbs
  const prefix = crumbs.slice(0, -1)
  return [...prefix, ...path.filter((entry) => !entry.url || !prefix.some((ancestor) => ancestor.url === entry.url))]
}

/** Existing ancestor pages, followed by the current page, in reading order. */
export async function pageBreadcrumbs(title: string, path: string, version: string, port?: string, locale: Locale = DEFAULT_LOCALE): Promise<BreadcrumbItem[]> {
  const language = port ? PORT_BY_SLUG[port] : undefined
  const url = (route: string) => language ? portPageUrl(language, version, route) : withRoot(`/${route}${route ? '/' : ''}`)
  const tmux = !port && /^tmux(?:\/|$)/.test(path)
  const items: BreadcrumbItem[] = [{ name: language?.name ?? (tmux ? 'tmux' : 'Documentation'), url: url(tmux ? 'tmux' : '') }]
  const model = port ? API_MODELS[port] : undefined
  const symbol = path.startsWith('reference/') ? model?.symbols.find((entry) => entry.slug === path.slice('reference/'.length)) : undefined
  // Port / Product / Section / Page: the core library's reference names its product like every other trail does.
  if (symbol && model && API_NAV[port!]) return [...items,
    { name: 'Core Library', url: url('core') },
    { name: 'API reference', url: url('reference') },
    ...referenceBreadcrumbs(model, API_NAV[port!], navTree(port!), symbol, url('reference'), (entry) => productApiHref(model, entry, version), port!),
  ]
  // The Core Library is the level between a port and its sections (record 0021): `Go / Core Library / Guides / Capturing output`.
  // The reference index and the glossary are the core library's, as the symbol pages above name it. A product's pages name the product instead.
  if (port && path && path !== 'core' && !/^(?:mcp|workspace|api)(?:\/|$)/.test(path)) items.push({ name: 'Core Library', url: url('core') })
  const entries = docsEntriesAvailable(await getCollection('docs', (entry) => !entry.data.port || entry.data.port === port), port)
  const parts = path.split('/').filter(Boolean)
  for (let i = tmux ? 2 : 1; i < parts.length; i++) {
    const route = parts.slice(0, i).join('/')
    const matching = entries.filter((entry) => (port ? docsPath : docsRoutePath)({ ...entry, id: sourceIdOf(entry.id) }) === route)
    const entry = matching.find((entry) => localeOf(entry.id) === locale)
      ?? matching.find((entry) => localeOf(entry.id) === DEFAULT_LOCALE)
    if (entry) items.push({ name: entry.data.title, url: url(route) })
    else if (route === 'reference') items.push({ name: 'API reference', url: url(route) })
  }
  // The Core Library home keeps its navigation label; its H1 is the longer "tmux client library for <Language>".
  if (path && path !== 'tmux') items.push({ name: port && path === 'core' ? 'Core Library' : title, url: url(path) })
  return items
}

interface OrderedLabel {
  order?: number
  label: string
}

/** Ascending by `sidebar.order` when set (unordered items sort last), then alphabetical. */
function byOrderThenLabel<T extends OrderedLabel>(items: T[]): T[] {
  return [...items].sort((a, b) => {
    if (a.order !== undefined && b.order !== undefined) return a.order - b.order || a.label.localeCompare(b.label)
    if (a.order !== undefined) return -1
    if (b.order !== undefined) return 1
    return a.label.localeCompare(b.label)
  })
}

/**
 * A docs entry's URL path. This IS the route param `[...slug].astro` uses
 * (`params: { slug: sourceIdOf(entry.id) }`) — not a path relative to some
 * per-port build root, because the shared 'docs' collection is served from
 * one catch-all route, not one separate build per port.
 *
 * The locale comes off, and only the locale. A translated entry is stored as
 * `ja/concepts/queries` but served from a build whose base is already `/ja/`,
 * so keeping the prefix here composed `/ja/ja/concepts/` — every sidebar
 * link on a translated page, dead. Do not strip a `<port>/` prefix as well:
 * entries are not nested under one today, and if they ever are, `entry.id`
 * already includes it because that route's own param does too.
 */
export function entryPath(entry: CollectionEntry<'docs'>): string {
  return docsPath({ ...entry, id: sourceIdOf(entry.id) })
}

/** Port pages keep their navigation scope even when rendered by a root build. */
function linkHref(entry: CollectionEntry<'docs'>, version: string, port?: string): string {
  if (port) return portPageUrl(PORT_BY_SLUG[port], version, entryPath(entry))
  const path = docsRoutePath({ ...entry, id: sourceIdOf(entry.id) }, process.env.LIBTMUX_DOCS_PORT,
    entry.data.port ? { [entry.data.port]: version } : {})
  const base = import.meta.env.BASE_URL
  return path ? `${base}${path}/` : base
}

/**
 * The reference entries a port-scoped sidebar carries.
 *
 * A list, not one entry. This returned a single link that was *either* the
 * ecosystem host *or* this site, so the two could never coexist — and five of
 * the eight ports were therefore never offering the reference this site
 * generates for them. Rust, Go and Java linked only docs.rs, pkg.go.dev and
 * javadoc.io; Python linked the vendored gp-sphinx build; Swift's entry said
 * "API reference" and went to the port's landing page.
 *
 * All three kinds are worth having and they are different documents:
 *
 * - Ours is generated from the port's own source and cross-links to the other
 *   seven languages. Every port has one.
 * - The ecosystem host is where the rest of that language's world will send a
 *   reader, and it is canonical for them. Named for the host, marked as
 *   leaving, so the click is predictable.
 * - Python additionally has gp-sphinx rendering upstream's own documentation,
 *   which is neither of the above. Which of the two Python entries survives is
 *   what `scripts/compare-reference.mjs` exists to decide; dropping one now
 *   would pre-empt that.
 */
export function referenceEntries(port: string, version: string): SidebarLinkItem[] {
  const p = PORT_BY_SLUG[port]
  if (!p) throw new Error(`sidebar.ts: unknown port slug "${port}"`)

  const entries: SidebarLinkItem[] = [
    // The core library's reference, under this port and version — the
    // Workspace Manager and MCP entries below carry their own.
    { type: 'link', label: 'API reference', href: referenceUrl(p, version), external: false },
  ]

  if (p.ecosystemHost) {
    entries.push({
      type: 'link',
      label: p.ecosystemHost.name,
      href: p.ecosystemHost.url,
      external: true,
    })
  }

  // Not `referenceUrl`, which answers a different question — where a reader
  // should be sent by default. This is the second Python document, named for
  // what it is rather than for where it sits.
  if (port === 'py') {
    entries.push({
      type: 'link',
      label: 'Upstream reference',
      href: withPortRoot(`/py/${version}/api/`),
      external: false,
    })
  }

  return entries
}

/**
 * The port's own documentation areas, as a sidebar group.
 *
 * The four shared sections — the same set `[port]/index.astro` offers as
 * cards — under this port's prefix, so `/reference/ts/` can hand a reader
 * back to `/ts/latest/topics/` rather than leave the reference as a place
 * with no exit. Built from `portPageUrl` rather than spelled out, so the
 * version axis and the port root stay ports.ts's business.
 */
export function portAreas(port: string, version: string): SidebarGroupItem {
  const p = PORT_BY_SLUG[port]
  if (!p) throw new Error(`sidebar.ts: unknown port slug "${port}"`)
  return {
    type: 'group',
    label: 'Documentation',
    items: documentationSectionsFor(port).map((area) => ({
      type: 'link',
      label: `${area[0]!.toUpperCase()}${area.slice(1)}`,
      href: portPageUrl(p, version, area),
    })),
  }
}

/**
 * The sidebar for one section of the docs collection: pages grouped by
 * `sidebar.group` and ordered by `sidebar.order` (falling back to
 * alphabetical at both the item and group level). Pages without a group
 * render as flat top-level links rather than a synthetic single-item group.
 *
 * `port` scopes the query — `entry.data.port === port` — so `undefined`
 * returns the selected root section and a port slug returns that port's
 * own pages. The root `section` keeps site metadata separate from tmux
 * prose and references. An unrecognized `port` throws.
 */
export async function getSidebar(
  port: string | undefined,
  version: string,
  locale: Locale = DEFAULT_LOCALE,
  product?: DocProduct,
  section: 'tmux' | 'meta' = 'tmux',
): Promise<SidebarItem[]> {
  if (port !== undefined && !PORT_BY_SLUG[port]) throw new Error(`sidebar.ts: unknown port slug "${port}"`)

  // Shared prose (no `port` frontmatter) belongs to every language build:
  // /py/latest/concepts/ is the same page as /concepts/ with Python's code
  // fences kept. Matching only `entry.data.port === port` emptied the whole
  // sidebar the moment builds started setting a port, since no shared page
  // carries the field. A page that *does* name a port stays exclusive to it.
  //
  // The source locale defines the page set, in every locale. Scoping the set
  // itself to `locale` instead left a translated build's sidebar listing only
  // the pages translated so far, and hid every placeholder page — the pages
  // that exist precisely so every page answers in every language. A nav that
  // shrinks as you switch language is worse than one that admits what is
  // untranslated.
  const entries = docsEntriesAvailable(await getCollection(
    'docs',
    (entry) =>
      (entry.data.port === undefined || entry.data.port === port) &&
      entry.data.product === product &&
      // The Core Library home is reached from the surface picker, not as a row beside its own sections.
      !(port !== undefined && product === undefined && entryPath(entry) === 'core') &&
      (port !== undefined || /^meta(?:\/|$)/.test(entryPath(entry)) === (section === 'meta')) &&
      localeOf(entry.id) === DEFAULT_LOCALE,
  ), port)

  // The reader's own locale, where it has this page. `entryPath` strips the
  // locale, so a translation and its source share a key; the href is built
  // from the source either way, because the build's base already carries the
  // locale and a placeholder is served at the same path as a translation.
  const translated = new Map<string, CollectionEntry<'docs'>>()
  if (locale !== DEFAULT_LOCALE) {
    const inLocale = docsEntriesAvailable(await getCollection('docs', (entry) => localeOf(entry.id) === locale), port)
    for (const entry of inLocale) translated.set(entryPath(entry), entry)
  }

  const rows = entries.map((entry) => {
    // The translated label when there is one, so the nav reads in the
    // reader's language as far as the translation has got, and in English —
    // not blank, and not a slug — for the rest.
    const localised = translated.get(entryPath(entry)) ?? entry
    return {
      label: localised.data.sidebar?.label ?? localised.data.title,
      href: linkHref(entry, version, port),
      order: entry.data.sidebar?.order,
      group: entry.data.sidebar?.group,
      path: entryPath(entry),
    }
  })

  const ungrouped: SidebarLinkItem[] = byOrderThenLabel(rows.filter((r) => !r.group)).map((r) => ({
    type: 'link',
    label: r.label,
    href: r.href,
  }))

  const groupNames = [...new Set(rows.flatMap((r) => (r.group ? [r.group] : [])))]
  const sectionOrder = ['Guides', 'Concepts', 'Examples', 'Topics']
  const groups: SidebarGroupItem[] = byOrderThenLabel(
    groupNames.map((label) => {
      const items = byOrderThenLabel(rows.filter((r) => r.group === label))
      // Standard sections keep the same reading order in every port.
      // Product-specific groups retain their authored order.
      const sectionPath = [product, label === 'CLI reference' ? 'cli' : label.toLowerCase()].filter(Boolean).join('/')
      const section = items.find((item) => item.path === sectionPath)
      const rank = !product ? sectionOrder.indexOf(label) : -1
      const order = rank >= 0 ? rank : items.find((i) => i.order !== undefined)?.order
      return { label, order, href: section?.href, items: items.filter((item) => item !== section) }
    }),
  ).map(({ label, href, items }) => ({
    type: 'group' as const,
    label: label === 'CLI reference' ? 'CLI manual' : label,
    href,
    items: items.map((i): SidebarLinkItem => ({ type: 'link', label: i.label, href: i.href })),
  }))

  /*
   * Reference first, miscellany last.
   *
   * This read `[...ungrouped, ...groups, referenceEntry(...)]`, which put the
   * two entries in exactly the wrong places: on /ts/latest/concepts/ the
   * 29-entry sidebar opened with "Third-party notices" and closed with "API
   * reference". The licence list had the position a reader's eye lands on and
   * the thing they came for was below twenty-seven other links.
   *
   * `ungrouped` is every page that declares no `sidebar.group`, which today
   * is the notices page and nothing else — so sending it to the end is the
   * general form of "notices last" rather than a special case for one file.
   */
  if (port === undefined && section === 'meta') return [...groups, ...ungrouped]
  // The tmux docs end with the three references every section points into, after the page that compares the ports.
  if (port === undefined) return [...groups,
    // Current docs only, like the prose groups above: a manual for an older tmux does not link the libtmux pages.
    ...(version === 'latest' && recordingPorts().length ? [{ type: 'link' as const, label: CAPABILITIES_TITLE, href: capabilitiesUrl() }] : []),
    { type: 'link', label: 'CLI manual', href: tmuxManualUrl(version) },
    { type: 'link', label: CATALOG_TITLE, href: tmuxCatalogUrl(version) },
    { type: 'link', label: 'C source reference', href: tmuxReferenceUrl(version) },
    ...ungrouped]
  if (product) {
    if (product === 'mcp' && productAvailable(PORT_BY_SLUG[port], 'mcp') && MCP_REFERENCE[port]) ungrouped.splice(1, 0,
      ...Object.entries(MCP_SECTIONS).map(([section, label]) => ({
        type: 'link' as const, label, href: portPageUrl(PORT_BY_SLUG[port], version, `mcp/${section}`),
      })))
    if (product === 'workspace') return [
      ...ungrouped,
      ...groups.filter((group) => group.label !== 'Internals'),
      ...groups.filter((group) => group.label === 'Internals'),
    ]
    return [...ungrouped, ...groups]
  }
  return [...referenceEntries(port, version), ...groups, ...ungrouped]
}

/**
 * Whether `href` (as built by `linkHref`/`referenceUrl` above — base-prefixed,
 * trailing-slashed, possibly absolute) points at the page currently
 * rendering. Trims this build's own base and both sides' slashes before
 * comparing, so it doesn't matter whether the caller's `currentPath` is
 * `Astro.url.pathname` (base-included) or already base-relative.
 */
export function isActivePath(href: string, currentPath: string): boolean {
  const base = import.meta.env.BASE_URL
  const relative = (p: string) => (p.startsWith(base) ? p.slice(base.length) : p).replace(/^\/+|\/+$/g, '')
  return relative(href) === relative(currentPath)
}
