import { mcpObjects } from './mcp-catalog'
import { PORT_BY_SLUG, portPageUrl } from './ports'
import { EXAMPLES, STALE_TARGET, type ExampleStep } from './mcp-examples.ts'
import { contractOf, sameContract, statesOutputs, type ToolContract } from './mcp-contract.ts'
import { replayFrames, type Frame } from './mcp-replay'
import { hasState, recordingStateProblems, type TmuxState } from './mcp-tmux-state.ts'

export { EXAMPLES }

/**
 * The tools a port's MCP server advertises, grouped the way libtmux-mcp groups
 * them, with a worked prompt.
 *
 * Everything about a tool comes from the `tools/list` snapshot in
 * `data/mcp-protocol/<port>.json`, so a port shows the tools it has. A server
 * that declares no toolsets lists its tools ungrouped and without tier badges: the annotations
 * they advertise are conservative consent hints, not a tier.
 */

export type TierId = 'inspect' | 'manage' | 'execute' | 'teardown'

export interface Tier {
  id: TierId
  label: string
  /** What the group's tools do, in libtmux-mcp's words. */
  summary: string
  /** The badge's tooltip. */
  tooltip: string
}

/** Least to most consequential, as libtmux-mcp lists them. */
export const TIERS: readonly Tier[] = [
  { id: 'inspect', label: 'Inspect', summary: 'Request tmux state and terminal output.', tooltip: 'Inspect: reads tmux state and terminal output' },
  { id: 'manage', label: 'Manage', summary: 'Change tmux structure or presentation.', tooltip: 'Manage: changes tmux structure or presentation' },
  { id: 'execute', label: 'Execute', summary: 'Start or drive pane processes, or store state that can control later execution.', tooltip: 'Execute: starts or drives a pane process' },
  { id: 'teardown', label: 'Teardown', summary: 'Delete tmux objects or retained scrollback. Not reversible.', tooltip: 'Teardown: deletes tmux objects or scrollback' },
]

/** A run of a closing reply: plain words, `inline code`, or output the session printed, which the reply quotes in double quotes. */
export type ReplyRun = { kind: 'text' | 'code' | 'output'; text: string }

/** The agent's closing reply as paragraphs of runs. It is people's words, so only paragraphs and inline code are read (record 0074). The generator refuses a quote the session never printed, so each quoted run is terminal output. */
export function replyParagraphs(reply: string): ReplyRun[][] {
  return reply.split(/\n\s*\n/).map((paragraph) => paragraph.trim()).filter(Boolean).map((paragraph) =>
    paragraph.split(/(`[^`]+`|"[^"]+")/).filter(Boolean).map((part): ReplyRun => {
      if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) return { kind: 'code', text: part.slice(1, -1) }
      if (part.length > 2 && part.startsWith('"') && part.endsWith('"')) return { kind: 'output', text: part.slice(1, -1) }
      return { kind: 'text', text: part }
    }))
}

/** The tier a tool belongs to, or nothing for a server that declares no toolsets. */
export const tierFor = (tool: { tier?: TierId }): Tier | undefined => TIERS.find((entry) => entry.id === tool.tier)

/** One tool as `tools/list` advertises it. */
export interface ProtocolTool {
  name: string
  title?: string
  description: string
  inputSchema: Record<string, unknown>
  outputSchema?: Record<string, unknown>
  _meta?: Record<string, unknown>
}

export interface ProtocolSnapshot {
  repo: string
  revision: string
  selection: Record<string, string>
  protocol: { tools: ProtocolTool[] }
}

/** Where a capability-model server records a tool's toolset. */
export const CAPABILITY_KEY = 'com.git-pull.libtmux-mcp/capability'

const isTier = (value: unknown): value is TierId => TIERS.some((tier) => tier.id === value)

/**
 * The tier a tool belongs to, or nothing when its server declares none.
 *
 * Servers built on the capability model name a `toolset` in the tool's
 * metadata; the FastMCP server tags each tool with it.
 */
export function toolTier(tool: Pick<ProtocolTool, '_meta'>): TierId | undefined {
  const capability = tool._meta?.[CAPABILITY_KEY] as { toolset?: unknown } | undefined
  if (isTier(capability?.toolset)) return capability.toolset
  const tags = (tool._meta?.fastmcp as { tags?: unknown } | undefined)?.tags
  return Array.isArray(tags) ? tags.find(isTier) : undefined
}

/** What a server says one of its tools can reach, from the tool's metadata. A port that names none has no row to show. */
export interface ToolCapability {
  toolset?: TierId
  /** The processes the tool's input can reach (`none`, `pane-input`), as the server names them. */
  processReach?: string
  /** What the tool does to tmux (`observe`, `change`), as the server names them. */
  tmuxEffects?: string[]
}

/** The toolset, process reach and tmux effects a tool's metadata states. Nothing is guessed for a server that states none. */
export function toolCapability(tool: Pick<ProtocolTool, '_meta'>): ToolCapability {
  const meta = tool._meta?.[CAPABILITY_KEY] as { processReach?: unknown; tmuxEffects?: unknown } | undefined
  const toolset = toolTier(tool)
  const effects = Array.isArray(meta?.tmuxEffects) ? meta.tmuxEffects.filter((effect): effect is string => typeof effect === 'string') : undefined
  return {
    ...(toolset ? { toolset } : {}),
    ...(typeof meta?.processReach === 'string' ? { processReach: meta.processReach } : {}),
    ...(effects ? { tmuxEffects: effects } : {}),
  }
}

/** A sentence ends after two word characters, so `e.g.` and `i.e.` stay whole. */
const SENTENCE = /(?<=\w\w['")\]]?[.!?])\s+(?=\S)/

/** Markup left in a docstring or description once its first sentence is plain text. */
const plain = (text: string) => text
  .replace(/:[a-z]+:`([^`]+)`/g, '$1')
  .replace(/``([^`]+)``/g, '$1')
  .replace(/`([^`]+)`/g, '$1')
  .replace(/\s+/g, ' ')
  .trim()

/**
 * What a tool does, in one sentence.
 *
 * Servers that generate part of every description repeat that opening across
 * tools, such as the policy sentence in front of each reader. A sentence that
 * several tools share says nothing about this one, so the first sentence that
 * is its own is the purpose. A clause after a semicolon is a separate fact and
 * stays on the reference page.
 */
export function toolPurposes(tools: readonly Pick<ProtocolTool, 'name' | 'description'>[]): Map<string, string> {
  const sentences = new Map(tools.map((tool) => [tool.name, plain(tool.description.split(/\n\s*\n/, 1)[0] ?? '').split(SENTENCE).filter(Boolean)]))
  const uses = new Map<string, number>()
  for (const own of sentences.values()) for (const sentence of new Set(own)) uses.set(sentence, (uses.get(sentence) ?? 0) + 1)
  return new Map(tools.map((tool) => {
    const own = sentences.get(tool.name)!
    const sentence = own.find((candidate) => (uses.get(candidate) ?? 0) < 3) ?? own[0] ?? ''
    const clause = sentence.split(';', 1)[0]!.trim().replace(/[.:,]$/, '')
    return [tool.name, clause ? `${clause}.` : '']
  }))
}

export interface ShowcaseTool {
  name: string
  tier?: TierId
  purpose: string
  /** The tool's reference page. */
  href: string
}

export interface ShowcaseGroup {
  tier?: Tier
  tools: ShowcaseTool[]
}

export interface ShowcaseStep {
  tool: ShowcaseTool
  arguments: Record<string, unknown>
  caption: string
  /** What the server answered in the recorded session, abbreviated for the page. Absent without a recording. */
  result?: unknown
}

/** The recorded session behind a worked example's results. */
export interface Recording {
  repo: string
  revision: string
  tmux: string
  /** The test runner the sandbox ran, which produced the output below. */
  runner: string
  /** The tmux state after each call (frame 0 is before the first): the recording's own tmux server when it stored one, else what the results state. */
  frames: Frame[]
  /** Whether the frames are the recording's own tmux server, read after each call. */
  tmuxState: boolean
  /** Whether any result is shown shortened. */
  shortened: boolean
  /** The revision the page documents, when it is not the one recorded. The page does not say which of the two is newer. */
  documentedRevision?: string
  /** Whether every tool the recording calls states an output schema, so that matching schemas covers what the calls return as well as what they take. */
  outputsChecked: boolean
  /** The directory the sandbox ran in was replaced by this fixed path. */
  projectDirectory?: string
  /**
   * The server's generation, which differs on every run, was replaced by a fixed
   * token. A real call sends the generation `listedBy` returned, and the server
   * refuses the token itself, with the error code `refusedAs`.
   */
  generation?: { token: string; listedBy: string; refusedAs: string }
  /** The agent's closing message as the recording stores it, with the output it quotes in double quotes. A recording made before the field existed has none, and the replay has no closing turn. */
  reply?: string
}

export interface WorkedExample {
  prompt: string
  steps: ShowcaseStep[]
  /** Present only when every step has a recorded result from a session whose tools still take and return what they did when recorded. */
  recording?: Recording
}

/** `data/mcp-transcripts/<port>.json`, written by `scripts/gen-mcp-transcript.mjs` for each port it has recorded; the glob below picks up a new one (vitest caches the transform by its text, so a new recording needs an edit to this line to be seen). */
export interface Transcript {
  repo: string
  revision: string
  /** The input and output schemas of each tool the session called, as the server advertised them when it was recorded. */
  contracts?: Record<string, ToolContract>
  sandbox: { tmux: string; pytest: string; rewritten?: { projectDirectory?: string; generation?: string; generationListedBy?: string; generationRefusedAs?: string } }
  /** The recording's own tmux server before the first call; present with the `tmux` of every step, or with none. */
  tmuxBefore?: TmuxState
  /** The agent's closing message, stored by the recorder after it checked that the session printed every value the reply quotes. */
  reply?: string
  steps: { tool: string; arguments: Record<string, unknown>; isError: boolean; content: { type: string; text?: string }[]; structuredContent?: unknown; tmux?: TmuxState }[]
}

const TRANSCRIPTS = import.meta.glob<Transcript>('../data/mcp-transcripts/*.json', { import: 'default' })

/** The transcript recorded for a port, if any. */
export async function transcriptFor(port: string): Promise<Transcript | undefined> {
  return TRANSCRIPTS[`../data/mcp-transcripts/${port}.json`]?.()
}

const LONG_TEXT = 240
const LONG_LIST = 4
const LONG_OBJECT = 12
const DEEP = 5

/**
 * A recorded value shortened for the page: a string past 240 characters is cut
 * with an ellipsis, a list past four entries keeps its first four and says how
 * many it left out, an object past twelve keys keeps its first twelve, and
 * anything nested more than five levels deep is replaced by an ellipsis. The
 * recording keeps everything.
 */
export function abbreviate(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return value.length > LONG_TEXT ? `${value.slice(0, LONG_TEXT)}…` : value
  const nested = value !== null && typeof value === 'object' && Object.keys(value as object).length > 0
  if (nested && depth >= DEEP) return '…'
  if (Array.isArray(value)) {
    const shown = value.slice(0, LONG_LIST).map((item) => abbreviate(item, depth + 1))
    return value.length > LONG_LIST ? [...shown, `… ${value.length - LONG_LIST} more`] : shown
  }
  if (value && typeof value === 'object') {
    const keys = Object.entries(value)
    const shown = Object.fromEntries(keys.slice(0, LONG_OBJECT).map(([key, item]) => [key, abbreviate(item, depth + 1)]))
    return keys.length > LONG_OBJECT ? { ...shown, '…': `${keys.length - LONG_OBJECT} more` } : shown
  }
  return value
}

/** What a step answered: the structured result when the server sent one, else its text. */
function stepResult(step: Transcript['steps'][number]): unknown {
  if (step.structuredContent !== undefined) return step.structuredContent
  return step.content.map((part) => part.text ?? '').join('\n')
}

/**
 * The lists of tool names a recorded result states, such as the enabled tools
 * Ruby's `tmux_capabilities` returns: a list of strings, at any depth, that
 * names every tool the session called. A tool the session called was enabled
 * when it was recorded, so a list of the server's tools includes it.
 */
function listedTools(value: unknown, called: readonly string[]): string[][] {
  if (Array.isArray(value)) {
    const lists = value.length > 1 && value.every((item) => typeof item === 'string') && called.every((name) => value.includes(name)) ? [value as string[]] : []
    return [...lists, ...value.flatMap((item) => listedTools(item, called))]
  }
  return value && typeof value === 'object' ? Object.values(value).flatMap((item) => listedTools(item, called)) : []
}

/** Where two JSON values first differ, as a path such as `$.properties.outcome.oneOf[3]`, or nothing when they are equal. Object keys are read in sorted order, as `sameContract` reads them. */
function firstDifference(a: unknown, b: unknown, path = '$'): string | undefined {
  const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)
  if (Array.isArray(a) && Array.isArray(b)) {
    for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
      const found = firstDifference(a[index], b[index], `${path}[${index}]`)
      if (found) return found
    }
    return undefined
  }
  if (isObject(a) && isObject(b)) {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const found = firstDifference(a[key], b[key], `${path}.${key}`)
      if (found) return found
    }
    return undefined
  }
  return JSON.stringify(a) === JSON.stringify(b) ? undefined : path
}

/** How a recorded contract differs from the advertised one: which schema, and where it first differs. */
function contractDifference(recorded: ToolContract, advertised: ToolContract): string {
  const input = firstDifference(recorded.inputSchema, advertised.inputSchema)
  const output = firstDifference(recorded.outputSchema, advertised.outputSchema)
  return [input && `its input schema differs at ${input}`, output && `its output schema differs at ${output}`].filter(Boolean).join(' and ') || 'its contract differs'
}

/**
 * Why a recording no longer describes the server a snapshot documents, or
 * nothing when it still does.
 *
 * The snapshot's revision need not be the recording's. A port's own build
 * regenerates the snapshot at the port's head (`gen-mcp-protocol.mjs
 * --source-bound`), which need not be the commit the session was recorded
 * at. The recording stays shown while the calls are the example's, none
 * failed, every tool it called is still advertised with the input and output
 * schemas the transcript recorded, and any list of tools a result states is
 * the set the snapshot advertises. Matching schemas do not make the values
 * equal; the page says so.
 *
 * A recording that stores tmux's state holds only if every step and the start
 * store one and each describes the session the calls made
 * (`recordingStateProblems`); a recording that stores none is drawn from its
 * results. One that rewrites the generation holds only if it also says which
 * tool listed it and that the server refuses the token as `stale_target`.
 *
 * The checks run in the order above and the first failure is named, with its
 * step when it belongs to one: the step count, the calls, the tools a result
 * lists, or the schema a tool advertises now and where it first differs from
 * the one recorded.
 */
export function recordingProblem(transcript: Transcript, steps: readonly ExampleStep[], advertised: ReadonlyMap<string, ProtocolTool>): string | undefined {
  const called = [...new Set(transcript.steps.map((step) => step.tool))]
  const rewritten = transcript.sandbox.rewritten
  if (transcript.steps.length !== steps.length) return `the recording has ${transcript.steps.length} steps and the example has ${steps.length}`
  const [unstated] = recordingStateProblems(transcript)
  if (unstated) return `its tmux state does not follow from its calls (${unstated})`
  if (rewritten?.generation && !(called.includes(rewritten.generationListedBy ?? '') && rewritten.generationRefusedAs === STALE_TARGET)) {
    return `it replaces the server's generation without naming the tool that listed it and the ${STALE_TARGET} refusal`
  }
  for (const [index, step] of transcript.steps.entries()) {
    const at = `step ${index + 1} (${step.tool})`
    const expected = steps[index]!
    if (step.isError) return `${at} was an error when it was recorded`
    if (step.tool !== expected.tool) return `step ${index + 1} called ${step.tool} and the example calls ${expected.tool}`
    if (JSON.stringify(step.arguments) !== JSON.stringify(expected.arguments)) return `${at}: the recorded arguments differ from the example's`
    const tool = advertised.get(step.tool)
    if (!tool) return `${at}: the snapshot no longer advertises the tool`
    const recorded = transcript.contracts?.[step.tool]
    if (!recorded) return `${at}: the recording stores no contract for the tool`
    if (!sameContract(recorded, contractOf(tool))) return `${at}: ${contractDifference(recorded, contractOf(tool))}`
    const listing = listedTools(stepResult(step), called).find((list) => new Set(list).size !== advertised.size || !list.every((name) => advertised.has(name)))
    if (listing) {
      const unlisted = listing.find((name) => !advertised.has(name))
      return `${at}: its result lists ${new Set(listing).size} tools and the snapshot advertises ${advertised.size}${unlisted ? ` (${unlisted} is not among them)` : ''}`
    }
  }
  return undefined
}

/** Whether a recording still describes the server a snapshot documents (`recordingProblem` names why it does not). */
export const recordingHolds = (transcript: Transcript, steps: readonly ExampleStep[], advertised: ReadonlyMap<string, ProtocolTool>): boolean => recordingProblem(transcript, steps, advertised) === undefined

export interface McpShowcase {
  port: string
  groups: ShowcaseGroup[]
  example?: WorkedExample
  /** Whether the server takes `LIBTMUX_TOOLSETS` to offer only some tiers. */
  selectsToolsets: boolean
  /** The reference page for every tool. */
  toolsHref: string
  repo: string
  revision: string
}

const SNAPSHOTS = import.meta.glob<ProtocolSnapshot>('../data/mcp-protocol/*.json', { import: 'default' })

/** The `tools/list` snapshot committed for a port. */
export async function protocolSnapshot(port: string): Promise<ProtocolSnapshot | undefined> {
  return SNAPSHOTS[`../data/mcp-protocol/${port}.json`]?.()
}

/** Each tool's capability by name, and the purpose each opens with, for a port with a committed `tools/list` snapshot. */
export async function mcpToolFacts(port: string): Promise<{ capabilities: Map<string, ToolCapability>; purposes: Map<string, string> }> {
  const snapshot = await protocolSnapshot(port)
  const tools = snapshot?.protocol.tools ?? []
  return { capabilities: new Map(tools.map((tool) => [tool.name, toolCapability(tool)])), purposes: toolPurposes(tools) }
}

/**
 * The sentence a build reports when it drops a port's recording: which
 * revisions the recording and the snapshot describe, and the first mismatch.
 */
export function droppedRecordingMessage(port: string, transcript: Pick<Transcript, 'repo' | 'revision'>, snapshot: Pick<ProtocolSnapshot, 'repo' | 'revision'>, problem: string): string {
  const where = (source: { repo: string; revision: string }) => `${source.repo} ${source.revision.slice(0, 9)}`
  return `${port}: the recorded MCP session (${where(transcript)}) no longer matches the tools this build documents (${where(snapshot)}), `
    + `so the worked example shows its calls without results. First mismatch: ${problem}. `
    + `Record it again with \`node scripts/gen-mcp-transcript.mjs --port ${port}\`, which needs a clean checkout at the revision \`site/src/data/mcp-protocol/${port}.json\` describes.`
}

const reported = new Set<string>()

/**
 * Report a dropped recording once per process, as a GitHub Actions annotation
 * under CI and as a warning elsewhere.
 *
 * It warns and does not fail. A port's publish regenerates the snapshot at the
 * port's head but cannot record a session, so a contract change upstream would
 * otherwise stop every publish of that port until someone records again; the
 * page is still correct without the results. The committed snapshot and
 * transcript are held to each other by the tests, which do fail.
 */
export function reportDroppedRecording(port: string, message: string): void {
  if (reported.has(message)) return
  reported.add(message)
  if (process.env.GITHUB_ACTIONS === 'true') console.log(`::warning title=Dropped ${port} MCP recording::${message}`)
  else console.warn(`warning: ${message}`)
}

/**
 * Group a port's tools and attach its worked example.
 *
 * `onDropped` hears why a transcript was left out of the example, with the
 * message a build reports. A port with no transcript has nothing to drop.
 *
 * @throws {Error} When a tool the server advertises has no reference page.
 */
export function buildShowcase(port: string, version: string, snapshot: ProtocolSnapshot, transcript?: Transcript, onDropped?: (message: string) => void): McpShowcase {
  const info = PORT_BY_SLUG[port]!
  const pages = new Map(mcpObjects(port).filter((object) => object.kind === 'tool').map((object) => [object.name, object.path]))
  const purposes = toolPurposes(snapshot.protocol.tools)
  const tools = new Map(snapshot.protocol.tools.map((tool): [string, ShowcaseTool] => {
    const path = pages.get(tool.name)
    if (!path) throw new Error(`${port}: ${tool.name} has no reference page`)
    const tier = toolTier(tool)
    return [tool.name, { name: tool.name, ...(tier ? { tier } : {}), purpose: purposes.get(tool.name) ?? '', href: portPageUrl(info, version, path) }]
  }))
  const sorted = [...tools.values()].sort((a, b) => a.name.localeCompare(b.name))
  const groups: ShowcaseGroup[] = sorted.some((tool) => tool.tier)
    ? TIERS.map((tier) => ({ tier, tools: sorted.filter((tool) => tool.tier === tier.id) })).filter((group) => group.tools.length)
    : [{ tools: sorted }]
  const definition = EXAMPLES[port]
  const advertised = new Map(snapshot.protocol.tools.map((tool) => [tool.name, tool]))
  const problem = definition && transcript ? recordingProblem(transcript, definition.steps, advertised) : undefined
  if (problem !== undefined) onDropped?.(droppedRecordingMessage(port, transcript!, snapshot, problem))
  const recorded = definition && transcript && problem === undefined ? transcript : undefined
  const full = recorded?.steps.map(stepResult) ?? []
  const shown = full.map((value) => abbreviate(value))
  const example: WorkedExample | undefined = definition && definition.steps.every((step) => tools.has(step.tool))
    ? {
      prompt: definition.prompt,
      steps: definition.steps.map((step, index) => ({
        tool: tools.get(step.tool)!, arguments: step.arguments, caption: step.caption,
        ...(recorded ? { result: shown[index] } : {}),
      })),
      ...(recorded ? { recording: { repo: recorded.repo, revision: recorded.revision, tmux: recorded.sandbox.tmux, runner: recorded.sandbox.pytest, frames: replayFrames(recorded.steps, recorded.tmuxBefore), tmuxState: hasState(recorded), shortened: shown.some((value, index) => JSON.stringify(value) !== JSON.stringify(full[index])), ...(recorded.revision === snapshot.revision ? {} : { documentedRevision: snapshot.revision }), outputsChecked: statesOutputs(recorded.contracts), ...(recorded.sandbox.rewritten?.projectDirectory ? { projectDirectory: recorded.sandbox.rewritten.projectDirectory } : {}), ...(recorded.sandbox.rewritten?.generation ? { generation: { token: recorded.sandbox.rewritten.generation, listedBy: recorded.sandbox.rewritten.generationListedBy!, refusedAs: recorded.sandbox.rewritten.generationRefusedAs! } } : {}), ...(recorded.reply ? { reply: recorded.reply } : {}) } } : {}),
    }
    : undefined
  return {
    port, groups, ...(example ? { example } : {}),
    selectsToolsets: 'LIBTMUX_TOOLSETS' in snapshot.selection,
    toolsHref: portPageUrl(info, version, 'mcp/tools'),
    repo: snapshot.repo, revision: snapshot.revision,
  }
}

/** A port's showcase, or nothing for a port with no committed `tools/list` snapshot. */
export async function mcpShowcase(port: string, version: string): Promise<McpShowcase | undefined> {
  const snapshot = await protocolSnapshot(port)
  return snapshot && PORT_BY_SLUG[port] ? buildShowcase(port, version, snapshot, await transcriptFor(port), (message) => reportDroppedRecording(port, message)) : undefined
}

/** The heading of the worked example, which opens the overview. */
export function exampleHeadings(showcase: McpShowcase): { depth: number; slug: string; text: string }[] {
  return showcase.example ? [{ depth: 2, slug: 'tmux-through-mcp', text: 'tmux through MCP' }] : []
}

/** The headings of the tool grid, which follows the page's prose. */
export function toolHeadings(showcase: McpShowcase): { depth: number; slug: string; text: string }[] {
  const tiers = showcase.groups.flatMap((group) => (group.tier ? [group.tier] : []))
  return [
    { depth: 2, slug: tiers.length ? 'tools-by-tier' : 'tools', text: tiers.length ? 'Tools by tier' : 'Tools' },
    ...tiers.map((tier) => ({ depth: 3, slug: `tier-${tier.id}`, text: tier.label })),
  ]
}

/** Every heading the showcase draws, in the order it draws them when both halves render together. */
export function showcaseHeadings(showcase: McpShowcase): { depth: number; slug: string; text: string }[] {
  return [...exampleHeadings(showcase), ...toolHeadings(showcase)]
}
