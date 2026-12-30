import { readFileSync } from 'node:fs'
import { createComponent, renderTemplate } from 'astro/runtime/server/index.js'
import { Window } from 'happy-dom'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import { capabilityExample, coreFrames, coreRecordingFor, paneActivity, payoffStep, playableCapability, returnedShown, returnedText, stepChanges, stepNote, tmuxChanges, viewSteps, visibleCommands } from '../src/lib/core-player'
import type { CoreCapability, CoreStep } from '../src/lib/core-recording'
import { hasResult, populated, restStep } from '../src/lib/mcp-replay'
import { mcpShowcase } from '../src/lib/mcp-showcase'
import { statementLines, syntaxOf } from '../src/lib/core-statement'
import { HOME_VIEWS, QUICKSTARTS, homeProgram } from '../src/lib/quickstarts'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'

const example = QUICKSTARTS.go!.complete!
const code = (view: (typeof HOME_VIEWS)[number]) => homeProgram(example, view).replace(/\n$/, '')
const recorded = async () => (await playableCapability('go', 'typed-graph', homeProgram(example, 'full')))!
const textOf = (view: (typeof HOME_VIEWS)[number], [start, end]: readonly [number, number]) => code(view).split('\n').slice(start - 1, end).join('\n')

describe('finding a call in a program', () => {
  const source = ['func run() {', '\tserver, err := tmux.NewServer(tmux.ServerOptions{', '\t\tSocketName: fmt.Sprintf("x-%d)", os.Getpid()), // (comment', '\t})', '\tif err != nil {', '\t\treturn err', '\t}', '\tserver.Kill(ctx)', '}'].join('\n')

  it('spans a call from its first line to the line where its parentheses close', () => {
    expect(statementLines(source, 'tmux.NewServer(')).toEqual([2, 4])
    expect(statementLines(source, 'server.Kill(')).toEqual([8, 8])
  })

  it('does not count a bracket inside a string or a comment', () => {
    expect(statementLines(source, 'tmux.NewServer(')![1], 'the ")" in the string and the "(" in the comment').toBe(4)
  })

  it('finds nothing for an anchor that is on no line or on several', () => {
    expect(statementLines(source, 'tmux.NewSession(')).toBeUndefined()
    expect(statementLines(source, 'err')).toBeUndefined()
  })

  it('reads a statement with no parenthesis as its own line', () => {
    expect(statementLines('a := 1\nb := 2', 'b := 2')).toEqual([2, 2])
  })
})

describe('marking a call that runs when its scope ends', () => {
  const view = ['func run() {', '\tdefer server.Kill(ctx)', '\tserver.Snapshot(ctx)', '\treturn nil', '}'].join('\n')
  const plan = (code: string, ...steps: object[]) => viewSteps({ steps } as unknown as CoreCapability, code).map((step) => step.lines)

  it('puts its marker on the line named by its marker text, and keeps every other call on its own line', () => {
    const kill = { anchor: 'server.Kill(', marker: 'return nil' }
    expect(plan(view, kill, { anchor: 'server.Snapshot(' })).toEqual([[4, 4], [3, 3]])
    expect(plan(view, { anchor: 'server.Kill(' }), 'without a marker the call is marked where it is written').toEqual([[2, 2]])
  })

  it('plays it only in a view that holds the call, and only where the marker line is there too', () => {
    const kill = { anchor: 'server.Kill(', marker: 'return nil' }
    expect(plan(view.replace('\tdefer server.Kill(ctx)\n', ''), kill)).toEqual([])
    expect(plan(view.replace('return nil', 'return err'), kill)).toEqual([])
  })
})

describe('finding a call in a Lisp, Erlang or Perl program', () => {
  const lines = (...text: string[]) => text.join('\n')
  const c = { comment: '//', quotes: '"\'`' }

  it('reads a quoted list in Lisp as a form, not a string, and `;` as a comment', () => {
    const lisp = lines(
      '(let* ((right (observed-value',
      '               (libtmux:split-pane',
      '                client left :command \'("/bin/cat"))))',
      '       (pane (find id panes :key #\'libtmux:id :test #\'string=)))',
      '  ; a ) in a comment',
      '  (libtmux:kill-server client))',
    )
    expect(statementLines(lisp, '(libtmux:split-pane', syntaxOf('lisp'))).toEqual([2, 3])
    expect(statementLines(lisp, '(libtmux:kill-server', syntaxOf('lisp'))).toEqual([6, 6])
    expect(statementLines(lisp, '(libtmux:split-pane', c), 'C reads the quote as a string that swallows the closing brackets').not.toEqual([2, 3])
  })

  it('does not count a bracket in a Lisp character literal', () => {
    const lisp = lines('(find #\\) (list #\\( #\\"', '            #\\;))', '(next)')
    expect(statementLines(lisp, '(find', syntaxOf('lisp'))).toEqual([1, 2])
  })

  it('reads `%` as an Erlang comment and `\'` as an atom, and does not count `$)` or `$"`', () => {
    const erlang = lines(
      '    {ok, A} = tmux_x:create(S, #{c => $), % a ) comment',
      "                                 name => 'a b)'}),",
      '    {ok, B} = tmux_x:split(A, $", $\\n, "z"),',
      '    ok.',
    )
    expect(statementLines(erlang, 'tmux_x:create(', syntaxOf('erlang'))).toEqual([1, 2])
    expect(statementLines(erlang, 'tmux_x:split(', syntaxOf('erlang'))).toEqual([3, 3])
    expect(statementLines(erlang, 'tmux_x:create(', c), 'C reads `$)` as the bracket that closes the call').not.toEqual([1, 2])
  })

  it('reads `#` as a Perl comment, except in `$#array`, and `$\'` as a variable', () => {
    const perl = lines(
      '    my $last = $server->mark($#items);',
      "    $server->name('it)s', $'); # a ) comment",
      '    $server->next(',
      '        size => 1, # a ( comment',
      '    );',
    )
    expect(statementLines(perl, '$server->mark(', syntaxOf('perl'))).toEqual([1, 1])
    expect(statementLines(perl, '$server->name(', syntaxOf('perl'))).toEqual([2, 2])
    expect(statementLines(perl, '$server->next(', syntaxOf('perl'))).toEqual([3, 5])
    const bare = { comment: '#', quotes: '"\'' }
    expect(statementLines(perl, '$server->mark(', bare), 'without the `$` rule the `#` of `$#items` hides the closing bracket').not.toEqual([1, 1])
  })

  it('keeps C\'s rules for a port that has none of its own', () => {
    const go = lines('x := f("a)") // (', 'y := g()')
    expect(statementLines(go, 'f(', syntaxOf('go'))).toEqual(statementLines(go, 'f('))
    expect(syntaxOf(undefined)).toEqual(syntaxOf('go'))
  })
})

describe('finding a call in an OCaml, Haskell or Clojure program', () => {
  const lines = (...text: string[]) => text.join('\n')
  const c = { comment: '//', quotes: '"\'`' }

  it('reads `(* *)` as an OCaml comment that nests, runs over lines and holds strings, and `\'a` as a type variable', () => {
    const ocaml = lines(
      'let linked =',
      '  get',
      '    (Client.create_session client ~name:"it\'s" (Name.v "a)" (* ) *)',
      '       ~spawn:(fun (x : \'a) -> x)))',
      'in',
      'let pair = Client.pair client (Name.v \'(\' \')\' \'\\\'\' \'"\' "x" (* ) multi',
      '  (* nested ) *) ) "*)" *)',
      '  "y")',
    )
    expect(statementLines(ocaml, 'Client.create_session', syntaxOf('ocaml'))).toEqual([3, 4])
    expect(statementLines(ocaml, 'Client.create_session', c), 'C reads `(*` as a bracket and `\'a)` as a string').not.toEqual([3, 4])
    expect(statementLines(ocaml, 'Client.pair', syntaxOf('ocaml'))).toEqual([6, 8])
    expect(statementLines(ocaml, 'Client.pair', c)).not.toEqual([6, 8])
    expect(statementLines(lines('Client.map client (fun (x : \'a) ->', '  x) (* ( *)', 'let g = 1'), 'Client.map', syntaxOf('ocaml'))).toEqual([1, 2])
    expect(statementLines(lines('Client.map client (fun (x : \'a) ->', '  x) (* ( *)', 'let g = 1'), 'Client.map', c)).toBeUndefined()
  })

  it('does not count a bracket in an OCaml quoted string', () => {
    const ocaml = lines('Client.run client {|a ( |} {id|b ( |} |id} (f ())')
    expect(statementLines(ocaml, 'Client.run', syntaxOf('ocaml'))).toEqual([1, 1])
    expect(statementLines(ocaml, 'Client.run', c)).toBeUndefined()
  })

  it('reads `--` and `{- -}` as Haskell comments, except in an operator such as `-->`, and `\'` as a prime in a name', () => {
    const haskell = lines(
      'Tmux.open server (Q.x {- ( an',
      '   (( unmatched {- nested -} -} y)',
      'Tmux.fold server (foldl\' step 0 xs) -- a ) comment',
      'Tmux.arrow server (a --> b)',
      'Tmux.close server (c |-- d)',
    )
    expect(statementLines(haskell, 'Tmux.open', syntaxOf('haskell'))).toEqual([1, 2])
    expect(statementLines(haskell, 'Tmux.open', c), 'C reads the brackets in the comment').not.toEqual([1, 2])
    expect(statementLines(haskell, 'Tmux.fold', syntaxOf('haskell'))).toEqual([3, 3])
    expect(statementLines(haskell, 'Tmux.fold', { comment: '--', quotes: '"\'' }), 'with `\'` a quote the prime of foldl\' hides the bracket').not.toEqual([3, 3])
    expect(statementLines(haskell, 'Tmux.arrow', syntaxOf('haskell'))).toEqual([4, 4])
    expect(statementLines(haskell, 'Tmux.arrow', { comment: '--', quotes: '"' }), 'a `-->` is not the start of a comment').not.toEqual([4, 4])
    expect(statementLines(haskell, 'Tmux.close', syntaxOf('haskell'))).toEqual([5, 5])
    expect(statementLines(lines('Tmux.chr server (f \'(\' \')\' \'\\\'\' \'"\' "--" @\'[Int])'), 'Tmux.chr', syntaxOf('haskell'))).toEqual([1, 1])
  })

  it('reads a quoted list in Clojure as a form, not a string, and `\\(` as a character', () => {
    const clojure = lines(
      '(tm/split-pane! (:tmux/ref pane)',
      '                {:command \'("/bin/cat")}) ; a ) comment',
      '(find-char \\( \\) \\" x)',
    )
    expect(statementLines(clojure, '(tm/split-pane!', syntaxOf('clojure'))).toEqual([1, 2])
    expect(statementLines(clojure, '(tm/split-pane!', c), 'C reads the quote as a string that swallows the closing bracket').not.toEqual([1, 2])
    expect(statementLines(clojure, '(find-char', syntaxOf('clojure'))).toEqual([3, 3])
    expect(statementLines(clojure, '(find-char', c)).not.toEqual([3, 3])
  })
})

describe('the calls each view of the Go program plays', () => {
  it('plays the three calls of the short program and the fourth, Kill, once the program cleans up', async () => {
    const { capability } = await recorded()
    const indexes = (view: (typeof HOME_VIEWS)[number]) => viewSteps(capability, code(view)).map((step) => step.index)
    const every = capability.steps.map((_, index) => index)
    expect(capability.steps.at(-1)!.id).toBe('kill')
    expect(indexes('concise')).toEqual(every.slice(0, -1))
    expect(indexes('errors')).toEqual(every.slice(0, -1))
    expect(indexes('cleanup')).toEqual(every)
    expect(indexes('full')).toEqual(every)
  })

  it('finds each call\'s lines in the view that is shown, which differ between views', async () => {
    const { capability } = await recorded()
    for (const view of HOME_VIEWS) {
      for (const { index, lines } of viewSteps(capability, code(view))) {
        const shown = textOf(view, lines)
        const step = capability.steps[index]!
        expect(shown.split('\n')[0], `${view} ${step.id}`).toContain(step.marker ?? step.anchor)
        // The call's text ends with the parenthesis that closes the one it opened.
        expect(shown.split('(').length - 1, `${view} ${capability.steps[index]!.id}`).toBe(shown.split(')').length - 1)
      }
    }
    const lineOf = (view: (typeof HOME_VIEWS)[number], id: string) => viewSteps(capability, code(view)).find((step) => capability.steps[step.index]!.id === id)!.lines
    expect(lineOf('full', 'split'), 'the error handling and cleanup lines above Split move it down').not.toEqual(lineOf('concise', 'split'))
  })

  it('keeps the calls\' lines apart, and in the order the calls run', async () => {
    const { capability } = await recorded()
    const lines = viewSteps(capability, code('full')).map((step) => step.lines)
    const ordered = [...lines].sort((a, b) => a[0] - b[0])
    for (let position = 1; position < ordered.length; position++) expect(ordered[position]![0]).toBeGreaterThan(ordered[position - 1]![1])
    expect(lines.map((range) => range[0]), 'the deferred Kill is marked where run ends, below the calls it follows').toEqual(ordered.map((range) => range[0]))
  })

  it('marks the deferred Kill on the line where its function ends, not on the defer that makes it', async () => {
    const { capability } = await recorded()
    const kill = viewSteps(capability, code('cleanup')).find((step) => capability.steps[step.index]!.id === 'kill')!
    expect(textOf('cleanup', kill.lines)).toBe('\treturn nil')
    expect(code('cleanup').split('\n')[kill.lines[0]]).toBe('}')
  })

  it('plays none of them for a program the recording is not of', async () => {
    expect(await playableCapability('go', 'typed-graph', `${homeProgram(example, 'full')}\n// edited`)).toBeUndefined()
    expect(await playableCapability('go', 'no-such-capability', homeProgram(example, 'full'))).toBeUndefined()
    expect(await playableCapability('rs', 'typed-graph', 'fn main() {}')).toBeUndefined()
    expect(await coreRecordingFor('no-such-port')).toBeUndefined()
  })
})

describe('the other programs of Go\'s landing page', () => {
  const sources = JSON.parse(readFileSync(new URL('../src/data/example-sources.json', import.meta.url), 'utf8'))
  const program = (file: string): string => sources[`go:examples/${file}/main.go`].content.replace(/\n$/, '')
  const watch = program('control-mode-subscribe')
  const run = program('run-to-completion')

  it('plays each for the program it was recorded from, and for no other', async () => {
    expect(await playableCapability('go', 'watch', watch)).toBeDefined()
    expect(await playableCapability('go', 'run-applications', run)).toBeDefined()
    expect(await playableCapability('go', 'watch', run)).toBeUndefined()
    expect(await playableCapability('go', 'watch', `${watch}\n// edited`)).toBeUndefined()
    expect(await playableCapability('go', 'run-applications', `${run}\n// edited`)).toBeUndefined()
  })

  it('plays every step, each iteration of a loop on the loop\'s line', async () => {
    const { capability } = (await playableCapability('go', 'watch', watch))!
    const placed = viewSteps(capability, watch)
    expect(placed.map((step) => step.index)).toEqual(capability.steps.map((_, index) => index))
    const lineOf = (id: string) => placed.find((step) => capability.steps[step.index]!.id === id)!.lines
    expect(lineOf('next-1')).toEqual(lineOf('next-2'))
    expect(lineOf('next-change-1')).toEqual(lineOf('next-change-2'))
    expect(lineOf('next-change-1')[0]).toBeGreaterThan(lineOf('next-1')[0])
    expect(watch.split('\n')[lineOf('next-change-1')[0] - 1]).toContain('stream.Next(ctx)')
  })

  it('draws a frame for each step, tmux before the first call being frame 0', async () => {
    const { capability } = (await playableCapability('go', 'run-applications', run))!
    expect(coreFrames(capability).map((frame) => frame.done)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18])
  })

  it('shows a program with no Error handling or Cleanup as one view of itself', () => {
    const example = capabilityExample({ code: watch, lang: 'go', file: 'examples/control-mode-subscribe/main.go', repository: 'libtmux/libtmux-go', revision: '2de249b600d65218ee8b8fdc07c6b2b919242151' })
    expect(example.program).toBe('main.go')
    expect(HOME_VIEWS.map((view) => homeProgram(example, view))).toEqual(HOME_VIEWS.map(() => watch))
  })

  it('finds the second Next only when the step says which line', async () => {
    const { capability } = (await playableCapability('go', 'watch', watch))!
    const second = capability.steps.find((step) => step.id === 'next-change-1')!
    expect(statementLines(watch, second.anchor, '//', second.occurrence)).toBeDefined()
    expect(statementLines(watch, second.anchor)).toBeUndefined()
  })
})

describe('the frame a player rests on (record 0104)', () => {
  // Prefer a window with both text and a result. A program with no pane text can still show its last result.
  it.each(['ts', 'rs', 'go'])('%s: the Core API player and the MCP replay rest on a drawn session and, where one qualifies, a window with text and a returned value', async (port) => {
    const recording = (await coreRecordingFor(port))!
    for (const [id, capability] of Object.entries(recording.capabilities)) {
      const frames = coreFrames(capability)
      const placed = capability.steps.map((_, index) => ({ index, lines: [1, 1] as [number, number] }))
      const rest = payoffStep(capability, placed, frames)
      const steps = capability.steps.map((_, index) => index + 1)
      const answered = steps.filter((at) => hasResult(capability.steps[at - 1]!.returned))
      const qualifying = answered.filter((at) => populated(frames[at]!))
      expect(frames[rest]!.sessions.length, `${port} ${id}: step ${rest} draws a session`).toBeGreaterThan(0)
      const visible = steps.filter((at) => populated(frames[at]!))
      expect(rest, `${port} ${id}`).toBe(qualifying.at(-1) ?? visible.at(-1) ?? answered.at(-1) ?? steps.filter((at) => frames[at]!.sessions.length).at(-1))
      if (visible.length) expect(populated(frames[rest]!), `${port} ${id}: step ${rest} shows text`).toBe(true)
    }
    const replay = (await mcpShowcase(port, 'latest'))?.example
    if (replay?.recording) {
      const at = restStep(replay.recording.frames.slice(1), replay.steps.map((step) => hasResult(step.result)))
      expect(populated(replay.recording.frames[at]!), `${port} MCP`).toBe(true)
      expect(hasResult(replay.steps[at - 1]!.result), `${port} MCP: its result`).toBe(true)
    }
  })

  it('has a control: a program whose every window is blank rests on its last session, and one with none on its first step', () => {
    const blank = { done: 1, sessions: [{ windows: [{ panes: [{ id: '%0' }] }] }] }
    expect(restStep([blank, { done: 2, sessions: [] }])).toBe(1)
    expect(restStep([{ done: 1, sessions: [] }])).toBe(1)
    expect(restStep([])).toBe(0)
  })

  it('skips a populated step that returned nothing for an earlier one that returned something', () => {
    const shows = { done: 1, sessions: [{ windows: [{ active: true, panes: [{ id: '%0', output: 'ready' }] }] }] }
    const frames = [shows, { ...shows, done: 2 }, { done: 3, sessions: [] }]
    expect(restStep(frames, [true, false, true])).toBe(1)
    expect(restStep(frames)).toBe(2)
  })

  it('keeps Go on the last populated pane when only empty windows have a result', async () => {
    const shows = { done: 1, sessions: [{ windows: [{ active: true, panes: [{ id: '%0', output: 'ready' }] }] }] }
    const bare = { done: 2, sessions: [{ windows: [{ active: true, panes: [{ id: '%0' }] }] }] }
    expect(restStep([shows, bare], [false, true])).toBe(1)
    expect(restStep([shows, bare], [false, false])).toBe(1)
    const capability = (await coreRecordingFor('go'))!.capabilities['typed-graph']!
    const frames = coreFrames(capability)
    const placed = capability.steps.map((_, index) => ({ index, lines: [1, 1] as [number, number] }))
    const rest = payoffStep(capability, placed, frames)
    expect(capability.steps.map((step, index) => populated(frames[index + 1]!) && hasResult(step.returned)).some(Boolean), 'no step shows text and returns something').toBe(false)
    expect(rest).toBe(frames.findLastIndex(populated))
    expect(capability.steps[rest - 1]?.label).toBe('Pane.Select')
  })

  it.each([[null, false], [undefined, false], ['', false], [[], false], [{}, false], [0, true], [false, true], ['Arrived', true], [['%0'], true], [{ id: '%1' }, true]])('reads %j as having a result: %s', (value, has) => {
    expect(hasResult(value)).toBe(has)
  })
})

describe('the frames the player draws', () => {
  it('are the replay\'s own: frame 0 before the first call and frame i the state after call i', async () => {
    const { capability } = await recorded()
    const frames = coreFrames(capability)
    expect(frames.map((frame) => frame.done)).toEqual([0, ...capability.steps.map((_, index) => index + 1)])
    expect(frames.every((frame) => frame.recorded)).toBe(true)
    expect(frames[0]!.sessions).toEqual([])
    expect(frames[2]!.sessions.map((session) => [session.id, session.name, session.windows.map((window) => window.panes.map((pane) => [pane.id, pane.command]))])).toEqual([['$0', 'demo', [[['%0', 'sh']]]]])
    // Each pane keeps the rectangle tmux gave it, which the drawing places it by.
    expect(frames[2]!.sessions[0]!.windows[0]!.panes[0]).toMatchObject({ left: 0, top: 0, width: 80, height: 24, active: true })
  })

  it('show tmux as each call left it: Split adds a pane, NewWindow a window, a selection moves the focus, and Kill leaves no server', async () => {
    const { capability } = await recorded()
    const frames = coreFrames(capability)
    const after = (id: string) => frames[capability.steps.findIndex((step) => step.id === id) + 1]!.sessions
    expect(after('split')[0]!.windows.map((window) => window.panes.map((pane) => pane.id))).toEqual([['%0', '%1']])
    expect(after('new-window')[0]!.windows.map((window) => [window.name, window.active])).toEqual([['editor', true], ['logs', false]])
    expect(after('select-pane')[0]!.windows[0]!.panes.map((pane) => [pane.id, pane.active])).toEqual([['%0', false], ['%1', true]])
    expect(after('select-window')[0]!.windows.map((window) => [window.name, window.active])).toEqual([['editor', false], ['logs', true]])
    expect(after('kill')).toEqual([])
  })

  it('say what each call changed, and when it changed nothing or sent nothing', async () => {
    const { capability } = await recorded()
    const before = (index: number) => (index === 0 ? capability.tmuxBefore : capability.steps[index - 1]!.tmux)
    const notes = Object.fromEntries(capability.steps.map((step, index) => [step.id, stepNote(step, before(index))]))
    expect(notes).toEqual({
      'new-server': 'tmux after tmux.NewServer: no server is running; the call sent no command.',
      'new-session': 'tmux after Server.NewSession: added session demo.',
      'resolve-window': 'tmux after Session.ResolveActiveWindow: unchanged.',
      rename: 'tmux after Window.Rename: renamed window 0:sh to 0:editor.',
      'resolve-pane': 'tmux after Window.ResolveActivePane: unchanged.',
      split: 'tmux after Pane.Split: added pane %1 to window 0:editor.',
      'new-window': 'tmux after Session.NewWindow: added window 1:logs.',
      'send-keys': 'tmux after Pane.SendKeys: sent keys to pane %1.',
      wait: 'tmux after Pane.WaitForText: read pane %1.',
      'select-pane': 'tmux after Pane.Select: selected pane %1 in window 0:editor.',
      'select-window': 'tmux after Window.Select: selected window 1:logs.',
      snapshot: 'tmux after Server.Snapshot: unchanged.',
      'pane-by-id': 'tmux after Snapshot.PaneByID: unchanged, the call sent no command.',
      'pane-window': 'tmux after Pane.Window: unchanged, the call sent no command.',
      'window-session': 'tmux after Window.Session: unchanged, the call sent no command.',
      kill: 'tmux after Server.Kill: the server has exited.',
    })
  })

  it('name the window that came and went inside Run', async () => {
    const run = (await coreRecordingFor('go'))!.capabilities['run-applications']!
    const index = run.steps.findIndex((step) => step.label === 'Session.RunProgram')
    expect(stepNote(run.steps[index]!, run.steps[index - 1]!.tmux)).toBe('tmux after Session.RunProgram: unchanged. tmux held window @1 while the call ran and removed it before it returned.')
  })
})

describe('what a step shows of what it returned', () => {
  const step = (returned: unknown) => ({ returned }) as Parameters<typeof returnedShown>[0]

  // A 24-row pane read back, 20 of them blank, as Rust's send-keys captured it before it waited with Pane::wait_until. A results box
  // reserves the tallest result, so the blank rows are counted, not drawn.
  it('ends a pane capture at its last line with text and counts the blank strings left out, while Copy keeps the whole value', () => {
    const capture = step(["api-ready> printf '\\nC-c is text\\n'", '', 'C-c is text', 'api-ready>', ...Array<string>(20).fill('')])
    const { text, more } = returnedShown(capture)
    expect([more, JSON.parse(text)], 'the blank tail is gone and nothing before it').toEqual([20, (capture.returned as string[]).slice(0, 4)])
    expect(JSON.parse(returnedText(capture)), 'what Copy copies').toEqual(capture.returned)
    // Leading and inner blanks stay; a single trailing one goes unmentioned (more is 1); other values are as returned.
    expect(returnedShown(step(['', 'a', '', 'b', '', ''])).more).toBe(2)
    expect(JSON.parse(returnedShown(step(['', 'a', '', 'b', '', ''])).text)).toEqual(['', 'a', '', 'b'])
    expect(returnedShown(step(['a', ''])).more).toBe(1)
    for (const value of [['a', 'b'], ['', ''], [], ['a', 1, ''], { lines: ['a', '', ''] }, null]) expect(returnedShown(step(value)), JSON.stringify(value)).toEqual({ text: returnedText(step(value)), more: 0 })
  })
})

describe('what a step shows of the commands it sent', () => {
  it('lists the commands, and counts the identity checks the library made before them apart', async () => {
    const { capability } = await recorded()
    const session = visibleCommands(capability.steps[1]!)
    expect(session.commands.map((command) => command.tmux.split(' ')[0])).toEqual(['list-sessions', 'new-session', 'list-sessions'])
    expect(session.probes).toBeGreaterThan(0)
    expect(session.commands.every((command) => command.role === 'command')).toBe(true)
    expect(visibleCommands(capability.steps[0]!)).toEqual({ commands: [], probes: 0 })
  })
})

/** What the page's code block draws, for a test: each line in the element Expressive Code gives it, a blank one holding a newline as it does. */
const Code = createComponent((_result: unknown, props: { code: string; lang: string; meta?: string }) => renderTemplate`<div class="expressive-code" data-meta="${props.meta ?? ''}"><pre data-lang="${props.lang}"><code>${props.code.split('\n').map((line) => renderTemplate`<div class="ec-line"><div class="code">${line === '' ? '\n' : line}</div></div>`)}</code></pre></div>`)
const PARTS = ['components/HomeExample.astro', 'components/replay/TmuxScreen.astro', 'components/replay/ReplayControls.astro']

describe('the player component', () => {
  const windows: Window[] = []
  afterEach(async () => { for (const win of windows.splice(0)) await win.happyDOM.abort() })

  const template = loadAstroTemplate('components/core/CorePlayer.astro', { real: PARTS, modules: { 'astro-expressive-code/components': { Code } } })
  const component = readFileSync(new URL('../src/components/core/CorePlayer.astro', import.meta.url), 'utf8')
  const commonjs = (source: string) => transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 } }).outputText
  // The page's script imports the shared player; the stand-in `require` hands it the player's own source, evaluated beside it.
  const script = `var exports = {};\nvar playerExports = {};\n(function (exports) {\n${commonjs(readFileSync(new URL('../src/lib/replay-player.ts', import.meta.url), 'utf8'))}\n})(playerExports);\nvar require = function (name) { if (/replay-player$/.test(name)) return playerExports; throw new Error('unexpected import ' + name) };\n${commonjs(/<script>([\s\S]*?)<\/script>/.exec(component)![1]!)}`

  async function mount({ run = false, reduced = true, autoplay = false, intersect = false, single = false, search = '', share, origins }: { run?: boolean; reduced?: boolean; autoplay?: boolean; intersect?: boolean; single?: boolean; search?: string; share?: number; origins?: NonNullable<CoreStep['valueKind']>[] } = {}) {
    const { recording, capability: recordedCapability } = await recorded()
    // `share` makes that step (zero-based) call what the step before it calls, so two steps resolve to one line.
    // `origins` gives the steps, from the first, where their value came from.
    const shared = share === undefined ? recordedCapability : { ...recordedCapability, steps: recordedCapability.steps.map((step, index) => (index === share ? { ...step, anchor: recordedCapability.steps[index - 1]!.anchor } : step)) }
    const capability = origins === undefined ? shared : { ...shared, steps: shared.steps.map((step, index) => (origins[index] ? { ...step, valueKind: origins[index] } : step)) }
    const win = new Window({ url: `https://libtmux.org/go/${search}` })
    windows.push(win)
    win.document.body.innerHTML = await renderAstroTemplate(await template, { props: { port: 'go', language: 'Go', example: single ? { ...example, singleView: 'This program has one view.' } : example, recording, capability, autoplay } })
    const document = win.document as unknown as Document
    let reveal = () => {}
    // Binding is the page's script running after the markup has been drawn.
    const bind = () => {
      const target = win as unknown as { matchMedia: (query: string) => { matches: boolean }; IntersectionObserver?: unknown; requestAnimationFrame: (callback: () => void) => void }
      target.matchMedia = (query: string) => ({ matches: /reduced-motion/.test(query) ? reduced : true })
      target.IntersectionObserver = intersect
        ? class { constructor(callback: (entries: { isIntersecting: boolean }[]) => void) { reveal = () => callback([{ isIntersecting: true }]) } observe() {} disconnect() {} }
        : undefined
      win.eval(`(function() {\n${script}\n})()`)
    }
    if (run) bind()
    return { win, document, capability, bind, reveal: () => reveal() }
  }

  const shown = (document: Document, selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].filter((element) => !element.hidden && !element.hasAttribute('data-off'))
  const lit = (document: Document, view: string) => [...document.querySelectorAll(`[data-home-view="${view}"] .ec-line`)].flatMap((line, index) => (line.classList.contains('is-current') ? [index + 1] : []))
  const click = (win: Window, element: Element) => element.dispatchEvent(new win.MouseEvent('click', { bubbles: true }) as unknown as Event)
  const over = (win: Window, element: Element, type = 'mouseover') => element.dispatchEvent(new win.MouseEvent(type, { bubbles: true }) as unknown as Event)
  const key = (win: Window, element: Element, name: string) => element.dispatchEvent(new win.KeyboardEvent('keydown', { key: name, bubbles: true }) as unknown as Event)
  const count = (document: Document) => document.querySelector('[data-count]')!.textContent
  /** Wait for `done`, up to two seconds, so a slow machine is not a failure and a fast one is not a wait. */
  const until = async (done: () => boolean) => { for (let waited = 0; waited < 2000 && !done(); waited += 10) await new Promise((resolve) => setTimeout(resolve, 10)) }

  it('fills HomeExample\'s stage: the program in every view, the tmux and the result beside it, the controls under both', async () => {
    const { document } = await mount()
    const stage = document.querySelector('.home-example-stage')!
    expect([...stage.children].map((child) => child.className)).toEqual(['home-example-code', 'core-player__side'])
    expect([...stage.querySelector('.home-example-code')!.children].map((child) => child.getAttribute('data-home-view') ?? child.className)).toEqual(['concise', 'errors', 'cleanup', 'full', 'home-example-options home-example-toolbar'])
    expect(stage.getAttribute('tabindex')).toBe('0')
    expect(document.querySelector('.home-example-player')!.contains(document.querySelector('.mcp-replay__controls'))).toBe(true)
    expect(document.querySelector('.home-example-player')!.classList.contains('not-prose')).toBe(true)
  })

  it('keeps the Error handling and Cleanup toggles in the code panel, below the code and outside what scrolls', async () => {
    const { document } = await mount()
    const panel = document.querySelector('.home-example-code')!
    const toolbar = document.querySelector('.home-example-toolbar')!
    expect(toolbar.parentElement, 'the toolbar belongs to the code panel').toBe(panel)
    expect(panel.lastElementChild, 'at the panel\'s bottom edge').toBe(toolbar)
    for (const pre of document.querySelectorAll('pre')) expect(pre.contains(toolbar), 'not in the code\'s scroll container').toBe(false)
    expect([...toolbar.querySelectorAll('label')].map((label) => label.textContent!.trim())).toEqual(['+ Error handling', '+ Cleanup'])
    expect(toolbar.querySelector('legend')!.textContent).toBe('Example details')
    expect(document.querySelector('.home-example-heading'), 'no row of its own above the panel').toBeNull()
    expect(document.querySelector('.home-example-player')!.contains(toolbar)).toBe(true)
  })

  it('draws the toolbar as one row under the code that the code\'s height gives up, so the block is shorter and nothing moves when it toggles', () => {
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    const example = readFileSync(new URL('../src/components/HomeExample.astro', import.meta.url), 'utf8')
    expect(example).toMatch(/\.home-example-code \{[^}]*grid-template-rows: minmax\(0, 1fr\) auto;/)
    expect(example).toMatch(/\.home-example-toolbar \{[^}]*grid-row: 2;[^}]*\}/)
    expect(example).toMatch(/\.home-example-code:has\(> \.home-example-toolbar\) \{ --home-toolbar-row: 1\.5rem; \}/)
    expect(css, 'the stacked code gives up the toolbar\'s row').toMatch(/height: calc\(17rem - var\(--home-toolbar-row, 0rem\)\);/)
    // The root landing draws the same PortLanding for the language it shows (HomePort), so its code gives up the row there too.
    expect(readFileSync(new URL('../src/components/landing/HomePort.astro', import.meta.url), 'utf8'), 'the root landing is a PortLanding').toMatch(/<PortLanding\b/)
    for (const host of ['PortLanding', 'CoreShowcase']) {
      expect(readFileSync(new URL(`../src/components/${host}.astro`, import.meta.url), 'utf8'), host).toMatch(/calc\(34rem - var\(--home-toolbar-row, 0rem\)\)/)
    }
    expect(example, 'the toolbar is not placed over the code').not.toMatch(/\.home-example-(options|toolbar) \{[^}]*position: (absolute|fixed|sticky)/)
    // The wide stage keeps its height; the code's row, not the stage, gives up the toolbar's.
    expect(css).toMatch(/\.home-example-stage > \.home-example-code,[^{]*\{[^}]*height: 100%;/)
    expect(css).toMatch(/@container core-player \(min-width: 48rem\) \{[\s\S]*grid-template-rows: minmax\(0, 1fr\);\s*height: clamp\(20\.5rem, calc\(100dvh - 26rem\), 29\.5rem\);/)
  })

  it('draws the rail as one slider of a segment per call, with the tooltip beside the track, not in it', async () => {
    const { document } = await mount()
    const rail = document.querySelector('.mcp-replay__rail')!
    const track = rail.querySelector<HTMLElement>('.mcp-replay__track')!
    expect([...rail.children].map((child) => child.className)).toEqual(['mcp-replay__track', 'mcp-replay__tip'])
    const calls = (await recorded()).capability.steps.length
    expect([...track.querySelectorAll('[data-mark]')].map((mark) => mark.getAttribute('data-mark')), 'one segment per call, none for the tmux before the first').toEqual(Array.from({ length: calls }, (_, index) => String(index + 1)))
    expect(rail.querySelector('button, [data-fill], [data-page]'), 'no buttons to page it and no fill: the segments are the progress').toBeNull()
    expect([track.getAttribute('role'), track.getAttribute('tabindex'), track.getAttribute('aria-label'), track.getAttribute('aria-valuemin')]).toEqual(['slider', '0', 'Step', '0'])
  })

  it('draws one frame and one result for the state before the first call and each call, and opens on a populated step', async () => {
    const { document } = await mount()
    const { capability } = await recorded()
    const opening = Number(document.querySelector<HTMLElement>('[data-opening]')!.dataset.opening)
    const openingFrame = String(viewSteps(capability, code('concise'))[opening - 1]!.index + 1)
    const frames = ['0', ...capability.steps.map((_, index) => String(index + 1))]
    expect([...document.querySelectorAll('.core-player__tmux [data-frame]')].map((frame) => frame.getAttribute('data-frame'))).toEqual(frames)
    expect(shown(document, '.core-player__tmux [data-frame]').map((frame) => frame.dataset.frame)).toEqual([openingFrame])
    expect(document.querySelectorAll('.core-player__tmux .mcp-tmux')).toHaveLength(frames.length)
    expect([...document.querySelectorAll('.core-result')].map((result) => result.getAttribute('data-result'))).toEqual(frames)
    // The drawings are the replay's own, so their SVG ids must not collide with another player's on the page.
    const ids = [...document.querySelectorAll('.core-player__tmux [id]')].map((element) => element.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids.every((id) => id.startsWith('cp-go-'))).toBe(true)
  })

  it('picks a populated payoff step across every recorded capability', async () => {
    const files = ['go', 'py', 'ts', 'rs', 'lua', 'java', 'csharp', 'cxx', 'ruby']
    for (const port of files) {
      const rec = await coreRecordingFor(port)
      if (!rec) continue
      for (const cap of Object.values(rec.capabilities)) {
        const placed = cap.steps.map((_, index) => ({ index, lines: [index + 1, index + 1] as [number, number] }))
        const pos = payoffStep(cap, placed)
        expect(cap.steps[placed[pos - 1]!.index]!.tmux.sessions.length, `${port}`).toBeGreaterThan(0)
      }
    }
  })

  it('says what each call returned, and lists the commands with tmux\'s replies, collapsed', async () => {
    const { document } = await mount()
    const result = document.querySelector('[data-result="2"]')!
    expect(result.querySelector('.core-result__title')!.textContent!.replace(/\s+/g, ' ').trim()).toBe('Server.NewSession returned tmux.Session')
    expect(JSON.parse(result.querySelector('.core-result__value pre')!.textContent!)).toEqual({ id: '$0', name: 'demo' })
    const details = result.querySelector('details.core-result__tmux') as HTMLDetailsElement
    expect(details.open).toBe(false)
    const change = details.querySelector('li.is-change')!
    expect(change.querySelector('.core-commands__sent')!.textContent).toBe('new-session -P -F#{session_id} -sdemo -d')
    expect(change.querySelector('.core-commands__reply')!.textContent).toBe('$0')
    const refused = details.querySelector('.is-refused')!
    expect(refused.textContent, 'a refusal is shown as the reply').toMatch(/error connecting to/)
    expect(details.querySelector('.core-commands__note')!.textContent).toMatch(/asked tmux about itself \d+ times/)
    expect(document.querySelector('[data-frame="1"] .mcp-frame__note')!.textContent).toContain('the call sent no command')
    expect(document.querySelector('[data-result="1"]')!.textContent).not.toContain('sent no tmux command')
    const selected = document.querySelector('[data-result][aria-current="step"]')!
    expect(selected.getAttribute('data-result')).toBe(String(Number(document.querySelector<HTMLElement>('[data-opening]')!.dataset.opening)))
    expect(selected.textContent!.length).toBeGreaterThan(0)
  })

  it('sets a returned value at the size of the program shown beside it, in each view', async () => {
    const { document, win } = await mount({ run: true })
    const side = document.querySelector<HTMLElement>('.core-player__side')!
    const program = (view: string) => document.querySelector<HTMLElement>(`[data-home-view="${view}"] pre code`)!
    program('concise').style.fontSize = '12px'
    program('errors').style.fontSize = '13px'
    click(win, document.querySelector('[data-mark="1"]')!)
    expect(side.style.getPropertyValue('--core-program-size')).toBe('12px')
    const errors = document.querySelector<HTMLInputElement>('[data-example-errors]')!
    errors.checked = true
    errors.dispatchEvent(new win.Event('change', { bubbles: true }) as unknown as Event)
    expect(side.style.getPropertyValue('--core-program-size'), 'the program with error handling is the one shown').toBe('13px')
  })

  it('has no info button, popover or noscript note about how the run was recorded, and no hint above the program', async () => {
    const { document } = await mount()
    expect(document.querySelector('[data-hint]')).toBeNull()
    expect(document.querySelector('[data-controls] [popovertarget]')).toBeNull()
    expect(document.querySelector('[popover]')).toBeNull()
    expect(document.querySelector('.mcp-provenance')).toBeNull()
    expect(document.body.innerHTML).not.toMatch(/Recorded by running this program|How this was recorded/)
  })

  it('is drawn at the state the script first shows, so binding the script changes nothing on screen', async () => {
    const { document, bind, capability } = await mount({ reduced: false })
    const view = viewSteps(capability, code('concise'))
    const opening = Number(document.querySelector<HTMLElement>('[data-opening]')!.dataset.opening)
    const frame = String(view[opening - 1]!.index + 1)
    const onScreen = () => ({
      frames: shown(document, '.core-player__tmux [data-frame]').map((el) => el.dataset.frame),
      results: shown(document, '.core-result').map((result) => result.dataset.result),
      count: count(document),
      current: document.querySelector('[data-mark][aria-current="step"]')?.getAttribute('data-mark'),
      value: [document.querySelector('[data-track]')!.getAttribute('aria-valuenow'), document.querySelector('[data-track]')!.getAttribute('aria-valuemax')],
      controls: document.querySelector<HTMLElement>('[data-controls]')!.hidden,
      done: [...document.querySelectorAll('[data-mark].is-done')].map((mark) => mark.getAttribute('data-mark')),
      rest: [...document.querySelectorAll('[data-mark].is-rest')].map((mark) => mark.getAttribute('data-mark')),
      lit: [...document.querySelectorAll('.ec-line.is-current, .core-step.is-current')].length,
      stepping: document.querySelector('.home-example-player')!.classList.contains('is-stepping'),
    })
    const drawn = onScreen()
    bind()
    expect(onScreen()).toEqual(drawn)
    expect(drawn.frames, 'opening payoff tmux, not no-server placeholder').toEqual([frame])
    expect(drawn.results).toEqual([frame])
    expect(drawn.count).toBe(`Result · ${view.length} steps`)
    expect(drawn.current).toBe(String(opening))
    expect(drawn.rest, 'the opening payoff mark is a hollow ring: shown, not chosen').toEqual([String(opening)])
    expect(drawn.done, 'earlier segments are done').toEqual(Array.from({ length: opening - 1 }, (_, i) => String(i + 1)))
    expect(drawn.value).toEqual([String(opening), String(view.length)])
    expect(drawn.lit, 'no line or marker is highlighted at rest').toBe(0)
    expect(drawn.stepping).toBe(false)
  })

  it('shows the final tmux and every result to a page with no script, and opens every reader with script, reduced motion included, on the first call', () => {
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    const controls = readFileSync(new URL('../src/styles/mcp-replay.css', import.meta.url), 'utf8')
    expect(css).toMatch(/html:not\(\[data-js\]\) \.core-player__tmux > \.mcp-frame:not\(:last-child\) \{\s*display: none;/)
    expect(css).toMatch(/html:not\(\[data-js\]\) \.core-player__tmux > \.mcp-frame:last-child \{\s*display: block;/)
    expect(css, 'no state drawn for a reduced-motion reader until the script binds: it opens where everyone does').not.toMatch(/prefers-reduced-motion/)
    expect(controls).toMatch(/html:not\(\[data-js\]\) \.mcp-replay__controls \{\s*display: none;/)
    expect(controls, 'the Core player\'s bar is drawn at its opening step for everyone; only the MCP replay\'s finished chat hides its bar until bound').not.toMatch(/home-example-player\):not\(\[data-live\]\) \.mcp-replay__controls/)
  })

  it('draws no pin button, and the controls take their place from the first paint', async () => {
    const { document } = await mount()
    expect(document.querySelector<HTMLElement>('[data-controls]')!.hidden).toBe(false)
    expect(document.querySelector('[data-pin]')).toBeNull()
    expect(document.querySelectorAll('[data-mark]')).toHaveLength((await recorded()).capability.steps.length)
    expect(document.querySelector('[data-mark="0"]'), 'the tmux before the first call is Home, not a segment').toBeNull()
  })

  it('marks the call that is current in the program the reader sees, and follows the player', async () => {
    const { document, win, capability } = await mount({ run: true })
    const view = viewSteps(capability, code('concise'))
    const calls = view.length
    expect(count(document), 'the player opens on the payoff call').toBe(`Result · ${calls} steps`)
    const expected = (position: number) => Array.from({ length: view[position]!.lines[1] - view[position]!.lines[0] + 1 }, (_, offset) => view[position]!.lines[0] + offset)
    expect(lit(document, 'concise'), 'at rest no line is highlighted').toEqual([])
    expect(document.querySelectorAll('.core-step.is-current'), 'nor is a marker').toHaveLength(0)
    click(win, document.querySelector('[data-action="play"]')!)
    expect(lit(document, 'concise'), 'Play highlights step 1').toEqual(expected(0))
    expect(document.querySelector('.home-example-player')!.classList.contains('is-stepping')).toBe(true)
    click(win, document.querySelector('[data-action="play"]')!)
    click(win, document.querySelector(`[data-mark="${calls}"]`)!)
    expect(lit(document, 'concise')).toEqual(expected(calls - 1))
    click(win, document.querySelector('[data-mark="1"]')!)
    expect(lit(document, 'concise')).toEqual(expected(0))
    expect(shown(document, '[data-result]').map((result) => result.dataset.result)).toEqual(['1'])
    key(win, document.querySelector('.home-example-stage')!, 'Home')
    expect(lit(document, 'concise'), 'before the first call no call is marked').toEqual([])
    expect(shown(document, '[data-result]').map((result) => result.dataset.result)).toEqual(['0'])
  })

  const markerOf = (document: Document, view: string, position: number) => document.querySelector<HTMLElement>(`[data-home-view="${view}"] .core-step[data-step-marker="${position}"]`)!

  it('previews a call while a pointer is on its marker and moves nothing, and draws no pin on a result', async () => {
    const { document, win } = await mount({ run: true })
    const { capability } = await recorded()
    const view = viewSteps(capability, code('concise'))
    const opening = Number(document.querySelector<HTMLElement>('[data-opening]')!.dataset.opening)
    const openingFrame = String(view[opening - 1]!.index + 1)
    const split = view.findIndex((step) => capability.steps[step.index]!.id === 'split') + 1
    const marker = markerOf(document, 'concise', split)
    over(win, marker, 'mouseenter')
    expect(shown(document, '.core-player__tmux [data-frame]').map((frame) => frame.dataset.frame)).toEqual([String(capability.steps.findIndex((step) => step.id === 'split') + 1)])
    expect(count(document), 'hovering previews and moves nothing').toBe(`Result · ${view.length} steps`)
    expect(document.querySelectorAll('[data-home-view="concise"] .ec-line.is-hover').length, 'the call\'s lines are tinted').toBeGreaterThan(0)
    over(win, marker, 'mouseleave')
    expect(shown(document, '.core-player__tmux [data-frame]').map((frame) => frame.dataset.frame)).toEqual([openingFrame])
    expect(document.querySelectorAll('[data-home-view="concise"] .ec-line.is-hover')).toHaveLength(0)
    expect(document.querySelector('.core-result [data-pin]')).toBeNull()
  })

  it('previews a call when its marker takes focus, and goes to the call when it is pressed', async () => {
    const { document, win } = await mount({ run: true })
    const { capability } = await recorded()
    const view = viewSteps(capability, code('concise'))
    const marker = markerOf(document, 'concise', 3)
    marker.dispatchEvent(new win.FocusEvent('focus') as unknown as Event)
    expect(count(document)).toBe(`Result · ${view.length} steps`)
    expect(document.querySelectorAll('[data-home-view="concise"] .ec-line.is-hover').length).toBeGreaterThan(0)
    marker.dispatchEvent(new win.FocusEvent('blur') as unknown as Event)
    expect(document.querySelectorAll('[data-home-view="concise"] .ec-line.is-hover')).toHaveLength(0)
    click(win, marker)
    expect(count(document)).toBe(`3/${view.length}`)
    expect(lit(document, 'concise').length).toBeGreaterThan(0)
  })

  it('jumps to a call when clicking its code line with no text selection, pairs hover gently, and leaves drags alone', async () => {
    const { document, win } = await mount({ run: true })
    const { capability } = await recorded()
    const view = viewSteps(capability, code('concise'))
    const calls = view.length
    const opening = Number(document.querySelector<HTMLElement>('[data-opening]')!.dataset.opening)
    const openingFrame = String(view[opening - 1]!.index + 1)
    const lines = [...document.querySelectorAll('[data-home-view="concise"] .ec-line')]
    const splitStep = view.findIndex((step) => capability.steps[step.index]!.id === 'split') + 1
    const inCall = lines.find((line) => line.textContent!.includes('left.Split('))!

    // Hovering a code line pairs with its marginalia marker cleanly without flickering the tmux preview.
    over(win, inCall)
    expect(inCall.classList.contains('is-line-hover')).toBe(true)
    expect(markerOf(document, 'concise', splitStep).classList.contains('is-line-hover')).toBe(true)
    expect(shown(document, '.core-player__tmux [data-frame]').map((frame) => frame.dataset.frame)).toEqual([openingFrame])

    // Drag-selecting text on a call line leaves the step alone.
    const range = document.createRange()
    range.selectNodeContents(inCall)
    const selection = document.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    click(win, inCall)
    expect(count(document)).toBe(`Result · ${calls} steps`)

    // Collapsed selection click jumps directly to that line's step.
    selection.removeAllRanges()
    click(win, inCall)
    expect(count(document)).toBe(`${splitStep}/${calls}`)
    expect(lit(document, 'concise').length).toBeGreaterThan(0)
    expect(document.querySelector('.home-example-player')!.classList.contains('is-stepping')).toBe(true)
  })

  it('has no gutter marker or copy button without script, and they are real buttons with it', async () => {
    const { document, bind } = await mount()
    expect(document.querySelector('.core-step, .core-copy')).toBeNull()
    bind()
    for (const marker of document.querySelectorAll<HTMLButtonElement>('.core-step')) expect(marker.type).toBe('button')
    for (const button of document.querySelectorAll<HTMLButtonElement>('.core-copy')) expect(button.type).toBe('button')
  })

  it('shows a window its label names, and the client\'s window again at the next call', async () => {
    const { document, win, capability } = await mount({ run: true })
    const made = String(capability.steps.findIndex((step) => step.label === 'Session.NewWindow') + 1)
    click(win, document.querySelector(`[data-mark="${made}"]`)!)
    const frame = document.querySelector(`[data-frame="${made}"]`)!
    const drawn = () => [...frame.querySelectorAll<HTMLElement>('[data-view]')].filter((view) => !view.hidden).map((view) => view.dataset.view)
    expect(drawn()).toEqual(['$0/@0'])
    click(win, frame.querySelector('.mcp-tmux__window[data-show="$0/@1"]')!)
    expect(drawn()).toEqual(['$0/@1'])
    expect(frame.querySelector('.mcp-tmux')!.classList.contains('is-peeking')).toBe(true)
    expect(shown(document, '.core-player__tmux [data-frame]').map((each) => each.dataset.frame), 'a look moves no call').toEqual([made])
    click(win, document.querySelector('[data-action="forward"]')!)
    click(win, document.querySelector('[data-action="back"]')!)
    expect(drawn(), 'back at the call, the client\'s window').toEqual(['$0/@0'])
    expect(frame.querySelector('.mcp-tmux')!.classList.contains('is-peeking')).toBe(false)
  })

  it('names a step\'s call and what it did in the rail\'s tooltip and in the slider\'s value', async () => {
    const { document, win, capability } = await mount({ run: true })
    const calls = viewSteps(capability, code('concise')).length
    const made = capability.steps.findIndex((step) => step.label === 'Session.NewWindow') + 1
    click(win, document.querySelector(`[data-mark="${made}"]`)!)
    const track = document.querySelector<HTMLElement>('[data-track]')!
    const tip = document.querySelector<HTMLElement>('[data-tip]')!
    expect(tip.hidden).toBe(true)
    track.dispatchEvent(new win.FocusEvent('focus') as unknown as Event)
    expect(tip.hidden).toBe(false)
    expect([tip.querySelector('b')!.textContent, tip.querySelector('code')!.textContent, tip.querySelector('span')!.textContent]).toEqual([`${made} · `, 'Session.NewWindow', ' added window 1:logs'])
    expect(track.getAttribute('aria-valuetext')).toBe(`Step ${made} of ${calls}`)
    track.dispatchEvent(new win.FocusEvent('blur') as unknown as Event)
    expect(tip.hidden).toBe(true)
    expect(track.getAttribute('aria-valuetext')).toBe(`Step ${made} of ${calls}: Session.NewWindow: added window 1:logs`)
  })

  it('links a call and the library types it returned to the reference, and leaves the language\'s own types as text', async () => {
    const { document } = await mount()
    const title = document.querySelector('[data-result="2"] .core-result__title')!
    expect([...title.querySelectorAll('a')].map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Server.NewSession', '/go/reference/tmux-server-newsession/'],
      ['Session', '/go/reference/tmux-session/'],
    ])
    const waited = document.querySelector(`[data-frame="${(await recorded()).capability.steps.findIndex((step) => step.label === 'Pane.WaitForText') + 1}"] .mcp-frame__note`)!
    expect([waited.querySelector('a')!.textContent, waited.querySelector('a')!.getAttribute('href')]).toEqual(['Pane.WaitForText', '/go/reference/tmux-pane-waitfortext/'])
    const made = document.querySelector(`[data-frame="${(await recorded()).capability.steps.findIndex((step) => step.label === 'Session.NewWindow') + 1}"] .mcp-frame__note a`)!
    expect([made.textContent, made.getAttribute('href')]).toEqual(['Session.NewWindow', '/go/reference/tmux-session-newwindow/'])
  })

  it('hangs a numbered marker for each call in a rail beside the code, names it, and marks no line of the code (record 0055)', async () => {
    const { document, capability } = await mount({ run: true })
    const view = viewSteps(capability, code('concise'))
    const pre = document.querySelector('[data-home-view="concise"] pre')!
    const rail = pre.previousElementSibling as HTMLElement
    expect(rail.classList.contains('core-hang'), 'the rail sits right before the code').toBe(true)
    expect(rail.parentElement, 'a sibling of the pre, so the pre\'s overflow cannot clip it').toBe(pre.parentElement)
    expect(pre.contains(rail)).toBe(false)
    const markers = [...rail.querySelectorAll<HTMLElement>('.core-step')]
    expect(markers.map((marker) => marker.dataset.n)).toEqual(view.map((_, position) => String(position + 1)))
    expect(markers.map((marker) => marker.dataset.line), 'each marker names the line of its call').toEqual(view.map((step) => String(step.lines[0])))
    markers.forEach((marker, position) => {
      expect(marker.getAttribute('aria-label')).toBe(`Step ${position + 1}: ${capability.steps[view[position]!.index]!.label}`)
      expect(marker.textContent, 'the number is drawn by the stylesheet, so it is in no copied text').toBe('')
      expect(marker.style.getPropertyValue('--y'), 'placed by transform, so placing it shifts nothing').toMatch(/^-?[\d.]+px$/)
    })
    expect(document.querySelectorAll('.ec-line .core-step'), 'no marker takes a column in the code').toHaveLength(0)
    // Each view of the program carries its own rail, numbered by that view's calls.
    expect(document.querySelectorAll('[data-home-view="cleanup"] .core-hang .core-step')).toHaveLength(viewSteps(capability, code('cleanup')).length)
  })

  // Record 0088: a marker for every step, not one for every line. On main the second step on a line had no marker.
  it('hangs a marker for each of two steps that resolve to one line, in one pill in step order, and lights only the shown step\'s (records 0088, 0106)', async () => {
    const { document, win, capability } = await mount({ run: true, share: 3 })
    const view = viewSteps(capability, code('concise'))
    expect(view[3]!.lines, 'the two steps are on one line').toEqual(view[2]!.lines)
    const rail = document.querySelector('[data-home-view="concise"] .core-hang')!
    const markers = [...rail.querySelectorAll<HTMLElement>('.core-step')]
    expect(markers, 'one marker per step').toHaveLength(view.length)
    const [first, second] = [markerOf(document, 'concise', 3), markerOf(document, 'concise', 4)]
    expect([first.dataset.line, second.dataset.line]).toEqual([String(view[2]!.lines[0]), String(view[2]!.lines[0])])
    expect([first.getAttribute('aria-label'), second.getAttribute('aria-label')], 'each has its own label').toEqual([`Step 3: ${capability.steps[view[2]!.index]!.label}`, `Step 4: ${capability.steps[view[3]!.index]!.label}`])
    const group = first.parentElement!
    expect(group.classList.contains('core-step-group')).toBe(true)
    expect([...group.children], 'in step order').toEqual([first, second])
    expect(group.querySelector('.core-step-badge')).toBeNull()
    expect(document.querySelector('.core-player__side')!.getAttribute('data-hang-n'), 'the rail records shared depth from the first paint').toBe('2')
    expect(markers.filter((marker) => !marker.hasAttribute('data-shared')), 'a step alone on its line keeps the whole slot').toHaveLength(view.length - 2)
    click(win, second)
    expect([first, second].map((marker) => marker.classList.contains('is-current')), 'the shown step takes the highlight alone').toEqual([false, true])
    click(win, first)
    expect([first, second].map((marker) => marker.classList.contains('is-current'))).toEqual([true, false])
    // A tap opens the pill and goes nowhere; a tap on a chip of the open pill goes to its step.
    const tap = (element: Element) => {
      element.dispatchEvent(new win.PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }) as unknown as Event)
      click(win, element)
    }
    click(win, document.querySelector('[data-mark="1"]')!)
    tap(second)
    expect([group.hasAttribute('data-open'), count(document)], 'the first tap opens it').toEqual([true, `1/${view.length}`])
    tap(second)
    expect(count(document), 'the next goes to the chip\'s step').toBe(`4/${view.length}`)
    key(win, second, 'Escape')
    expect([group.hasAttribute('data-open'), group.hasAttribute('data-closed')], 'Escape closes it, even with a chip focused').toEqual([false, true])
    group.dispatchEvent(new win.PointerEvent('pointerleave') as unknown as Event)
    tap(first)
    expect(group.hasAttribute('data-open')).toBe(true)
    document.body.dispatchEvent(new win.PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' }) as unknown as Event)
    expect(group.hasAttribute('data-open'), 'a tap outside closes it').toBe(false)
  })

  it('draws a zero-waste edge rail, and steps that share a line as one pill until hover or focus (records 0088, 0106)', () => {
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    expect(css, 'a shared marker keeps the marker size: no per-marker width').not.toMatch(/--step-w/)
    expect(css, 'borderless odd-pixel 15px edge strip').toMatch(/--gutter-w:\s*0\.9375rem;/)
    expect(css, 'and the sticky rail takes that exact width').toMatch(/\.core-hang \{[^}]*width:\s*var\(--gutter-w\);/)
    expect(css, 'quiet dot at rest, no number text rendered').toMatch(/\.core-step::before \{[^}]*content:\s*'';/)
    expect(css, 'a shared line is one pill').toMatch(/\.core-step-group::before \{[^}]*border-radius:\s*999px;/)
    expect(css, 'a bead is 7px, 9px lit, and a pill 6px wider than its bead').toMatch(/\.home-example-player \{[^}]*--core-bead: 7px;\s*--core-bead-lit: 9px;\s*--core-pill-extra: 6px;/)
    const pill = (bead: string) => new RegExp(String.raw`::before \{[^}]*width: calc\(var\(--${bead}\) \+ var\(--core-pill-extra\)\);\s*height: var\(--${bead}\);`)
    const closed = css.match(/\.core-step-group::before \{[^}]*\}/)?.[0]
    const rest = css.match(/\.core-step-group:has\(> \.core-step\.is-rest\)::before \{[^}]*\}/)?.[0]
    const lit = css.match(/\.core-step-group:has\(> \.core-step:is\(\.is-current, \.is-pinned\)\)::before \{[^}]*\}/)?.[0]
    expect(closed, 'a closed pill is a bead tall and wider').toMatch(pill('core-bead'))
    expect(rest, 'and a lit bead\'s size at rest').toMatch(pill('core-bead-lit'))
    expect(lit, 'and when it holds the current step').toMatch(pill('core-bead-lit'))
    expect(css, 'filled in the accent when it holds the current step').toMatch(/\.core-step-group:has\(> \.core-step:is\(\.is-current, \.is-pinned\)\)::before \{[^}]*background:\s*var\(--player-accent\);/)
    const open = String.raw`\.core-step-group:is\(:hover,\s*:focus-within,\s*\[data-open\]\):not\(\[data-closed\]\)`
    expect(css, 'hover, focus or a tap expands shared steps into a numbered pill').toMatch(new RegExp(`${open} \\{[^}]*width:\\s*max-content;`))
    expect(css, 'an open pill starts 0.25rem in from the rail').toMatch(new RegExp(`${open} \\{[^}]*left:\\s*0\\.25rem;`))
    expect(css, 'an open pill\'s chips are --core-chip square with 10.5px numbers (record 0051)').toMatch(new RegExp(`${open} > \\.core-step \\{[^}]*width: var\\(--core-chip\\);\\s*height: var\\(--core-chip\\);[^}]*font:\\s*600 0\\.65625rem`))
    expect(css, 'the target can only hang as far out as the page gutter').toContain('--core-hit-start: calc(var(--gutter-w) / 2 - min(var(--core-hit) / 2, var(--code-hang-room, 1rem)));')
    expect(css, 'a marker and a closed group have the same target, one line tall').toMatch(/\.core-step::after,\s*\.expressive-code \.core-step-group::after \{[^}]*inset-block: 0;\s*inset-inline-start: var\(--core-hit-start\);\s*width: var\(--core-hit\);/)
    expect(css, 'a tap anywhere in the closed group reaches a step').toMatch(/\.core-step-group > \.core-step \{[^}]*inset-inline-start: var\(--core-hit-start\);\s*width: var\(--core-hit\);/)
    expect(css, '24px on a fine pointer').toMatch(/--core-hit: 1\.5rem;\s*--core-chip: 1\.5rem;/)
    expect(css, '44px hit target on a coarse pointer with compact chip').toMatch(/@media \(pointer: coarse\) \{\s*\.home-example-player \{\s*--core-hit: var\(--touch-target\);/)
    expect(css, 'compact chip uses a coarse-pointer ::after hit expander').toContain('inset: calc((var(--core-chip) - var(--touch-target)) / 2);')
    expect(css, 'the lines themselves never pad for the rail').not.toMatch(/\.ec-line > \.code \{[^}]*padding-inline-start/)
  })

  /** Lays the one view out: lines 20px tall in a box that pads them by 10px, the first wrapped to `rows` of them. */
  function layOut(document: Document, rows: number) {
    const pre = document.querySelector<HTMLElement>('[data-home-view="full"] pre')!
    const lines = [...pre.querySelectorAll<HTMLElement>('.ec-line')]
    const [pitch, pad] = [20, 10]
    const box = (top: number, height: number) => ({ top, bottom: top + height, height }) as DOMRect
    const bottom = pad * 2 + (rows - 1 + lines.length) * pitch
    const view = {
      pre,
      height: 200,
      /** The current call's lines that are out of the box. */
      hidden: () => lines.filter((line) => line.classList.contains('is-current')).map((line) => line.getBoundingClientRect()).filter((at) => at.top < 0 || at.bottom > view.height).length,
      /** Whether the box's top edge cuts no line. */
      whole: () => pre.scrollTop === 0 || lines.some((line) => line.getBoundingClientRect().top === 0),
      resize: (height: number) => { view.height = height; view.scroll(pre.scrollTop) },
      scroll: (to: number) => { pre.scrollTop = Math.min(to, Math.max(0, bottom - view.height)); pre.dispatchEvent(new (pre.ownerDocument.defaultView as unknown as Window).Event('scroll') as unknown as Event) },
    }
    Object.defineProperties(pre, { clientHeight: { get: () => view.height }, scrollHeight: { get: () => Math.max(bottom, view.height) }, getBoundingClientRect: { value: () => box(0, view.height) } })
    pre.scrollTo = ((to: ScrollToOptions) => view.scroll(to.top!)) as typeof pre.scrollTo
    lines.forEach((line, index) => { line.getBoundingClientRect = () => box(pad + (index && (rows - 1 + index) * pitch) - pre.scrollTop, index ? pitch : rows * pitch) })
    return view
  }

  it.each([1, 2, 3])('scrolls each step\'s call into view, to a whole line, when the first line takes %i row(s)', async (rows) => {
    const { document, win, capability } = await mount({ run: true, single: true })
    const view = layOut(document, rows)
    const faults: string[] = []
    let scrolled = 0
    for (let height = 160; height <= 400; height += 20) {
      view.resize(height)
      for (const action of ['forward', 'back']) {
        for (let step = 1; step < capability.steps.length; step++) {
          click(win, document.querySelector(`[data-action="${action}"]`)!)
          if (view.hidden() || !view.whole()) faults.push(`${height}px ${action} ${step}`)
          scrolled = Math.max(scrolled, view.pre.scrollTop)
        }
      }
    }
    expect(scrolled, 'the program is longer than its box').toBeGreaterThan(0)
    expect(faults).toEqual([])
  // Thirteen box heights, each stepped through both ways.
  }, 20_000)

  it('keeps a step\'s call in view when the code changes size, unless the reader has scrolled it', async () => {
    const { document, win, bind } = await mount({ single: true })
    const resized: (() => void)[] = []
    Object.assign(win, { ResizeObserver: class { constructor(callback: () => void) { resized.push(callback) } observe() {} disconnect() {} } })
    bind()
    const view = layOut(document, 1)
    const resize = (height: number) => { view.resize(height); resized.forEach((callback) => callback()) }
    while (!view.pre.scrollTop) click(win, document.querySelector('[data-action="forward"]')!)
    const placed = view.pre.scrollTop
    const own = () => view.pre.hasAttribute('data-scrolled')
    resize(4000)
    expect([view.pre.scrollTop, own()], 'the whole program fits').toEqual([0, false])
    resize(200)
    expect([view.pre.scrollTop, own()]).toEqual([placed, false])
    view.scroll(placed + 30)
    expect(own(), 'the browser keeps the reader\'s own place').toBe(true)
    resize(220)
    expect(view.pre.scrollTop).toBe(placed + 30)
    const go = (action: string) => click(win, document.querySelector(`[data-action="${action}"]`)!)
    go('forward')
    const next = view.pre.scrollTop
    expect(own(), 'the next step takes the code back').toBe(false)
    go('back')
    view.scroll(next)
    expect(own()).toBe(true)
    go('forward')
    expect([view.pre.scrollTop, own()], 'also where it needs no scroll').toEqual([next, false])
  })

  it('leaves the code where it is when it changes size with a step only pointed at', async () => {
    const { document, win, bind } = await mount({ single: true })
    const resized: (() => void)[] = []
    Object.assign(win, { ResizeObserver: class { constructor(callback: () => void) { resized.push(callback) } observe() {} disconnect() {} } })
    bind()
    const view = layOut(document, 1)
    const markers = [...document.querySelectorAll<HTMLElement>('.core-step')]
    const point = (marker: HTMLElement) => {
      marker.dispatchEvent(new win.MouseEvent('mouseenter') as unknown as Event)
      expect(document.querySelectorAll('.ec-line.is-current').length, 'the step is previewed').toBeGreaterThan(0)
      resized.forEach((callback) => callback())
      marker.dispatchEvent(new win.MouseEvent('mouseleave') as unknown as Event)
      return view.pre.scrollTop
    }
    expect(markers.map(point), 'at rest').toEqual(markers.map(() => 0))
    while (!view.pre.scrollTop) click(win, document.querySelector('[data-action="forward"]')!)
    const placed = view.pre.scrollTop
    expect(markers.map(point), 'on a step').toEqual(markers.map(() => placed))
  })

  it('moves the rail with the code\'s vertical scroll and leaves it where it is when the code scrolls sideways', async () => {
    const { document, win } = await mount({ run: true })
    const pre = document.querySelector<HTMLElement>('[data-home-view="concise"] pre')!
    const inner = (pre.previousElementSibling as HTMLElement).firstElementChild as HTMLElement
    pre.scrollTop = 64
    pre.dispatchEvent(new win.Event('scroll') as unknown as Event)
    expect(inner.style.transform).toBe('translateY(-64px)')
    pre.scrollLeft = 40
    pre.dispatchEvent(new win.Event('scroll') as unknown as Event)
    expect(inner.style.transform).toBe('translateY(-64px)')
    expect(pre.hasAttribute('data-earlier-lines')).toBe(true)
    pre.scrollTop = 0
    pre.dispatchEvent(new win.Event('scroll') as unknown as Event)
    expect(pre.hasAttribute('data-earlier-lines')).toBe(false)
  })

  it('centres step beads on the border at the code\'s start, and keeps the frame\'s standard padding inside it', () => {
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    expect(css, 'the old outside-margin indent is gone so the card sits flush with headings').not.toMatch(/\.home-example-player \{[^}]*margin-inline-start:\s*max\(/)
    expect(css, 'no vertical hairline divider in the rail').not.toMatch(/\.core-hang \{[^}]*border-inline-end/)
    expect(css, 'lines themselves keep no start padding').not.toMatch(/\.ec-line > \.code \{[^}]*padding-inline-start/)
    expect(css, 'pre keeps zero extra gutter padding').not.toMatch(/pre \{[^}]*padding-inline-start/)
    expect(css, 'no pseudo-element stands in for a gutter inside lines').not.toMatch(/\.ec-line::before/)
    expect(css, 'the code keeps the frame\'s standard 0.75rem padding').toMatch(/\.home-example-view \.expressive-code \{[^}]*--ec-codePadInl:\s*0\.75rem;/)
    expect(css, 'the program\'s size keeps standard 0.75rem padding room').toMatch(/calc\(\(100cqi - 1\.5rem\) \/ \(var\(--home-code-columns\) \* 0\.625\)\)/)
    expect(css, 'the card\'s border is the player\'s one edge width').toMatch(/\.home-example-player \{[^}]*border: var\(--mcp-edge\) solid var\(--color-edge\);/)
    expect(css, 'and the rail centres on a border that wide').toMatch(/\.core-hang \{[^}]*inset-inline-start:\s*calc\(-0\.5 \* \(var\(--gutter-w\) \+ var\(--mcp-edge\)\)\);/)
    const side = css.match(/> \.core-player__side \{[^}]*\}/g) ?? []
    expect(side.filter((rule) => /border-(?:top|inline-start): var\(--mcp-edge\) solid/.test(rule)), 'as are the dividers beside the tmux, stacked and side by side').toHaveLength(3)
    expect(side.filter((rule) => /border-[a-z-]+: 1px/.test(rule)), 'and none of them is a literal 1px').toEqual([])
    expect(css, 'the rail clips 1rem past its start edge, so a coarse pointer\'s target and a focus ring stay whole').toMatch(/\.core-hang \{[^}]*clip-path:\s*inset\(0 -14rem 0 -1rem\);/)
    const fullScreen = css.match(/\.home-example-player:fullscreen,\s*\.home-example-player\[data-expanded\] \{[^}]*\}/)?.[0]
    expect(fullScreen, 'full screen and expanded leave the rail a phone\'s gutter').toMatch(/--code-hang-room: 1rem;/)
    expect(fullScreen, 'with no card border, as the expanded player has none').toMatch(/\bborder: 0;/)
    expect(fullScreen, 'and square code corners, as the card is square').toMatch(/--core-code-radius: 0;/)
    expect(css, 'the code moves in by that gutter and draws the border the rail centres on').toMatch(/\.home-example-player:fullscreen \.home-example-stage > \.home-example-code,\s*\.home-example-player\[data-expanded\] \.home-example-stage > \.home-example-code \{\s*margin-inline-start: var\(--code-hang-room\);\s*border-inline-start: var\(--mcp-edge\) solid var\(--color-edge\);/)
    expect(css, 'so no full-screen rule moves the rail off that border').not.toMatch(/(?::fullscreen|\[data-expanded\])[^{}]*\.core-hang \{/)
    expect(css, 'transparent rail lets the card border run continuously behind beads').toMatch(/\.core-hang \{[^}]*background:\s*transparent;/)
    expect(css, 'the code rounds its own corners in the card\'s place, inside its border').toMatch(/\.home-example-player \{[^}]*--core-code-radius: calc\(var\(--card-radius, 0\.5rem\) - var\(--mcp-edge\)\);/)
    expect(css.match(/border-start-(?:start|end)-radius: calc\(var\(--card-radius/g), 'every rounded code corner takes that radius').toBeNull()
    expect(css.match(/border-start-(?:start|end)-radius: var\(--core-code-radius\);/g), 'the two start corners, and the end one beside a hidden preview').toHaveLength(3)
  })

  it('turns Expressive Code\'s own copy button off in the program\'s frames and puts Copy in the toolbar', async () => {
    const { document } = await mount({ run: true })
    const frames = [...document.querySelectorAll<HTMLElement>('[data-home-view] .expressive-code')]
    expect(frames).toHaveLength(4)
    for (const frame of frames) {
      expect(frame.getAttribute('data-meta'), 'the fence asks for no frame copy button').toMatch(/\bcopy="off"/)
      expect(frame.querySelector('.copy'), 'no Expressive Code button beside it').toBeNull()
      expect(frame.querySelector('.core-copy'), 'no corner copy floating over line 1 when toolbar holds it').toBeNull()
    }
    const copy = document.querySelector<HTMLButtonElement>('.home-example-toolbar .core-copy')!
    expect(document.querySelectorAll('.home-example-toolbar .core-copy')).toHaveLength(1)
    expect([copy.getAttribute('aria-label'), copy.querySelector('svg') !== null, copy.querySelector('.core-copy__label')!.textContent], 'an icon, named for assistive technology').toEqual(['Copy the program', true, 'Copy'])
    expect([...copy.parentElement!.children].filter((child) => !child.classList.contains('sr-only')).at(-1), 'at the end of the code\'s footer, before only its status line').toBe(copy)
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    expect(css, 'the word is visually hidden, so "Copied" moves nothing').toMatch(/\.home-example-toolbar \.core-copy__label \{[^}]*clip-path: inset\(50%\);/)
    expect(css).toMatch(/\.home-example-toolbar \.core-copy \{[^}]*margin-inline-start: auto;[^}]*width: var\(--control-sm\);/)
  })

  it('says on the code\'s box that a toolbar follows, for the layout before it parses', async () => {
    const { document } = await mount({ run: true })
    expect(document.querySelector('.home-example-code')!.hasAttribute('data-toolbar')).toBe(true)
  })

  it('puts Copy over the program when it has no toolbar, and draws no row for Copy alone', async () => {
    const { document, win } = await mount({ run: true, single: true })
    expect(document.querySelector('.home-example-code')!.hasAttribute('data-toolbar')).toBe(false)
    expect([...document.querySelector('.home-example-code')!.children].map((child) => child.className), 'the code is all the panel holds').toEqual(['home-example-view'])
    const copies = [...document.querySelectorAll<HTMLButtonElement>('.core-copy')]
    expect(copies.map((copy) => [copy.getAttribute('aria-label'), copy.parentElement!.matches('[data-home-view="full"] .expressive-code')])).toEqual([['Copy the program', true]])
    const written: string[] = []
    Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { written.push(text) } } })
    click(win, copies[0]!)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(written).toEqual([code('full')])
    expect([copies[0]!.hasAttribute('data-copied'), copies[0]!.parentElement!.querySelector('[role="status"]')!.textContent]).toEqual([true, 'Program copied.'])
  })

  it('shades the edge above scrolled code with black, since muted ink is light on the dark theme', () => {
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    expect(css).toMatch(/--core-scroll-shadow: inset 0 [^;]* var\(--core-scroll-shade\);/)
    expect(css).toMatch(/html\[data-theme-mode='dark'\] \.home-example-player \{\s*--core-scroll-shade: rgb\(0 0 0 \/ [\d.]+\);/)
  })

  it('marks and numbers the calls of a program that has a single view, which is its full one', async () => {
    const { document, win, capability } = await mount({ run: true, single: true })
    expect([...document.querySelectorAll('[data-home-view]')].map((view) => view.getAttribute('data-home-view'))).toEqual(['full'])
    const calls = viewSteps(capability, code('full'))
    expect(document.querySelectorAll('[data-home-view="full"] .core-step')).toHaveLength(calls.length)
    expect(lit(document, 'full'), 'at rest no call is current').toEqual([])
    click(win, document.querySelector('[data-mark="1"]')!)
    expect(lit(document, 'full'), 'a step leaves rest on the first call').toEqual(Array.from({ length: calls[0]!.lines[1] - calls[0]!.lines[0] + 1 }, (_, offset) => calls[0]!.lines[0] + offset))
  })

  it('gives calls that share a line one marker, which goes to the first of them', async () => {
    const watch = JSON.parse(readFileSync(new URL('../src/data/example-sources.json', import.meta.url), 'utf8'))['go:examples/control-mode-subscribe/main.go'].content.replace(/\n$/, '')
    const { capability } = (await playableCapability('go', 'watch', watch))!
    const view = viewSteps(capability, watch)
    const starts = view.map((step) => step.lines[0])
    expect(new Set(starts).size, 'the loop\'s passes share a line').toBeLessThan(starts.length)
  })

  it('copies the program as shown, with the choices as selected and no marker numbers, and says so', async () => {
    const { document, win } = await mount({ run: true })
    const written: string[] = []
    Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => { written.push(text) } } })
    const copy = document.querySelector<HTMLButtonElement>('.home-example-toolbar .core-copy')!
    expect(copy.getAttribute('aria-label')).toBe('Copy the program')
    expect(copy.querySelector('.core-copy__label')!.textContent).toBe('Copy')
    click(win, copy)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(written).toEqual([code('concise')])
    expect(copy.hasAttribute('data-copied')).toBe(true)
    expect(copy.querySelector('.core-copy__label')!.textContent).toBe('Copied')
    expect(copy.parentElement!.querySelector('[role="status"]')!.textContent).toBe('Program copied.')
    const errors = document.querySelector<HTMLInputElement>('[data-example-errors]')!
    errors.checked = true
    errors.dispatchEvent(new win.Event('change', { bubbles: true }) as unknown as Event)
    click(win, copy)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(written.at(-1)).toBe(code('errors'))
  })

  it('says where a step\'s value came from: a call returns it, a block yields it, several calls observe it', async () => {
    const { document } = await mount({ origins: ['yield', 'observation'] })
    const verbs = [...document.querySelectorAll('.core-result[data-result] .core-result__title > span')].slice(0, 3).map((title) => (title.textContent ?? '').replace(/^\S+(?: \S+)*? (returned|yielded|recorded) .*$/, '$1'))
    expect(verbs).toEqual(['yielded', 'recorded', 'returned'])
  })

  it('says a copy failed, and keeps the reader able to select the code', async () => {
    const { document, win } = await mount({ run: true })
    Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: { writeText: async () => { throw new Error('denied') } } })
    const button = document.querySelector<HTMLButtonElement>('.home-example-toolbar .core-copy')!
    click(win, button)
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(button.hasAttribute('data-copied')).toBe(false)
    expect(button.parentElement!.querySelector('[role="status"]')!.textContent).toMatch(/^Copy failed/)
  })

  it('lists each step\'s caption as an item of one list, with no heading in the player, and marks the one shown', async () => {
    const { document, bind, win, capability } = await mount()
    const view = viewSteps(capability, code('concise'))
    const opening = Number(document.querySelector<HTMLElement>('[data-opening]')!.dataset.opening)
    const openingFrame = view[opening - 1]!.index + 1
    const list = document.querySelector('.core-player__results')!
    expect([list.tagName, list.getAttribute('role')]).toEqual(['OL', 'list'])
    const items = [...list.children]
    expect(items).toHaveLength(capability.steps.length + 1)
    expect(items.every((item) => item.tagName === 'LI' && item.classList.contains('core-result'))).toBe(true)
    expect(document.querySelector('.home-example-player')!.querySelector('h1, h2, h3, h4, h5, h6'), 'the player adds no heading to the page outline').toBeNull()
    expect(items[0]!.querySelector('.core-result__title')!.textContent).toBe('Before the first call')
    expect(items.map((item) => item.getAttribute('aria-current'))).toEqual(items.map((_, index) => (index === openingFrame ? 'step' : null)))
    bind()
    click(win, document.querySelector('[data-mark="3"]')!)
    expect(items.map((item) => item.getAttribute('aria-current')).indexOf('step'), 'the third call\'s caption is the shown one').toBe(3)
    expect(items.filter((item) => item.hasAttribute('aria-current'))).toHaveLength(1)
  })

  it('does not play by itself when the player is on screen, and plays once it is opted in and seen', async () => {
    const quiet = await mount({ run: true, intersect: true, reduced: false })
    const { capability } = await recorded()
    const total = capability.steps.length - 1
    quiet.reveal()
    await new Promise((resolve) => setTimeout(resolve, 60))
    expect(count(quiet.document)).toBe(`Result · ${total} steps`)
    const loud = await mount({ intersect: true, autoplay: true, reduced: false })
    loud.document.querySelector('.home-example-player')!.setAttribute('data-interval', '5')
    loud.bind()
    expect(count(loud.document)).toBe(`Result · ${total} steps`)
    loud.reveal()
    expect(count(loud.document), 'autoplay leaves rest at step 1').toBe(`1/${total}`)
    await until(() => loud.document.querySelector('[data-action="play"]')!.getAttribute('aria-label') === 'Replay')
    expect(count(loud.document), 'plays to the end').toBe(`${total}/${total}`)
  })

  it('stops an opted-in player when the reader selects in the code, and never starts it under reduced motion', async () => {
    const reader = await mount({ intersect: true, autoplay: true, reduced: false })
    const { capability } = await recorded()
    const total = capability.steps.length - 1
    reader.document.querySelector('.home-example-player')!.setAttribute('data-interval', '20')
    reader.bind()
    reader.reveal()
    await new Promise((resolve) => setTimeout(resolve, 30))
    const range = reader.document.createRange()
    range.selectNodeContents(reader.document.querySelector('[data-home-view="concise"] .ec-line')!)
    reader.document.getSelection()!.addRange(range)
    reader.document.dispatchEvent(new reader.win.Event('selectionchange') as unknown as Event)
    const at = count(reader.document)
    await new Promise((resolve) => setTimeout(resolve, 100))
    expect(count(reader.document), 'selecting in the code pauses it').toBe(at)
    const still = await mount({ intersect: true, autoplay: true, reduced: true })
    still.document.querySelector('.home-example-player')!.setAttribute('data-interval', '5')
    still.bind()
    still.reveal()
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(count(still.document)).toBe(`Result · ${total} steps`)
  })

  it('plays the last call, Kill, only when the program cleans up, and keeps the step in range when the choice goes away', async () => {
    const { document, win } = await mount({ run: true })
    const calls = (await recorded()).capability.steps.length
    expect(shown(document, '[data-mark]')).toHaveLength(calls - 1)
    const cleanup = document.querySelector<HTMLInputElement>('[data-example-cleanup]')!
    cleanup.checked = true
    cleanup.dispatchEvent(new win.Event('change', { bubbles: true }) as unknown as Event)
    expect(shown(document, '[data-mark]')).toHaveLength(calls)
    click(win, document.querySelector(`[data-mark="${calls}"]`)!)
    expect(count(document)).toBe(`${calls}/${calls}`)
    expect(lit(document, 'cleanup')).toHaveLength(1)
    expect(document.querySelector('[data-home-view="cleanup"] .ec-line.is-current')!.textContent).toContain('return nil')
    cleanup.checked = false
    cleanup.dispatchEvent(new win.Event('change', { bubbles: true }) as unknown as Event)
    expect(count(document)).toBe(`${calls - 1}/${calls - 1}`)
    expect(shown(document, '[data-mark]')).toHaveLength(calls - 1)
    key(win, document.querySelector('.home-example-stage')!, 'Home')
    expect(count(document)).toBe(`0/${calls - 1}`)
  })

  it('rests until the reader steps: populated tmux and result show, Next advances, and a link that names a step opens on it', async () => {
    const { document, win } = await mount({ run: true })
    const { capability } = await recorded()
    const view = viewSteps(capability, code('concise'))
    const calls = view.length
    const opening = Number(document.querySelector<HTMLElement>('[data-opening]')!.dataset.opening)
    const openingFrame = String(view[opening - 1]!.index + 1)
    expect(count(document)).toBe(`Result · ${calls} steps`)
    expect(shown(document, '.core-player__tmux [data-frame]').map((frame) => frame.dataset.frame)).toEqual([openingFrame])
    expect(shown(document, '[data-result]').map((result) => result.dataset.result)).toEqual([openingFrame])
    expect(lit(document, 'concise')).toEqual([])
    click(win, document.querySelector('[data-action="forward"]')!)
    expect(count(document), 'Next from resting advances into stepping').toBe(`1/${calls}`)
    expect(lit(document, 'concise').length).toBeGreaterThan(0)
    const linked = await mount({ run: true, search: '?step=3' })
    expect(count(linked.document), 'a step link opens on that step').toBe(`3/${calls}`)
    expect(lit(linked.document, 'concise').length, 'and is not at rest').toBeGreaterThan(0)
    expect(count((await mount({ run: true, search: '?step=999' })).document), 'a step past the end is the end').toBe(`${calls}/${calls}`)
  })

  it('toggles Hide/Show preview directly from the controls bar and remembers the choice', async () => {
    const quiet = await mount()
    expect(quiet.document.querySelector('.mcp-replay__sidehead'), 'no wasted head row above the preview').toBeNull()
    const { document, win } = await mount({ run: true })
    const side = document.querySelector<HTMLElement>('.core-player__side')!
    const toggle = document.querySelector<HTMLButtonElement>('[data-controls] [data-action="preview"]')!
    expect([toggle.getAttribute('aria-label'), toggle.getAttribute('aria-expanded'), toggle.getAttribute('aria-controls')]).toEqual(['Hide preview', 'true', side.id])
    const card = document.querySelector('.home-example-player')!
    click(win, toggle)
    expect([card.hasAttribute('data-preview-hidden'), win.localStorage.getItem('libtmux-docs.core-player-preview')]).toEqual([true, 'hidden'])
    expect([toggle.getAttribute('aria-label'), toggle.getAttribute('aria-expanded')]).toEqual(['Show preview', 'false'])
    click(win, toggle)
    expect([card.hasAttribute('data-preview-hidden'), win.localStorage.getItem('libtmux-docs.core-player-preview')]).toEqual([false, null])
    expect([toggle.getAttribute('aria-label'), toggle.getAttribute('aria-expanded')]).toEqual(['Hide preview', 'true'])
    click(win, document.querySelector('[data-action="forward"]')!)
    expect(count(document), 'stepping still works with the preview hidden').toMatch(/^1\//)
  })

  it('draws a hidden preview from the first paint at 36rem and wider, and keeps the stage height: the sheet and ThemeScript agree on the choice', () => {
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    expect(css, 'below 36rem a stored choice never hides the payoff').toMatch(/@container core-player \(width >= 36rem\) \{\s*\.home-example-player\[data-preview-hidden\] > \.home-example-stage > \.core-player__side,\s*html\[data-core-preview\] \.home-example-player:not\(\[data-live\]\) > \.home-example-stage > \.core-player__side \{\s*display: none;/)
    expect(css, 'the wide stage takes one column and keeps its height').toMatch(/@container core-player \(min-width: 44rem\) \{\s*:is\(\.home-example-player\[data-preview-hidden\][^{]*\.home-example-stage \{\s*grid-template-columns: minmax\(0, 1fr\);/)
    const controls = readFileSync(new URL('../src/styles/mcp-replay.css', import.meta.url), 'utf8')
    expect(controls, 'and no Hide preview button below 36rem').toMatch(/@container \(width < 36rem\) \{[^@]*\.mcp-replay__button\[data-action='preview'\] \{\s*display: none;/)
    const theme = readFileSync(new URL('../src/components/ThemeScript.astro', import.meta.url), 'utf8')
    expect(theme).toContain("['libtmux-docs.core-player-preview', 'data-core-preview']")
    expect(theme).toContain("['libtmux-docs.replay-preview', 'data-replay-preview']")
    expect(theme, 'a swapped page is resolved too').toContain('window.__applyPlayerPreviews?.()')
  })

  it('reserves the second row before the controls arrive, only when the player runs', () => {
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    expect(css).toMatch(/html\[data-js\] \.home-example-player \{\s*grid-template-rows: auto minmax\(var\(--mcp-bar\), auto\);/)
    expect(css).toMatch(/^\.home-example-player > \[data-controls\] \{\s*grid-row: 2;/m)
    const stacked = css.match(/@container core-player \(width < 37\.5rem\) \{\s*html\[data-js\] \.home-example-player:not\(:has\(> \[data-controls\]\)\)::before \{([^}]+)\}/)?.[1]
    expect(stacked, 'reserve both touch rows before the controls arrive').toContain('grid-area: 2 / 1;')
    expect(stacked, 'the empty row stays invisible as the code above it loads').toContain('visibility: hidden;')
    expect(stacked).toContain('height: calc(var(--mcp-edge) + 2 * var(--mcp-inset-block) + var(--mcp-button) + var(--touch-target));')
  })

  it('stands the code beside the side at the short stage on a short landscape screen, and hides Back to top there', () => {
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    expect(css).toMatch(/@media \(height < 30rem\) \{\s*@container core-player \(width >= 30rem\) \{\s*\.home-example-player > \.home-example-stage \{\s*grid-row: 1;\s*grid-template-columns: minmax\(0, 1fr\) min\(19\.5rem, 45%\);\s*grid-template-rows: minmax\(0, 1fr\);\s*height: var\(--player-stage-short\);/)
    const global = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8')
    expect(global).toMatch(/@media \(height < 30rem\) \{\s*html:has\(:is\(\.home-example-player, \.mcp-replay\)\) #back-to-top \{\s*display: none;/)
  })

  it('uses the replay\'s keys on the stage, on a control and on the rail, and no other key', async () => {
    const { document, win } = await mount({ run: true })
    const stage = document.querySelector('.home-example-stage')!
    const calls = (await recorded()).capability.steps.length - 1
    key(win, stage, 'Home')
    key(win, stage, 'ArrowRight')
    expect(count(document)).toBe(`1/${calls}`)
    key(win, document.querySelector('[data-action="forward"]')!, 'ArrowRight')
    expect(count(document)).toBe(`2/${calls}`)
    key(win, document.querySelector('[data-track]')!, 'ArrowUp')
    expect(count(document), 'the slider also takes Up').toBe(`3/${calls}`)
    key(win, stage, 'End')
    expect(count(document)).toBe(`${calls}/${calls}`)
    key(win, document.querySelector('.core-commands')!, 'Home')
    expect(count(document), 'a key meant for a list being scrolled is left alone').toBe(`${calls}/${calls}`)
  })

  it('draws no emoji, and keeps the page\'s own tokens', () => {
    const emoji = /[\p{Extended_Pictographic}⏩-⏺▶◀⛶️⃣]/u
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    for (const source of [component, css]) expect(source.match(emoji)).toBeNull()
    expect(css.match(/#[0-9a-fA-F]{3,8}\b/g), 'colours come from the site\'s tokens').toBeNull()
    expect(css).toMatch(/color-mix\(in srgb, var\(--text-color\)/)
    expect(css, 'a tint marks the current call, not a bar on its edge').not.toMatch(/\.ec-line[^{]*\{[^}]*border-inline-start/)
  })

  it('draws a bead in three states at full opacity, in the players\' one accent, and never a line bar (record 0079)', () => {
    const css = readFileSync(new URL('../src/styles/core-player.css', import.meta.url), 'utf8')
    expect(css, 'upcoming: a 7px hollow ring').toMatch(/\.expressive-code \.core-step::before \{[^}]*width: var\(--core-bead\);\s*height: var\(--core-bead\);\s*border: 1\.5px solid var\(--color-muted\);/)
    expect(css, 'visited: a muted dot').toMatch(/\.core-step\.is-visited::before \{\s*background: var\(--color-muted\);/)
    expect(css, 'current: a 9px accent dot with a 25% halo').toMatch(/\.core-step\.is-current::before,[^{]*\{\s*width: var\(--core-bead-lit\);\s*height: var\(--core-bead-lit\);\s*border-color: var\(--player-accent\);\s*background: var\(--player-accent\);\s*box-shadow: 0 0 0 3px color-mix\(in srgb, var\(--player-accent\) 25%, transparent\);/)
    expect(css, 'the opening step at rest: a 9px accent ring').toMatch(/\.core-step\.is-rest::before \{\s*width: var\(--core-bead-lit\);\s*height: var\(--core-bead-lit\);\s*border-color: var\(--player-accent\);/)
    expect(css, 'no state fades a bead').not.toMatch(/\.core-step[^{]*::before \{[^}]*opacity: 0\./)
    expect(css, 'no inset hairline behind the border bead').not.toMatch(/\.ec-line\.is-current\.is-pinned/)
  })
})

/** A port's quickstart recording, as its landing page plays it. */
const quickstartOf = async (port: string) => (await playableCapability(port, 'typed-graph', homeProgram(QUICKSTARTS[port]!.complete!, 'full')))!.capability
const stepNamed = (capability: Awaited<ReturnType<typeof quickstartOf>>, label: string) => {
  const index = capability.steps.findIndex((step) => step.label === label)
  return { step: capability.steps[index]!, before: index === 0 ? capability.tmuxBefore : capability.steps[index - 1]!.tmux, index }
}

describe('what a call changed in tmux', () => {
  it('names a window made in the background and the pane a split adds, and marks only those', async () => {
    const lua = await quickstartOf('lua')
    const made = stepNamed(lua, 'Session:new_window')
    const window = tmuxChanges(made.before, made.step.tmux)
    expect(window.phrases).toEqual(['added window 1:logs'])
    expect(window.marks).toEqual({ windows: ['@1'], panes: [], labels: [], sessions: [] })
    const split = stepNamed(lua, 'Pane:split')
    const pane = tmuxChanges(split.before, split.step.tmux)
    expect(pane.phrases).toEqual(['added pane %1 to window 0:editor'])
    expect(pane.marks).toEqual({ windows: [], panes: ['%1'], labels: [], sessions: [] })
  })

  it('folds a new session\'s first window into the session, and names a renamed session on its windows', async () => {
    const lua = await quickstartOf('lua')
    const started = stepNamed(lua, 'Server:new_session')
    const session = tmuxChanges(started.before, started.step.tmux)
    expect(session.phrases).toEqual(['added session demo'])
    expect(session.marks.windows).toEqual(['@0'])
    const go = (await coreRecordingFor('go'))!.capabilities.watch!
    const renamed = stepNamed(go, 'Session.Rename')
    expect(tmuxChanges(renamed.before, renamed.step.tmux)).toEqual({ marks: { windows: [], panes: [], labels: [], sessions: ['$0'] }, phrases: ['renamed session libtmux-control to control-example'] })
  })

  it('names nothing for a state that did not change, and a closed window only while its session lives', async () => {
    const lua = await quickstartOf('lua')
    const same = stepNamed(lua, 'Pane:send_keys')
    expect(tmuxChanges(same.before, same.step.tmux)).toEqual({ marks: { windows: [], panes: [], labels: [], sessions: [] }, phrases: [] })
    const go = (await coreRecordingFor('go'))!.capabilities['run-applications']!
    // The first Wait is the one for the program Kill stopped, and it removes that program's window.
    const streamed = stepNamed(go, 'Running.Wait')
    expect(tmuxChanges(streamed.before, streamed.step.tmux).phrases).toEqual(['closed window 1:cat'])
    const killed = stepNamed(go, 'Session.Kill')
    expect(tmuxChanges(killed.before, killed.step.tmux).phrases, 'the session takes its windows with it').toEqual(['closed session libtmux-run'])
  })
})

describe('what a call changed in a window linked more than once', () => {
  const layout = 'a1b2,80x24,0,0,0'
  const link = (session: string, index: number, over: object = {}) => ({ session, id: '@0', index, name: 'editor', active: false, layout, ...over })
  const state = (windows: object[], sessions = [{ id: '$0', name: 'demo' }]) => ({ sessions, windows, panes: [{ window: '@0', id: '%0', command: 'cat', left: 0, top: 0, width: 80, height: 24, active: true }] }) as never

  it('names a link made into the same session or another, and one removed, and marks the window\'s label', () => {
    const one = state([link('$0', 0, { active: true })])
    const twice = state([link('$0', 0, { active: true }), link('$0', 4)])
    expect(tmuxChanges(one, twice)).toEqual({ marks: { windows: [], panes: [], labels: ['@0'], sessions: [] }, phrases: ['linked window 4:editor'] })
    expect(tmuxChanges(twice, one)).toEqual({ marks: { windows: [], panes: [], labels: ['@0'], sessions: [] }, phrases: ['unlinked window 4:editor'] })
    const sessions = [{ id: '$0', name: 'demo' }, { id: '$1', name: 'other' }]
    const own = { session: '$1', id: '@1', index: 0, name: 'home', active: true, layout }
    const crossed = { sessions, windows: [link('$0', 0, { active: true }), own, link('$1', 7)], panes: [{ window: '@0', id: '%0', command: 'cat', left: 0, top: 0, width: 80, height: 24, active: true }, { window: '@1', id: '%1', command: 'cat', left: 0, top: 0, width: 80, height: 24, active: true }] } as never
    const before = { sessions, windows: [link('$0', 0, { active: true }), own], panes: (crossed as { panes: object[] }).panes } as never
    expect(tmuxChanges(before, crossed).phrases).toEqual(['linked window other:7:editor'])
  })

  it('names a rename once, and a window made active in one link', () => {
    const before = state([link('$0', 0, { active: true }), link('$0', 4)])
    expect(tmuxChanges(before, state([link('$0', 0, { name: 'api', active: true }), link('$0', 4, { name: 'api' })])).phrases).toEqual(['renamed window 0:editor to 0:api'])
    expect(tmuxChanges(before, state([link('$0', 0), link('$0', 4, { active: true })])).phrases).toEqual(['selected window 4:editor'])
  })
})

describe('what a call did to its panes\' contents', () => {
  it('reads the keys a call sent and the text tmux returned for a pane', async () => {
    const lua = await quickstartOf('lua')
    expect(paneActivity(stepNamed(lua, 'Pane:send_text').step)).toEqual({ typed: ['%1'], ran: [], reads: [] })
    const read = paneActivity(stepNamed(lua, 'Pane:wait_for_text').step).reads
    expect(read.map((entry) => entry.pane)).toEqual(['%1'])
    expect(read[0]!.text).toContain('hello from tmux')
    expect(read[0]!.text, 'trailing blank rows are not text').not.toMatch(/\s$/)
  })

  it('takes no capture that starts below the top of the screen for what a pane shows', () => {
    // No recording holds one now that F#'s quickstart has no Pane.run, so the step is made here.
    const capture = (flags: string, stdout: string) => ({ role: 'command', tmux: `capture-pane -t %0 -p ${flags}`, stdout, stderr: '', exit: 0 })
    const step = { commands: [capture('-S 0', 'the whole screen\n'), capture('-S 2', 'part of it\n')] } as unknown as Parameters<typeof paneActivity>[0]
    expect(paneActivity(step).reads).toEqual([{ pane: '%0', text: 'the whole screen' }])
  })

  it('names the panes a call typed into and read, but not a pane it removed again', async () => {
    const fsharp = await quickstartOf('fsharp')
    const sent = stepNamed(fsharp, 'Pane.sendAndWait')
    expect(stepChanges(sent.step, sent.before)).toEqual({ marks: { windows: [], panes: ['%1'], labels: [], sessions: [] }, phrases: ['sent keys to pane %1', 'read pane %1'] })
    const go = (await coreRecordingFor('go'))!.capabilities['run-applications']!
    const ran = stepNamed(go, 'Session.RunProgram')
    expect(paneActivity(ran.step).ran, 'RunProgram respawned the pane of the window it held').toEqual(['%1'])
    expect(stepChanges(ran.step, ran.before).phrases, 'that window was gone when Run returned').toEqual([])
    expect(stepNote(ran.step, ran.before)).toMatch(/: unchanged\. tmux held window @1/)
  })

  it('draws each pane with the text tmux last returned for it, from the call that read it on', async () => {
    const fsharp = await quickstartOf('fsharp')
    const frames = coreFrames(fsharp)
    const sent = stepNamed(fsharp, 'Pane.sendAndWait').index
    const paneIn = (frame: number) => frames[frame]!.sessions.flatMap((session) => session.windows).flatMap((window) => window.panes).find((pane) => pane.id === '%1')!
    expect(paneIn(sent).output, 'nothing read before it').toBeUndefined()
    expect(paneIn(sent + 1).output).toContain('hello from tmux')
    expect(paneIn(sent + 2).output, 'kept by the next call').toContain('hello from tmux')
  })
})

describe('the drawing an attached client sees', () => {
  const template = loadAstroTemplate('components/core/CorePlayer.astro', { real: PARTS, modules: { 'astro-expressive-code/components': { Code } } })
  const screen = loadAstroTemplate('components/replay/TmuxScreen.astro')
  const windows: Window[] = []
  afterEach(async () => { for (const win of windows.splice(0)) await win.happyDOM.abort() })
  const page = async (html: string, url = 'https://libtmux.org/lua/') => {
    const win = new Window({ url })
    windows.push(win)
    win.document.body.innerHTML = html
    return { win, document: win.document as unknown as Document }
  }
  const text = (elements: Iterable<Element>) => [...elements].map((element) => element.textContent)
  // What a frame's screen shows: the window drawn, and the status line's visible parts.
  const visible = (frame: Element) => ({
    views: [...frame.querySelectorAll<HTMLElement>('[data-view]')].filter((view) => !view.hidden).map((view) => view.dataset.view),
    windows: text([...frame.querySelectorAll<HTMLElement>('.mcp-client__session')].filter((group) => !group.hidden).flatMap((group) => [...group.querySelectorAll('.mcp-tmux__window')])),
    sessions: text([...frame.querySelectorAll<HTMLElement>('.mcp-client__session')].filter((group) => !group.hidden).flatMap((group) => [...group.querySelectorAll('.mcp-tmux__session')])),
    others: text([...frame.querySelectorAll<HTMLElement>('.mcp-client__other')].filter((other) => !other.hidden)),
  })

  it('shows the window the session is on, a window made in the background as a label, and one status line in every frame', async () => {
    const recording = (await coreRecordingFor('lua'))!
    const capability = await quickstartOf('lua')
    const { document } = await page(await renderAstroTemplate(await template, { props: { port: 'lua', language: 'Lua', example: QUICKSTARTS.lua!.complete!, recording, capability } }))
    const frame = (index: number) => document.querySelector(`[data-frame="${index}"]`)!
    const made = stepNamed(capability, 'Session:new_window').index + 1
    expect(visible(frame(made))).toEqual({ views: ['$0/@0'], windows: ['0:editor*', '1:logs'], sessions: ['[demo]'], others: [] })
    expect(text(frame(made).querySelectorAll('.mcp-tmux__window.is-changed')), 'the new window is marked in the status line').toEqual(['1:logs'])
    expect(text(frame(made).querySelectorAll('.mcp-tmux__window.is-current'))).toEqual(['0:editor*'])
    expect(frame(made).querySelectorAll('[data-view]'), 'every window is drawn, the others hidden').toHaveLength(2)
    expect(frame(made).querySelector('.mcp-tile.is-new')!.getAttribute('data-view'), 'the new window is outlined where it is drawn').toBe('$0/@1')
    const split = stepNamed(capability, 'Pane:split').index + 1
    expect(text(frame(split).querySelectorAll('[data-view]:not([hidden]) .mcp-tile__pane.is-changed .mcp-pane__id'))).toEqual(['%1 sh'])
    expect(frame(split).querySelectorAll('.mcp-tmux__window.is-changed'), 'a change on screen needs no flag').toHaveLength(0)
    // Every frame keeps one status line or the placeholder of the same size, so a frame is as tall as the next.
    const frames = [...document.querySelectorAll('.mcp-frame')]
    expect(frames.every((each) => each.querySelectorAll('.mcp-client__status').length + each.querySelectorAll('.mcp-tmux__screen--placeholder').length === 1)).toBe(true)
    expect(frame(0).querySelector('[data-view]'), 'no server, no windows').toBeNull()
  })

  it('titles each line a pane shows with the whole line, so a line cut with an ellipsis can be read in full', async () => {
    const recording = (await coreRecordingFor('lua'))!
    const capability = await quickstartOf('lua')
    const { document } = await page(await renderAstroTemplate(await template, { props: { port: 'lua', language: 'Lua', example: QUICKSTARTS.lua!.complete!, recording, capability } }))
    const lines = [...document.querySelectorAll('.mcp-tile__pane .mcp-pane__text > span')]
    expect(lines.length, 'a frame of the recording shows pane text').toBeGreaterThan(0)
    for (const line of lines) expect(line.getAttribute('title')).toBe(line.textContent)
  })

  it('lets two panes meet at the line tmux draws between them', async () => {
    const recording = (await coreRecordingFor('lua'))!
    const capability = await quickstartOf('lua')
    const { document } = await page(await renderAstroTemplate(await template, { props: { port: 'lua', language: 'Lua', example: QUICKSTARTS.lua!.complete!, recording, capability } }))
    const split = document.querySelector(`[data-frame="${stepNamed(capability, 'Pane:split').index + 1}"]`)!
    const [left, right] = [...split.querySelectorAll<HTMLElement>('[data-view]:not([hidden]) .mcp-tile__pane')].map((pane) => ({ left: parseFloat(pane.style.left), width: parseFloat(pane.style.width) }))
    expect(left!.left).toBe(0)
    expect(right!.left).toBeCloseTo(left!.left + left!.width, 6)
    expect(right!.left + right!.width).toBeCloseTo(100, 6)
  })

  it('moves the view with a selection, marks the window selected, and keeps a split\'s active pane bold', async () => {
    const { recording, capability } = await recorded()
    const { document } = await page(await renderAstroTemplate(await template, { props: { port: 'go', language: 'Go', example, recording, capability } }), 'https://libtmux.org/go/')
    const frame = (id: string) => document.querySelector(`[data-frame="${capability.steps.findIndex((step) => step.id === id) + 1}"]`)!
    const active = (id: string) => text(frame(id).querySelectorAll('[data-view]:not([hidden]) .mcp-tile__pane.is-active .mcp-pane__id'))
    expect(active('split'), 'the split keeps the pane it split active').toEqual(['%0 sh'])
    expect(active('select-pane')).toEqual(['%1 sh'])
    expect(text(frame('select-pane').querySelectorAll('[data-view]:not([hidden]) .mcp-tile__pane.is-changed .mcp-pane__id'))).toEqual(['%1 sh'])
    expect(visible(frame('select-window')).windows).toEqual(['0:editor', '1:logs*'])
    expect(visible(frame('select-window')).views).toEqual(['$0/@1'])
    expect(text(frame('select-window').querySelectorAll('.mcp-tmux__window.is-changed'))).toEqual(['1:logs*'])
    expect(frame('new-session').querySelectorAll('.mcp-tile__pane.is-active'), 'a window of one pane needs no mark').toHaveLength(0)
    const placeholder = (selector: string) => document.querySelector(`${selector} .mcp-tmux__screen--placeholder`)?.textContent?.trim()
    expect(placeholder('[data-frame="0"]')).toBe('No tmux server yet')
    expect(placeholder(`[data-frame="${capability.steps.length}"]`)).toBe('No sessions')
    expect(document.querySelectorAll('.mcp-tmux__screen--placeholder'), 'before the first call, after NewServer, and after Kill').toHaveLength(3)
  })

  // No recorded program makes a second session, so this frame is written by hand: three sessions, listed out of id order.
  const pane = (id: string) => ({ id, command: 'sh', left: 0, top: 0, width: 80, height: 24, active: true })
  const sessions = {
    done: 3,
    sessions: [
      { id: '$2', name: 'build', windows: [{ id: '@2', index: 0, name: 'make', active: true, panes: [pane('%2')] }] },
      { id: '$0', name: 'demo', windows: [{ id: '@0', index: 0, name: 'editor', active: true, panes: [pane('%0')] }, { id: '@3', index: 1, name: 'logs', active: false, panes: [pane('%3')] }] },
      { id: '$1', name: 'scratch', windows: [{ id: '@1', index: 0, name: 'sh', active: true, panes: [pane('%1')] }] },
    ],
  }

  it('stays on the oldest session, and names every other session at the status line\'s end', async () => {
    const { document } = await page(await renderAstroTemplate(await screen, { props: { frame: sessions, hadSessions: true, client: true, marks: { windows: ['@2'], panes: ['%2'], labels: [], sessions: [] } } }))
    const root = document.querySelector('.mcp-tmux')!
    expect(root.getAttribute('data-client-view')).toBe('$0/@0')
    expect(visible(root)).toEqual({ views: ['$0/@0'], windows: ['0:editor*', '1:logs'], sessions: ['[demo]'], others: ['build', 'scratch'] })
    expect(text(root.querySelectorAll('.mcp-client__other.is-changed')), 'a session the call added a window to is marked').toEqual(['build'])
    expect(root.querySelectorAll('[data-view]')).toHaveLength(4)
  })

  it('shows a window or a session a button names until it is reset, and says when the view is not the client\'s', async () => {
    const { win, document } = await page(await renderAstroTemplate(await screen, { props: { frame: sessions, hadSessions: true, client: true } }))
    const { bindClientViews } = await import('../src/lib/replay-player')
    const root = document.querySelector<HTMLElement>('.mcp-tmux')!
    const views = bindClientViews(document.body as unknown as HTMLElement)
    const press = (selector: string) => document.querySelector(selector)!.dispatchEvent(new win.MouseEvent('click', { bubbles: true }) as unknown as Event)
    press('.mcp-tmux__window[data-show="$0/@3"]')
    expect(visible(root)).toEqual({ views: ['$0/@3'], windows: ['0:editor*', '1:logs'], sessions: ['[demo]'], others: ['build', 'scratch'] })
    expect(text(root.querySelectorAll('.mcp-tmux__window.is-current')), 'the shown window is current in the status line, the * stays').toEqual(['1:logs'])
    expect(root.classList.contains('is-peeking')).toBe(true)
    press('.mcp-client__other[data-show="$2/@2"]')
    expect(visible(root)).toEqual({ views: ['$2/@2'], windows: ['0:make*'], sessions: ['[build]'], others: ['demo', 'scratch'] })
    views.reset()
    expect(visible(root)).toEqual({ views: ['$0/@0'], windows: ['0:editor*', '1:logs'], sessions: ['[demo]'], others: ['build', 'scratch'] })
    expect(root.classList.contains('is-peeking')).toBe(false)
  })
})

describe('the variant toggles of the other hosts of HomeExample', () => {
  const template = loadAstroTemplate('components/HomeExample.astro', { modules: { 'astro-expressive-code/components': { Code } } })
  const render = async (props: Record<string, unknown>) => {
    const win = new Window({ url: 'https://libtmux.org/' })
    win.document.body.innerHTML = await renderAstroTemplate(await template, { props: { port: 'go', language: 'Go', example, ...props } })
    return win.document as unknown as Document
  }

  it('puts them under the code of the homepage example and of a fixed example, with the heading left to the title alone', async () => {
    for (const props of [{}, { heading: false, fixed: true }]) {
      const document = await render(props)
      const panel = document.querySelector('.home-example-code')!
      expect(panel.lastElementChild, JSON.stringify(props)).toBe(document.querySelector('.home-example-toolbar'))
      expect(panel.querySelectorAll('.home-example-view')).toHaveLength(4)
      expect(document.querySelector('.home-example-heading .home-example-options')).toBeNull()
      expect(document.querySelector('pre')!.closest('.home-example-toolbar')).toBeNull()
    }
    const document = await render({ heading: false })
    expect(document.querySelector('.home-example-heading'), 'a block with no title and no hint has no empty row above it').toBeNull()
    expect((await render({})).querySelector('.home-example-heading h2')!.textContent).toBe('Start with Go')
  })

  it('keeps the frame\'s own copy button on the programs that no player draws over', async () => {
    const document = await render({})
    for (const frame of document.querySelectorAll('[data-home-view] .expressive-code')) expect(frame.getAttribute('data-meta')).toBe('')
  })

  it('draws no toolbar for a program with one view', async () => {
    const document = await render({ options: false, views: ['concise'] })
    expect(document.querySelector('.home-example-toolbar')).toBeNull()
    expect(document.querySelector('[data-example-errors]')).toBeNull()
  })
})

describe('the room a layout leaves for hanging markers and numbers (record 0058)', () => {
  const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

  it('states the margin the docs shell leaves left of its frames: the page gutter, then the gap beside the sidebar', () => {
    const css = read('styles/global.css')
    expect(css).toMatch(/\.docs-shell \{[^}]*--code-hang-room: 1rem;/)
    expect(css, 'from lg, where the sidebar sits 2rem away (lg:gap-8)').toMatch(/@media \(min-width: 64rem\) \{[^}]*\.docs-shell \{[^}]*--code-hang-room: 2rem;/)
    expect(read('layouts/DocsLayout.astro')).toMatch(/class:list=\{\['docs-shell mx-auto flex w-full min-w-0 max-w-\[var\(--content-max\)\] flex-1 gap-5 lg:gap-8 px-4 py-6 lg:px-5'/)
  })

  it('keeps the player flush with headings while holding the inset step strip within compact bounds', () => {
    const css = read('styles/core-player.css')
    const rem = (name: string) => Number(new RegExp(`--${name}: ([\\d.]+)rem`).exec(css)![1])
    expect(rem('gutter-w')).toBeLessThanOrEqual(1)
    expect(css).not.toMatch(/\.home-example-player \{[^}]*margin-inline-start:\s*max\(/)
    expect(read('styles/global.css')).toMatch(/@media \(min-width: 64rem\) \{[^}]*\.docs-shell \{[^}]*--code-hang-room: 2rem;/)
  })

  it('states the room of the home page: its page padding, then 2rem from 64rem', () => {
    const css = read('styles/global.css')
    expect(css).toMatch(/\.home-page \{[^}]*--code-hang-room: 1rem;/)
    expect(css).toMatch(/@media \(min-width: 40rem\) \{[^}]*\.home-page \{[^}]*--code-hang-room: 1\.5rem;/)
    expect(css).toMatch(/@media \(min-width: 64rem\) \{[^}]*\.home-page \{[^}]*--code-hang-room: 2rem;/)
    expect(read('pages/index.astro')).toMatch(/<main class="home-page mx-auto max-w-\[92\.5rem\] px-4 py-5 sm:px-6 lg:px-8"[^>]*>/)
  })
})
