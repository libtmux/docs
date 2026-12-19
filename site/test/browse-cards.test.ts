import { parseFrontmatter } from '@astrojs/markdown-remark'
import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
vi.mock('astro:content', () => ({ getCollection: vi.fn(async () => []) }))
import { selectPortCards } from '../src/lib/workspace-shared-slots'
import { docsEntriesAvailable } from '../src/lib/page-port-links'
import { destinationOf, rowDestinations } from '../src/lib/section-index'
import type { SidebarItem } from '../src/lib/sidebar'
import { buildDocumentationSurfaces } from '../src/lib/documentation-navigation'
import { PORT_BY_SLUG, portPageUrl, type DocProduct } from '../src/lib/ports'
import { productRows } from '../src/lib/sidebar-head'

interface Card {
  label: string
  href: string
  body: string
  ports?: string[]
}

const index = (section: string, port?: string) => {
  const candidates = [section, ...(port ? [`ports/${port}/${section}`] : [])]
    .map((id) => ({ id, file: new URL(`../src/content/docs/${id}/index.md`, import.meta.url) }))
    .filter(({ file }) => existsSync(file))
    .map(({ id, file }) => {
      const parsed = parseFrontmatter(readFileSync(file, 'utf8'), { frontmatter: 'remove' })
      return { ...parsed, id, data: parsed.frontmatter }
    })
  const selected = docsEntriesAvailable(candidates, port)
  expect(selected, `${port || 'tmux'}:${section}`).toHaveLength(1)
  return selected[0]
}
const cards = (section: string, port?: string) =>
  selectPortCards(index(section).frontmatter.cards as Card[], port)

describe('shared browse cards', () => {
  it.each([
    ['guides', 7], ['concepts', 4], ['topics', 10], ['examples', 3],
  ] as const)('keeps the %s destinations in shared and native version mounts', (section, count) => {
    const shared = cards(section)
    expect(shared).toHaveLength(count)
    expect(new Set(shared.map((card) => card.href)).size).toBe(count)
    for (const port of ['py', 'ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift']) {
      const selected = cards(section, port)
      if (section === 'guides' && port === 'rs') {
        expect(selected.filter((card) => shared.some((item) => item.href === card.href))).toEqual(shared)
        expect(selected.filter((card) => !shared.some((item) => item.href === card.href))
          .map((card) => card.href)).toEqual(['batching-commands/', 'control-mode/'])
        expect(selected).toHaveLength(count + 2)
      } else expect(selected).toEqual(shared)
      for (const version of ['latest', 'v0.46.2', 'v0.1']) {
        const base = `https://libtmux.org/pr-42/en/${port}/${version}/${section}/`
        for (const card of selected) {
          expect(new URL(card.href, base).pathname)
            .toBe(`/pr-42/en/${port}/${version}/${section}/${card.href}`)
        }
      }
    }
    expect(index(section).content).not.toMatch(/^- \*\*\[/m)
  })

  it.each(['ruby', 'lua'])('offers only covered concepts and native guides for %s', (port) => {
    const selected = cards('concepts', port)
    expect(selected.map((card) => card.label)).toEqual([
      'Server, session, window, pane', 'Native guides',
    ])
    for (const version of ['latest', 'v0.46.2', 'v0.1']) {
      const base = `https://libtmux.org/pr-42/en/${port}/${version}/concepts/`
      expect(selected.map((card) => new URL(card.href, base).pathname)).toEqual([
        `/pr-42/en/${port}/${version}/concepts/server-session-window-pane/`,
        `/pr-42/en/${port}/${version}/guides/`,
      ])
    }
  })

  it('preserves unrestricted product cards and treats an empty restriction as no destination', () => {
    const shared: Card = { label: 'Guide', href: './guide/', body: 'Read the guide.' }
    expect(selectPortCards([shared], 'go')).toEqual([shared])
    expect(selectPortCards([shared])).toEqual([shared])
    expect(selectPortCards([{ ...shared, ports: [] }], 'go')).toEqual([])
    expect(selectPortCards([{ ...shared, ports: ['root'] }], 'go')).toEqual([])
    expect(selectPortCards(undefined)).toEqual([])
  })

  it('keeps the published Swift example verification anchors and source checks', () => {
    const selected = index('examples', 'swift')
    expect(selected.id).toBe('ports/swift/examples')
    expect(selected.frontmatter.port).toBe('swift')
    const body = selected.content
    expect(body).toContain('<a id="what-verified-means-per-port"></a>')
    expect(body).toContain('## Source and verification')
    expect(body).toContain('`scripts/check_examples/check_examples.py` checks that README examples match\nsources')
    expect(body).toContain('`swift test --package-path Examples` compiles')
    expect(body).not.toContain('| Swift |')
  })

  it('keeps the native example verification fragment and scopes its shell receipts', () => {
    const selected = index('examples')
    expect(selected.frontmatter.supportedPorts).toEqual([])
    const body = selected.content
    expect(body).toContain('<a id="what-verified-means-per-port"></a>')
    expect(body).toContain('## Source and verification')
    expect(body).toContain('a site build does not execute them')
    expect(body).toContain('`site/test/fixtures/guide-examples.json`')
    expect(body).toContain('`scripts/check-example-prose.py`')
    expect(body).toContain('recorded shell recipe')
    expect(body).toContain('tmux version')
    expect(body).toContain('other examples or other versions')
    expect(body).toContain('/tmux/latest/manual/send-keys/')
    expect(body).not.toMatch(/Swift|check_examples\.py|swift test|\| Port \|/)
  })
})

describe('a product home\'s cards and its sidebar rows (record 0097)', () => {
  const home = '/en/rs/latest/core/'
  // The rows `productRows` draws for a product home: its overview, the installer, one row per section.
  const rows: SidebarItem[] = [
    { type: 'link', label: 'Overview', href: home },
    { type: 'link', label: 'Install', href: `${home}#install`, install: true },
    { type: 'link', label: 'Guides', href: '/en/rs/latest/guides/' },
    { type: 'group', label: 'Topics', href: '/en/rs/latest/topics/', items: [{ type: 'link', label: 'Architecture', href: '/en/rs/latest/topics/architecture/' }] },
    { type: 'link', label: 'Docs', href: 'https://docs.rs/libtmux/', external: true },
  ]

  it('compares links as the browser resolves them, whatever their spelling', () => {
    expect(destinationOf('../guides/', home)).toBe('/en/rs/latest/guides')
    expect(destinationOf('/en/rs/latest/guides', home)).toBe('/en/rs/latest/guides')
    expect(destinationOf('#install', home)).toBe('/en/rs/latest/core#install')
    expect(destinationOf('./tools/', '/en/rs/latest/mcp')).toBe('/en/rs/latest/mcp/tools')
    expect(destinationOf('https://docs.rs/libtmux/', home)).toBe('https://docs.rs/libtmux/')
  })

  it('marks a card whose destination is a row, a group row or a row inside a group, and no other', () => {
    const found = rowDestinations(rows, home)
    const isRow = (href: string) => found.has(destinationOf(href, home))
    expect(isRow('../guides/')).toBe(true)
    expect(isRow('../topics/')).toBe(true)
    expect(isRow('../topics/architecture/')).toBe(true)
    expect(isRow('#install')).toBe(true)
    // Quickstart and Testing are pages inside a section, and no row of their own.
    expect(isRow('../guides/getting-started/')).toBe(false)
    expect(isRow('../guides/testing-with-libtmux/')).toBe(false)
    // A row that leaves the site is not a row of this one.
    expect(isRow('https://docs.rs/libtmux/')).toBe(false)
  })

  it('reads the rows from productRows and keeps a task page that has no row of its own', () => {
    const port = PORT_BY_SLUG.rs!
    const link = (label: string, href: string): SidebarItem => ({ type: 'link', label, href })
    const menus = Object.fromEntries((['core', 'workspace', 'mcp'] as const).map((surface) => {
      const base = (path = '') => portPageUrl(port, 'latest', [surface === 'core' ? '' : surface, path].filter(Boolean).join('/'))
      return [surface, [link('Overview', base()), link('Guides', base('guides')), link('Getting started', base('guides/getting-started')),
        link('Topics', base('topics')), link('Examples', base('examples')), link('API', base('reference')),
        ...(surface === 'workspace' ? [link('CLI manual', base('cli')), link('Configuration', base('configuration')), link('Internals', base('internals'))] : []),
        ...(surface === 'mcp' ? [link('Tools', base('tools'))] : [])]]
    })) as Record<'core' | DocProduct, SidebarItem[]>
    const surfaces = buildDocumentationSurfaces('rs', 'latest', menus)
    const shown = (surface: string, page: string, frontmatter: Card[]) => {
      const rows = rowDestinations(productRows('rs', surfaces.find((entry) => entry.id === surface)!), page)
      return frontmatter.filter((card) => !rows.has(destinationOf(card.href, page))).map((card) => card.label)
    }
    const read = (file: string) => parseFrontmatter(readFileSync(new URL(file, import.meta.url), 'utf8'), { frontmatter: 'remove' }).frontmatter.cards as Card[]
    expect(shown('core', '/rs/latest/core/', read('../src/content/docs/ports/rs/core/index.md'))).toEqual(['Quickstart', 'Testing'])
    expect(shown('mcp', '/rs/latest/mcp/', read('../src/content/docs/ports/rs/mcp/index.md'))).toEqual([])
    expect(shown('workspace', '/rs/latest/workspace/', read('../src/content/_workspace-shared/workspace/index.md')))
      .toEqual(['Install and load', 'Example gallery', 'Runtime support'])
  })

  it('leaves every MCP home with its section links as cards, and none as a "Start here" list', () => {
    for (const port of ['py', 'ts', 'rs', 'go', 'java', 'ruby', 'swift', 'cxx', 'csharp']) {
      const file = new URL(`../src/content/docs/ports/${port}/mcp/index.md`, import.meta.url)
      const parsed = parseFrontmatter(readFileSync(file, 'utf8'), { frontmatter: 'remove' })
      const hrefs = (parsed.frontmatter.cards as Card[]).map((card) => card.href)
      expect(parsed.content, port).not.toContain('## Start here')
      for (const section of ['./tools/', './guides/', './topics/', './examples/', './reference/']) expect(hrefs, port).toContain(section)
      // Every card has a destination: a bare `#install` in YAML is a comment, so it must be quoted.
      for (const card of parsed.frontmatter.cards as Card[]) expect(card.href, `${port} ${card.label}`).toEqual(expect.any(String))
    }
  })
})
