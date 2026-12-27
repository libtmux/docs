import { afterEach, expect, it, vi } from 'vitest'
import { Window } from 'happy-dom'
import { demoConfig, demoUrl } from '../src/lib/sidebar-demo'
import { API_MODEL_PORTS } from '../src/lib/ports'
import { renderedTargets } from '../src/lib/inventory-targets'
import { pageSourceSchema } from '../src/lib/markdown-twins'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'
import { parseHtml, renderPage } from './header-page'

afterEach(() => vi.unstubAllEnvs())

const languages = [...API_MODEL_PORTS.map((port) => port.slug), 'tmux']

it('offers every library port and the tmux CLI without changing their URL identities', () => {
  for (const language of languages) {
    expect(demoConfig(new URLSearchParams({ language }), languages).language).toBe(language)
  }
})

it('round trips a configuration without losing its preview or query', () => {
  const base = new URL('https://libtmux.org/pr-42/demo/sidebar/?version=latest')
  const config = demoConfig(new URLSearchParams('variant=grouped&language=kotlin&symbol=Session.Companion&viewport=phone&theme=light&width=330'), languages)
  const url = demoUrl(base, config)
  expect(url.pathname).toBe('/pr-42/demo/sidebar/')
  expect(url.searchParams.get('version')).toBe('latest')
  expect(demoConfig(url.searchParams, languages)).toEqual(config)
})

it('defaults invalid controls and bounds the requested sidebar width', () => {
  expect(demoConfig(new URLSearchParams('variant=unknown&language=bad&viewport=bad&theme=bad&width=9999'), languages))
    .toMatchObject({ variant: 'outline', language: 'csharp', viewport: 'desktop', theme: 'dark', width: 380 })
  expect(demoConfig(new URLSearchParams('width=nan'), languages).width).toBe(296)
})

it('emits a preview for every language at the site root and none in a port build', async () => {
  const paths = async (port: string) => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', port)
    vi.resetModules()
    return (await import('../src/lib/sidebar-demo-data')).sidebarPreviewPaths().map((entry) => entry.params.port)
  }
  expect(await paths('')).toEqual(languages)
  expect(await paths('py')).toEqual([])
})

it('names its own address, not one inside the port it is branded for', async () => {
  // The real layout hands Seo these same props; it needs the build's file list to run.
  const page = await loadAstroTemplate('pages/demo/sidebar/preview/[port].astro', {
    real: ['components/Seo.astro'],
    stubs: { 'layouts/BaseLayout.astro': `---
import Seo from '../components/Seo.astro'
---
<Seo {...Astro.props} pagePath={Astro.url.pathname.slice(1, -1)} version="latest" kind="trunk" />` },
  })
  for (const port of ['go', 'tmux']) {
    const url = `https://libtmux.org/demo/sidebar/preview/${port}/`
    const { document, happyDOM } = parseHtml(await renderAstroTemplate(page, { url, params: { port } }), url)
    expect(document.querySelector('link[rel="canonical"]')!.getAttribute('href')).toBe(url)
    expect(document.querySelector('meta[property="og:url"]')!.getAttribute('content')).toBe(url)
    await happyDOM.abort()
  }
})

async function footer(props: Record<string, unknown>) {
  const template = await loadAstroTemplate('components/SiteFooter.astro')
  const win = new Window({ url: 'https://libtmux.org/demo/sidebar/preview/py/' })
  win.document.body.innerHTML = await renderAstroTemplate(template, {
    props: { llmsRoot: '/', githubUrl: 'https://github.com/libtmux/docs/',
      markdownHref: '/demo/sidebar/preview/py.md', source: { repo: 'libtmux/docs', ref: 'main', path: 'site/src/pages/demo/sidebar/preview/[port].astro' },
      ...props },
  })
  return win
}

it('keeps the page-source line on an embedded preview and drops the site navigation', async () => {
  const embedded = await footer({ compact: true })
  const line = embedded.document.querySelector('.page-source')!
  expect([...line.querySelectorAll('a')].map((link) => link.getAttribute('href')!.replace(/\/$/, '').replace(/^.*\//, '')))
    // The inventory download and its help page sit on the same line, so a preview names them too.
    .toEqual(['py.md', '[port].astro', 'docs.json', 'llms.txt', 'llms-full.txt', 'objects-full.inv', 'intersphinx', 'intersphinx'])
  expect(line.querySelector('code')!.textContent).toBe('site/src/pages/demo/sidebar/preview/[port].astro')
  expect(embedded.document.querySelector('footer a[aria-label="GitHub"]')!.getAttribute('href')).toBe('https://github.com/libtmux/docs/')
  expect(embedded.document.querySelectorAll('footer li')).toHaveLength(0)
  // The same footer without `compact` carries the site navigation, so the check above can fail.
  const full = await footer({})
  expect(full.document.querySelectorAll('footer li').length).toBeGreaterThan(API_MODEL_PORTS.length)
  expect(full.document.querySelector('.page-source')!.innerHTML).toBe(line.innerHTML)
  await Promise.all([embedded.happyDOM.abort(), full.happyDOM.abort()])
})

it('links a port inventory only from pages inside that port\'s tree', async () => {
  const layout = await loadAstroTemplate('layouts/BaseLayout.astro', { real: ['components/SiteFooter.astro'] })
  const scoped = async (url: string) => [...parseHtml(await renderPage(layout, url, { portSlug: 'ts' }), url).document.querySelectorAll('.page-source a')]
    .map((link) => link.getAttribute('href')!).filter((href) => href.endsWith('/objects.inv'))
  // A preview build's version is its PR label, and no `pr-ts-42/` tree exists.
  vi.stubEnv('LIBTMUX_DOCS_VERSION', 'pr-42')
  expect(await scoped('https://libtmux.org/demo/sidebar/preview/ts/')).toEqual([])
  vi.stubEnv('LIBTMUX_DOCS_VERSION', 'latest')
  expect(await scoped('https://libtmux.org/ts/guides/')).toEqual([expect.stringMatching(/\/ts\/objects\.inv$/)])
})

it('shows the Lua guide source without inventing a raw link or a Git inventory target for checkout bytes', async () => {
  const layout = await loadAstroTemplate('layouts/BaseLayout.astro', { real: ['components/SiteFooter.astro'] })
  const path = '/lua/guides/runtime/'
  const url = new URL(path, 'https://libtmux.org').href
  const source = { repo: 'libtmux/libtmux-lua', path: 'docs/runtime.md' }
  const render = (sourceValue: unknown) => renderAstroTemplate(layout, {
    url, props: { title: 'Runtime', portSlug: 'lua', markdownIndex: true, pageSource: pageSourceSchema.parse(sourceValue) },
    slots: { default: '<main>Guide</main>' },
  })

  const localHtml = await render({ ...source, workingCopy: true })
  const local = parseHtml(localHtml, url)
  const footer = local.document.querySelector('.page-source')!
  expect(footer.querySelector('a[href^="https://github.com/"]')).toBeNull()
  expect(footer.querySelector('code[data-working-copy]')?.textContent).toBe(source.path)
  expect(footer.textContent).toContain('Checkout source')
  expect(footer.querySelector('a[href$="/index.md"]')?.getAttribute('href')).toBe(`${path}index.md`)
  expect(local.document.querySelector('footer a[aria-label="GitHub"]')?.getAttribute('href')).toBe('https://github.com/libtmux/libtmux-lua/')
  const [localTarget] = renderedTargets(localHtml, path)
  expect(localTarget?.href).toBe(path)
  expect(localTarget?.source).toBeUndefined()

  const ref = 'a'.repeat(40)
  expect(pageSourceSchema.safeParse({ ...source, ref, workingCopy: true }).success).toBe(false)
  const pinnedHtml = await render({ ...source, ref })
  const pinned = parseHtml(pinnedHtml, url)
  const pinnedFooter = pinned.document.querySelector('.page-source')!
  expect(pinnedFooter.querySelector('code[data-working-copy]')).toBeNull()
  expect(pinnedFooter.querySelector('a[href^="https://github.com/"]')?.getAttribute('href'))
    .toBe(`https://github.com/${source.repo}/raw/${ref}/${source.path}`)
  expect(renderedTargets(pinnedHtml, path)[0]?.source).toEqual({ ...source, ref })
  await Promise.all([local.happyDOM.abort(), pinned.happyDOM.abort()])
})
