import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLinkPreviewPolicy } from '../src/lib/link-preview-paint'
import { pagePreview, proseReferencePreviews } from '../src/lib/link-preview'

const docs = vi.hoisted(() => {
  const page = (id: string, data: Record<string, unknown>) => ({ id, data: { title: id, description: `About ${id}.`, ...data } })
  return {
    entries: [
      // Product pages below a port's reference section, one authored for the port and one shared by every port.
      page('ports/go/workspace/reference/compatibility', { port: 'go', product: 'workspace', title: 'Runtime and configuration support' }),
      page('ports/go/workspace/reference/exit-codes', { port: 'go', product: 'workspace', title: 'Exit codes and errors', description: 'Use process status to handle failures.' }),
      page('ports/rs/workspace/reference/exit-codes', { port: 'rs', product: 'workspace', title: 'Exit codes and errors' }),
      // Pages a link is not marked for: a guide, the section's own index, and tmux prose that no port owns.
      page('ports/go/workspace/guides/automation', { port: 'go', product: 'workspace' }),
      page('ports/go/workspace/reference', { port: 'go', product: 'workspace' }),
      page('guides/first-steps', {}),
      // A port's page that is no product's: a port build writes it.
      page('ports/go/reference/migrating', { port: 'go', route: 'reference/migrating' }),
    ],
  }
})
vi.mock('astro:content', () => ({
  getCollection: async (_name: string, filter?: (entry: (typeof docs.entries)[number]) => boolean) => docs.entries.filter(filter ?? (() => true)),
}))
import { getStaticPaths } from '../src/pages/[...slug].preview.json'

afterEach(() => vi.unstubAllEnvs())

const slugs = async () => (await getStaticPaths()).map((path) => path.params.slug)

describe('the card of a prose page in a reference section', () => {
  it('is the page\'s own title and summary, with the link to the page', () => {
    expect(pagePreview({ title: 'Exit codes and errors', description: 'Use process status.' }, '/go/workspace/reference/exit-codes/'))
      .toEqual({ schema: 1, title: 'Exit codes and errors', description: 'Use process status.', href: '/go/workspace/reference/exit-codes/', actionLabel: 'Open page' })
    expect(pagePreview({ title: 'No summary' }, '/go/workspace/reference/x/').description).toBe('')
  })

  it('is written for the pages the preview policy marks and for no other', () => {
    const pages = [
      { title: 'Exit codes', href: '/go/workspace/reference/exit-codes/' },
      { title: 'Automation', href: '/go/workspace/guides/automation/' },
      { title: 'Reference', href: '/go/workspace/reference/' },
    ]
    const policy = createLinkPreviewPolicy()
    expect(proseReferencePreviews(pages).map(({ href }) => href)).toEqual(['/go/workspace/reference/exit-codes/'])
    // The payload is where the policy looks for the card of the page it describes.
    expect(policy.target(pages[0]!.href, 'https://libtmux.org')?.endpoint).toBe('/go/workspace/reference/exit-codes.preview.json')
    expect(pages.filter((page) => policy.target(page.href, 'https://libtmux.org')).map((page) => page.title)).toEqual(['Exit codes'])
  })
})

describe('the payloads a root build writes', () => {
  it('are the shared glossary\'s alone, as each port writes the cards of its own pages', async () => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    expect(await slugs()).toEqual(['reference/glossary'])
  })
})

describe('the payloads a port build writes', () => {
  // A port build reads its root and base when its modules load, as the assembly sets them.
  async function portBuild() {
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'go')
    vi.stubEnv('LIBTMUX_DOCS_VERSION', 'pr-12')
    vi.stubEnv('LIBTMUX_DOCS_BASE', '/pr-go-12/')
    vi.stubEnv('LIBTMUX_DOCS_ROOT', '/')
    vi.resetModules()
    return import('../src/pages/[...slug].preview.json')
  }

  it('include every prose page of the port the policy marks, beside the page, and none of another port\'s', async () => {
    const route = await portBuild()
    const paths = await route.getStaticPaths()
    const written = paths.map((path) => path.params.slug)
    expect(written).toEqual(expect.arrayContaining(['workspace/reference/compatibility', 'workspace/reference/exit-codes', 'reference/migrating']))
    expect(written).not.toContain('workspace/guides/automation')
    expect(written).not.toContain('workspace/reference')
    expect(written.filter((slug) => slug.startsWith('rs/') || slug.includes('/rs/'))).toEqual([])
    const path = paths.find(({ params }) => params.slug === 'reference/migrating')!
    expect((await (await route.GET({ props: path.props } as unknown as Parameters<typeof route.GET>[0])).json()).href).toBe('/pr-go-12/reference/migrating/')
    const exit = paths.find(({ params }) => params.slug === 'workspace/reference/exit-codes')!
    expect(await (await route.GET({ props: exit.props } as unknown as Parameters<typeof route.GET>[0])).json()).toMatchObject({
      schema: 1, title: 'Exit codes and errors', description: 'Use process status to handle failures.', actionLabel: 'Open page', href: '/pr-go-12/workspace/reference/exit-codes/',
    })
  })
})
