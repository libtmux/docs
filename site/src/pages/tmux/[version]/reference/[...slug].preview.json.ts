import { rendersTmuxVersions } from '../../../../lib/tmux-manual-data'
import type { APIRoute } from 'astro'
import { highlightedPreview } from '../../../../lib/link-preview'
import { tmuxReferencePreview, tmuxReferenceRoutes, tmuxReferenceSymbol } from '../../../../lib/tmux-reference'

/** A preview for every declaration page, at the address the link-preview policy asks for: the page's path with `.preview.json`. */
export function getStaticPaths() {
  if (!rendersTmuxVersions()) return []
  return tmuxReferenceRoutes().filter(({ symbol }) => symbol).map(({ version, symbol }) => ({
    params: { version, slug: symbol!.slug }, props: { version, symbolId: symbol!.id },
  }))
}
export const GET: APIRoute = async ({ props }) => {
  const { version, symbolId } = props as { version: string; symbolId: string }
  const symbol = tmuxReferenceSymbol(version, symbolId)!
  return new Response(JSON.stringify(await highlightedPreview(tmuxReferencePreview(version, symbol))), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}
