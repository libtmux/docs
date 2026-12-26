import type { APIRoute } from 'astro'
import { getCollection } from 'astro:content'
import { API_MODELS } from '../lib/api-models'
import { productApiHref, rustApiRedirects } from '../lib/product-api'
import { symbolPreview, glossaryPreview, highlightedPreview, proseReferencePreviews, type LinkPreview } from '../lib/link-preview'
import { PORT_BY_SLUG, portPageUrl, portTree, referenceUrl } from '../lib/ports'
import { withRoot } from '../lib/site-root'
import { docsPath } from '../lib/docs-paths'
import { docsEntriesAvailable } from '../lib/page-port-links'
import { symbolsForProduct } from '@libtmux/api-model/reference'
import { buildTarget } from '../lib/versions'
import { API_GLOSSARY_PATH } from '../lib/api-glossary'
import { mcpObjects } from '../lib/mcp-catalog'
import { mcpObjectPreview } from '../lib/mcp-preview'

export const getStaticPaths = () => pathsFor(process.env.LIBTMUX_DOCS_PORT)

/** The cards below one port's address, or the shared one when no port is named. */
export async function pathsFor(buildPort: string | undefined) {
  const { version } = buildTarget(process.env)
  const buildBase = withRoot(buildPort ? `/${portTree(buildPort, version)}` : '/')
  const route = (href: string, preview: LinkPreview) => ({ params: { slug: href.slice(buildBase.length).replace(/\/$/, '') }, props: { preview } })
  // The site's own pages have one card, the shared glossary's. A port writes the cards of its pages.
  if (!buildPort) return [route(API_GLOSSARY_PATH, glossaryPreview(API_GLOSSARY_PATH))]
  const info = PORT_BY_SLUG[buildPort]
  const model = API_MODELS[buildPort]
  const paths = []
  if (model) {
    for (const symbol of model.symbols) paths.push(route(productApiHref(model, symbol, version), symbolPreview(model, symbol, version)))
    if (buildPort === 'rs') {
      for (const { path, symbol } of rustApiRedirects(model, version)) {
        const href = `${buildBase}${path}/`
        paths.push(route(href, { ...symbolPreview(model, symbol, version), href }))
      }
    }
    for (const product of ['core', 'mcp', 'workspace'] as const) {
      if (product !== 'core' && !symbolsForProduct(model, product).length) continue
      const href = `${referenceUrl(info, version, product)}glossary/`
      paths.push(route(href, glossaryPreview(href)))
    }
    for (const object of mcpObjects(buildPort)) {
      const preview = mcpObjectPreview(buildPort, version, object)
      paths.push(route(preview.href, preview))
    }
  }
  // Prose pages beside the declarations, such as a workspace's exit codes: the policy marks a link to one for a card too.
  const entries = docsEntriesAvailable(await getCollection('docs'), buildPort).filter((entry) => entry.data.port)
  for (const { href, preview } of proseReferencePreviews(entries.map((entry) => ({
    title: entry.data.title, description: entry.data.description, href: portPageUrl(info, version, docsPath(entry)),
  })))) paths.push(route(href, preview))
  return paths
}
export const GET: APIRoute = async ({ props }) => new Response(JSON.stringify(await highlightedPreview(props.preview)), {
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
})
