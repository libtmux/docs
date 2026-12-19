import { describe, expect, it } from 'vitest'
import { apisUsed, callHref, CORE_APIS, MAX_APIS, typeText } from '../src/lib/core-apis'
import { withoutLiterals } from '../src/lib/example-syntax'
import { coreShowcase } from '../src/lib/core-showcase'
import { coreRecordingFor } from '../src/lib/core-player'
import { portCapabilities, type CapabilityTable } from '../src/lib/core-capabilities'
import { API_MODELS } from '../src/lib/api-models'
import { QUICKSTARTS, homeProgram } from '../src/lib/quickstarts'
import TABLE from '../src/data/core-capabilities.json'
import SOURCES from '../src/data/example-sources.json'
import type { CachedSource } from '../src/lib/example-source'
import type { ApiModel } from '@libtmux/api-model/reference'
import NATIVE_RUST from './fixtures/rust-native-core-apis.json'

const capabilityPorts = Object.keys(TABLE).filter((port) => portCapabilities(port, TABLE as CapabilityTable, SOURCES as Record<string, CachedSource>, API_MODELS[port]?.revision).length > 0)
const showcasePorts = [...new Set([...capabilityPorts,
  ...Object.keys(QUICKSTARTS).filter((port) => CORE_APIS[port] !== undefined)])]

const programs = (port: string): Record<string, string> => {
  const selected = coreShowcase(port)
  return {
    ...(selected.quickstart ? { [selected.capability.id]: homeProgram(selected.quickstart, 'full') } : {}),
    ...Object.fromEntries(selected.programs.map((item) => [item.id, item.code])),
  }
}

describe('the APIs a showcase example uses', () => {
  it.each(['typed-graph', 'create-windows', 'send-keys'])('resolves the native Rust %s program against extracted declarations', (id) => {
    const release = API_MODELS.rs!
    try {
      API_MODELS.rs = { port: 'rs', revision: NATIVE_RUST.revision, symbols: NATIVE_RUST.symbols } as unknown as ApiModel
      const code = NATIVE_RUST.programs[id as keyof typeof NATIVE_RUST.programs]?.code ?? programs('rs')[id]!
      const bindings = CORE_APIS.rs![id]!
      const used = apisUsed('rs', bindings, code, 'latest', `rs/${id}`)
      expect(used.shown.length + used.more).toBe(bindings.length)
      expect(used.shown.every((item) => /^libtmux(?:_core|\.tokio)\./.test(item.id))).toBe(true)
      expect(used.shown.every((item) => item.href.includes(`/rs/latest/reference/${item.id.replaceAll('.', '-').toLowerCase()}/`))).toBe(true)
    } finally {
      API_MODELS.rs = release
    }
  })

  it('refuses a missing Tokio owner while its blocking namesake exists', () => {
    const release = API_MODELS.rs!
    try {
      API_MODELS.rs = {
        port: 'rs', revision: NATIVE_RUST.revision,
        symbols: NATIVE_RUST.symbols.filter((symbol) => symbol.publicId !== 'libtmux.tokio.Server'),
      } as unknown as ApiModel
      expect(() => apisUsed('rs', CORE_APIS.rs!['send-keys']!, NATIVE_RUST.programs['send-keys'].code, 'latest'))
        .toThrow(/not in the rs API model/)
    } finally {
      API_MODELS.rs = release
    }
  })

  it.each(['typed-graph', 'create-windows', 'send-keys'])('keeps the released Rust %s names bound to their release model', (id) => {
    const previous = API_MODELS.rs!
    const model = NATIVE_RUST.release
    try {
      API_MODELS.rs = { port: 'rs', revision: model.revision, symbols: model.symbols } as unknown as ApiModel
      expect(QUICKSTARTS.rs!.complete!.sourceRevision).toBe(model.revision)
      const code = model.programs[id as keyof typeof model.programs]?.code ?? programs('rs')[id]!
      const used = apisUsed('rs', CORE_APIS.rs![id]!, code, '0.4.7', `rs/${id}`)
      expect(used.shown.length + used.more).toBe(CORE_APIS.rs![id]!.length)
      expect(used.shown.every((item) => item.href.startsWith('/rs/0.4.7/reference/'))).toBe(true)
      // The release shares the native layout: shared types under libtmux_core, the client under libtmux::tokio.
      expect(used.shown.every((item) => /^libtmux(?:_core|\.tokio)\./.test(item.id))).toBe(true)
    } finally { API_MODELS.rs = previous }
  })

  it('binds each explicit native Rust spelling to its source-declared alias', () => {
    for (const bindings of Object.values(CORE_APIS.rs!)) for (const binding of bindings) {
      if (typeof binding === 'string') continue
      for (const choice of binding) if (typeof choice !== 'string') {
        expect(NATIVE_RUST.aliases[choice.alias as keyof typeof NATIVE_RUST.aliases]).toBe(choice.id)
      }
    }
  })

  it('checks the spelling of the selected model choice without borrowing another choice', () => {
    const previous = API_MODELS.rs!
    const choices = [[{ id: 'libtmux_core.SplitPane', alias: 'libtmux.tokio.SplitOptions' }, 'window.SplitOptions']] as const
    try {
      API_MODELS.rs = { port: 'rs', revision: NATIVE_RUST.revision, symbols: NATIVE_RUST.symbols } as unknown as ApiModel
      expect(apisUsed('rs', choices, 'use libtmux::tokio::SplitOptions;', 'latest').shown[0])
        .toMatchObject({ id: 'libtmux_core.SplitPane', label: 'SplitOptions' })
      expect(() => apisUsed('rs', choices, 'use libtmux_core::SplitPane;', 'latest')).toThrow(/never uses SplitOptions/)
      API_MODELS.rs = { port: 'rs', revision: NATIVE_RUST.release.revision, symbols: NATIVE_RUST.release.symbols } as unknown as ApiModel
      expect(apisUsed('rs', choices, 'use libtmux::tokio::SplitOptions;', '0.4.7').shown[0]?.id).toBe('libtmux_core.SplitPane')
      expect(() => apisUsed('rs', choices, 'use libtmux_core::SplitPane;', '0.4.7')).toThrow(/never uses SplitOptions/)
    } finally { API_MODELS.rs = previous }
  })

  it('prefers the canonical Rust ID and refuses the retired window owner', () => {
    const release = API_MODELS.rs!
    try {
      API_MODELS.rs = {
        port: 'rs', revision: NATIVE_RUST.revision,
        symbols: [...NATIVE_RUST.symbols, NATIVE_RUST.retired.symbols.find((symbol) => symbol.id === 'server.Server')!],
      } as unknown as ApiModel
      expect(apisUsed('rs', [['libtmux.tokio.Server', 'server.Server']], 'use libtmux::tokio::Server;', 'latest').shown[0]?.id)
        .toBe('libtmux.tokio.Server')
      expect(() => apisUsed('rs', ['window.Window.select'], 'logs.select().await?;', 'latest'))
        .toThrow(/not in the rs API model/)
    } finally {
      API_MODELS.rs = release
    }
  })

  it('has a list for every example the showcase shows, and none for another', () => {
    // Capability entries require API maps; fallback quickstarts may declare their own.
    expect(showcasePorts).toEqual(expect.arrayContaining(['rs', 'ruby', 'go']))
    for (const port of showcasePorts) expect(Object.keys(CORE_APIS[port] ?? {}).sort(), port).toEqual(Object.keys(programs(port)).sort())
    expect(Object.keys(CORE_APIS).sort()).toEqual([...showcasePorts].sort())
  })

  const cases = Object.entries(CORE_APIS).flatMap(([port, list]) => Object.entries(list).map(([id, ids]) => [`${port}/${id}`, port, id, ids] as const))
  it.each(cases)('resolves every symbol %s names, uses it in the program and links the reference', (name, port, id, ids) => {
    const code = programs(port)[id]!
    const used = apisUsed(port, ids, code, 'latest', name)
    expect(used.shown.length + used.more).toBe(ids.length)
    expect(used.shown.length).toBeLessThanOrEqual(MAX_APIS)
    expect(used.shown.map((item) => item.at)).toEqual([...used.shown.map((item) => item.at)].sort((a, b) => a - b))
    for (const item of used.shown) expect(item.href, item.id).toContain(`/${port}/latest/reference/`)
    expect(used.moreHref).toBe(`/${port}/latest/reference/`)
  })

  it('selects the pinned navigation program when the quickstart uses an older library', () => {
    const port = 'ocaml'
    const graph = (TABLE as CapabilityTable)[port]!['typed-graph']!
    const revision = API_MODELS[port]!.revision
    const select = (entry: typeof graph) => coreShowcase(port, { [port]: { 'typed-graph': entry } })

    const unpinned = { ...graph }
    delete unpinned.revision
    const fallback = select(unpinned)
    expect(fallback.quickstart).toBe(QUICKSTARTS[port]!.complete)
    expect(fallback.programs).toEqual([])

    const selected = select({ ...graph, revision })
    expect(selected.quickstart).toBeUndefined()
    expect(selected.programs.map((item) => item.file)).toEqual([graph.file])
  })

  it('lists the Rust quickstart symbols in order of first use', () => {
    const used = apisUsed('rs', CORE_APIS.rs!['typed-graph']!, programs('rs')['typed-graph']!, 'latest')
    expect(used.shown.map((item) => item.label)).toEqual([
      'PaneWait', 'Server', 'SplitDirection', 'SplitOptions', 'Server::new_session', 'Server::inspect_session', 'Session::active_window', 'Window::rename', 'Window::active_pane', 'Pane::split',
    ])
    expect(used.more).toBe(19)
  })

  it.each([
    '-- Tmux.renameSession server ref "unused"\nmain = pure ()',
    '{- outer {- nested -} Tmux.renameSession server ref "unused" -}\nmain = pure ()',
  ])('excludes Haskell comments from API usage', (code) => {
    expect(() => apisUsed('haskell', ['LibTmux.Server#v:renameSession'], code, 'latest'))
      .toThrow(/never uses renameSession/)
  })

  it('counts a use, not a mention in a comment or a string, and a call by its qualified form', () => {
    const real = programs('rs')['typed-graph']!
    // The name only in a comment, or only in a string.
    expect(() => apisUsed('rs', ['pane.Pane.wait_until'], '// wait_until is not called here\nfn main() {}\n', 'latest')).toThrow(/never uses wait_until/)
    expect(() => apisUsed('rs', ['pane.Pane.wait_until'], 'fn main() { println!("wait_until"); }', 'latest')).toThrow(/never uses wait_until/)
    expect(() => apisUsed('rs', ['pane.Pane.wait_until'], '/* pane.wait_until(x) */ fn main() {}', 'latest')).toThrow(/never uses wait_until/)
    // A method needs its call form: a bare word of the same name is another thing.
    expect(() => apisUsed('rs', ['pane.Pane.capture'], 'fn main() { let capture = 1; }', 'latest')).toThrow(/never uses capture/)
    expect(apisUsed('rs', ['pane.Pane.capture'], 'fn main() { pane.capture().await; }', 'latest').shown).toHaveLength(1)
    expect(apisUsed('rs', ['server.Server.builder'], 'fn main() { Server::builder(); }', 'latest').shown).toHaveLength(1)
    expect(() => apisUsed('go', ['tmux.Session.Rename'], '// session.Rename(ctx, "x")\nfunc main() {}\n', 'latest')).toThrow(/never uses Rename/)
    expect(() => apisUsed('ruby', ['LibTmux::Pane#send_text'], '# pane.send_text("x")\nputs 1\n', 'latest')).toThrow(/never uses send_text/)
    expect(() => apisUsed('ruby', ['LibTmux::Pane#send_text'], 'puts "pane.send_text"\n', 'latest')).toThrow(/never uses send_text/)
    expect(withoutLiterals('a "b // c" // d\ne', 'rust')).toBe(`a${' '.repeat(14)}\ne`)
    expect(withoutLiterals('x `raw "y"` z', 'go')).toBe(`x${' '.repeat(11)}z`)
    // Ruby runs the code inside #{...}.
    expect(withoutLiterals('puts "a #{window.snapshot.name} b"', 'ruby')).toContain('window.snapshot.name')
    expect(withoutLiterals('puts "plain window.snapshot"', 'ruby')).not.toContain('snapshot')
    // The real programs still use every symbol they name.
    expect(apisUsed('rs', CORE_APIS.rs!['typed-graph']!, real, 'latest').shown.length).toBeGreaterThan(0)
  })

  // The Ruby send-keys program waits on Pane#capture and a pane snapshot and
  // attaches no control client. The list must resolve against it, and a list
  // that names a control-mode symbol the program never calls must be refused.
  describe('the Ruby send-keys program that waits on capture instead of watching', () => {
    const program = programs('ruby')['send-keys']!
    const watching = [
      'LibTmux::Server#open_control', 'LibTmux::ControlConnection#exchange', 'LibTmux::ControlConnection#subscribe',
      'LibTmux::ControlSubscription#next', 'LibTmux::ControlEvent#data',
    ]

    it('resolves the list the showcase holds for it', () => {
      expect(apisUsed('ruby', CORE_APIS.ruby!['send-keys']!, program, 'latest').shown.map((item) => item.label)).toEqual([
        'Server', 'Server.start', 'Server#new_session', 'CreationReceipt#pane', 'Pane#capture', 'CommandResult#text', 'Pane#send_text', 'Pane#send_keys', 'Pane#snapshot', 'PaneSnapshot#dead_status',
      ])
    })

    it('also resolves when the Ruby capture example reads CommandResult#stdout', () => {
      const raw = program.replaceAll('.text', '.stdout')
      expect(apisUsed('ruby', CORE_APIS.ruby!['send-keys']!, raw, 'latest').shown.map((item) => item.label)).toContain('CommandResult#stdout')
      expect(() => apisUsed('ruby', CORE_APIS.ruby!['send-keys']!, program.replaceAll('.text', '.raw'), 'latest', 'ruby/send-keys'))
        .toThrow('core-apis: ruby/send-keys names LibTmux::CommandResult#text or LibTmux::CommandResult#stdout, but the program never uses text or stdout')
    })

    it.each(watching)('refuses a list that still names %s', (id) => {
      const name = id.slice(id.lastIndexOf('#') + 1)
      expect(() => apisUsed('ruby', [...CORE_APIS.ruby!['send-keys']!, id], program, 'latest', 'ruby/send-keys'))
        .toThrow(`core-apis: ruby/send-keys names ${id}, but the program never uses ${name}`)
    })
  })

  it('fails on a symbol the model lacks, one the program never uses, a duplicate and an internal one', () => {
    const code = programs('rs')['typed-graph']!
    expect(() => apisUsed('rs', ['server.Server.no_such'], code, 'latest')).toThrow(/not in the rs API model/)
    expect(() => apisUsed('rs', ['pane.Pane.capture'], code, 'latest')).toThrow(/never uses capture/)
    expect(() => apisUsed('rs', ['server.Server', 'server.Server'], code, 'latest')).toThrow(/twice/)
    expect(() => apisUsed('rs', ['libtmux.Pane'], code, 'latest')).toThrow(/not in the rs API model/)
    expect(() => apisUsed('nope', [], code, 'latest')).toThrow(/unknown port/)
  })
})

describe('the Core player\'s links', () => {
  // Calls a recorded program makes that link nowhere here: the language's own (Seq.find), the
  // program's helper (lua's tmux), and calls newer than the API model committed in site/src/data/api. A
  // port's own build regenerates its model at the port's head (build-site.sh), where those calls resolve.
  const UNLINKED: Record<string, string[]> = {
    fsharp: ['Window.rename', 'Window.activePane', 'Session.newWindow', 'Pane.select', 'Window.select', 'Seq.find'],
    julia: ['wait_for_text'],
    lua: API_MODELS.lua!.symbols.some((symbol) => (symbol.publicId ?? symbol.id) === 'libtmux.Pane:wait_for_text')
      ? ['tmux'] : ['tmux', 'Pane:wait_for_text'],
    ruby: ['Interactive exchange'],
  }
  const ports = ['csharp', 'cxx', 'elixir', 'fsharp', 'go', 'java', 'julia', 'kotlin', 'lua', 'powershell', 'py', 'rs', 'ruby', 'scala', 'swift', 'ts']

  it.each(ports)('links every call %s\'s recorded programs make that its API models hold', async (port) => {
    const recording = (await coreRecordingFor(port))!
    const unlinked = new Set<string>()
    for (const [id, capability] of Object.entries(recording.capabilities)) {
      const code = programs(port)[id] ?? ''
      for (const step of capability.steps) {
        const href = callHref(port, step.label, { code })
        if (!href) unlinked.add(step.label)
        else expect(href, `${port} ${step.label}`).toMatch(/^\/[a-z]+\/latest\/reference\/.+\/$/)
      }
    }
    // Rust's quickstart selects its window through WindowLink.select, which the model holds, not the retired Window.select.
    expect([...unlinked]).toEqual(UNLINKED[port] ?? [])
  })

  it('takes the API a program writes the namespace of, else the one with none, and links nothing it cannot tell apart', () => {
    expect(callHref('ruby', 'Server#new_session')).toBe('/ruby/latest/reference/libtmux-server-new_session/')
    expect(callHref('ruby', 'Server#new_session', { code: 'server = LibTmux::Async::Server.start' })).toMatch(/async/)
    expect(callHref('go', 'NewServer'), 'tmux.NewServer and tmuxtest.NewServer, and a program that names neither').toBeUndefined()
    expect(callHref('go', 'NewServer', { code: 'tmuxtest.NewServer(t)' })).toBe(callHref('go', 'tmuxtest.NewServer'))
    expect(callHref('go', 'tmux.NewServer')).toBe('/go/latest/reference/tmux-newserver/')
  })

  it('reads overloads as one call, and the overload a Swift label names as that one', () => {
    expect(callHref('elixir', 'Server.new')).toBe('/elixir/latest/reference/libtmux-server-new-1/')
    expect(callHref('swift', 'Snapshot.windows(of:)')).toBe('/swift/latest/reference/snapshot-windows(of-)/')
    expect(callHref('swift', 'Snapshot.windows(ofPanes:)')).not.toBe(callHref('swift', 'Snapshot.windows(of:)'))
    expect(callHref('swift', 'Server.select(Pane)')).toBe(callHref('swift', 'Server.select(WindowLink)'))
  })

  it('finds a wrapper\'s and a module\'s calls in the library it is built on', () => {
    expect(callHref('fsharp', 'Server.CreateOwnedAsync')).toBe('/csharp/latest/reference/libtmux-server-createownedasync/')
    expect(callHref('fsharp', 'Query.list')).toBe('/fsharp/latest/reference/libtmux-fsharp-query-list/')
    expect(callHref('powershell', 'New-TmuxServer')).toBe('/powershell/latest/reference/libtmux-new-tmuxserver/')
    expect(callHref('powershell', 'Window.RenameAsync')).toBe('/csharp/latest/reference/libtmux-window-renameasync/')
    const current = API_MODELS.rs!
    try {
      API_MODELS.rs = { port: 'rs', revision: NATIVE_RUST.release.revision, symbols: NATIVE_RUST.release.symbols } as unknown as ApiModel
      expect(callHref('rs', 'Server.new_session', { version: '0.4.7' }), 'the version of the build').toMatch(/^\/rs\/0\.4\.7\//)
    } finally {
      API_MODELS.rs = current
    }
  })

  it('links the library\'s types in a returned type and leaves the language\'s as text', () => {
    const linked = (port: string, type: string, code?: string) => typeText(port, type, { code }).filter((part) => part.href).map((part) => part.text)
    expect(typeText('cxx', 'expected<Window, CommandFailure>').map((part) => part.text).join('')).toBe('expected<Window, CommandFailure>')
    expect(linked('cxx', 'expected<Window, CommandFailure>'), 'libtmux::expected is the library\'s alias').toEqual(['expected', 'Window', 'CommandFailure'])
    expect(linked('rs', 'Result<Option<Session>>', 'use libtmux::tokio::Session;')).toEqual(['Session'])
    expect(linked('go', '*tmux.Pane'), 'a field named Pane is no type').toEqual(['Pane'])
    expect(linked('java', 'Optional<List<Pane>>')).toEqual(['Pane'])
  })

  it('reads a hyphen as part of a Lisp type\'s name and as an operator in the other languages', () => {
    const linked = (port: string, type: string, code?: string) => typeText(port, type, { code }).filter((part) => part.href).map((part) => part.text)
    expect(linked('lisp', '(vector command-outcome)'), 'command-outcome is one class').toEqual(['command-outcome'])
    expect(typeText('lisp', '(vector command-outcome)').map((part) => part.text).join('')).toBe('(vector command-outcome)')
    expect(linked('rs', 'Fn(Pane)->Window', 'use libtmux::tokio::{Pane, Window};'), 'the arrow is not part of Pane').toEqual(['Pane', 'Window'])
  })
})
