import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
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
  vi.stubEnv('LIBTMUX_DOCS_IS_DEFAULT', 'true')
  vi.stubEnv('LIBTMUX_DOCS_PORT', '')
  vi.stubEnv('LIBTMUX_DOCS_VERSION_KIND', 'trunk')
  await import('../astro.config')
  expect(sitemapOptions.filter).toBeTypeOf('function')
})

afterAll(() => vi.unstubAllEnvs())

describe('port tree sitemaps', () => {
  it('names every port tree\'s own sitemap in the English index', () => {
    expect(sitemapOptions.customSitemaps).toEqual(PORTS.map((port) => `https://libtmux.org/en/${port.slug}/latest/sitemap-0.xml`))
  })
})

const includes = (port: string, path: string) =>
  sitemapOptions.filter!(`https://libtmux.org/en/${port}/latest/workspace/${path}/`)

describe('translated tmux sitemap routes', () => {
  it('includes a real translation at its public tmux path', () => {
    expect(sitemapOptions.filter!('https://libtmux.org/ja/')).toBe(true)
    expect(sitemapOptions.filter!('https://libtmux.org/ja/tmux/concepts/')).toBe(true)
  })

  it('excludes an untranslated placeholder and the retired root path', () => {
    expect(sitemapOptions.filter!('https://libtmux.org/ja/tmux/topics/traversal/')).toBe(false)
    expect(sitemapOptions.filter!('https://libtmux.org/ja/concepts/')).toBe(false)
  })
})

describe('tmux manual sitemap routes', () => {
  it('indexes the latest manual and excludes redirects and numbered snapshots', () => {
    const keep = ['', 'capture-pane/', 'full/']
    for (const path of keep) {
      expect(sitemapOptions.filter!(`https://libtmux.org/en/tmux/latest/manual/${path}`)).toBe(true)
      expect(sitemapOptions.filter!(`https://libtmux.org/en/tmux/3.2a/manual/${path}`)).toBe(false)
    }
    for (const path of ['', 'c-struct-session/']) {
      expect(sitemapOptions.filter!(`https://libtmux.org/en/tmux/latest/reference/${path}`)).toBe(true)
      expect(sitemapOptions.filter!(`https://libtmux.org/en/tmux/3.2a/reference/${path}`)).toBe(false)
    }
    for (const path of ['capture-pane/', 'manual/']) {
      expect(sitemapOptions.filter!(`https://libtmux.org/en/tmux/latest/reference/${path}`)).toBe(false)
    }
  })
})

describe('canonical workspace sitemap routes', () => {
  it.each([
    ['powershell/latest/mcp/', 'powershell/latest/'],
    ['powershell/latest/guides/mcp/', 'powershell/latest/'],
    ['erlang/latest/workspace/', 'erlang/latest/'],
    ['erlang/latest/guides/workspace-json/', 'erlang/latest/'],
    ['julia/latest/guides/api-overview/', 'julia/latest/reference/'],
    ['ruby/latest/guides/source/core/', 'ruby/latest/guides/core/'],
    ['lua/latest/guides/source/overview/', 'lua/latest/guides/overview/'],
    ['lua/latest/mcp/', 'lua/latest/'],
    ['lua/latest/workspace/', 'lua/latest/'],
    ['elixir/latest/mcp/', 'elixir/latest/'],
    ['elixir/latest/workspace/', 'elixir/latest/'],
    ['haskell/latest/workspace/', 'haskell/latest/'],
  ])('excludes the source-guide alias %s while retaining %s', (alias, canonical) => {
    expect(sitemapOptions.filter!(`https://libtmux.org/en/${alias}`)).toBe(false)
    expect(sitemapOptions.filter!(`https://libtmux.org/en/${canonical}`)).toBe(true)
  })
  it.each(['py', 'ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift', 'ruby'])(
    'includes real %s Guides and Examples pages', (port) => {
      expect(includes(port, 'guides')).toBe(true)
      expect(includes(port, 'examples')).toBe(true)
    },
  )

  it.each(['ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift'])(
    'excludes retired %s Topics and API routes', (port) => {
      expect(includes(port, 'topics')).toBe(false)
      expect(includes(port, 'api/builder')).toBe(false)
      expect(includes(port, 'internals/topics')).toBe(true)
    },
  )

  it.each(['lua', 'kotlin', 'scala', 'fsharp'])(
    'does not invent shared %s browse pages', (port) => {
      expect(includes(port, 'guides')).toBe(false)
      expect(includes(port, 'examples')).toBe(false)
    },
  )

  it('retains the published Python and Ruby Topics pages', () => {
    expect(includes('py', 'topics')).toBe(true)
    expect(includes('ruby', 'topics')).toBe(true)
  })

  it('writes canonical browse URLs through the configured sitemap integration', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'workspace-sitemap-'))
    const hooks = sitemapOptions.integration!.hooks
    const run = async (name: keyof typeof hooks, value: unknown) => {
      await (hooks[name] as (input: unknown) => unknown)(value)
    }
    const kept = ['ts/latest/workspace/guides/', 'go/latest/workspace/examples/', 'py/v0.46.2/workspace/guides/', 'ruby/latest/workspace/topics/', 'powershell/latest/', 'julia/latest/reference/']
    const omitted = ['ts/latest/workspace/topics/', 'go/latest/workspace/api/builder/', 'lua/latest/workspace/guides/', 'kotlin/latest/workspace/examples/', 'powershell/latest/mcp/', 'powershell/latest/guides/mcp/', 'julia/latest/guides/api-overview/']
    try {
      await run('astro:config:done', { config: { site: 'https://libtmux.org', base: '/en/', trailingSlash: 'always', build: { format: 'directory' } } })
      await run('astro:routes:resolved', { routes: [] })
      await run('astro:build:done', {
        dir: pathToFileURL(`${dir}/`), pages: [...kept, ...omitted].map((pathname) => ({ pathname })),
        logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      })
      const xml = await readFile(join(dir, 'sitemap-0.xml'), 'utf8')
      expect([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]).sort())
        .toEqual(kept.map((path) => `https://libtmux.org/en/${path}`).sort())
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

// The front page's per-language blocks are files its script fetches: no head, nothing to rank, and not a page to list.
describe('the front page blocks', () => {
  it('keeps the blocks out of the sitemap and the front page in it', () => {
    for (const port of PORTS) expect(sitemapOptions.filter!(`https://libtmux.org/en/home-landing/${port.slug}/`)).toBe(false)
    expect(sitemapOptions.filter!('https://libtmux.org/en/')).toBe(true)
  })

  it('disallows the folder in every locale, beside the other trees a crawler should not fetch', async () => {
    const body = await (robots({ site: new URL('https://libtmux.org') } as Parameters<typeof robots>[0]) as Response).text()
    for (const locale of ['en', 'ja']) expect(body).toMatch(new RegExp(`^Disallow: /${locale}/home-landing/$`, 'm'))
  })
})
