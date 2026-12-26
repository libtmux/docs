import { getCollection } from 'astro:content'
import { pagePortLinks, type PagePortLink } from './page-port-links'

/** The other languages this page exists in, for the control on its title row. */
export async function pagePortsFor(pagePath: string, portSlug?: string, version = 'latest'): Promise<PagePortLink[]> {
  return pagePortLinks({ pagePath, portSlug, version, docs: await getCollection('docs') })
}
