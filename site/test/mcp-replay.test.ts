import { readFileSync } from 'node:fs'
import { createComponent, renderTemplate } from 'astro/runtime/server/index.js'
import { Window } from 'happy-dom'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import { replayFrames, windowLabel, type Frame, type ReplayStep } from '../src/lib/mcp-replay'
import { buildShowcase, EXAMPLES, mcpShowcase, transcriptFor, type Transcript } from '../src/lib/mcp-showcase'
import { recordingStateProblems, type TmuxState } from '../src/lib/mcp-tmux-state'
import { parseLayout } from '../src/lib/tmux-layout-string'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'

/** A recording with the tmux state removed, as one made before the recorder read it: it is drawn from its results alone. */
const withoutState = (transcript: Transcript): Transcript => {
  const { tmuxBefore: _before, ...rest } = transcript
  return { ...rest, steps: transcript.steps.map(({ tmux: _tmux, ...step }) => step) }
}
/** The calls of a recording and what they returned, without the tmux state. */
const steps = async (port: string) => withoutState((await transcriptFor(port))!).steps as ReplayStep[]
/** The calls of a recording with the tmux state its own server was in after each. */
const stated = async (port: string) => {
  const transcript = (await transcriptFor(port))!
  return { steps: transcript.steps as ReplayStep[], before: transcript.tmuxBefore!, transcript }
}

/**
 * The recording's fields as `key=value` pairs, with the type kept (so `0` and
 * `"0"` and `true` differ), from the requests and results of the first `count` calls.
 */
function recorded(steps: ReplayStep[], count: number): Set<string> {
  const found = new Set<string>()
  const walk = (key: string, value: unknown) => {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      found.add(`${key}=${typeof value}:${String(value)}`)
      // A count or index sent as digits in a string is read as the number.
      if (typeof value === 'string' && /^\d+$/.test(value)) found.add(`${key}=number:${value}`)
    }
    else if (Array.isArray(value)) {
      // A server may send a command's output as its lines; the preview shows them joined.
      if (value.length && value.every((item) => typeof item === 'string')) found.add(`${key}=string:${value.join('\n')}`)
      value.forEach((item) => walk(key, item))
    }
    else if (value && typeof value === 'object') Object.entries(value).forEach(([name, item]) => walk(name, item))
  }
  steps.slice(0, count).forEach((step) => { walk('arguments', step.arguments); walk('result', step.structuredContent); walk('text', step.content) })
  // A layout names its panes, so the ids it carries are stated by it.
  for (const entry of [...found]) {
    const layout = /^(?:layout|window_layout)=string:(.*)$/s.exec(entry)?.[1]
    for (const pane of (layout ? parseLayout(layout)?.panes : undefined) ?? []) found.add(`id=string:${pane.id}`)
  }
  return found
}

/** The recording's field names that supply each field a frame holds. */
const SUPPLIED_BY: Record<string, string[]> = {
  id: ['id', 'paneId', 'windowId', 'killed', 'sessionId', 'session_id', 'pane_id', 'window_id', 'active_pane_id', 'windowID'], name: ['name', 'session_name', 'session', 'sessionName', 'window_name', 'window', 'windowName'], index: ['index', 'window_index', 'windowIndex'], active: ['active'],
  command: ['command', 'currentCommand', 'pane_current_command'], left: ['left'], top: ['top'], width: ['width'], height: ['height'], path: ['path', 'cwd', 'pane_current_path', 'currentPath'], typed: ['command'], output: ['output', 'lines', 'text'], layout: ['layout', 'window_layout'],
}

/**
 * Each field of each frame that the calls made by then do not state: a frame
 * after `k` calls may use only what the first `k` requests and results hold,
 * under the field name that supplies it. A count of windows or panes is not a
 * field; the preview draws a placeholder for it (see lib/mcp-replay.ts).
 */
function untraced(frames: Frame[], steps: ReplayStep[]): string[] {
  const missing: string[] = []
  for (const frame of frames) {
    const known = recorded(steps, frame.done)
    const check = (object: object) => {
      for (const [key, value] of Object.entries(object)) {
        if (typeof value === 'object' && value !== null) continue
        const names = SUPPLIED_BY[key]
        if (!names) { missing.push(`${frame.done}: unknown field ${key}`); continue }
        if (!names.some((name) => known.has(`${name}=${typeof value}:${String(value)}`))) missing.push(`${frame.done}: ${key}=${String(value)}`)
      }
    }
    for (const session of frame.sessions) {
      check(session)
      for (const window of session.windows) { check(window); window.panes.forEach(check) }
    }
  }
  return missing
}

/** Every port with a recording. */
const ALL = ['ts', 'rs', 'go', 'py', 'java', 'csharp', 'cxx', 'swift', 'ruby', 'julia'] as const
/** The tools that only read, named here and not taken from the code under test, so dropping one from `READ_ONLY_TOOLS` fails a test below. */
const READS: ReadonlySet<string> = new Set(['list_sessions', 'list_windows', 'list_panes', 'tmux_snapshot', 'tmux_capabilities', 'get_tmux_variables', 'capture_pane'])

/** Calls in each port's worked example, which the frames and the replay follow. */
const CALLS = { ts: 6, rs: 7, go: 7, py: 6, java: 7, csharp: 6, cxx: 7, swift: 7, ruby: 2, julia: 2 }

describe('the tmux state each recorded call leaves, drawn from the results of a recording that stored none', () => {
  it('follows TypeScript: a session, a split, the layout it reports, then what each pane ran', async () => {
    const frames = replayFrames(await steps('ts'))
    expect(frames.map((frame) => frame.sessions.length)).toEqual([0, 1, 1, 1, 1, 1, 0])
    const created = frames[1]!.sessions[0]!
    expect(created).toMatchObject({ id: '$0', name: 'checks', windows: [{ id: '@0', panes: [{ id: '%0' }] }] })
    expect(created.windows[0]!.index, 'the result never states an index').toBeUndefined()
    const split = frames[2]!.sessions[0]!.windows[0]!
    expect(split.panes.map((pane) => pane.id)).toEqual(['%0', '%1'])
    expect(split.panes[1]).toMatchObject({ command: 'sh', path: '/home/user/project' })
    expect(split.layout, 'the split result states no geometry').toBeUndefined()
    expect(frames[3]).toMatchObject({ reading: 'windows' })
    const read = frames[3]!.sessions[0]!.windows[0]!
    expect(parseLayout(read.layout!)).toMatchObject({ width: 80, height: 24, panes: [{ id: '%0', x: 0, w: 40 }, { id: '%1', x: 41, w: 39 }] })
    expect(frames[4]!.sessions[0]!.windows[0]!.panes[0]).toMatchObject({ typed: 'pytest -q' })
    expect(frames[4]!.sessions[0]!.windows[0]!.panes[0]!.output).toMatch(/2 passed/)
    expect(frames[4]!.sessions[0]!.windows[0]!.panes[1]!.typed, 'the other pane has run nothing yet').toBeUndefined()
    const last = frames[5]!.sessions[0]!.windows[0]!.panes
    expect(last[1]).toMatchObject({ typed: 'cat checks.log' })
    expect(last[1]!.output).toMatch(/checks finished/)
    expect(last[0]!.output, 'the first pane keeps its own output').toMatch(/2 passed/)
    expect(frames[6]!.sessions).toEqual([])
  })

  it('follows Rust: the pane list names the first pane, the split adds one, tmux\'s window_layout gives the geometry', async () => {
    const frames = replayFrames(await steps('rs'))
    expect(frames.map((frame) => frame.sessions.length)).toEqual([0, 1, 1, 1, 1, 1, 1, 0])
    expect(frames[1]!.sessions[0]).toMatchObject({ id: '$0', name: 'checks' })
    expect(frames[1]!.sessions[0]!.windows[0]!.panes[0]!.id, 'create_session names no pane').toBeUndefined()
    expect(frames[2]).toMatchObject({ reading: 'panes' })
    expect(frames[2]!.sessions[0]!.windows[0]!.panes[0]).toMatchObject({ id: '%0', command: 'sh', path: '/home/user/project' })
    expect(frames[3]!.sessions[0]!.windows[0]!.panes.map((pane) => pane.id)).toEqual(['%0', '%1'])
    expect(frames[3]!.sessions[0]!.windows[0]!.layout).toBeUndefined()
    expect(frames[4], 'a layout read is not a list').not.toHaveProperty('reading')
    const read = frames[4]!.sessions[0]!.windows[0]!
    expect(parseLayout(read.layout!)!.panes.map((pane) => pane.id)).toEqual(['%0', '%1'])
    expect(frames[5]!.sessions[0]!.windows[0]!.panes[0]).toMatchObject({ typed: 'pytest -q' })
    expect(frames[6]!.sessions[0]!.windows[0]!.panes[1]).toMatchObject({ typed: 'cat checks.log' })
    expect(frames[7]!.sessions).toEqual([])
  })

  it.each(['ts', 'rs', 'go', 'py', 'java', 'csharp', 'cxx', 'swift', 'ruby', 'julia'] as const)('draws nothing for %s that the recording does not contain', async (port) => {
    const steps_ = await steps(port)
    expect(untraced(replayFrames(steps_), steps_)).toEqual([])
  })

  it.each(['ts', 'rs', 'py', 'java', 'csharp', 'cxx', 'swift'] as const)('gives %s panes geometry only from a recorded layout that names every pane', async (port) => {
    const frames = replayFrames(await steps(port))
    for (const frame of frames) {
      for (const session of frame.sessions) for (const window of session.windows) {
        if (!window.layout) continue
        const parsed = parseLayout(window.layout)!
        expect(parsed.panes.map((pane) => pane.id).sort(), `frame ${frame.done}: the layout names the window's panes`).toEqual(window.panes.map((pane) => pane.id).sort())
      }
    }
    expect(frames.filter((frame) => frame.sessions[0]?.windows[0]?.layout).length, 'some frame has geometry').toBeGreaterThan(0)
    expect(frames.find((frame) => (frame.sessions[0]?.windows[0]?.panes.length ?? 0) > 1 && !frame.sessions[0]!.windows[0]!.layout), 'a split with no layout read yet exists').toBeDefined()
  })

  it('follows Go: the geometry comes from the pane listings, the session is killed by name', async () => {
    const frames = replayFrames(await steps('go'))
    expect(frames.map((frame) => frame.sessions.length)).toEqual([0, 1, 1, 1, 1, 1, 1, 0])
    expect(frames[1]!.sessions[0]).toMatchObject({ id: '$0', name: 'checks' })
    expect(frames[2]!.sessions[0]!.windows[0]!.panes[0]).toMatchObject({ id: '%0', command: 'sh', left: 0, top: 0, width: 80, height: 24 })
    const split = frames[3]!.sessions[0]!.windows[0]!.panes
    expect(split.map((pane) => pane.id)).toEqual(['%0', '%1'])
    expect(split[1]!.width, 'the split result states no size').toBeUndefined()
    expect(split[0]!.width, 'the first pane still has the size of the earlier listing').toBe(80)
    const listed = frames[4]!.sessions[0]!.windows[0]!.panes
    expect(listed.map((pane) => [pane.left, pane.width])).toEqual([[0, 40], [41, 39]])
    expect(frames[5]!.sessions[0]!.windows[0]!.panes[0]!.output).toMatch(/2 passed/)
    expect(frames[6]!.sessions[0]!.windows[0]!.panes[1]!.output).toMatch(/checks finished/)
    expect(frames[7]!.sessions).toEqual([])
  })

  it('follows Python: ids from create_session, the split pane, the layout from list_windows, and the output in the panes', async () => {
    const frames = replayFrames(await steps('py'))
    expect(frames.map((frame) => frame.sessions.length)).toEqual([0, 1, 1, 1, 1, 1, 0])
    expect(frames[1]!.sessions[0]).toMatchObject({ id: '$0', name: 'checks', windows: [{ panes: [{ id: '%0' }] }] })
    const split = frames[2]!.sessions[0]!.windows[0]!
    expect(split).toMatchObject({ id: '@0', panes: [{ id: '%0' }, { id: '%1', command: 'sh' }] })
    expect(split.layout).toBeUndefined()
    const read = frames[3]!.sessions[0]!.windows[0]!
    expect(read).toMatchObject({ name: 'sh', index: 0 })
    expect(parseLayout(read.layout!)!.panes.map((pane) => pane.id)).toEqual(['%0', '%1'])
    expect(frames[5]!.sessions[0]!.windows[0]!.panes[1]!.output).toMatch(/checks finished/)
    expect(frames[6]!.sessions).toEqual([])
  })

  it('draws nothing for Ruby from its results alone: they carry no pane geometry and name no session', async () => {
    const frames = replayFrames(await steps('ruby'))
    expect(frames).toHaveLength((await steps('ruby')).length + 1)
    expect(frames.every((frame) => frame.sessions.length === 0), 'the page relies on the stored tmux state').toBe(true)
  })

  it('follows Julia: the create result names the session, and the listing places the split panes in their window', async () => {
    const frames = replayFrames(await steps('julia'))
    expect(frames[1]).toMatchObject({ sessions: [{ id: '$1', name: 'checks' }] })
    expect(frames[3]!.reading).toBe('panes')
    const window = frames[3]!.sessions[0]!.windows.find((item) => item.id === '@1')!
    expect(window.panes.map((pane) => `${pane.id} ${pane.command}`)).toEqual(['%1 sh', '%2 sh'])
  })

  it('places a pane at the first link it has, even when it is linked into two places, and a capture of a pane no window holds changes nothing, and a listing with no contexts places nothing', () => {
    const listing = (panes: unknown[]): ReplayStep => ({ tool: 'list_panes', arguments: {}, content: [], structuredContent: { panes } })
    const first = { sessionId: '$1', sessionName: 'one', windowId: '@2', windowName: 'w', windowIndex: 3 }
    const second = { sessionId: '$7', sessionName: 'two', windowId: '@9', windowName: 'v', windowIndex: 0 }
    const pane = { target: { paneId: '%4', generation: 'g' }, command: 'sh', width: 10, height: 5, contexts: [first] }
    const capture = (paneId: string): ReplayStep => ({ tool: 'capture_pane', arguments: { target: { paneId, generation: 'g' } }, content: [], structuredContent: { text: 'hello' } })
    const placed = [{ id: '$1', name: 'one', windows: [{ id: '@2', index: 3, name: 'w', panes: [{ id: '%4', command: 'sh', width: 10, height: 5 }] }] }]
    expect(replayFrames([listing([pane]), capture('%4')]).at(-1)!.sessions).toEqual([{ ...placed[0], windows: [{ ...placed[0]!.windows[0], panes: [{ ...placed[0]!.windows[0]!.panes[0], output: 'hello' }] }] }])
    expect(replayFrames([listing([pane]), capture('%9')]).at(-1)!.sessions[0]!.windows[0]!.panes[0], 'no pane %9').not.toHaveProperty('output')
    expect(replayFrames([listing([{ ...pane, contexts: [] }])]).at(-1)!.sessions).toEqual([])
    // The pane is in two windows, and the preview draws the one the listing names first.
    expect(replayFrames([listing([{ ...pane, contexts: [first, second] }])]).at(-1)!.sessions, 'linked into two places, drawn in the first').toEqual(placed)
    expect(replayFrames([listing([{ ...pane, contexts: [second, first] }])]).at(-1)!.sessions.map((session) => session.id), 'the order decides').toEqual(['$7'])
  })

  it.each(['ts', 'rs', 'go', 'py', 'java', 'csharp', 'cxx', 'swift'] as const)('leaves %s with each pane\'s own output and no session after the kill', async (port) => {
    const frames = replayFrames(await steps(port))
    const last = frames.at(-1)!
    expect(last.sessions, 'the kill removes the session').toEqual([])
    const before = frames.at(-2)!.sessions[0]!.windows[0]!.panes
    expect(before).toHaveLength(2)
    expect(before[0]!.output, 'the first pane ran the tests').toMatch(/2 passed/)
    expect(before[0]!.output).not.toMatch(/checks finished/)
    expect(before[1]!.output, 'the second pane showed the log').toMatch(/checks finished/)
    expect(before[1]!.output).not.toMatch(/2 passed/)
    expect(before.map((pane) => pane.typed)).toEqual(['pytest -q', 'cat checks.log'])
  })

  it('has a control: a value the recording lacks, or states under another field, or only later, is reported', async () => {
    const steps_ = await steps('ts')
    const frames = replayFrames(steps_)
    frames[1]!.sessions[0]!.windows[0]!.index = 0 // "0" is in the recording, but as an exit status, never an index
    frames[1]!.sessions[0]!.name = 'invented'
    frames[1]!.sessions[0]!.windows[0]!.active = true
    const later = frames[4]!.sessions[0]!.windows[0]!.panes[0]!.output! // said only by call 4
    frames[1]!.sessions[0]!.windows[0]!.panes[0]!.output = later
    frames[2]!.sessions[0]!.windows[0]!.layout = '{"V":2,"L":{"t":"p","w":80,"h":24,"x":0,"y":0,"I":"%0"}}' // geometry nothing reported
    expect(untraced(frames, steps_).sort()).toEqual(['1: active=true', '1: index=0', '1: name=invented', `1: output=${later}`, '2: layout={"V":2,"L":{"t":"p","w":80,"h":24,"x":0,"y":0,"I":"%0"}}'].sort())
  })

  it('forgets a layout once its window is split again, and ignores a split or layout for a pane no window holds', () => {
    const answered = (tool: string, args: Record<string, unknown>, structuredContent: unknown): ReplayStep => ({ tool, arguments: args, structuredContent, content: [] })
    const layout = '{"V":2,"L":{"t":"p","w":80,"h":24,"x":0,"y":0,"I":"%0"}}'
    const frames = replayFrames([
      answered('create_session', { name: 'a' }, { paneId: '%0', windowId: '@0', session: { id: '$0', name: 'a', windows: 1 } }),
      answered('get_tmux_variables', { names: ['window_layout'], pane: '%0' }, { values: { window_layout: layout } }),
      answered('split_window', { paneId: '%0' }, { pane: { id: '%1', windowId: '@0' } }),
      answered('split_window', { paneId: '%9' }, { pane: { id: '%2', windowId: '@7' } }),
      answered('get_tmux_variables', { names: ['window_layout'], pane: '%9' }, { values: { window_layout: layout } }),
      answered('select_layout', { windowId: '@0', layout: 'tiled' }, { window: { id: '@0', layout: 'tiled' } }),
    ])
    const window = (index: number) => frames[index]!.sessions[0]!.windows[0]!
    expect(window(2).layout).toBe(layout)
    expect(window(3).layout, 'the split makes the layout stale').toBeUndefined()
    expect(window(3).panes.map((pane) => pane.id)).toEqual(['%0', '%1'])
    expect(window(4).panes, 'a split of a pane no window holds is ignored').toHaveLength(2)
    expect(window(5).layout, 'a layout read through an unknown pane is ignored').toBeUndefined()
    expect(window(6).layout, 'a layout name has no geometry').toBeUndefined()
  })

})

describe('the frames of a recording that stored its tmux server\'s state', () => {
  type Frames = ReturnType<typeof replayFrames>
  /** A frame read back as the state it was built from, without the text the calls added to a pane. */
  const stateOf = (frame: Frames[number]): TmuxState => ({
    sessions: frame.sessions.map((session) => ({ id: session.id!, name: session.name! })),
    windows: frame.sessions.flatMap((session) => session.windows.map((window) => ({ session: session.id!, id: window.id!, index: window.index!, name: window.name!, active: window.active!, layout: window.layout! }))),
    panes: frame.sessions.flatMap((session) => session.windows.flatMap((window) => window.panes.map((pane) => ({ window: window.id!, id: pane.id!, command: pane.command!, left: pane.left!, top: pane.top!, width: pane.width!, height: pane.height!, active: pane.active! })))),
  })
  
  it.each(ALL)('has state for the start and for every call of %s, and the states describe the session its calls made', async (port) => {
    const { steps: calls, before, transcript } = await stated(port)
    expect(before, `${port} start`).toBeDefined()
    calls.forEach((step, index) => expect(step.tmux, `${port} after step ${index + 1} (${step.tool})`).toBeDefined())
    expect(recordingStateProblems(transcript)).toEqual([])
  })

  it.each(ALL)('makes frame i of %s the state its own tmux server was in after call i, and frame 0 the state before the first', async (port) => {
    const { steps: calls, before } = await stated(port)
    const frames = replayFrames(calls, before)
    expect(frames).toHaveLength(calls.length + 1)
    expect(frames.every((frame) => frame.recorded)).toBe(true)
    expect(stateOf(frames[0]!)).toEqual(before)
    calls.forEach((step, index) => {
      expect(stateOf(frames[index + 1]!), `${port} frame ${index + 1} (${step.tool})`).toEqual(step.tmux!)
      expect(frames[index + 1]).toMatchObject({ done: index + 1, tool: step.tool })
    })
  })

  it('follows Ruby through its state: the split adds a second pane to checks, and closing the session leaves only the borrowed docs session', async () => {
    const { steps: calls, before } = await stated('ruby')
    const frames = replayFrames(calls, before)
    const panesOf = (frame: Frames[number]) => frame.sessions.flatMap((session) => session.windows.flatMap((window) => window.panes.map((pane) => `${session.name}:${pane.id}`))).sort()
    const at = (tool: string, nth = 0) => frames[calls.map((step, index) => [step.tool, index] as const).filter(([name]) => name === tool)[nth]![1] + 1]!
    expect(panesOf(frames[0]!)).toEqual(['docs:%0'])
    expect(panesOf(at('tmux_create', 0))).toEqual(['checks:%1', 'docs:%0'])
    expect(panesOf(at('tmux_create', 1))).toEqual(['checks:%1', 'checks:%2', 'docs:%0'])
    expect(panesOf(frames.at(-1)!)).toEqual(['docs:%0'])
  })

  it.each(ALL)('shows %s unchanged after each call that only reads, and changed or not after the others without saying it was a read', async (port) => {
    const { steps: calls, before } = await stated(port)
    const frames = replayFrames(calls, before)
    let previous = before
    calls.forEach((step, index) => {
      const frame = frames[index + 1]!
      if (READS.has(step.tool)) {
        expect(step.tmux, `${port} ${step.tool} leaves tmux as it was`).toEqual(previous)
        expect(frame.unchanged, `${port} ${step.tool}`).toBe(true)
      } else {
        expect(frame.unchanged, `${port} ${step.tool} may change tmux`).toBeUndefined()
      }
      previous = step.tmux!
    })
    expect(frames.filter((frame) => frame.unchanged).length, `${port} reads at least once or is all writes`).toBe(calls.filter((step) => READS.has(step.tool)).length)
  })

  it('has a control: a read after which tmux differs is not shown as unchanged', async () => {
    const { steps: calls, before } = await stated('go')
    const listed = calls.findIndex((step) => step.tool === 'list_panes')
    const changed = calls.map((step, index) => (index === listed ? { ...step, tmux: calls[listed + 1]!.tmux } : step))
    expect(replayFrames(calls, before)[listed + 1]!.unchanged).toBe(true)
    expect(replayFrames(changed, before)[listed + 1]!.unchanged).toBeUndefined()
  })

  it('draws a Go-shaped split, whose result states no layout and no size, with the geometry tmux gave both panes', () => {
    const one: TmuxState = { sessions: [{ id: '$0', name: 'checks' }], windows: [{ session: '$0', id: '@0', index: 0, name: 'sh', active: true, layout: 'a1b2,80x24,0,0,0' }], panes: [{ window: '@0', id: '%0', command: 'sh', left: 0, top: 0, width: 80, height: 24, active: true }] }
    const two: TmuxState = { ...one, windows: [{ ...one.windows[0]!, layout: 'b25f,80x24,0,0{40x24,0,0,0,39x24,41,0,1}' }], panes: [{ ...one.panes[0]!, width: 40 }, { window: '@0', id: '%1', command: 'sh', left: 41, top: 0, width: 39, height: 24, active: false }] }
    const calls: ReplayStep[] = [
      { tool: 'create_session', arguments: { session_name: 'checks' }, content: [], structuredContent: { sessionId: '$0', sessionName: 'checks' }, tmux: one },
      { tool: 'list_panes', arguments: {}, content: [], structuredContent: { panes: [{ id: '%0', geometry: { left: 0, top: 0, width: 80, height: 24 } }] }, tmux: one },
      { tool: 'split_window', arguments: { pane_id: '%0', direction: 'right' }, content: [], structuredContent: { paneId: '%1' }, tmux: two },
    ]
    const split = replayFrames(calls, { sessions: [], windows: [], panes: [] }).at(-1)!
    expect(split.sessions[0]!.windows[0]!.panes.map((pane) => [pane.id, pane.left, pane.top, pane.width, pane.height])).toEqual([['%0', 0, 0, 40, 24], ['%1', 41, 0, 39, 24]])
    expect(JSON.stringify(split.sessions[0]!.windows[0]!.layout)).toContain('39x24,41,0')
    // The control: from the results alone, the new pane has no size.
    const before = replayFrames(calls.map(({ tmux: _state, ...step }) => step)).at(-1)!
    expect(before.sessions[0]!.windows[0]!.panes.map((pane) => pane.width)).toEqual([80, undefined])
  })

  it('draws from the results unless every call and the start carry a state', async () => {
    const { steps: calls, before } = await stated('go')
    expect(replayFrames(calls).some((frame) => frame.recorded), 'no start state').toBe(false)
    expect(replayFrames(calls.map((step, index) => (index === 2 ? { ...step, tmux: undefined } : step)), before).some((frame) => frame.recorded), 'one call without a state').toBe(false)
    expect(replayFrames(calls, before).every((frame) => frame.recorded)).toBe(true)
  })

  it('shows what a run or a capture read in a pane, and nothing in a pane the calls read nothing from', async () => {
    const { steps: calls, before } = await stated('go')
    const frames = replayFrames(calls, before)
    const run = calls.findIndex((step) => step.tool === 'run_shell_command') + 1
    const [first, second] = frames[run]!.sessions[0]!.windows[0]!.panes
    expect(first!.typed).toBe('pytest -q')
    expect(first!.output).toMatch(/2 passed/)
    expect(second, 'nothing was typed into or read from the other pane').not.toHaveProperty('typed')
    expect(second).not.toHaveProperty('output')
  })
})

/** The components McpReplay draws with; a test template renders a child only when it is listed. */
const REPLAY_PARTS = ['components/replay/TmuxScreen.astro', 'components/replay/ReplayControls.astro']

describe('the replay component', () => {
  const windows: Window[] = []
  afterEach(async () => { for (const win of windows.splice(0)) await win.happyDOM.abort() })

  // The page's code block, as a marked element holding the code.
  const template = loadAstroTemplate('components/mcp/McpReplay.astro', {
    real: REPLAY_PARTS,
    modules: { 'astro-expressive-code/components': { Code: createComponent((_result: unknown, props: { code: string; lang: string; frame?: string }) => renderTemplate`<pre data-lang="${props.lang}" data-code-frame="${props.frame ?? ''}">${props.code}</pre>`) } },
  })
  const component = readFileSync(new URL('../src/components/mcp/McpReplay.astro', import.meta.url), 'utf8')
  const commonjs = (source: string) => transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText
  // The page's script imports the shared player; the stand-in `require` hands it the player's own source, evaluated beside it.
  const script = `var exports = {};\nvar playerExports = {};\n(function (exports) {\n${commonjs(readFileSync(new URL('../src/lib/replay-player.ts', import.meta.url), 'utf8'))}\n})(playerExports);\nvar require = function (name) { if (/replay-player$/.test(name)) return playerExports; throw new Error('unexpected import ' + name) };\n${commonjs(/<script>([\s\S]*?)<\/script>/.exec(component)![1]!)}`

  async function markup(port: string, recorded = true, stateless = false) {
    const snapshot = () => JSON.parse(readFileSync(new URL(`../src/data/mcp-protocol/${port}.json`, import.meta.url), 'utf8'))
    // A recording without tmux state is shown from its results; a port with no recording at all, as requests only.
    const showcase = !recorded ? buildShowcase(port, 'latest', snapshot()) : stateless ? buildShowcase(port, 'latest', snapshot(), withoutState((await transcriptFor(port))!)) : (await mcpShowcase(port, 'latest'))!
    return renderAstroTemplate(await template, { props: { example: showcase.example, portName: port } })
  }

  /** The page's markup in a DOM; with `run`, the page's own script on it. */
  async function mount(port: string, options: { run?: boolean; reduced?: boolean; interval?: number; recorded?: boolean; stateless?: boolean; autoplay?: boolean; search?: string } = {}) {
    const win = new Window({ url: `https://libtmux.org/en/rs/latest/${options.search ?? ''}` })
    windows.push(win)
    win.document.body.innerHTML = await markup(port, options.recorded, options.stateless)
    const root = win.document.querySelector('[data-mcp-replay]') as unknown as HTMLElement
    if (options.interval) root.setAttribute('data-interval', String(options.interval))
    if (options.autoplay) root.setAttribute('data-autoplay', '')
    if (options.run) {
      const target = win as unknown as { matchMedia: (query: string) => { matches: boolean }; IntersectionObserver?: unknown }
      target.matchMedia = (query: string) => ({ matches: /reduced-motion/.test(query) ? options.reduced ?? false : true })
      target.IntersectionObserver = undefined
      win.eval(`(function() {\n${script}\n})()`)
    }
    return { win, document: win.document as unknown as Document, root }
  }

  const visible = (document: Document, selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => !element.hidden && !element.hasAttribute('data-off'))
  const turnsShown = (document: Document) => visible(document, 'article.mcp-turn, .mcp-turn--answer').length
  const frameShown = (document: Document) => visible(document, '[data-frame]').map((frame) => Number(frame.dataset.frame))
  const click = (win: Window, element: Element) => element.dispatchEvent(new win.MouseEvent('click', { bubbles: true }) as unknown as Event)
  const key = (win: Window, element: Element, name: string) => element.dispatchEvent(new win.KeyboardEvent('keydown', { key: name, bubbles: true }) as unknown as Event)
  const action = (document: Document, name: string) => document.querySelector<HTMLButtonElement>(`[data-action="${name}"]`)!

  it('draws its buttons as SVG icons and leaves no character a platform can turn into an emoji', async () => {
    // Pictographs, the variation selector that asks for emoji, and the keycap mark.
    const emoji = /[\p{Extended_Pictographic}\u23E9-\u23FA\u25B6\u25C0\u26F6\uFE0F\u20E3]/u
    const sources = [component, readFileSync(new URL('../src/styles/mcp-replay.css', import.meta.url), 'utf8')]
    for (const source of sources) expect(source.match(emoji), 'a character in the source that can render as emoji').toBeNull()
    const { document } = await mount('ts')
    const controls = document.querySelector('[data-controls]')!
    expect(controls.textContent!.match(emoji)).toBeNull()
    for (const name of ['play', 'back', 'forward', 'fullscreen']) {
      const button = controls.querySelector(`[data-action="${name}"]`)!
      expect(button.getAttribute('aria-label'), name).toBeTruthy()
      expect(button.querySelector('svg[aria-hidden="true"][stroke="currentColor"][viewBox="0 0 16 16"]'), `${name} has an SVG icon`).not.toBeNull()
      if (name === 'play') {
        expect(button.querySelector('[data-play-label]')!.textContent!.trim()).toBe('Play')
        expect(button.textContent!.match(emoji)).toBeNull()
      } else {
        expect(button.textContent!.trim(), `${name} has no text glyph`).toBe('')
      }
    }
    expect(controls.querySelectorAll('[data-action="play"] svg')).toHaveLength(3)
  })

  it('shows the play button\'s icon for its state, and keeps its label in step', async () => {
    const { win, document } = await mount('ts', { run: true, reduced: true })
    const play = action(document, 'play')
    const playLabel = play.querySelector('[data-play-label]')!
    expect(play.dataset.state, 'finished').toBe('replay')
    expect(playLabel.textContent).toBe('Replay')
    click(win, play)
    expect(play.dataset.state).toBe('pause')
    expect(play.getAttribute('aria-label')).toBe('Pause')
    expect(playLabel.textContent).toBe('Pause')
    click(win, play)
    expect(play.dataset.state).toBe('play')
    expect(playLabel.textContent).toBe('Play')
    expect(play.getAttribute('aria-label')).toBe('Play')
  })

  it('has a control: the emoji check does catch the glyphs it is for', () => {
    const emoji = /[\p{Extended_Pictographic}\u23E9-\u23FA\u25B6\u25C0\u26F6\uFE0F\u20E3]/u
    for (const glyph of ['\u25B6', '\u23F8', '\u23ED', '\u23EE', '\u26F6', '\u25B6\uFE0F', '\uD83C\uDFB2']) expect(emoji.test(glyph), glyph.codePointAt(0)!.toString(16)).toBe(true)
    expect(emoji.test('\u21BA')).toBe(false)
  })

  it('puts each tool name\'s link inline in a span of its own, so it is not a block link (the site draws no preview line on one)', async () => {
    const { document } = await mount('rs')
    const names = [...document.querySelectorAll('.mcp-call__tool')]
    expect(names).toHaveLength(CALLS.rs)
    for (const name of names) {
      expect(name.tagName, 'a flex item would make its link a block').toBe('SPAN')
      expect(name.querySelectorAll(':scope > a')).toHaveLength(1)
    }
    expect(document.querySelector('a.mcp-call__tool')).toBeNull()
    const css = readFileSync(new URL('../src/styles/mcp-replay.css', import.meta.url), 'utf8')
    expect(css, 'the replay draws no dotted line of its own').not.toMatch(/\.mcp-replay a[^{]*\{[^}]*dotted/)
  })

  describe('the stylesheet', () => {
    const css = readFileSync(new URL('../src/styles/mcp-replay.css', import.meta.url), 'utf8')
    const tier = readFileSync(new URL('../src/styles/mcp-showcase.css', import.meta.url), 'utf8')
    const rule = (sheet: string, selector: string) => new RegExp(`${selector.replace(/[.[\]()*+?^$|]/g, '\\$&')} \\{([^}]*)\\}`).exec(sheet)?.[1] ?? ''
    const startBar = /\.mcp-turn[^{]*\{[^}]*border-inline-start/

    it('draws no bar on the start edge of a turn: the tint and aria-current mark the current one', () => {
      expect(css).not.toMatch(startBar)
      expect(css, 'the tint stays the link colour, at the current share for a current or pinned turn').toMatch(/\.mcp-turn\[aria-current='step'\],\s*\.mcp-turn\.is-pinned \{\s*background: color-mix\(in srgb, var\(--color-link\) var\(--mcp-tint-current\), transparent\);/)
      expect(css, 'a pinned turn is marked by an inset hairline, not a heavier wash or a border').toMatch(/\.mcp-turn\.is-pinned \{\s*box-shadow: inset 1px 0 0 var\(--color-link\);/)
    })

    it('takes the tint shares from the theme, as the Core player does (record 0079): current 8% light and 7% dark, hover 5% and 4%', () => {
      expect(css).toMatch(/\.mcp-replay \{\s*--mcp-tint-hover: 5%;\s*--mcp-tint-current: 8%;/)
      expect(css).toMatch(/html\[data-theme-mode="dark"\] \.mcp-replay \{\s*--mcp-tint-hover: 4%;\s*--mcp-tint-current: 7%;/)
      expect(css).toMatch(/@media \(prefers-color-scheme: dark\) \{\s*html:not\(\[data-theme-mode\]\):not\(\[data-theme="light"\]\) \.mcp-replay \{\s*--mcp-tint-hover: 4%;\s*--mcp-tint-current: 7%;/)
      expect(css).toMatch(/:hover \{\s*background: color-mix\(in srgb, var\(--color-link\) var\(--mcp-tint-hover\), transparent\);/)
      expect(css, 'no turn is washed at the old 14% or 24%').not.toMatch(/var\(--color-link\) (14|24)%/)
    })

    it('has a control: the start-edge check does catch the bar it is for', () => {
      expect('.mcp-turn[aria-current=\'step\'] { border-inline-start-color: var(--color-link); }').toMatch(startBar)
      expect('.mcp-turn { border-inline-start: 3px solid transparent; }').toMatch(startBar)
    })

    it('sets the chat in the sans face, with sentence-case speaker labels on their own line and the prompt at body weight', () => {
      expect(rule(css, '.mcp-replay__chat')).toMatch(/font-family: var\(--font-sans/)
      expect(rule(css, '.mcp-turn__who')).toMatch(/display: block;/)
      expect(rule(css, '.mcp-turn__who'), 'no uppercase label').not.toMatch(/text-transform/)
      expect(rule(css, '.mcp-turn--user p')).toMatch(/font-weight: 400;/)
      expect(rule(css, '.mcp-turn--user p'), 'the prompt is not bold').not.toMatch(/font-weight: [6-9]00/)
      // Record 0074: the closing reply is people's words, at the prompt's size and weight, with inline code in mono.
      expect(rule(css, '.mcp-turn--answer p')).toMatch(/font-size: 0\.9375rem;[^}]*font-weight: 400;/)
      expect(rule(css, '.mcp-turn--answer :is(code, samp)')).toMatch(/font-family: var\(--mcp-mono\);/)
      expect(rule(css, '.mcp-call'), 'tool names and arguments stay mono').toMatch(/font-family: var\(--mcp-mono\);/)
    })

    it('draws the tier as a square badge, not a pill', () => {
      expect(rule(tier, '.mcp-tier')).toMatch(/border-radius: 0\.25rem;/)
      expect(rule(tier, '.mcp-tier')).not.toMatch(/999px/)
    })

    it('takes the rail from the port\'s solid brand colour, and keeps its marks clear of the track\'s edge', () => {
      expect(rule(css, '.mcp-replay__rail')).toMatch(/--mcp-accent: var\(--brand-solid, /)
      expect(rule(css, "html[data-theme-mode='dark'] .mcp-replay__rail"), 'the dark theme\'s brand solids are too dark for a progress mark').toMatch(/--mcp-accent: var\(--color-link, /)
      expect(rule(css, '.mcp-replay__track')).toMatch(/height: var\(--mcp-track\);/)
      expect(css, 'the track is 2.125rem, which the controls bar and the head row both size from').toMatch(/--mcp-track: 2\.125rem;/)
      expect(rule(css, '.mcp-replay__line')).toMatch(/inset-inline: 0\.625rem;/)
    })
  })

  it('gives the rail a row of its own on a narrow bar, after the rule that sizes it beside the buttons', () => {
    const css = readFileSync(new URL('../src/styles/mcp-replay.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.mcp-replay__controls \{[^}]*flex-wrap: wrap;[^}]*container-type: inline-size;/)
    const base = css.search(/^\.mcp-replay__rail \{/m)
    const narrow = css.search(/@container \(max-width: 40rem\) \{\s*\.mcp-replay__rail \{\s*flex: 1 0 100%;\s*order: -1;/)
    expect(base).toBeGreaterThan(0)
    // Both rules have one class, so the later one wins: before the base rule, the narrow one would lose its flex.
    expect(narrow, 'the narrow rule comes after the base rule').toBeGreaterThan(base)
  })

  it('opts out of the article\'s prose styles, so it renders the same on the overview as on the language page', async () => {
    for (const recorded of [true, false]) {
      const { document } = await mount('ts', { recorded })
      expect(document.querySelector('[data-mcp-replay]')!.classList.contains('not-prose'), `recorded ${recorded}`).toBe(true)
      expect(document.querySelector('.mcp-provenance'), `recorded ${recorded}`).toBeNull()
    }
    // The inline-code chip rule ignores not-prose, so the sheet must undo it for the replay.
    const css = readFileSync(new URL('../src/styles/mcp-replay.css', import.meta.url), 'utf8')
    const reset = /\.mcp-replay code \{([^}]*)\}/.exec(css)![1]!
    for (const declaration of ['background: none', 'padding: 0', 'color: inherit', 'font-weight: inherit']) expect(reset).toContain(declaration)
    expect(css).toMatch(/\.mcp-replay code::after \{\s*content: none/)
    const global = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8')
    expect(global, 'the rule being undone still exists; if it learns not-prose, drop the reset').toContain('.prose code:not(pre code)')
  })

  it('highlights each recorded result as JSON with the site\'s code block, inside a scrolling body', async () => {
    const { document } = await mount('ts')
    const blocks = [...document.querySelectorAll('details.mcp-result .mcp-result__body pre')]
    expect(blocks).toHaveLength(CALLS.ts)
    expect(blocks.map((block) => block.getAttribute('data-lang'))).toEqual(Array(CALLS.ts).fill('json'))
    expect(blocks.map((block) => block.getAttribute('data-code-frame'))).toEqual(Array(CALLS.ts).fill('none'))
    expect(JSON.parse(blocks[0]!.textContent!).paneId).toBe('%0')
  })

  it('without script shows the whole chat, every result and the final state, and no controls', async () => {
    const { document } = await mount('rs')
    // The markup is drawn at the start; the stylesheet shows every call and the last frame, and hides the bar, where there is no script.
    expect(document.querySelectorAll('article.mcp-turn, .mcp-turn--answer')).toHaveLength(CALLS.rs + 1)
    expect(document.querySelectorAll('details.mcp-result[open]')).toHaveLength(CALLS.rs)
    expect(document.querySelectorAll('[data-frame]')).toHaveLength(CALLS.rs + 1)
    expect(document.querySelectorAll('[hidden]:not([data-pin], [data-tip])')).toHaveLength(0)
    expect(document.querySelector('[data-live]')).toBeNull()
    const css = readFileSync(new URL('../src/styles/mcp-replay.css', import.meta.url), 'utf8')
    expect(css).toMatch(/html:not\(\[data-js\]\) \.mcp-replay__controls/)
    expect(css).toMatch(/html:not\(\[data-js\]\) \.mcp-replay__head/)
    expect(css).toMatch(/html:not\(\[data-js\]\) \.mcp-replay \.mcp-frame:not\(:last-child\) \{\s*display: none;/)
    expect(css).not.toMatch(/html:not\(\[data-js\]\)[^{]*\[data-off\]/)
  })

  it('draws the status line, the unsized list and the panes of each state from the results of a recording with no tmux state', async () => {
    const { document } = await mount('rs', { stateless: true })
    const frame = (done: number) => document.querySelector(`[data-frame="${done}"]`)!
    expect(frame(1).querySelector('.mcp-tmux__status')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('[checks]')
    expect(frame(1).querySelector('svg.gp-tmux-layout')).not.toBeNull()
    expect(frame(2).querySelector('.mcp-tmux__screen')!.className).toContain('is-reading')
    expect(frame(3).querySelector('.mcp-tmux__screen--unsized .mcp-tmux__unsized')!.textContent).toBe('Panes, sizes not read yet')
    expect([...frame(3).querySelectorAll('.mcp-tmux__screen--unsized li')].map((item) => item.textContent)).toEqual(['%0 sh', '%1 sh'])
    expect(frame(3).querySelector('svg'), 'no boxes before a layout is read').toBeNull()
    expect(frame(4).querySelector('.is-reading'), 'a layout read is not drawn as a list read').toBeNull()
    expect(frame(4).querySelectorAll('.mcp-pane'), 'the layout read puts the panes in boxes').toHaveLength(2)
    expect(frame(5).querySelector('.mcp-pane__text')!.textContent).toMatch(/^\$ pytest -q\n.*\n2 passed/s)
    expect(frame(6).querySelectorAll('.mcp-pane__text')[1]!.textContent).toMatch(/^\$ cat checks\.log\n.*checks finished/s)
    expect(frame(7).querySelector('.mcp-tmux__screen--empty')!.textContent).toBe('No sessions')
    expect(frame(0).querySelector('.mcp-tmux__screen--empty')!.textContent, 'nothing is said before the first call').toBe('')
  })

  it('places the Go panes at the position and size its second pane listing gives, when the recording has no tmux state', async () => {
    const { document } = await mount('go', { stateless: true })
    const panes = [...document.querySelector('[data-frame="4"]')!.querySelectorAll<HTMLElement>('.mcp-pane')]
    expect(panes.map((pane) => [pane.style.left, pane.style.width])).toEqual([['0%', '50%'], [`${(41 / 80) * 100}%`, `${(39 / 80) * 100}%`]])
    expect(document.querySelector('[data-frame="3"] svg'), 'no boxes between the split and the listing').toBeNull()
    expect(document.querySelector('[data-frame="4"] svg.gp-tmux-layout')!.getAttribute('viewBox')).toBe(`0 0 ${80 * 8} ${24 * 17}`)
  })

  it.each(['ts', 'rs', 'py', 'java', 'csharp', 'cxx', 'swift'] as const)('places the %s panes at the rectangles the layout a result reported gives, when the recording has no tmux state', async (port) => {
    const { document } = await mount(port, { stateless: true })
    const layoutFrame = replayFrames(await steps(port)).find((frame) => frame.sessions[0]?.windows[0]?.layout)!
    const parsed = parseLayout(layoutFrame.sessions[0]!.windows[0]!.layout!)!
    const panes = [...document.querySelector(`[data-frame="${layoutFrame.done}"]`)!.querySelectorAll<HTMLElement>('.mcp-pane')]
    expect(panes).toHaveLength(parsed.panes.length)
    panes.forEach((pane, index) => {
      const rect = parsed.panes[index]!
      const percent = (value: number, whole: number) => `${(value / whole) * 100}%`
      expect(pane.style.left).toBe(percent(rect.x, parsed.width))
      expect(pane.style.top).toBe(percent(rect.y, parsed.height))
      expect(pane.style.width).toBe(percent(rect.w, parsed.width))
      expect(pane.style.height).toBe(percent(rect.h, parsed.height))
      expect(pane.querySelector('.mcp-pane__id')!.textContent).toContain(rect.id)
    })
    const layoutSvg = document.querySelector(`[data-frame="${layoutFrame.done}"] svg.gp-tmux-layout`)!
    expect(layoutSvg.getAttribute('viewBox')).toBe(`0 0 ${parsed.width * 8} ${parsed.height * 17}`)
    expect(layoutSvg.querySelectorAll('.divider').length, 'the split is drawn as one divider').toBe(1)
  })

  it.each(ALL)('draws only recorded words, besides tmux\'s own punctuation, in the %s preview, from its results alone and from its tmux state', async (port) => {
    for (const stateless of [true, false]) {
      const { document } = await mount(port, { stateless })
      const transcript = (await transcriptFor(port))!
      const said = stateless ? transcript.steps.map((step) => [step.arguments, step.structuredContent, step.content]) : [transcript.steps.map((step) => [step.arguments, step.structuredContent, step.content, step.tmux]), transcript.tmuxBefore]
      const recordedWords = new Set(JSON.stringify(said).replace(/\\n/g, ' ').split(/[\s"{}\[\],:]+/))
      for (const frame of document.querySelectorAll('[data-frame]')) {
        const done = frame.getAttribute('data-frame')
        const drawn = [...frame.querySelectorAll('.mcp-pane__id, .mcp-pane__text, .mcp-tmux__session, .mcp-tmux__window')].map((element) => element.textContent!)
        for (const word of drawn.join(' ').replace(/\$ /g, ' ').replace(/[\[\]*:]/g, ' ').split(/\s+/).filter(Boolean)) {
          expect(recordedWords.has(word), `${port} ${stateless ? 'from results' : 'from tmux'} frame ${done}: "${word}"`).toBe(true)
        }
      }
    }
  })

  /** The rectangles, in percent of the window, that a frame's panes are drawn at. */
  const percents = (pane: TmuxState['panes'][number], layout: NonNullable<ReturnType<typeof parseLayout>>) => [`${(pane.left / layout.width) * 100}%`, `${(pane.top / layout.height) * 100}%`, `${(pane.width / layout.width) * 100}%`, `${(pane.height / layout.height) * 100}%`]

  it.each(ALL)('draws %s as its own tmux server stood after each call: the panes in the rectangles tmux reports, the status line it shows, and a caption naming the call', async (port) => {
    const { document } = await mount(port)
    const { steps: calls, before } = await stated(port)
    const states = [before, ...calls.map((step) => step.tmux!)]
    expect(document.querySelectorAll('[data-frame]')).toHaveLength(calls.length + 1)
    states.forEach((state, done) => {
      const frame = document.querySelector(`[data-frame="${done}"]`)!
      const where = `${port} frame ${done}`
      const session = state.sessions[0]
      const current = session ? (state.windows.find((window) => window.session === session.id && window.active) ?? state.windows[0]) : undefined
      if (!session || !current) {
        expect(frame.querySelector('.mcp-pane'), where).toBeNull()
        expect(frame.querySelector('.mcp-tmux__screen--empty'), where).not.toBeNull()
      } else {
        const layout = parseLayout(current.layout)!
        const panes = state.panes.filter((pane) => pane.window === current.id)
        const drawn = [...frame.querySelectorAll<HTMLElement>('.mcp-pane')]
        expect(drawn.map((pane) => pane.querySelector('.mcp-pane__id')!.textContent), `${where}: the panes`).toEqual(panes.map((pane) => `${pane.id} ${pane.command}`))
        expect(drawn.map((pane) => [pane.style.left, pane.style.top, pane.style.width, pane.style.height]), `${where}: the rectangles`).toEqual(panes.map((pane) => percents(pane, layout)))
        expect(frame.querySelector('.mcp-tmux__screen--unsized'), `${where}: no pane is left without a size`).toBeNull()
        expect(frame.querySelector('.mcp-tmux__status')!.textContent!.replace(/\s+/g, ' ').trim(), `${where}: the status line`).toBe(`[${session.name}] ${state.windows.filter((window) => window.session === session.id).map((window) => `${window.index}:${window.name}${window.active ? '*' : ''}`).join(' ')}`)
      }
      const tool = done ? calls[done - 1]!.tool : undefined
      const caption = frame.querySelector('.mcp-frame__note')!.textContent
      expect(caption, `${where}: the caption`).toBe(!tool ? 'tmux before the first call.' : READS.has(tool) ? `tmux after ${tool}: unchanged, the call only reads.` : `tmux after ${tool}.`)
      if (tool) expect(frame.querySelector('.mcp-frame__note code')!.textContent, `${where}: the call is code`).toBe(tool)
    })
  })

  it('draws the Go split_window frame, whose result is only the new pane\'s id, as two panes with the rectangles tmux gave them', async () => {
    const { document } = await mount('go')
    const { steps: calls } = await stated('go')
    const at = calls.findIndex((step) => step.tool === 'split_window') + 1
    expect(calls[at - 1]!.structuredContent, 'the result states no layout or size').toEqual({ paneId: '%1' })
    const frame = document.querySelector(`[data-frame="${at}"]`)!
    const panes = [...frame.querySelectorAll<HTMLElement>('.mcp-pane')]
    expect(panes.map((pane) => pane.querySelector('.mcp-pane__id')!.textContent)).toEqual(['%0 sh', '%1 sh'])
    expect(panes.map((pane) => [pane.style.left, pane.style.top, pane.style.width, pane.style.height])).toEqual([['0%', '0%', '50%', '100%'], [`${(41 / 80) * 100}%`, '0%', `${(39 / 80) * 100}%`, '100%']])
    expect(frame.querySelector('svg.gp-tmux-layout')!.getAttribute('viewBox')).toBe(`0 0 ${80 * 8} ${24 * 17}`)
    expect(frame.querySelector('.mcp-tmux__screen--unsized'), 'the split is not left to the next listing').toBeNull()
    expect(frame.querySelector('.mcp-frame__note')!.textContent).toBe('tmux after split_window.')
    // The control: drawn from the results alone, as before, the same frame is a list with no sizes.
    const { document: results } = await mount('go', { stateless: true })
    expect(results.querySelector(`[data-frame="${at}"] .mcp-tmux__unsized`)!.textContent).toBe('Panes, sizes not read yet')
    expect(results.querySelector(`[data-frame="${at}"] .mcp-frame__note`)!.textContent).toBe('After split_window.')
  })

  it('names the part of tmux a listing read, and adds no note on how the preview was recorded', async () => {
    const { document } = await mount('go')
    const { steps: calls } = await stated('go')
    const listed = calls.findIndex((step) => step.tool === 'list_panes') + 1
    expect(document.querySelector(`[data-frame="${listed}"] .mcp-tmux__screen`)!.className).toContain('is-reading')
    expect(document.querySelector(`[data-frame="${listed}"] .mcp-frame__note`)!.textContent).toBe('tmux after list_panes: unchanged, the call only reads.')
    expect(document.querySelector('.mcp-provenance')).toBeNull()
    expect(document.body.textContent).not.toMatch(/The preview (takes|draws)/)
    const { document: results } = await mount('go', { stateless: true })
    expect(results.querySelector('.mcp-provenance')).toBeNull()
  })

  it('with a reduced-motion preference starts at the end and does not play', async () => {
    const { document } = await mount('ts', { run: true, reduced: true, interval: 5 })
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(turnsShown(document)).toBe(CALLS.ts + 1)
    expect(frameShown(document)).toEqual([CALLS.ts])
    expect(action(document, 'play').getAttribute('aria-label')).toBe('Replay')
    expect(document.querySelectorAll('details.mcp-result[open]'), 'a finished replay keeps its results open, as the page drew them').toHaveLength(CALLS.ts)
    expect((document.querySelector('[data-controls]') as HTMLElement).hidden).toBe(false)
  })

  it('without that preference opens at rest on the first call and waits for the reader to press play', async () => {
    const { win, document } = await mount('ts', { run: true, reduced: false, interval: 15 })
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(turnsShown(document), 'nothing plays by itself: the first call shows and no more').toBe(1)
    expect(action(document, 'play').getAttribute('aria-label')).toBe('Play')
    click(win, action(document, 'play'))
    await new Promise((resolve) => setTimeout(resolve, 900))
    expect(turnsShown(document)).toBe(CALLS.ts + 1)
    expect(frameShown(document)).toEqual([CALLS.ts])
    expect(document.querySelector('[data-count]')!.textContent).toBe(`${CALLS.ts}/${CALLS.ts}`)
  })

  it('plays from the first call to the last by itself only when the instance opts in', async () => {
    const { document } = await mount('ts', { run: true, reduced: false, interval: 15, autoplay: true })
    expect(turnsShown(document), 'starts from the prompt').toBeLessThan(CALLS.ts + 1)
    await new Promise((resolve) => setTimeout(resolve, 900))
    expect(turnsShown(document)).toBe(CALLS.ts + 1)
    expect(document.querySelector('[data-count]')!.textContent).toBe(`${CALLS.ts}/${CALLS.ts}`)
    const never = await mount('ts', { run: true, reduced: true, interval: 15, autoplay: true })
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(turnsShown(never.document), 'reduced motion shows the finished chat and plays nothing').toBe(CALLS.ts + 1)
  })

  it('stops an opted-in replay when the reader selects text in the chat, scrolls it or focuses in', async () => {
    const select = async (act: (setup: Awaited<ReturnType<typeof mount>>) => void) => {
      const setup = await mount('ts', { run: true, reduced: false, interval: 25, autoplay: true })
      await new Promise((resolve) => setTimeout(resolve, 40))
      act(setup)
      const shown = turnsShown(setup.document)
      await new Promise((resolve) => setTimeout(resolve, 120))
      return [shown, turnsShown(setup.document)]
    }
    const [before, after] = await select(({ win, document }) => {
      const range = document.createRange()
      range.selectNodeContents(document.querySelector('[data-turn="prompt"] p')!)
      document.getSelection()!.addRange(range)
      document.dispatchEvent(new win.Event('selectionchange') as unknown as Event)
    })
    expect(after, 'a selection in the chat pauses it').toBe(before)
    const [scrolled, held] = await select(({ win, document }) => { document.querySelector('[data-chat]')!.dispatchEvent(new win.Event('wheel', { bubbles: true }) as unknown as Event) })
    expect(held, 'scrolling the chat pauses it').toBe(scrolled)
    const [focused, kept] = await select(({ win, document }) => { document.querySelector('[data-body]')!.dispatchEvent(new win.FocusEvent('focusin', { bubbles: true }) as unknown as Event) })
    expect(kept, 'focus into the replay pauses it').toBe(focused)
  })

  it('steps back and forward, jumps to a marker, and restarts from the end', async () => {
    const { win, document } = await mount('ts', { run: true, reduced: true, interval: 15 })
    click(win, action(document, 'back'))
    expect(frameShown(document)).toEqual([CALLS.ts - 1])
    expect(turnsShown(document)).toBe(CALLS.ts - 1)
    expect(document.querySelector('[data-count]')!.textContent).toBe(`${CALLS.ts - 1}/${CALLS.ts}`)
    click(win, action(document, 'forward'))
    expect(frameShown(document)).toEqual([CALLS.ts])
    click(win, document.querySelector('[data-mark="1"]')!)
    expect(frameShown(document)).toEqual([1])
    // The start dot and the first call's.
    expect(document.querySelectorAll('[data-mark].is-done')).toHaveLength(2)
    click(win, document.querySelector(`[data-mark="${CALLS.ts}"]`)!)
    click(win, action(document, 'play'))
    expect(turnsShown(document), 'play at the end starts again from the prompt').toBe(0)
    expect(action(document, 'play').getAttribute('aria-label')).toBe('Pause')
    click(win, action(document, 'play'))
    expect(action(document, 'play').getAttribute('aria-label')).toBe('Play')
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(turnsShown(document), 'paused, so it stays').toBe(0)
  })

  it('previews a call\'s state on hover and pins it with its button, without changing what has played', async () => {
    const { win, document } = await mount('rs', { run: true, reduced: true })
    const turn = (index: number) => document.querySelector(`[data-turn="${index}"]`)!
    turn(1).dispatchEvent(new win.MouseEvent('mouseenter') as unknown as Event)
    expect(frameShown(document)).toEqual([2])
    expect(turnsShown(document), 'everything stays visible').toBe(CALLS.rs + 1)
    turn(1).dispatchEvent(new win.MouseEvent('mouseleave') as unknown as Event)
    expect(frameShown(document)).toEqual([CALLS.rs])
    click(win, turn(2).querySelector('[data-pin]')!)
    expect(frameShown(document)).toEqual([3])
    expect(turn(2).classList.contains('is-pinned')).toBe(true)
    expect(document.querySelector('[data-hint]')!.textContent).toMatch(/^Pinned/)
    click(win, turn(2).querySelector('[data-pin]')!)
    expect(frameShown(document), 'a second press unpins').toEqual([CALLS.rs])
    click(win, turn(0).querySelector('[data-pin]')!)
    key(win, document.querySelector('[data-body]')!, 'Escape')
    expect(frameShown(document), 'Escape unpins').toEqual([CALLS.rs])
  })

  it('leaves the step alone when the reader clicks or drags in a turn, so its text selects', async () => {
    const { win, document } = await mount('rs', { run: true, reduced: true })
    const turn = document.querySelector('[data-turn="2"]')!
    for (const target of [turn, turn.querySelector('p')!, document.querySelector('[data-turn="prompt"] p')!]) {
      for (const type of ['mousedown', 'mouseup', 'click']) target.dispatchEvent(new win.MouseEvent(type, { bubbles: true }) as unknown as Event)
    }
    expect(frameShown(document)).toEqual([CALLS.rs])
    expect(document.querySelector('.is-pinned')).toBeNull()
    expect(document.querySelector('[data-hint]')!.textContent).not.toMatch(/^Pinned/)
  })

  it('names the speakers in sentence case, on lines of their own', async () => {
    const { document } = await mount('ts')
    expect([...document.querySelectorAll('.mcp-turn__who')].map((who) => who.textContent).slice(0, 3)).toEqual(['You', 'Agent', 'Agent'])
  })

  it('does not let focus or touch hover hold the preview, and ignores keys with a modifier', async () => {
    const { win, document } = await mount('ts', { run: true, reduced: true })
    const turn = document.querySelector('[data-turn="0"]')!
    turn.dispatchEvent(new win.FocusEvent('focus') as unknown as Event)
    expect(frameShown(document), 'focus does not preview').toEqual([CALLS.ts])
    const body = document.querySelector('[data-body]')!
    body.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowLeft', altKey: true, bubbles: true }) as unknown as Event)
    expect(frameShown(document), 'Alt+Left is the browser\'s').toEqual([CALLS.ts])
  })

  it('does not start by itself, even when opted in, once the reader has used a control before it was on screen', async () => {
    const win = new Window({ url: 'https://libtmux.org/en/rs/latest/' })
    windows.push(win)
    win.document.body.innerHTML = await markup('ts')
    const root = win.document.querySelector('[data-mcp-replay]') as unknown as HTMLElement
    root.setAttribute('data-interval', '10')
    root.setAttribute('data-autoplay', '')
    let reveal: (() => void) | undefined
    const target = win as unknown as Record<string, unknown>
    target.matchMedia = (query: string) => ({ matches: !/reduced-motion/.test(query) })
    target.IntersectionObserver = class { constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { reveal = () => callback([{ isIntersecting: true }]) } observe() {} disconnect() {} }
    win.eval(`(function() {\n${script}\n})()`)
    const document = win.document as unknown as Document
    expect(turnsShown(document), 'at rest on the first call').toBe(1)
    click(win, document.querySelector('[data-mark="0"], [data-action="back"]')!)
    reveal!()
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(turnsShown(document), 'still at the start').toBe(0)
    expect(action(document, 'play').getAttribute('aria-label')).toBe('Play')
  })

  it('is drawn at the state the script first shows, so binding the script changes nothing on screen', async () => {
    const onScreen = (document: Document) => ({
      turns: visible(document, 'article.mcp-turn, .mcp-turn--answer').map((turn) => turn.dataset.turn),
      frames: frameShown(document),
      count: document.querySelector('[data-count]')!.textContent,
      head: (document.querySelector('[data-head]') as HTMLElement).hidden,
      controls: (document.querySelector('[data-controls]') as HTMLElement).hidden,
      done: [...document.querySelectorAll('[data-mark].is-done')].map((mark) => mark.getAttribute('data-mark')),
      current: document.querySelector('[data-mark][aria-current="step"]')?.getAttribute('data-mark'),
      rest: [...document.querySelectorAll('[data-mark].is-rest')].map((mark) => mark.getAttribute('data-mark')),
      highlighted: document.querySelectorAll('.mcp-turn[aria-current]').length,
      filled: (document.querySelector('[data-fill]') as HTMLElement).style.width,
    })
    const drawn = onScreen((await mount('ts')).document)
    const bound = onScreen((await mount('ts', { run: true, reduced: false, interval: 100000 })).document)
    expect(drawn.turns, 'the first call, which is on screen at rest').toEqual(['0'])
    expect(drawn.frames, 'the tmux after the first call').toEqual([1])
    expect(drawn.count).toBe(`1/${CALLS.ts}`)
    expect(drawn.rest, 'the first mark is a hollow ring').toEqual(['1'])
    expect(drawn.done).toEqual(['0'])
    expect([drawn.highlighted, drawn.filled], 'no turn is highlighted and the fill is empty').toEqual([0, '0%'])
    expect(bound).toEqual(drawn)
    // The first call's Result is open in the markup, which a page with no script shows; the sheet draws it folded until the script has folded it, so nothing moves.
    expect(visible((await mount('ts')).document, 'article.mcp-turn').every((turn) => turn.querySelector('details.mcp-result')!.hasAttribute('open'))).toBe(true)
    expect((await mount('ts', { run: true, reduced: false, interval: 100000 })).document.querySelector('[data-turn="0"] details.mcp-result')!.hasAttribute('open')).toBe(false)
    expect(readFileSync(new URL('../src/styles/mcp-replay.css', import.meta.url), 'utf8')).toMatch(/prefers-reduced-motion: no-preference\) \{[^@]*html\[data-js\] \.mcp-replay:not\(\[data-live\]\) \.mcp-result > :not\(summary\) \{\s*display: none;/)
  })

  it('draws the header and the bar from the first paint, hiding them from a page with no script by its stylesheet', async () => {
    const { document } = await mount('ts')
    expect((document.querySelector('[data-head]') as HTMLElement).hidden).toBe(false)
    expect((document.querySelector('[data-controls]') as HTMLElement).hidden).toBe(false)
  })

  it('works from the keyboard: arrows, Home and End step the replay from its body and from a call\'s pin button', async () => {
    const { win, document } = await mount('ts', { run: true, reduced: true })
    const body = document.querySelector('[data-body]')!
    expect(body.getAttribute('tabindex')).toBe('0')
    key(win, body, 'ArrowLeft')
    expect(frameShown(document)).toEqual([CALLS.ts - 1])
    key(win, body, 'Home')
    expect(frameShown(document)).toEqual([0])
    key(win, body, 'ArrowRight')
    expect(frameShown(document)).toEqual([1])
    key(win, body, 'End')
    expect(frameShown(document)).toEqual([CALLS.ts])
    const pin = document.querySelector('[data-turn="0"] [data-pin]')!
    key(win, pin, 'ArrowLeft')
    expect(frameShown(document), 'a key on the pin button steps the replay too').toEqual([CALLS.ts - 1])
  })

  it('pins a call with a real button that says whether it is pressed, and leaves the calls out of the tab order', async () => {
    const { win, document } = await mount('ts', { run: true, reduced: true })
    const turns = [...document.querySelectorAll('[data-turn]')].filter((turn) => turn.getAttribute('data-turn') !== 'prompt')
    expect(turns).toHaveLength(CALLS.ts + 1)
    for (const turn of turns) expect(turn.hasAttribute('tabindex'), 'a call is not a tab stop of its own').toBe(false)
    expect(turns.at(-1)!.querySelector('[data-pin]'), 'the closing reply is not a call, so it has no pin').toBeNull()
    const pins = turns.slice(0, CALLS.ts).map((turn) => turn.querySelector<HTMLButtonElement>('button[data-pin]')!)
    for (const pin of pins) {
      expect(pin.tagName).toBe('BUTTON')
      expect(pin.type).toBe('button')
      expect(pin.hidden).toBe(false)
      expect(pin.getAttribute('aria-label')).toMatch(/^Pin the tmux state after \w+$/)
      expect(pin.getAttribute('aria-pressed')).toBe('false')
    }
    // Enter and Space on a button click it; a click pins the call's state and presses the button.
    click(win, pins[1]!)
    expect(frameShown(document)).toEqual([2])
    expect(pins[1]!.getAttribute('aria-pressed')).toBe('true')
    expect(pins.filter((pin) => pin.getAttribute('aria-pressed') === 'true')).toHaveLength(1)
    expect(turns[1]!.classList.contains('is-pinned')).toBe(true)
    click(win, pins[1]!)
    expect(frameShown(document)).toEqual([CALLS.ts])
    expect(pins[1]!.getAttribute('aria-pressed')).toBe('false')
    click(win, turns[2]!)
    expect(pins[2]!.getAttribute('aria-pressed'), 'a click on the call itself pins nothing').toBe('false')
    click(win, pins[2]!)
    expect(pins[2]!.getAttribute('aria-pressed')).toBe('true')
    key(win, document.querySelector('[data-body]')!, 'Escape')
    expect(pins[2]!.getAttribute('aria-pressed')).toBe('false')
  })

  it('makes the list of calls one tab stop that arrow keys move along', async () => {
    const { win, document } = await mount('ts', { run: true, reduced: true })
    const pins = [...document.querySelectorAll<HTMLButtonElement>('[data-pin]')]
    const stops = () => pins.filter((pin) => pin.tabIndex === 0)
    expect(stops(), 'one stop, on the last call played').toEqual([pins.at(-1)])
    pins[2]!.focus()
    key(win, pins[2]!, 'ArrowDown')
    expect(document.activeElement).toBe(pins[3])
    expect(stops()).toEqual([pins[3]])
    key(win, pins[3]!, 'ArrowUp')
    key(win, pins[2]!, 'ArrowUp')
    expect(document.activeElement).toBe(pins[1])
    expect(stops()).toEqual([pins[1]])
    // At the ends the key does nothing.
    pins[0]!.focus()
    key(win, pins[0]!, 'ArrowUp')
    expect(document.activeElement).toBe(pins[0])
    // Calls not yet played have no stop; stepping back moves the stop onto a played one.
    click(win, action(document, 'back'))
    expect(stops()).toHaveLength(1)
    expect(stops()[0]!.closest('[data-turn]')!.hasAttribute('hidden')).toBe(false)
  })

  it('closes on the agent\'s reply: its words after the last call, with no call parts, no rail mark and no step of its own (record 0074)', async () => {
    const before = await mount('ts')
    const reply = before.document.querySelector('[data-chat]')!.lastElementChild as HTMLElement
    expect(reply.classList.contains('mcp-turn--answer')).toBe(true)
    expect(reply.querySelector('.mcp-turn__who')!.textContent).toBe('Agent')
    expect(reply.querySelector('[data-pin], .mcp-call, .mcp-tier, details.mcp-result'), 'no tool, tier, arguments, result or pin').toBeNull()
    // Quoted output is verified terminal output: <samp> in mono, with no quotation marks (record 0074).
    expect(reply.querySelector('p samp')!.textContent).toBe('2 passed')
    expect(reply.textContent, 'no quotation marks around it').not.toContain('"2 passed"')
    const { win, document } = await mount('ts', { run: true, reduced: true })
    expect(document.querySelectorAll('[data-mark]'), 'one mark per call and the start, none for the reply').toHaveLength(CALLS.ts + 1)
    expect(document.querySelector('[data-count]')!.textContent).toBe(`${CALLS.ts}/${CALLS.ts}`)
    const shown = () => visible(document, '.mcp-turn--answer').length
    expect(shown(), 'shown once the last call has played').toBe(1)
    click(win, action(document, 'back'))
    expect(shown(), 'hidden before the last call').toBe(0)
    const last = document.querySelectorAll<HTMLButtonElement>('[data-pin]')[CALLS.ts - 1]!
    click(win, action(document, 'forward'))
    click(win, last)
    expect(document.querySelector('.mcp-turn--answer')!.classList.contains('is-pinned'), 'pinning the last call does not mark the reply').toBe(false)
  })

  it('rests at the first call: no turn is highlighted, Next shows the second, and a link that names a step opens on it', async () => {
    const { win, document } = await mount('ts', { run: true, reduced: false, interval: 100000 })
    expect(document.querySelectorAll('.mcp-turn[aria-current]'), 'nothing highlighted at rest').toHaveLength(0)
    expect(document.querySelector('[data-chat]')!.getAttribute('data-off')).toBeNull()
    click(win, action(document, 'forward'))
    expect(turnsShown(document), 'the second call shows').toBe(2)
    expect(frameShown(document)).toEqual([2])
    expect(document.querySelectorAll('.mcp-turn[aria-current="step"]')).toHaveLength(1)
    const linked = await mount('ts', { run: true, reduced: false, interval: 100000, search: '?step=3' })
    expect(linked.document.querySelector('[data-count]')!.textContent, 'a step link opens on that step').toBe(`3/${CALLS.ts}`)
    expect(linked.document.querySelectorAll('.mcp-turn[aria-current="step"]'), 'and is not at rest').toHaveLength(1)
  })

  it('adds Hide preview to the tmux column and Show preview to the stage from script only, remembers the choice, and survives storage that throws', async () => {
    const quiet = await mount('ts')
    expect(quiet.document.querySelectorAll('.mcp-replay__sidehead button, .mcp-replay__show'), 'no dead button without script').toHaveLength(0)
    expect(quiet.document.querySelector('[data-tmux] > .mcp-replay__sidehead:first-child'), 'the head row is drawn empty, so the script moves nothing').not.toBeNull()
    const { win, document, root } = await mount('ts', { run: true, reduced: false, interval: 100000 })
    const column = document.querySelector<HTMLElement>('[data-tmux]')!
    const hide = column.querySelector<HTMLButtonElement>('.mcp-replay__sidehead button')!
    const show = document.querySelector<HTMLButtonElement>('[data-body] > .mcp-replay__show')!
    expect(show.parentElement!.firstElementChild, 'first on the stage, so the tab order follows the screen').toBe(show)
    expect([hide.getAttribute('aria-label'), hide.getAttribute('aria-expanded'), hide.getAttribute('aria-controls')]).toEqual(['Hide preview', 'true', column.id])
    expect([show.getAttribute('aria-label'), show.getAttribute('aria-expanded'), show.getAttribute('aria-controls')]).toEqual(['Show preview', 'true', column.id])
    click(win, hide)
    expect([root.hasAttribute('data-preview-hidden'), win.localStorage.getItem('libtmux-docs.replay-preview')]).toEqual([true, 'hidden'])
    click(win, action(document, 'forward'))
    expect(turnsShown(document), 'stepping still works with the preview hidden').toBe(2)
    click(win, show)
    expect([root.hasAttribute('data-preview-hidden'), win.localStorage.getItem('libtmux-docs.replay-preview')]).toEqual([false, null])
    // Storage that throws leaves the buttons working.
    const broken = new Window({ url: 'https://libtmux.org/en/rs/latest/' })
    windows.push(broken)
    Object.defineProperty(broken, 'localStorage', { configurable: true, get() { throw new Error('storage is blocked') } })
    broken.document.body.innerHTML = await markup('ts')
    const target = broken as unknown as { matchMedia: (query: string) => { matches: boolean }; IntersectionObserver?: unknown }
    target.matchMedia = (query: string) => ({ matches: !/reduced-motion/.test(query) })
    target.IntersectionObserver = undefined
    expect(() => broken.eval(`(function() {\n${script}\n})()`)).not.toThrow()
    const alone = broken.document.querySelector('[data-mcp-replay]') as unknown as HTMLElement
    expect(() => click(broken, broken.document.querySelector('.mcp-replay__sidehead button') as unknown as Element)).not.toThrow()
    expect(alone.hasAttribute('data-preview-hidden')).toBe(true)
  })

  it('draws a hidden preview from the first paint and keeps the stage height: the sheet reserves the head row and the chat\'s room', () => {
    const css = readFileSync(new URL('../src/styles/mcp-replay.css', import.meta.url), 'utf8')
    expect(css).toMatch(/\.mcp-replay\[data-preview-hidden\] \.mcp-replay__tmux,\s*html\[data-replay-preview\] \.mcp-replay:not\(\[data-live\]\) \.mcp-replay__tmux \{\s*display: none;/)
    expect(css, 'the chat clears Show preview').toMatch(/\.mcp-replay\[data-preview-hidden\] \.mcp-replay__chat,[^{]*\{\s*padding-top: 3rem;/)
    expect(css, 'the stacked stage and tmux box grow by what the head row takes, from the first paint of a page with script').toMatch(/html\[data-js\] \.mcp-replay:not\(\.mcp-replay--requests\) \{\s*--mcp-extra: calc\(var\(--mcp-sidehead\) - 0\.75rem\);\s*--mcp-tmux-top: 0rem;/)
    expect(css, 'and the head row is the controls bar\'s height: its track, its insets and its top border (record 0089)').toMatch(/--mcp-bar: calc\(var\(--mcp-track\) \+ 2 \* var\(--mcp-inset-block\) \+ var\(--mcp-edge\)\);\s*--mcp-sidehead: var\(--mcp-bar\);/)
    expect(css, 'the track is the bar\'s content row').toMatch(/\.mcp-replay__track \{[^}]*height: var\(--mcp-track\);/)
    expect(css).toMatch(/\.mcp-replay__body \{[^}]*height: calc\(30rem \+ var\(--mcp-extra\)\);/)
    expect(css, 'the wide stage is 30rem whether or not the column shows').toMatch(/@container \(min-width: 44rem\) \{\s*\.mcp-replay__body \{\s*flex-direction: row;\s*height: 30rem;/)
  })

  it('has no pin button before script runs, and none in the requests-only form', async () => {
    const before = await mount('ts')
    for (const pin of before.document.querySelectorAll<HTMLButtonElement>('[data-pin]')) expect(pin.hidden).toBe(true)
    const requests = await mount('go', { recorded: false })
    expect(requests.document.querySelector('[data-pin]')).toBeNull()
    expect(requests.document.querySelector('[tabindex]')).toBeNull()
  })

  it('shows requests only, with no preview or control, for a port with no recording, and the script leaves it alone', async () => {
    const { document, root } = await mount('go', { run: true, recorded: false })
    expect(document.querySelector('[data-tmux]')).toBeNull()
    expect(document.querySelector('[data-controls]')).toBeNull()
    expect(root.hasAttribute('data-live')).toBe(false)
    expect(document.querySelectorAll('article.mcp-turn')).toHaveLength(EXAMPLES.go!.steps.length)
    expect(visible(document, 'article.mcp-turn')).toHaveLength(EXAMPLES.go!.steps.length)
  })
})
