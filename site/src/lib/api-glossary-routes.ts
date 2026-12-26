/** The glossary pages served beside each available API reference. */
import { symbolsForProduct } from '@libtmux/api-model/reference'
import { API_MODELS } from './api-models.ts'
import { apiGlossary, API_GLOSSARY_PATH } from './api-glossary.ts'
import { PORT_BY_SLUG, referenceUrl } from './ports.ts'
import { buildTarget } from './versions.ts'

export function glossaryPages() {
  const buildPort = process.env.LIBTMUX_DOCS_PORT
  const pages: (ReturnType<typeof apiGlossary> & { version: string })[] = Object.entries(API_MODELS).filter(([port]) => !buildPort || port === buildPort).flatMap(([port, model]) => {
    const version = buildPort ? buildTarget(process.env).version : 'latest'
    return (['core', 'mcp', 'workspace'] as const)
      .filter((product) => product === 'core' || symbolsForProduct(model, product).length)
      .map((product) => ({ ...apiGlossary(`${referenceUrl(PORT_BY_SLUG[port], version, product)}glossary/`), version }))
  })
  if (!buildPort) pages.push({ ...apiGlossary(API_GLOSSARY_PATH), version: '' })
  return pages
}

/** Product HTML and both twins share the same availability and route set. The root build has none: each port writes its own. */
export function productGlossaryPaths() {
  if (!process.env.LIBTMUX_DOCS_PORT) return []
  return glossaryPages().flatMap(({ port, product, version }) => port && product ? [{ params: { scope: product }, props: { port, product, version } }] : [])
}
