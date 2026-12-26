import type { APIRoute } from 'astro'
import { MCP_REFERENCE, mcpReferenceRoutes, mcpObjectAt, mcpNavigation } from '../lib/mcp-reference'
import { buildTarget } from '../lib/versions'
import { API_MODELS } from '../lib/api-models'
import { productReferenceTree } from '../lib/product-api'
import { PORT_BY_SLUG, productAvailable, productApiPath } from '../lib/ports'
import { nativeShellContext, nativeReferenceTree } from '../lib/native-shell'

export const getStaticPaths = () => pathsFor(process.env.LIBTMUX_DOCS_PORT)

/** The JSON files below one port's address, or the shared ones when no port is named. */
export function pathsFor(slug: string | undefined) {
  const { version } = buildTarget(process.env)
  const routes = mcpReferenceRoutes(slug, version)
  const port = PORT_BY_SLUG[slug ?? '']
  const products = port && API_MODELS[port.slug] ? (['mcp', 'workspace'] as const).filter((product) => productAvailable(port, product)) : []
  return [
    ...(nativeShellContext() ? [{ params: { slug: 'api/tree' }, props: { native: true } }] : []),
    ...products.map((product) => ({ params: { slug: `${productApiPath(product)}/tree` }, props: { port: slug, product, version } })),
    ...routes.map(({ path, port, section, itemSlug }) => ({ params: { slug: path }, props: { port, section, itemSlug } })),
    ...routes.filter((route) => route.section === 'tools' && !route.itemSlug).map(({ path, port }) => ({
      params: { slug: path.replace(/tools$/, 'tree') }, props: { port, tree: true },
    })),
  ]
}

export const GET: APIRoute = ({ props }) => {
  if (props.native) return new Response(JSON.stringify(nativeReferenceTree(nativeShellContext()!)),
    { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
  if (props.product) return new Response(JSON.stringify(productReferenceTree(API_MODELS[props.port], props.product, props.version)),
    { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
  const reference = MCP_REFERENCE[props.port]
  const object = mcpObjectAt(props.port, props.section, props.itemSlug)
  const provenance = { repo: reference.repo, revision: reference.revision, extractedRevision: reference.extractedRevision,
    selection: reference.selection, protocolVersion: reference.protocol.protocolVersion }
  const index = props.section === 'prompts' ? { ...provenance, prompts: reference.protocol.prompts }
    : props.section === 'resources' ? { ...provenance, resources: reference.protocol.resources, resourceTemplates: reference.protocol.resourceTemplates }
    : reference // tools.json remains the existing complete protocol catalog.
  const content = props.tree ? mcpNavigation(props.port).json : object?.tool ?? object?.item ?? index
  return new Response(`${JSON.stringify(content, null, 2)}\n`, { headers: { 'Content-Type': 'application/json; charset=utf-8' } })
}
