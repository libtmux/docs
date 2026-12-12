import data from '../data/product-copy.json'
import { PORT_BY_SLUG } from './ports'

/**
 * What a port's product homes call themselves, and the sentences that open the
 * Workspace and MCP homes.
 *
 * Every home is titled "tmux <product> for <Language>" (record 0094). The
 * introduction is built from `data/product-copy.json` alone, which
 * `scripts/gen-product-copy.mjs` reads from each port's own files: a port is
 * described as having a verb, a format or an SDK only when the data says it
 * does, and the data says so only where the port's files show it.
 *
 * The sentence under a hero's title says what the title does not, and stays
 * within three lines at 390px (record 0102 sets the same bound for the MCP
 * home), so the longer claims go in the paragraph that follows.
 */

export type CopyProduct = 'core' | 'workspace' | 'mcp'

interface WorkspaceClaims { verbs: string[]; formats: string[]; formatNote?: string }
interface McpClaims { sdk?: { name: string; href: string }; protocol?: { name: string; href: string } }

const WORKSPACE = (data as unknown as { workspace: Record<string, WorkspaceClaims> }).workspace
const MCP = (data as unknown as { mcp: Record<string, McpClaims> }).mcp

/** The language's proper name, as the port page spells it. */
const languageOf = (port: string) => PORT_BY_SLUG[port]!.name

const PRODUCT_NOUN: Readonly<Record<CopyProduct, string>> = { core: 'client library', workspace: 'workspace manager', mcp: 'MCP server' }

/** A home's heading and tab title: `tmux workspace manager for Rust`. */
export const productTitle = (port: string, product: CopyProduct) => `tmux ${PRODUCT_NOUN[product]} for ${languageOf(port)}`

/** A run of text, or a link inside it. */
export type IntroPart = string | { text: string; href: string }

/** The introduction as the plain text a reader hears and a test compares. */
export const introText = (parts: readonly IntroPart[]) => parts.map((part) => (typeof part === 'string' ? part : part.text)).join('')

/** `Load`, `Load and freeze`, `Load, freeze, and convert`. */
function verbPhrase(verbs: readonly string[]): string {
  const words = verbs.map((verb, index) => (index === 0 ? `${verb[0]!.toUpperCase()}${verb.slice(1)}` : verb))
  if (words.length < 3) return words.join(' and ')
  return `${words.slice(0, -1).join(', ')}, and ${words.at(-1)}`
}

/** Whether a port has a workspace introduction, which a port with no published tool does not. */
export const hasWorkspaceIntro = (port: string) => Object.hasOwn(WORKSPACE, port)
export const hasMcpIntro = (port: string) => Object.hasOwn(MCP, port)

/** An introduction in two parts: the sentence under the hero's title, and what follows it. */
export interface ProductOpening { lead: IntroPart[]; rest: IntroPart[] }

/** The opening as one paragraph. */
const flatten = ({ lead, rest }: ProductOpening): IntroPart[] => [...lead, ' ', ...rest]

/**
 * The workspace page's opening, before the picker. The sentence under the
 * title names the verbs and formats the port has; the paragraph names the
 * library it is built on, with a link.
 */
export function workspaceOpening(port: string, coreHref: string): ProductOpening | undefined {
  const claims = WORKSPACE[port]
  if (!claims) return undefined
  return {
    lead: [`${verbPhrase(claims.verbs)} tmux sessions through ${claims.formats.join('/')} configuration files.`],
    rest: [
      ...(claims.formatNote ? [`${claims.formatNote} `] : []),
      'Powered by ',
      { text: `libtmux for ${languageOf(port)}`, href: coreHref },
      '.',
    ],
  }
}

/**
 * The MCP page's opening, before the install steps.
 *
 * `grouped` is whether the server selects its tools by group and enforces the
 * selection: a server that only takes a list of tools does not say it groups.
 */
export function mcpOpening(port: string, coreHref: string, { grouped }: { grouped: boolean }): ProductOpening | undefined {
  const claims = MCP[port]
  if (!claims) return undefined
  const library: IntroPart = { text: `libtmux for ${languageOf(port)}`, href: coreHref }
  // A server with no SDK says so in fewer words: "its own implementation of the Model Context Protocol" ran to four lines at 390px.
  const builtOn: IntroPart[] = claims.sdk
    ? ['tmux terminal control for AI agents, built on ', library, ' and ', { text: claims.sdk.name, href: claims.sdk.href }, '.']
    : ['tmux terminal control for AI agents, built on ', library, ' with its own ', { text: 'MCP', href: claims.protocol!.href }, ' implementation.']
  const hierarchy = 'This server maps tmux sessions, windows, and panes into MCP tools'
  return {
    lead: builtOn,
    rest: [grouped
      ? `${hierarchy}, grouped by the operation they request. The server enforces the selected groups at the MCP tool boundary.`
      : `${hierarchy}. It offers only the tools selected when it starts.`],
  }
}

/** The whole workspace introduction, as one paragraph. */
export function workspaceIntro(port: string, coreHref: string): IntroPart[] | undefined {
  const opening = workspaceOpening(port, coreHref)
  return opening && flatten(opening)
}

/** The whole MCP introduction, as one paragraph. */
export function mcpIntro(port: string, coreHref: string, options: { grouped: boolean }): IntroPart[] | undefined {
  const opening = mcpOpening(port, coreHref, options)
  return opening && flatten(opening)
}
