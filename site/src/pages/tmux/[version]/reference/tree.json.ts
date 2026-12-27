import type { APIRoute } from 'astro'
import { rendersTmuxVersions, TMUX_VERSIONS } from '../../../../lib/tmux-manual-data'
import { tmuxReferenceTree } from '../../../../lib/tmux-reference'

export function getStaticPaths() {
  return rendersTmuxVersions() ? TMUX_VERSIONS.map((version) => ({ params: { version } })) : []
}
export const GET: APIRoute = ({ params }) => new Response(JSON.stringify(tmuxReferenceTree(params.version)), {
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
})
