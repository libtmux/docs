import type { APIRoute } from 'astro'
import { highlightedPreview, tmuxManualPreview } from '../../../../lib/link-preview'
import { tmuxManualRoutes, rendersTmuxVersions } from '../../../../lib/tmux-manual-data'

export function getStaticPaths() {
  if (!rendersTmuxVersions()) return []
  return tmuxManualRoutes().filter(({ slug }) => slug).map(({ version, slug }) => ({ params: { version, slug } }))
}
export const GET: APIRoute = async ({ params }) => new Response(JSON.stringify(await highlightedPreview(tmuxManualPreview(params.version!, params.slug!))), {
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
})
