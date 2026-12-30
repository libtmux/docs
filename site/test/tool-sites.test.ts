import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseFrontmatter } from '@astrojs/markdown-remark'
import type { CollectionEntry } from 'astro:content'
import { getCollection } from 'astro:content'
import { createComponent, render as template } from 'astro/compiler-runtime'
import { Window } from 'happy-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'
import { documentationTitle } from '../src/lib/branding'
import { currentDocumentation, getDocumentationSurfaces } from '../src/lib/documentation-navigation'
import { llmsPage } from '../src/lib/llms'
import { pagePortLinks } from '../src/lib/page-port-links'
import { PORTS } from '../src/lib/ports'
import { getSidebar, pageBreadcrumbs, withSidebarBreadcrumbs, type SidebarItem } from '../src/lib/sidebar'
import { TOOLS, toolOf } from '../src/lib/tools'
import { GET as manifest } from '../src/pages/docs.json'

vi.mock('astro:content', () => ({ getCollection: vi.fn(async () => []), render: vi.fn(async () => ({ headings: [] })) }))

const CONTENT = new URL('../src/content/docs/', import.meta.url)
const publicFile = (path: string) => fileURLToPath(new URL(`../public${path}`, import.meta.url))

/** Every page of the tools' sites, as its collection entry. */
const pages = TOOLS.flatMap(({ slug }) => readdirSync(new URL(`${slug}/`, CONTENT)).map((file) => {
  const { frontmatter, content } = parseFrontmatter(readFileSync(new URL(`${slug}/${file}`, CONTENT), 'utf8'))
  return { id: file === 'index.md' ? slug : `${slug}/${file.replace(/\.md$/, '')}`, collection: 'docs', body: content, data: frontmatter } as unknown as CollectionEntry<'docs'>
}))
const tmuxGuide = { id: 'guides/sending-keys', collection: 'docs', body: '', data: { title: 'Sending keys', supportedPorts: [], sidebar: { group: 'Guides' } } } as unknown as CollectionEntry<'docs'>
const pagesOf = (slug: string) => pages.filter(({ id }) => id === slug || id.startsWith(`${slug}/`))
const hrefs = (items: SidebarItem[]): string[] => items.flatMap((item) => item.type === 'link' ? [item.href] : hrefs(item.items))

beforeEach(() => {
  vi.mocked(getCollection<'docs'>).mockImplementation(async (_collection, filter) => [...pages, tmuxGuide].filter((entry) => !filter || filter(entry)))
})
afterEach(() => { vi.mocked(getCollection).mockResolvedValue([]) })

it('lists the mise plugin and the GitHub Action by their project names', () => {
  expect(TOOLS.map(({ slug, name, repo }) => [slug, name, repo])).toEqual([
    ['mise-tmux', 'mise-tmux', 'libtmux/mise-tmux'],
    ['setup-tmux', 'setup-tmux', 'libtmux/setup-tmux'],
  ])
  expect(toolOf('mise-tmux')?.slug).toBe('mise-tmux')
  expect(toolOf('/setup-tmux/versions/')?.slug).toBe('setup-tmux')
  for (const path of ['', 'tmux', 'tmux/guides/mise-tmux', 'mise-tmux-notes', 'meta/mise-tmux']) expect(toolOf(path), path).toBeUndefined()
})

it('gives each tool its own icon, with a record of where it comes from', () => {
  const digests = TOOLS.map(({ slug, artwork }) => {
    expect(artwork).toBe(`/brand/tools/${slug}/icon.svg`)
    const digest = createHash('sha256').update(readFileSync(publicFile(artwork))).digest('hex')
    const provenance = JSON.parse(readFileSync(publicFile(`/brand/tools/${slug}/provenance.json`), 'utf8'))
    expect(provenance.sha256, slug).toBe(digest)
    return digest
  })
  expect(new Set(digests).size).toBe(TOOLS.length)
  // mise-tmux's icon adapts mise's own logo, so the logo's license notice goes with it.
  const { license } = JSON.parse(readFileSync(publicFile('/brand/tools/mise-tmux/provenance.json'), 'utf8'))
  expect(license.spdx).toBe('MIT')
  expect(createHash('sha256').update(readFileSync(publicFile(`/brand/tools/mise-tmux/${license.file}`))).digest('hex')).toBe(license.sha256)
})

describe('the port picker', () => {
  async function render(props: Record<string, unknown> = {}) {
    const picker = await loadAstroTemplate('components/PagePortSwitcher.astro')
    const win = new Window()
    win.document.body.innerHTML = await renderAstroTemplate(picker, {
      props: { entries: pagePortLinks({ pagePath: '', version: 'latest', docs: [] }), ...props },
    })
    return win.document
  }
  const headings = (document: Awaited<ReturnType<typeof render>>) => [...document.querySelectorAll('[data-picker-group] > h3')].map((heading) => heading.textContent)

  it('puts Tools after the language families and before tmux, and counts languages only', async () => {
    const document = await render({ portSlug: 'go' })
    expect(headings(document).slice(-2)).toEqual(['Tools', 'tmux'])
    expect(headings(document).filter((heading) => heading === 'Tools')).toHaveLength(1)
    const group = [...document.querySelectorAll('[data-picker-group]')].at(-2)!
    expect([...group.querySelectorAll('a')].map((link) => [link.textContent.trim(), link.getAttribute('href'), link.querySelector('img')?.getAttribute('src')]))
      .toEqual(TOOLS.map(({ slug, name, artwork }) => [name, `/${slug}/`, artwork]))
    expect([...document.querySelectorAll('.tmux-area a')].map((link) => link.getAttribute('href'))).toEqual(['/tmux/'])
    expect(document.querySelector('.doc-picker-count')?.textContent).toBe(String(PORTS.length))
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1)
  })

  it.each(PORTS)('names $name in full at every width', async ({ slug, name }) => {
    const summary = (await render({ portSlug: slug })).querySelector('summary')!
    expect(summary.querySelector('.page-port-name')?.textContent).toBe(name)
    expect(summary.querySelector('.page-port-short-name')?.textContent).toBe(name)
  })

  it.each(TOOLS)('shows $name as the current choice on its pages', async (tool) => {
    const document = await render({ tool })
    const current = [...document.querySelectorAll('[aria-current]')]
    expect(current.map((link) => link.getAttribute('href'))).toEqual([`/${tool.slug}/`])
    expect(current[0]!.querySelector('.doc-picker-check')?.textContent).toBe('✓')
    const summary = document.querySelector('summary')!
    expect(summary.getAttribute('aria-label')).toBe(`${tool.name}: choose a programming language, a tool or tmux documentation`)
    expect(summary.querySelector('.page-port-icon img')?.getAttribute('src')).toBe(tool.artwork)
    expect(summary.querySelector('.page-port-name')?.textContent).toBe(tool.name)
    expect(summary.querySelector('.page-port-short-name')?.textContent).toBe(tool.name)
  })
})

describe.each(TOOLS)('the $name site', (tool) => {
  const home = `/${tool.slug}/`

  it('has an overview and its own sidebar, apart from tmux and from every port', async () => {
    const own = pagesOf(tool.slug)
    expect(own.map(({ id }) => id)).toContain(tool.slug)
    const sidebar = await getSidebar(undefined, 'latest', undefined, tool.slug)
    expect(hrefs(sidebar)[0]).toBe(home)
    expect(hrefs(sidebar).sort()).toEqual(own.map(({ id }) => `/${id}/`).sort())
    expect(hrefs(await getSidebar(undefined, 'latest')).filter((href) => href.startsWith(home))).toEqual([])
    expect(hrefs(await getSidebar(undefined, 'latest', undefined, 'meta')).filter((href) => href.startsWith(home))).toEqual([])
    expect(hrefs(await getSidebar('go', 'latest')).filter((href) => href.includes(tool.slug))).toEqual([])
  })

  it('offers its pages, and no tmux version, in the bar under the header', async () => {
    const surfaces = await getDocumentationSurfaces(undefined, 'latest', tool)
    expect(surfaces.map(({ id, label, href }) => [id, label, href])).toEqual([[tool.slug, tool.name, home]])
    expect(surfaces[0]!.sections.map((section) => section.href).sort()).toEqual(pagesOf(tool.slug).map(({ id }) => `/${id}/`).sort())
    for (const { id } of pagesOf(tool.slug)) expect(currentDocumentation(surfaces, `/${id}/`).section.href).toBe(`/${id}/`)

    const strip = await loadAstroTemplate('components/docs/DocumentationContext.astro', {
      real: ['components/docs/SurfacePicker.astro'], stubs: { 'components/VersionSwitcher.astro': '<div data-version-picker />' },
    })
    const render = async (path: string) => {
      const win = new Window()
      win.document.body.innerHTML = await renderAstroTemplate(strip, { url: `https://libtmux.org${path}`, props: { version: 'latest', sourcePath: path.replace(/^\/|\/$/g, '') } })
      return win.document
    }
    const document = await render(home)
    expect(document.querySelector('[data-surface-picker] > summary')?.getAttribute('aria-label')).toBe(`Choose documentation: ${tool.name}, Overview`)
    expect([...document.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual([tool.artwork, tool.artwork])
    expect(document.querySelector('.surface-picker-footer')?.textContent).toBe(tool.name)
    expect(document.querySelector('.surface-group-name small')?.textContent).toBe(tool.summary)
    expect(document.querySelector('[data-version-picker]')).toBeNull()
    expect((await render('/tmux/')).querySelector('[data-version-picker]'), 'tmux keeps its versions').not.toBeNull()
  })

  it('names itself in breadcrumbs, tab titles, the llms index and docs.json', async () => {
    const sidebar = await getSidebar(undefined, 'latest', undefined, tool.slug)
    const { pages: listed } = await (await manifest({ site: new URL('https://libtmux.org') } as Parameters<typeof manifest>[0])).json() as { pages: { url: string; section: string }[] }
    for (const entry of pagesOf(tool.slug)) {
      const { title, shortTitle, description } = entry.data
      const crumbs = withSidebarBreadcrumbs(await pageBreadcrumbs(title, entry.id, 'latest'), sidebar, `/${entry.id}/`)
      expect(crumbs[0]).toEqual({ name: tool.name, url: home })
      expect(crumbs.map(({ url }) => url)).toEqual(entry.id === tool.slug ? [home] : [home, `/${entry.id}/`])
      expect(documentationTitle({ title: shortTitle ?? title, pagePath: entry.id }).title)
        .toBe(entry.id === tool.slug ? `${tool.name} | libtmux.org` : `${shortTitle ?? title} | ${tool.name} | libtmux.org`)
      expect(description!.length, `${entry.id} description`).toBeLessThanOrEqual(160)
      expect(llmsPage(entry, 'https://libtmux.org', '/').section).toBe(tool.name)
      expect(listed.find(({ url }) => url === `https://libtmux.org/${entry.id}/`)?.section, `${entry.id} in docs.json`).toBe(tool.name)
    }
  })

  it('heads its pages with its own identity', async () => {
    const seo = await loadAstroTemplate('components/Seo.astro')
    const icons = await loadAstroTemplate('components/BrandIcons.astro')
    const win = new Window()
    win.document.write(`<html><head>${await renderAstroTemplate(seo, { props: { title: tool.name, pagePath: tool.slug, version: 'latest', kind: 'trunk' } })}${
      await renderAstroTemplate(icons, { props: { pagePath: tool.slug } })}</head></html>`)
    const { document } = win
    const content = (name: string) => document.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute('content')
    expect(document.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`https://libtmux.org${home}`)
    expect(content('robots')).toBe('index, follow')
    expect(content('description')).toBe(tool.description)
    expect([content('og:image'), content('og:image:type'), content('og:image:alt'), content('twitter:card')])
      .toEqual([`https://libtmux.org${tool.artwork}`, 'image/svg+xml', tool.name, 'summary'])
    expect([...document.querySelectorAll('link[rel="icon"]')].map((link) => link.getAttribute('href'))).toEqual([tool.artwork])
    const graph = JSON.parse(document.querySelector('script[type="application/ld+json"]')!.textContent)['@graph']
    expect(graph.find((node: { '@type': string }) => node['@type'] === 'SoftwareSourceCode'))
      .toMatchObject({ '@id': `https://libtmux.org/#${tool.slug}`, name: tool.name, codeRepository: `https://github.com/${tool.repo}` })
    expect(graph.find((node: { '@type': string }) => node['@type'] === 'TechArticle').about).toEqual({ '@id': `https://libtmux.org/#${tool.slug}` })
  })
})

it('links both tools, and the mise.toml they share, from Install tmux', async () => {
  const overview = await loadAstroTemplate('components/tmux/Overview.astro')
  const win = new Window()
  win.document.body.innerHTML = await renderAstroTemplate(overview, {})
  const install = win.document.querySelector('section[aria-labelledby="tmux-install"]')!
  for (const { slug } of TOOLS) expect(install.querySelector(`a[href="/${slug}/"]`), slug).not.toBeNull()
  expect(install.textContent).toContain('mise.toml')
})

it.each(pages.map((entry) => [entry.id, entry] as const))('exports %s with only the links it was written with', (_id, entry) => {
  const absolute = (url: string) => new URL(url, `https://libtmux.org/${entry.id}/`).href
  const urls = (text: string) => [...text.matchAll(/\]\(<?([^)>]+)>?\)/g)].map(([, url]) => absolute(url!))
  // `mise.toml`, `version` and `prefix` are also names in a port's repository or of tmux.
  expect(urls(llmsPage(entry, 'https://libtmux.org', '/').body)).toEqual([...urls(entry.body!), ...(entry.data.cards ?? []).map(({ href }) => absolute(href))])
})

describe('an overview page', () => {
  it.each(TOOLS)('opens $name with its install steps and ends with its cards', async (tool) => {
    const entry = pagesOf(tool.slug).find(({ id }) => id === tool.slug)!
    const page = await loadAstroTemplate('components/docs/DocPage.astro', {
      real: ['components/docs/SectionBody.astro', 'components/DocCard.astro'],
      modules: { 'astro:content': { getCollection, render: async () => ({ Content: createComponent(() => template`<p data-steps>${entry.body}</p>`), headings: [] }) } },
    })
    const win = new Window()
    win.document.body.innerHTML = await renderAstroTemplate(page, { url: `https://libtmux.org/${tool.slug}/`, props: { entry } })
    const steps = win.document.querySelectorAll('[data-steps]')
    expect(steps).toHaveLength(1)
    const cards = [...win.document.querySelectorAll('.doc-card')]
    expect(cards.map((card) => card.getAttribute('href'))).toEqual(entry.data.cards!.map(({ href }) => href))
    for (const card of cards) expect(steps[0]!.compareDocumentPosition(card) & 4, 'a card follows the steps').toBeTruthy()
  })

  it.each(TOOLS)('says on $name that it is an early release', async (tool) => {
    const layout = await loadAstroTemplate('layouts/BaseLayout.astro', { real: ['components/PrereleaseNotice.astro'] })
    const notice = async (pagePath: string) => {
      const win = new Window()
      win.document.write(await renderAstroTemplate(layout, { url: `https://libtmux.org/${pagePath}/`, props: { title: tool.name, pagePath, pageSource: { repo: 'libtmux/docs', ref: 'main', path: 'x.md' } } }))
      return win.document.querySelector('[data-prerelease-notice] .prerelease-notice__badge')?.textContent
    }
    for (const { id } of pagesOf(tool.slug)) expect(await notice(id), id).toBe('Early release')
    expect(await notice('tmux'), 'tmux has releases of its own').toBeUndefined()
  })

  it.each(TOOLS)('opens $name with its icon, its sentence, its repository and its own sidebar', async (tool) => {
    const layout = await loadAstroTemplate('layouts/DocsLayout.astro', {
      real: ['components/DocumentationHero.astro', 'components/PortLinks.astro', 'components/PagePortSwitcher.astro'],
      stubs: { 'layouts/BaseLayout.astro': '---\nconst { repository } = Astro.props\n---\n<div data-repository={repository}><slot name="header-navigation" /><slot name="context" /><slot /></div>',
        'components/docs/DocumentationContext.astro': '<div data-context />',
        'components/docs/Sidebar.astro': '---\nconst { navigation } = Astro.props\n---\n<nav data-sidebar={JSON.stringify(navigation)} />' },
    })
    const { title, subtitle } = pagesOf(tool.slug).find(({ id }) => id === tool.slug)!.data
    const win = new Window()
    win.document.body.innerHTML = await renderAstroTemplate(layout, { url: `https://libtmux.org/${tool.slug}/`, props: { title, subtitle, pagePath: tool.slug, overview: true } })
    const hero = win.document.querySelector('.port-hero')!
    expect(win.document.querySelectorAll('h1')).toHaveLength(1)
    expect(hero.querySelector('h1')?.textContent).toBe(tool.name)
    expect(hero.querySelector('img')?.getAttribute('src')).toBe(tool.artwork)
    expect(hero.querySelector('.port-hero__tagline')?.textContent).toBe(subtitle)
    // Neither tool has a website of its own beside these pages.
    expect([...hero.querySelectorAll('.port-links a')].map((link) => link.getAttribute('href'))).toEqual([`https://github.com/${tool.repo}`])
    expect(win.document.querySelector('[data-repository]')?.getAttribute('data-repository')).toBe(tool.repo)
    expect(win.document.querySelector('[data-page-port-switcher] [aria-current]')?.getAttribute('href')).toBe(`/${tool.slug}/`)
    // No port has a copy of a tool's page, so each row opens its port's home. None says "No matching page".
    expect(win.document.querySelector('[data-page-port-switcher] a[data-port="go"]')?.getAttribute('href')).toBe('/go/')
    expect(win.document.querySelector('.doc-picker-option--unmatched')).toBeNull()
    expect(win.document.querySelector('[data-context]')).not.toBeNull()
    expect(hrefs(JSON.parse(win.document.querySelector('[data-sidebar]')!.getAttribute('data-sidebar')!)).sort()).toEqual(pagesOf(tool.slug).map(({ id }) => `/${id}/`).sort())
  })
})
