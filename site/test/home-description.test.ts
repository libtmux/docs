import { describe, expect, it, vi } from 'vitest'
import { PORTS } from '../src/lib/ports'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'

/** Search results cut a description off near this length. */
const MAX_LENGTH = 160

/** Names `name` as a word of its own: `Go` is not `Google`, `C` is not `C++`. */
const names = (text: string, name: string) =>
  new RegExp(`(?<![\\w#+])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w#+])`).test(text)

/** How many of the site's ports a description names. */
const portsNamed = (text: string) => PORTS.filter((port) => names(text, port.name)).length

/** The `description` the landing page hands to its layout. */
async function landingDescription(): Promise<string> {
  vi.stubEnv('LIBTMUX_DOCS_PORT', '')
  const page = await loadAstroTemplate('pages/index.astro', {
    stubs: { 'layouts/BaseLayout.astro': '---\nconst { description } = Astro.props\n---\n<meta name="description" content={description} />' },
    modules: {
      'astro:content': { getCollection: async () => [], render: async () => ({}) },
      '../lib/documentation-navigation': { getDocumentationSurfaces: async () => [] },
    },
  })
  const html = await renderAstroTemplate(page, { url: 'https://libtmux.org/' })
  return /<meta name="description" content="([^"]*)"/.exec(html)![1]!.replaceAll('&#39;', "'").replaceAll('&amp;', '&')
}

describe('landing page description', () => {
  it('names every port or none, so no list can fall behind', async () => {
    const description = await landingDescription()
    expect([0, PORTS.length], description).toContain(portsNamed(description))
  })

  it('fits a search result', async () => {
    expect((await landingDescription()).length).toBeLessThanOrEqual(MAX_LENGTH)
  })
})
