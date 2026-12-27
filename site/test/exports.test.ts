import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Window } from 'happy-dom'
import { API_MODEL_PORTS, PORTS } from '../src/lib/ports'
import { referenceIndexSections } from '../src/lib/api-tree'
import { SITE_BUILT, SITE_PREFIX, PREVIEW_PREFIX, productionPath, publishedHas, publishedPath, sitePath } from './site-root'

/**
 * The published machine-readable artifacts, checked for shape and counts.
 *
 * Asserting a 200 proves the route exists and nothing else. Every one of
 * these has a way of being present, well-formed and wrong: a sitemap that
 * indexes the preview tree, an llms.txt that lists a page the site does not
 * serve, a docs.json whose `ports` array quietly loses a port when its
 * generator is skipped. None of those fail a build and none change a page a
 * human looks at.
 *
 * These run against the assembled `_site`, not a dev server, because that is
 * what deploys.
 */
const has = publishedHas
const read = (p: string) => readFileSync(sitePath(p), 'utf8')
const readPublished = (p: string) => readFileSync(publishedPath(p), 'utf8')
const readProduction = (p: string) => readFileSync(productionPath(p), 'utf8')

const describeIfAssembled = SITE_BUILT ? describe : describe.skip

describeIfAssembled('published exports', () => {
  describe('robots.txt', () => {
    it('names the sitemap by absolute URL', () => {
      const body = readProduction('robots.txt')
      const sitemap = /^Sitemap:\s*(\S+)$/m.exec(body)?.[1]
      expect(sitemap, 'a Sitemap: line').toBeTruthy()
      expect(() => new URL(sitemap!)).not.toThrow()
      expect(sitemap).toMatch(/sitemap-index\.xml$/)
    })

    it('keeps crawlers out of previews, demos and the search index', () => {
      const body = readProduction('robots.txt')
      for (const path of ['/pr-', '/demo', '/pagefind/']) {
        expect(body, `Disallow: ${path}`).toMatch(new RegExp(`^Disallow:\\s*${path}`, 'm'))
      }
    })
  })

  describe('sitemap', () => {
    /** The files the index names, split into the shell's and each port tree's own. tmux's tree has one too. */
    const named = () => {
      const index = readProduction('sitemap-index.xml')
      const files = [...index.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname.replace(/^\//, ''))
      const port = files.filter((file) => PORTS.some((p) => file.startsWith(`${p.slug}/`)))
      return { files, port, shell: files.filter((file) => !file.includes('/')) }
    }

    it('indexes the shell sitemap, and each one exists', () => {
      const { shell } = named()
      expect(shell.length).toBeGreaterThan(0)
      for (const file of shell) expect(existsSync(productionPath(file)), `${file} referenced by the index`).toBe(true)
    })

    it('names every port tree\'s own sitemap, and the assembly wrote each', () => {
      const { port } = named()
      expect(port.sort()).toEqual(PORTS.map((p) => `${p.slug}/sitemap-0.xml`).sort())
      // A preview builds no port sitemaps: its trees are noindex.
      if (PREVIEW_PREFIX) return
      for (const file of port) expect(existsSync(publishedPath(file)), `${file} referenced by the index`).toBe(true)
    })

    it('excludes preview and demo routes', () => {
      const { shell, port } = named()
      const urls = [...shell, ...port.filter((file) => existsSync(productionPath(file)))]
        .flatMap((f) => [...readProduction(f).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]))
      expect(urls.length, 'sitemap has entries').toBeGreaterThan(0)
      expect(urls.filter((u) => /\/pr-|\/demo/.test(u))).toEqual([])
    })

    it.runIf(Boolean(PREVIEW_PREFIX))('keeps the audited preview out of indexes', () => {
      expect(has(`${PREVIEW_PREFIX}/sitemap-index.xml`)).toBe(false)
      expect(readPublished(`${PREVIEW_PREFIX}/index.html`)).toMatch(/<meta name="robots" content="noindex, nofollow"/)
    })
  })

  describe('llms.txt', () => {
    it('is a heading, a summary and linked sections', () => {
      const body = read('llms.txt')
      expect(body).toMatch(/^# \S/)
      expect(body, 'a `>` summary line').toMatch(/^> \S/m)
      expect(body.match(/^## /gm)?.length ?? 0).toBeGreaterThan(0)
    })

    it('links only pages the site actually serves', () => {
      const body = read('llms.txt')
      const paths = [...body.matchAll(/\]\((https?:\/\/[^)]+)\)/g)]
        .map((m) => new URL(m[1]).pathname)
        .filter((p) => !p.endsWith('.txt') && !p.endsWith('.json') && !p.endsWith('.inv'))

      expect(paths.length, 'llms.txt links pages').toBeGreaterThan(0)
      const missing = paths.filter((p) => !has(join(p.replace(/^\//, ''), 'index.html')) && !has(p.replace(/^\//, '')))
      expect(missing, 'linked pages that were never built').toEqual([])
    })
  })

  describe('docs.json', () => {
    const manifest = () => JSON.parse(read('docs.json'))

    it('carries the gp-sphinx fields', () => {
      const m = manifest()
      for (const key of ['name', 'url', 'description', 'sourceRepository', 'agentEntrypoints', 'pages']) {
        expect(m, `field ${key}`).toHaveProperty(key)
      }
      expect(Array.isArray(m.pages)).toBe(true)
      expect(m.pages.length).toBeGreaterThan(0)
    })

    it('names an entry point for every agent artifact, and each resolves', () => {
      const { agentEntrypoints } = manifest()
      for (const [name, url] of Object.entries(agentEntrypoints as Record<string, string>)) {
        const path = new URL(url, 'https://libtmux.org').pathname.replace(/^\//, '')
        expect(has(path), `${name} -> ${path}`).toBe(true)
      }
    })

    it('lists every port the site builds', () => {
      const m = manifest()
      expect(Array.isArray(m.ports), 'ports array').toBe(true)
      expect(
        (m.ports as Array<{ slug?: string }>).map((p) => p.slug).sort(),
        'one entry per port in ports.ts',
      ).toEqual(PORTS.map((p) => p.slug).sort())
    })

    it.each(API_MODEL_PORTS)('advertises real $name reference sections and declaration links', async (port) => {
      const reference = manifest().pages.find((page: { url: string; section: string }) =>
        page.section === 'API reference' && new RegExp(`/${port.slug}/reference/$`).test(new URL(page.url).pathname))
      expect(reference).toBeDefined()
      expect(reference.title).toBe('API reference')
      const root = new URL(reference.url).pathname.replace(/^\//, '')
      const sections = referenceIndexSections(port.slug)
      expect(sections.length, `${port.slug} model reference sections`).toBeGreaterThan(0)
      const declarations = sections.flatMap((section) => [...section.types, ...section.free])
      const window = new Window()
      try {
        // Keep scripts and preload links inert while inspecting the rendered anchors.
        const template = window.document.createElement('template')
        template.innerHTML = readPublished(join(root, 'index.html'))
        const actual = [...template.content.querySelectorAll('.api-index-summary[id]')].map((node) => node.id)
        const sections = referenceIndexSections(port.slug)
        expect(sections.length, `${port.slug} has native reference sections`).toBeGreaterThan(0)
        expect(actual).toEqual(sections.map((section) => `section-${section.id}`))
        expect(reference.headings).toEqual(sections.map((section) => ({ id: `section-${section.id}`, level: 2, text: section.name })))
        expect(reference.symbols).toEqual(sections.flatMap((section) => [...section.types, ...section.free])
          .map((symbol) => expect.objectContaining({ id: symbol.publicId ?? symbol.id, name: symbol.name, kind: symbol.kind })))
        for (const symbol of reference.symbols) {
          const target = new URL(symbol.url).pathname.replace(/^\//, '')
          expect(has(join(target, 'index.html')), symbol.url).toBe(true)
          expect(symbol.qualifiedName).toBeTruthy()
        }
        const inventoryPath = new URL(reference.symbolIndexUrl).pathname.replace(/^\//, '')
        expect(has(inventoryPath)).toBe(true)
        const inventory = JSON.parse(readPublished(inventoryPath))
        for (const members of Object.values(inventory.members) as string[][][]) {
          for (const [, slug, id] of members) {
            const destination = inventory.hrefs?.[id]
              ? new URL(inventory.hrefs[id], reference.url).pathname.replace(/^\//, '') : join(root, slug)
            expect(has(join(destination, 'index.html')), `${reference.symbolIndexUrl}: ${id}`).toBe(true)
          }
        }
      } finally {
        await window.happyDOM.close()
      }
    })

    it('describes pages that exist', () => {
      const m = manifest()
      const missing = (m.pages as Array<{ url: string }>)
        .map((p) => new URL(p.url, 'https://libtmux.org').pathname.replace(/^\//, ''))
        .filter((p) => !has(join(p, 'index.html')) && !has(p))
      expect(missing, 'documented pages that were never built').toEqual([])
    })
  })

  describe('native shell assets', () => {
    it.skipIf(!has(`${SITE_PREFIX}py/api/api/libtmux.session/index.html`))(
      'uses compiled shared chrome and the native palette adapter', () => {
        const html = read('py/api/api/libtmux.session/index.html')
        expect(html).toContain('data-native-shell=')
        expect(html).toMatch(/href="[^"]*\/_astro\/[^"]+\.css"/)
        expect(html).toMatch(/<script[^>]*src="[^"]*\/_astro\/DocumentationScript\./)
        expect(html).not.toMatch(/<script[^>]*src="[^"]*(?:\/_shell\/shell\.js|\/spa-nav\.js)/)
        expect(html).not.toContain('data-native-shell-export')
      },
    )
  })

  describe('native navigation manifest', () => {
    it('publishes verified symbol counterparts for the native shell', () => {
      const manifest = JSON.parse(read('page-links.json'))
      expect(manifest.schema).toBe(1)
      expect(Object.keys(manifest.indexes).sort()).toEqual(PORTS.map((port) => port.slug).sort())
      expect(manifest.symbols.py['libtmux.Session.windows']).toEqual(expect.arrayContaining([
        expect.objectContaining({ port: 'ts', href: expect.stringMatching(/\/ts\/reference\/session-session-windows\/$/) }),
      ]))
      const targets = new Set([
        ...Object.values(manifest.indexes as Record<string, string>),
        ...Object.values(manifest.symbols as Record<string, Record<string, { href: string }[]>>)
          .flatMap((symbols) => Object.values(symbols).flatMap((entries) => entries.map((entry) => entry.href))),
      ])
      const missing = [...targets].filter((href) => {
        const path = new URL(href, 'https://libtmux.org').pathname.replace(/^\//, '')
        return !has(join(path, 'index.html'))
      })
      expect(missing, 'native page-switcher targets missing from the assembly').toEqual([])
    })
  })

  it('names no translation of a page', () => {
    for (const page of ['index.html', 'tmux/concepts/index.html']) expect(read(page), page).not.toMatch(/\bhreflang=/)
  })
})
