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

describe('the not-found page', () => {
  it('offers each port its home, its reference and the tags that hold what a release contained', () => {
    expect(Object.keys(ports)).toEqual(PORTS.map(({ slug }) => slug))
    for (const port of PORTS) {
      const { reference, tags } = ports[port.slug]!
      expect(reference, port.slug).toBe(referenceUrl(port, 'latest'))
      expect(tags, port.slug).toBe(registryFor(port).tag === null ? undefined : `https://github.com/${port.repo}/tags`)
    }
  })

  it('has a place for each of them', () => {
    for (const id of ['port-hint-home', 'port-hint-reference', 'port-hint-tags']) expect(html).toContain(`id="${id}"`)
  })
})
