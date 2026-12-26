import { afterEach, describe, expect, it, vi } from 'vitest'
vi.mock('astro:content', () => ({ getCollection: vi.fn(async () => []) }))
import { API_MODELS, API_NAV } from '../src/lib/api-models'
import { bucketAncestors, referenceBreadcrumbs, type TreeBucket } from '../src/lib/api-tree'
import { pageBreadcrumbs, portAreas, sidebarBreadcrumbs, withSidebarBreadcrumbs } from '../src/lib/sidebar'
import { referenceUrl, PORT_BY_SLUG } from '../src/lib/ports'
import { tmuxReferenceContext, tmuxSourceModel } from '../src/lib/tmux-reference'

afterEach(() => vi.unstubAllEnvs())

describe('sidebar-derived breadcrumbs', () => {
  it('offers only the registered Haskell section overview', () => {
    expect(portAreas('haskell', 'latest').items).toEqual([
      { type: 'link', label: 'Guides', href: '/haskell/guides/' },
    ])
  })
  it('retains Scala category and declaration ancestors with real index targets', async () => {
    const model = API_MODELS.scala
    const symbol = model.symbols.find((entry) => entry.id === 'io.github.libtmux.scaladsl.generated.PaneFields.active')!
    const crumbs = await pageBreadcrumbs('PaneFields.active', `reference/${symbol.slug}`, 'latest', 'scala')
    const base = referenceUrl(PORT_BY_SLUG.scala, 'latest')
    // Port / Product / Section / Page: the product is named, as the MCP and Workspace Manager trails name theirs.
    expect(crumbs.map((entry) => entry.name)).toEqual(['Scala', 'Core Library', 'API reference', 'Queries', 'Fields', 'PaneFields', 'active'])
    expect(crumbs[1].url).toBe('/scala/core/')
    expect(crumbs[3].url).toBe(`${base}#section-queries`)
    expect(crumbs[4].url).toBe(`${base}#section-queries-fields`)
    expect(crumbs[5].url).toBe(`${base}io-github-libtmux-scaladsl-generated-panefields/`)
    expect(crumbs.at(-1)?.url).toBe(`${base}${symbol.slug}/`)
  })

  it('uses a cmdlet’s own sidebar placement rather than its unrelated module', async () => {
    const symbol = API_MODELS.powershell.symbols.find((entry) => entry.name === 'Get-TmuxPane')!
    const crumbs = await pageBreadcrumbs(symbol.name, `reference/${symbol.slug}`, 'latest', 'powershell')
    expect(crumbs.map((entry) => entry.name)).toEqual(['PowerShell', 'Core Library', 'API reference', 'Pane', 'Get-TmuxPane'])
  })

  it.each(['rs', 'cxx', 'kotlin'])('names the %s Core Library home by its short label, not its heading', async (slug) => {
    const crumbs = await pageBreadcrumbs(`tmux client library for ${PORT_BY_SLUG[slug]!.language}`, 'core', 'latest', slug)
    expect(crumbs.map((entry) => entry.name)).toEqual([PORT_BY_SLUG[slug]!.name, 'Core Library'])
    expect(crumbs.at(-1)?.url).toBe(`/${slug}/core/`)
  })

  it('uses a canonical Julia function placement instead of a contextual shortcut', async () => {
    const symbol = API_MODELS.julia.symbols.find((entry) => entry.id === 'LibTmux.snapshot')!
    const crumbs = await pageBreadcrumbs(symbol.name, `reference/${symbol.slug}`, 'latest', 'julia')
    expect(crumbs.map((entry) => entry.name)).toEqual(['Julia', 'Core Library', 'API reference', 'Snapshots', 'snapshot'])
  })

  it('includes the native C reference category and owning declaration', () => {
    const model = tmuxSourceModel('3.2a')
    const symbol = model.symbols.find((entry) => entry.parent === 'c:struct:window_pane')!
    const crumbs = tmuxReferenceContext('3.2a', symbol).breadcrumbs
    expect(crumbs.map((entry) => entry.name)).toEqual(['tmux', 'Reference (3.2a)', 'Pane', 'window_pane', symbol.name])
  })

  it('retains deeper grouping-only ancestors without linking them to an unrelated declaration', () => {
    const original = API_MODELS.scala
    const owner = original.symbols.find((entry) => entry.id === 'io.github.libtmux.scaladsl.generated.PaneFields')!
    const member = original.symbols.find((entry) => entry.parent === owner.id)!
    const model = { ...original, symbols: [owner, member] }
    const tree: TreeBucket[] = [{ id: 'queries', label: 'Queries', collapsed: false, entries: [], children: [
      { id: 'fields', label: 'Fields', collapsed: false, entries: [], children: [
        { id: 'pane', label: 'Pane fields', collapsed: false, children: [], entries: [
          { id: owner.id, name: 'PaneFields', slug: owner.slug!, kind: owner.kind },
        ] },
      ] },
    ] }]
    const nav = { ...API_NAV.scala, placement: { [owner.id]: 'pane' } }
    const crumbs = referenceBreadcrumbs(model, nav, tree, member, '/pr-scala-12/reference/', (entry) => `/pr-scala-12/reference/${entry.slug}/`)
    expect(crumbs.map((entry) => entry.name)).toEqual(['Queries', 'Fields', 'Pane fields', 'PaneFields', member.name])
    expect(crumbs.slice(0, 2).every((entry) => entry.url === undefined)).toBe(true)
    expect(crumbs[2].url).toBe('/pr-scala-12/reference/#section-pane')
    expect(bucketAncestors(tree, 'pane').map((bucket) => bucket.id)).toEqual(['queries', 'fields', 'pane'])
  })

  it('uses actual nested sidebar labels and retains a namespace without a page', () => {
    const items = [{ type: 'group' as const, label: 'Language API', href: '/pr-julia-12/mcp/reference/', items: [
      { type: 'group' as const, label: 'ModelContextProtocol', kind: 'module', items: [
        { type: 'group' as const, label: 'Application', kind: 'struct', href: '/pr-julia-12/mcp/reference/application/', items: [
          { type: 'link' as const, label: 'close', kind: 'method', href: '/pr-julia-12/mcp/reference/application-close/' },
        ] },
      ] },
    ] }]
    const prefix = [{ name: 'Julia', url: '/pr-julia-12/' }, { name: 'MCP', url: '/pr-julia-12/mcp/' },
      { name: 'API reference', url: '/pr-julia-12/mcp/reference/' },
      { name: 'Application.close', url: '/pr-julia-12/mcp/reference/application-close/' }]
    const crumbs = withSidebarBreadcrumbs(prefix, items, '/pr-julia-12/mcp/reference/application-close/?mode=full#parameter')
    expect(crumbs.map((entry) => entry.name)).toEqual(['Julia', 'MCP', 'API reference', 'ModelContextProtocol', 'Application', 'close'])
    expect(crumbs[3].url).toBeUndefined()
    expect(crumbs.at(-1)?.symbol).toBe(true)
    expect(sidebarBreadcrumbs(items, '/julia/mcp/reference/application-close/')).toEqual([])
    expect(withSidebarBreadcrumbs([], items, '/pr-julia-12/mcp/reference/application/')).toEqual([])
  })

  it('passes through a group drawn as a label over its rows: the tmux object over an MCP tool is not an ancestor', () => {
    const items = [{ type: 'group' as const, label: 'Pane', overline: true, href: '/go/mcp/tools/#tools-pane', items: [
      { type: 'link' as const, label: 'capture_pane', kind: 'tool', quiet: true, href: '/go/mcp/tools/capture_pane/' },
    ] }]
    expect(sidebarBreadcrumbs(items, '/go/mcp/tools/capture_pane/').map((entry) => entry.name)).toEqual(['capture_pane'])
    // A group that is a place, as a sectioned reference's, is still an ancestor.
    const place = [{ ...items[0]!, overline: undefined }]
    expect(sidebarBreadcrumbs(place, '/go/mcp/tools/capture_pane/').map((entry) => entry.name)).toEqual(['Pane', 'capture_pane'])
    const crumbs = [{ name: 'Go', url: '/go/' }, { name: 'MCP', url: '/go/mcp/' }, { name: 'Tools', url: '/go/mcp/tools/' }, { name: 'capture_pane', url: '/go/mcp/tools/capture_pane/' }]
    expect(withSidebarBreadcrumbs(crumbs, items, '/go/mcp/tools/capture_pane/').map((entry) => entry.name)).toEqual(['Go', 'MCP', 'Tools', 'capture_pane'])
  })

  it('does not mistake disabled or external entries for the current page', () => {
    expect(sidebarBreadcrumbs([
      { type: 'link', label: 'Disabled', href: '/reference/member/', disabled: true },
      { type: 'link', label: 'External', href: 'https://libtmux.org/reference/member/', external: true },
      { type: 'link', label: 'Same path, foreign origin', href: 'https://example.com/reference/member/' },
    ], '/reference/member/')).toEqual([])
  })

  it('keeps product identity when its landing sidebar calls the page Overview', () => {
    for (const name of ['MCP', 'Workspace Manager']) {
      const root = name === 'MCP' ? '/julia/mcp/' : '/julia/workspace/'
      const crumbs = [{ name: 'Julia', url: '/julia/' }, { name, url: root }]
      const items = [{ type: 'link' as const, label: 'Overview', href: root }]
      expect(withSidebarBreadcrumbs(crumbs, items, root)).toEqual(crumbs)
    }
  })
})
