import { decodeHTML } from 'entities'
import { describe, expect, it } from 'vitest'
import { PORTS, referenceUrl } from '../src/lib/ports'
import { registryFor } from '../src/lib/registry'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'

const template = await loadAstroTemplate('pages/404.astro', {
  stubs: {
    'layouts/BaseLayout.astro': '<slot />',
    'components/PageToolbar.astro': '',
  },
})
const html = await renderAstroTemplate(template, { props: {} })
const ports: Record<string, { name: string; home: string; reference: string; tags?: string }> =
  JSON.parse(decodeHTML(/data-ports="(.*?)"/s.exec(html)![1]!))

const portPath = new RegExp(decodeHTML(/data-port-path="(.*?)"/s.exec(html)?.[1] ?? 'missing'))

describe('the not-found page', () => {
  it('offers each port its home, its reference and the tags that hold what a release contained', () => {
    expect(Object.keys(ports)).toEqual(PORTS.map(({ slug }) => slug))
    for (const port of PORTS) {
      const { reference, tags } = ports[port.slug]!
      expect(reference, port.slug).toBe(referenceUrl(port, 'latest'))
      expect(tags, port.slug).toBe(registryFor(port).tag === null ? undefined : `https://github.com/${port.repo}/tags`)
    }
  })

  it.each([
    ['/go/nope/', 'go'], ['/py/api/nope/', 'py'], ['/pr-42/go/nope/', 'go'], ['/pr-go-12/nope/', 'go'],
    ['/prompts/go/nope.txt', undefined], ['/tmux/go/', undefined], ['/pr-42/', undefined], ['/constructor/', undefined],
  ])('reads the port of %s as %s', (pathname, port) => {
    expect(portPath.exec(pathname)?.[1]).toBe(port)
  })

  it('has a place for each of them', () => {
    for (const id of ['port-hint-home', 'port-hint-reference', 'port-hint-tags']) expect(html).toContain(`id="${id}"`)
  })
})
