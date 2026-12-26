/**
 * Where the prompt pages and files live, and who is allowed to build them.
 *
 * Shared by the four routes under `pages/prompts*` so they cannot disagree
 * about a URL. `/prompts.json` names the `.txt` files; the index page links
 * the topic pages; the topic pages link the `.txt` files. Three routes
 * spelling the same paths by hand is three chances for a manifest to advertise
 * a file nobody wrote.
 */
import { PORTS } from './ports'
import { TOPICS } from './prompts'

/**
 * Prompts belong to the root build, and nothing else. Every port build renders
 * the same routes, so without this guard `/cxx/prompts/` appears in every tree
 * and nothing links to it.
 */
export const buildsPrompts = (env: NodeJS.ProcessEnv = process.env): boolean => !env.LIBTMUX_DOCS_PORT

/** Every (port, topic) pair, in picker order. */
export const PROMPT_PAIRS = PORTS.flatMap((port) => TOPICS.map((topic) => ({ port, topic })))

/** A topic's page, below the published root. */
export const topicPath = (topicId: string): string => `prompts/${topicId}`

/** One prompt's plain-text file, below the published root. */
export const textPath = (portSlug: string, topicId: string): string =>
  `prompts/${portSlug}/${topicId}.txt`
