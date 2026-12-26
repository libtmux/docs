import { rendersTmuxVersions } from '../../../../lib/tmux-manual-data'
import type { APIRoute } from 'astro'
import { sourceUrl } from '@libtmux/api-model/reference'
import { symbolMarkdownWithLayout } from '../../../../lib/symbol-markdown'
import { tmuxCatalogLinksForSource } from '../../../../lib/tmux-catalog'
import { tmuxReferenceContext, tmuxReferenceIndex, tmuxReferencePaths, tmuxReferenceRoutes, tmuxReferenceSymbol, tmuxReferenceUrl, tmuxSourceCommands, tmuxSourceModel } from '../../../../lib/tmux-reference'

export function getStaticPaths() {
  if (!rendersTmuxVersions()) return []
  return tmuxReferenceRoutes().filter(({ symbol }) => symbol).map(({ version, symbol }) => ({
    params: { version, slug: symbol!.slug }, props: { version, symbolId: symbol!.id },
  }))
}
export const GET: APIRoute = async ({ props, site }) => {
  const { version, symbolId } = props as { version: string; symbolId: string }
  const symbol = tmuxReferenceSymbol(version, symbolId)!
  const model = tmuxSourceModel(version)
  return new Response(await symbolMarkdownWithLayout({
    model, symbol, version, index: tmuxReferenceIndex(version),
    canonical: new URL(tmuxReferenceUrl(version, symbol), site).href,
    source: sourceUrl(model, symbol),
    hrefFor: (entry) => tmuxReferenceUrl(version, entry),
    manualLinks: tmuxSourceCommands(version, symbol),
    usage: tmuxReferenceContext(version, symbol).usage,
    catalogLinks: tmuxCatalogLinksForSource(version, symbol.name),
    paths: tmuxReferencePaths(version),
  }), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } })
}
