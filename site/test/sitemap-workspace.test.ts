import type { AstroIntegration } from 'astro'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { GET as robots } from '../src/pages/robots.txt'
import { PORTS } from '../src/lib/ports'

const { sitemapOptions } = vi.hoisted(() => ({
  sitemapOptions: {
    filter: undefined as ((page: string) => boolean) | undefined,
    customSitemaps: undefined as string[] | undefined,
    integration: undefined as AstroIntegration | undefined,
  },
}))

vi.mock('@astrojs/sitemap', async (importOriginal) => {
  const { default: sitemap } = await importOriginal<typeof import('@astrojs/sitemap')>()
  return {
    default: (options: { filter: (page: string) => boolean; customSitemaps?: string[] }) => {
      sitemapOptions.filter = options.filter
      sitemapOptions.customSitemaps = options.customSitemaps
      sitemapOptions.integration = sitemap(options)
      return sitemapOptions.integration
    },
  }
})

beforeAll(async () => {
  vi.stubEnv('LIBTMUX_DOCS_PORT', '')
  vi.stubEnv('LIBTMUX_DOCS_VERSION_KIND', 'trunk')
  await import('../astro.config')
  expect(sitemapOptions.filter).toBeTypeOf('function')
})

afterAll(() => vi.unstubAllEnvs())

describe('port tree sitemaps', () => {
  it('names every port tree\'s own sitemap in the index', () => {
    expect(sitemapOptions.customSitemaps).toEqual(PORTS.map((port) => `https://libtmux.org/${port.slug}/sitemap-0.xml`))
  })
})

describe('tmux manual sitemap routes', () => {
  it('indexes the latest manual and excludes redirects and numbered snapshots', () => {
    const keep = ['', 'capture-pane/', 'full/']
    for (const path of keep) {
      expect(sitemapOptions.filter!(`https://libtmux.org/tmux/latest/manual/${path}`)).toBe(true)
      expect(sitemapOptions.filter!(`https://libtmux.org/tmux/3.2a/manual/${path}`)).toBe(false)
    }
    for (const path of ['', 'c-struct-session/']) {
      expect(sitemapOptions.filter!(`https://libtmux.org/tmux/latest/reference/${path}`)).toBe(true)
      expect(sitemapOptions.filter!(`https://libtmux.org/tmux/3.2a/reference/${path}`)).toBe(false)
    }
    for (const path of ['capture-pane/', 'manual/']) {
      expect(sitemapOptions.filter!(`https://libtmux.org/tmux/latest/reference/${path}`)).toBe(false)
    }
  })
})

// The front page's per-language blocks are files its script fetches: no head, nothing to rank, and not a page to list.
describe('the front page blocks', () => {
  it('keeps the blocks out of the sitemap and the front page in it', () => {
    for (const port of PORTS) expect(sitemapOptions.filter!(`https://libtmux.org/home-landing/${port.slug}/`)).toBe(false)
    expect(sitemapOptions.filter!('https://libtmux.org/')).toBe(true)
  })

  it('disallows the folder, beside the other trees a crawler should not fetch', async () => {
    const body = await (robots({ site: new URL('https://libtmux.org') } as Parameters<typeof robots>[0]) as Response).text()
    expect(body).toMatch(/^Disallow: \/home-landing\/$/m)
  })
})
