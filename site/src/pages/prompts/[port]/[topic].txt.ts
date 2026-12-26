import { SITE_ROOT } from '../../../lib/site-root'
import type { APIRoute } from 'astro'
import { composeFromParts, sharedParts, type PromptContext } from '../../../lib/prompts'
import { promptPartsFor } from '../../../lib/registry'
import { buildsPrompts, PROMPT_PAIRS } from '../../../lib/prompt-routes'
import type { Port } from '../../../lib/ports'

/**
 * `/prompts/<port>/<topic>.txt` — one prompt, as the bytes an agent gets.
 *
 * The reason to publish these rather than only render a widget: a prompt is
 * text a machine consumes, and an eval runner, a shell script or an agent with
 * a fetch tool should be able to take one without parsing HTML for it. They
 * are prerendered files, so they serve from the bucket with no server, and
 * `txt` is already in the edge function's extension allowlist, so the path is
 * served rather than redirected to a trailing slash.
 *
 * Composed by the same `composeFromParts` the widget's browser code calls, so
 * what a reader copies and what a runner fetches are the same string.
 */
interface Props {
  port: Port
  topicId: string
}

export function getStaticPaths() {
  if (!buildsPrompts()) return []
  return PROMPT_PAIRS.map(({ port, topic }) => ({
    params: { port: port.slug, topic: topic.id },
    props: {
      port,
      topicId: topic.id,
    } satisfies Props,
  }))
}

export const GET: APIRoute = ({ props, site }) => {
  const { port, topicId } = props as Props
  const origin = (site?.origin ?? 'https://libtmux.org').replace(/\/$/, '')
  const ctx: PromptContext = { docsBase: `${origin}${SITE_ROOT}` }
  const text = composeFromParts(sharedParts(ctx), promptPartsFor(port, ctx), topicId)
  return new Response(`${text}\n`, {
    headers: { 'content-type': 'text/plain; charset=utf-8' },
  })
}
