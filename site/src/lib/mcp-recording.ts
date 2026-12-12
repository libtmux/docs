// scripts/check-mcp-recording.mjs imports this module with bare Node, so it imports other modules with their `.ts`
// extension and takes the showcase's types with `import type`.

import { STALE_TARGET, type ExampleStep } from './mcp-examples.ts'
import { contractOf, sameContract } from './mcp-contract.ts'
import { recordingStateProblems } from './mcp-tmux-state.ts'
import type { ProtocolTool, Transcript } from './mcp-showcase.ts'

/** What a step answered: the structured result when the server sent one, else its text. */
export function stepResult(step: Transcript['steps'][number]): unknown {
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

/** The condition a recording fails, and what failed in it. */
export interface RecordingProblem {
  /** `step count`, `tmux state`, `rewritten generation`, `tool or argument mismatch`, `sameContract` or `listedTools`. */
  condition: 'step count' | 'tmux state' | 'rewritten generation' | 'tool or argument mismatch' | 'sameContract' | 'listedTools'
  detail: string
}

/**
 * The first condition that keeps a recording from describing the server a snapshot documents, or nothing when it holds.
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
 */
export function recordingProblem(transcript: Transcript, steps: readonly ExampleStep[], advertised: ReadonlyMap<string, ProtocolTool>): RecordingProblem | undefined {
  const called = [...new Set(transcript.steps.map((step) => step.tool))]
  const rewritten = transcript.sandbox.rewritten
  if (transcript.steps.length !== steps.length) return { condition: 'step count', detail: `the recording has ${transcript.steps.length} steps and the example ${steps.length}` }
  const state = recordingStateProblems(transcript)
  if (state.length) return { condition: 'tmux state', detail: String(state[0]) }
  if (rewritten?.generation && !(called.includes(rewritten.generationListedBy ?? '') && rewritten.generationRefusedAs === STALE_TARGET)) {
    return { condition: 'rewritten generation', detail: `the generation token needs a listing tool among the calls and the refusal ${STALE_TARGET}` }
  }
  for (const [index, step] of transcript.steps.entries()) {
    const tool = advertised.get(step.tool)
    const where = `step ${index + 1} (${step.tool})`
    if (step.isError) return { condition: 'tool or argument mismatch', detail: `${where} failed when recorded` }
    if (step.tool !== steps[index]!.tool) return { condition: 'tool or argument mismatch', detail: `${where} is ${steps[index]!.tool} in the example` }
    if (JSON.stringify(step.arguments) !== JSON.stringify(steps[index]!.arguments)) return { condition: 'tool or argument mismatch', detail: `${where} was recorded with other arguments than the example's` }
    if (!sameContract(transcript.contracts?.[step.tool], tool && contractOf(tool))) return { condition: 'sameContract', detail: `${where} no longer has the input and output schemas it was recorded with` }
    if (!listedTools(stepResult(step), called).every((list) => new Set(list).size === advertised.size && list.every((name) => advertised.has(name)))) {
      return { condition: 'listedTools', detail: `${where} lists tools other than the ones the snapshot advertises` }
    }
  }
  return undefined
}

/** Whether a recording still describes the server a snapshot documents: no condition in `recordingProblem` fails. */
export function recordingHolds(transcript: Transcript, steps: readonly ExampleStep[], advertised: ReadonlyMap<string, ProtocolTool>): boolean {
  return recordingProblem(transcript, steps, advertised) === undefined
}
