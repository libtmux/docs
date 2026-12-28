/**
 * LLM exports use the HTML renderer's port selection and example sources.
 * API references are linked, rather than inlined into the full prose export.
 */
import { getCollection } from 'astro:content'
import { qualifiedNameOf } from '@libtmux/api-model/reference'
import type { CollectionEntry } from 'astro:content'
import { resolvePortCode } from '../plugins/remark-port-code.mjs'
import { PORTS, PORT_BY_SLUG, hasReference, portPageUrl, productApiPath, productAvailable, productConceptNotice, referenceUrl, workspaceOverviewNotice } from './ports.ts'
import { buildTarget } from './versions.ts'
import { docsPath, docsRoutePath, proseHref, type DocsPage } from './docs-paths.ts'
import { docsEntriesAvailable } from './page-port-links.ts'
import { SITE_ROOT } from './site-root.ts'
import { API_MODELS } from './api-models.ts'
import { MCP_REFERENCE } from './mcp-reference'
import { coreApiSymbols, productApiHref, productApiRoots } from './product-api.ts'
import { tmuxReferenceUrl } from './tmux-reference'
import { buildsTmuxDocumentation, tmuxManualUrl } from './tmux-manual-data.ts'
import { CATALOG_TITLE, tmuxCatalogUrl } from './tmux-catalog.ts'
import { coreHomeMarkdown } from './core-home.ts'
import { selectPortCards } from './workspace-shared-slots.ts'
import { linkProseMarkdown } from './prose-markdown'
import { apiGlossaryBody } from './api-glossary.ts'
import { glossaryPages } from './api-glossary-routes.ts'
import { toolOf } from './tools.ts'

export interface LlmsPage {
  title: string
  description: string
  /** Absolute URL on the deployed site. */
  url: string
  section: string
  body: string
}

/**
 * The title an agent export gives a page: llms.txt, the Markdown twin's heading
 * and the docs.json entry, which must agree. A page with a `shortTitle` keeps
 * its longer `title` as its own heading.
 */
export const agentTitle = (data: { title: string; shortTitle?: string }): string => data.shortTitle ?? data.title

/** Section label for grouping, falling back to the top path segment. */
function sectionOf(entry: CollectionEntry<'docs'>): string {
  const group = entry.data.sidebar?.group
  if (group) return group
  if (entry.data.product) return `${PORT_BY_SLUG[entry.data.port!].name} ${entry.data.product === 'mcp' ? 'MCP' : 'Workspace Manager'}`
  const tool = toolOf(docsPath(entry))
  if (tool) return tool.name
  const [first] = docsPath(entry).split('/')
  return first === entry.id ? 'Overview' : first[0].toUpperCase() + first.slice(1)
}

/**
 * Every prose page this build emits, in sidebar order, with its code narrowed
 * to this build's port.
 */
export async function llmsPages(origin: string, base: string): Promise<LlmsPage[]> {
  const port = process.env.LIBTMUX_DOCS_PORT || undefined
  return docsEntriesAvailable(await getCollection('docs'), port)
    .map((entry) => llmsPage(entry, origin, base))
    .concat(glossaryPages().map((glossary) => ({
      title: glossary.title, description: glossary.description,
      url: new URL(glossary.path, origin).href,
      section: glossary.port ? `${PORT_BY_SLUG[glossary.port].name}${glossary.product ? ` ${glossary.product === 'mcp' ? 'MCP' : 'Workspace Manager'}` : ''} API reference` : 'API reference',
      body: apiGlossaryBody(glossary.path), order: Number.MAX_SAFE_INTEGER,
    })))
    .sort((a, b) => a.section.localeCompare(b.section) || a.order - b.order || a.title.localeCompare(b.title))
}

/**
 * One prose page as this build serves it: its URL, and its Markdown with code
 * narrowed to the build's port and `file=` fences filled in. llms-full.txt
 * concatenates these, and the page's `.md` twin is one of them, so the two
 * cannot drift.
 */
export function llmsPage(entry: CollectionEntry<'docs'>, origin: string, base: string): LlmsPage & { order: number } {
  const port = process.env.LIBTMUX_DOCS_PORT || undefined
  const entryPort = entry.data.port
  const version = port ? buildTarget(process.env).version : 'latest'
  const path = docsRoutePath(entry, port)
  const url = `${origin}${entry.data.product && !port ? `${SITE_ROOT}/` : base}${path ? `${path}/` : ''}`
  let body = resolvePortCode(linkProseMarkdown(entry.body ?? '', entryPort ?? port, entry.data.product, {
    page: entry,
    portSaid: Boolean(entryPort),
    resolved: (href) => new URL(href, url).href,
    authored: (href, owner) => new URL(proseHref(href, SITE_ROOT, owner, owner === port ? version : 'latest'), url).href,
  }), port, entryPort)
  if (entryPort && !entry.data.product && docsPath(entry) === 'core') body += coreHomeMarkdown(entryPort, version, origin)
  const cards = selectPortCards(entry.data.cards, entryPort ?? port)
  if (cards.length) {
    body += `\n\n${cards.map((card) => `- [${card.label}](${new URL(proseHref(card.href, SITE_ROOT, entryPort ?? port, version), url).href}): ${card.body}`).join('\n')}\n`
  }
  if (entryPort && entry.data.product) {
    const notice = entry.data.product === 'workspace' && docsPath(entry) === 'workspace'
      ? workspaceOverviewNotice(PORT_BY_SLUG[entryPort])
      : productConceptNotice(PORT_BY_SLUG[entryPort], entry.data.product)
    if (notice) body = `**${notice.title}** ${notice.body}\n\n${body}`
  }
  if (entryPort && entry.data.product && productAvailable(PORT_BY_SLUG[entryPort], entry.data.product)
    && docsPath(entry) === productApiPath(entry.data.product)) {
    const model = API_MODELS[entryPort]
    const symbols = productApiRoots(model, entry.data.product)
    body += `\n\n## API declarations\n\n${symbols.map((symbol) => `- [${qualifiedNameOf(symbol)}](${origin}${productApiHref(model, symbol, version)})`).join('\n')}\n`
    if (entry.data.product === 'mcp' && MCP_REFERENCE[entryPort]) body += `\n[Protocol catalog](${origin}${portPageUrl(PORT_BY_SLUG[entryPort], version, 'mcp/tools').replace(/\/$/, '.json')})\n`
  }
  return {
    title: agentTitle(entry.data),
    description: entry.data.description ?? '',
    url,
    section: sectionOf(entry),
    body,
    order: entry.data.sidebar?.order ?? Number.MAX_SAFE_INTEGER,
  }
}

/**
 * The prose entries this build serves, each paired with its route.
 *
 * `[...slug].md.ts` writes one Markdown twin per entry and `docs.json` names
 * them. Deriving the set twice is how a manifest comes to advertise a file
 * nothing builds, so both read it from here.
 */
export function proseRoutes<T extends DocsPage>(
  entries: T[],
  port?: string,
): { entry: T; route: string }[] {
  return docsEntriesAvailable(entries, port).map((entry) => ({ entry, route: docsRoutePath(entry, port) }))
}

/** The one-line header both files share, naming the port when there is one. */
export function llmsHeader(): { title: string; blurb: string } {
  const port = process.env.LIBTMUX_DOCS_PORT || undefined
  const p = port ? PORT_BY_SLUG[port] : undefined
  if (!p) {
    return {
      title: 'libtmux',
      blurb: `Typed tmux control libraries for ${PORTS.map((port) => port.name).join(', ')}. This site includes shared concepts and language-specific guides, examples and API references.`,
    }
  }
  return {
    title: `libtmux for ${p.name}`,
    blurb: `The ${p.name} library (${p.packageName}). These pages include its guides, tested examples and API documentation.`,
  }
}

/**
 * The reference entry, when this port has one to point at.
 *
 * Absolute, like every other URL in these files. An agent fetches llms.txt
 * out of band and has no page to resolve a root-relative path against —
 * referenceUrl() returns one for a self-hosted port and a full URL for an
 * ecosystem host, so only the former needs the origin.
 */
export function referenceLine(origin: string): string | null {
  if (buildsTmuxDocumentation()) return `- [tmux manual](${origin}${tmuxManualUrl()}): versioned command syntax and the tmux manual.\n- [tmux ${CATALOG_TITLE.toLowerCase()}](${origin}${tmuxCatalogUrl()}): every tmux option, hook and format variable with its type, scope, default and release history.\n- [tmux C source reference](${origin}${tmuxReferenceUrl()}): internal C declarations, members and source links by tmux version.`
  const port = process.env.LIBTMUX_DOCS_PORT || undefined
  const p = port ? PORT_BY_SLUG[port] : undefined
  if (!p || !hasReference(p)) return null
  const { version } = buildTarget(process.env)
  const url = referenceUrl(p, version)
  const absolute = url.startsWith('/') ? `${origin}${url}` : url
  // Always ours now: `referenceUrl` returns this site's extracted reference
  // for all eight ports. Where a canonical ecosystem host also exists it is
  // named separately, by `referenceEntries`.
  const where = 'libtmux.org'
  return `- [${p.name} API reference](${absolute}): every public symbol, generated from the source. Hosted on ${where}.`
}

/** The most root declarations llms.txt lists for one port; larger APIs link their index. */
const REFERENCE_ENTRY_LIMIT = 80

/**
 * The classes and modules at the top of the selected port's API, each with the
 * first sentence its source documents it with. Empty outside a port build and
 * for an API too large to list here, which the reference line already links.
 */
export function referenceEntries(origin: string): string[] {
  const port = process.env.LIBTMUX_DOCS_PORT || undefined
  const model = port ? API_MODELS[port] : undefined
  if (!model || !hasReference(PORT_BY_SLUG[port!])) return []
  const { version } = buildTarget(process.env)
  const symbols = coreApiSymbols(model)
  const ids = new Set(symbols.map((symbol) => symbol.id))
  const roots = symbols.filter((symbol) => !symbol.parent || !ids.has(symbol.parent))
    .sort((a, b) => a.name.localeCompare(b.name))
  if (roots.length > REFERENCE_ENTRY_LIMIT) return []
  return roots.map((symbol) => {
    // `[[name]]` and `[[ns/name]]` are source cross-references; show the name.
    const summary = (symbol.doc?.summary ?? '').replace(/\[\[(?:[^\]/]*\/)?([^\]]+)\]\]/g, '$1').trim()
    const href = productApiHref(model, symbol, version)
    return `- [${qualifiedNameOf(symbol)}](${href.startsWith('/') ? origin + href : href})${summary ? `: ${summary}` : ''}`
  })
}

/** Whether this build's port ships an MCP server, so its exports may mention MCP contracts. */
export function exportsMcpContracts(): boolean {
  const port = process.env.LIBTMUX_DOCS_PORT || undefined
  return !port || productAvailable(PORT_BY_SLUG[port], 'mcp')
}
