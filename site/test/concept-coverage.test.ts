import { describe, expect, it } from 'vitest'
import { CONCEPTS, conceptsFor } from '@libtmux/api-model/reference'
import { API_MODELS, referenceAlternatives, referenceHref } from '../src/lib/api-models'
import { tmuxSymbolSends } from '../src/lib/tmux-reference'
import { pagePortLinks } from '../src/lib/page-port-links'
import { API_MODEL_PORTS } from '../src/lib/ports'
import saved from '../../scripts/test-data.json'

const testData: { newer?: string[] } = saved

/**
 * Which ports have a page for each operation, as the port switcher and "In other ports" show it. A port with no page
 * reads "No matching page", so a port that has the operation under another name must be named in the concept table:
 * a name match cannot find `LibTmux.Server.CaptureSnapshotAsync` or `LibTmux.FSharp.Server.capture` for
 * `Server.snapshot`. A port with no such declaration says what is missing.
 */
const ORDER = API_MODEL_PORTS.map((port) => port.slug)

/** The ports of `concept` that have a reference page, and the ports that say why they have none. */
function coverage(concept: string) {
  const id = CONCEPTS[concept]!
  const pages: string[] = []
  const reasons: string[] = []
  for (const port of ORDER) {
    const symbol = id.symbols[port]
    if (symbol && referenceHref(port, symbol)) pages.push(port)
    else if (id.absent?.[port]) reasons.push(port)
  }
  return { pages, reasons }
}

describe('the ports that have a page for an operation', () => {
  it('lists every port for a server snapshot except those with no whole-server snapshot', () => {
    const { pages, reasons } = coverage('snapshot')
    expect(pages.toSorted()).toEqual(['clojure', 'csharp', 'cxx', 'elixir', 'erlang', 'fsharp', 'go', 'java', 'julia', 'kotlin', 'lean', 'lisp', 'lua', 'ocaml', 'perl', 'php', 'powershell', 'raku', 'rs', 'ruby', 'scala', 'swift', 'ts'])
    // Haskell exposes scalar modules; Python has no whole-server snapshot.
    expect(reasons.toSorted()).toEqual(['haskell', 'py'])
    expect(CONCEPTS.snapshot!.absent!.py).toMatch(/^no equivalent on `Server`/)
    expect(CONCEPTS.snapshot!.absent!.haskell).toContain('current modules expose scalar values and version parsing')
  })

  it('names the declaration each port reaches for a server snapshot, wherever its name is not `snapshot`', () => {
    expect(CONCEPTS.snapshot!.symbols).toMatchObject({
      csharp: 'LibTmux.Server.CaptureSnapshotAsync',
      erlang: 'tmux_server:snapshot/1',
      fsharp: 'LibTmux.FSharp.Server.capture',
      lisp: 'libtmux:fetch-snapshot',
      rs: 'server.Server.hierarchy',
      swift: 'Server.snapshot()',
    })
  })

  it('says of Rust\'s hierarchy what its documentation says: three commands, and not an atomic capture', () => {
    const hierarchy = API_MODELS.rs!.symbols.find((symbol) => symbol.id === 'libtmux.tokio.server.Server.hierarchy')!
    expect(hierarchy.doc?.summary).toBe('Fetch the whole hierarchy with three listings.')
    expect(hierarchy.doc?.body).toMatch(/not an\s+atomic capture/)
    expect(hierarchy.apiScope).not.toBe('internal')
    expect(CONCEPTS.snapshot!.notes!.rs).toMatch(/not an atomic transaction/)
    // Go's snapshot is mapped, and is no more atomic.
    expect(API_MODELS.go!.symbols.find((symbol) => symbol.id === 'tmux.Server.Snapshot')?.doc?.summary).toMatch(/not an atomic transaction/)
    expect(CONCEPTS.snapshot!.absent!.rs).toBeUndefined()
  })

  /** The public declarations of `Server` and the free functions that a name says read a hierarchy, a tree or a capture. */
  const reaching = (port: string, server: string) => API_MODELS[port]!.symbols
    .filter((symbol) => (symbol.product ?? 'core') === 'core' && symbol.apiScope !== 'internal' && (symbol.parent === server || (!symbol.parent && symbol.kind === 'function')))
    .filter((symbol) => /snapshot|hierarch|tree|capture/i.test(symbol.name))
    .map((symbol) => symbol.publicId ?? symbol.id)

  it('says of C++\'s snapshot what its documentation says: three separate listings, and not an atomic capture', () => {
    // `Server::snapshot` reads the hierarchy. `capture_lines` splits the text of a pane capture.
    expect(reaching('cxx', 'libtmux::Server')).toEqual(['libtmux::Server::snapshot', 'libtmux::capture_lines'])
    expect(CONCEPTS.snapshot!.symbols.cxx).toBe('libtmux::Server::snapshot')
    expect(CONCEPTS.snapshot!.absent!.cxx).toBeUndefined()
    const held = API_MODELS.cxx!.symbols.find((symbol) => symbol.id === 'libtmux::ServerSnapshot')!
    expect(held.doc?.body).toMatch(/three separate listings/)
    expect(CONCEPTS.snapshot!.notes!.cxx).toMatch(/not an atomic transaction/)
    // `Snapshot::take` and `take_in_session`, which are given the internal backend, are private.
    expect(conceptsFor('cxx', 'libtmux::Snapshot::take')).toEqual([])
    expect(API_MODELS.cxx!.symbols.filter((symbol) => symbol.id.startsWith('libtmux::Snapshot::take'))).toEqual([])
  })

  it('maps C++\'s client operations to the `Client` methods that send them, and an unmodelled command to `Server::run`', () => {
    // Each is a method of every `Client` that `Server::clients` returns, so its note says so and names what it sends.
    for (const [concept, symbol, command] of [
      ['detach-client', 'libtmux::Client::detach', 'detach-client'],
      ['refresh-client', 'libtmux::Client::refresh', 'refresh-client'],
      ['switch-client', 'libtmux::Client::switch_to', 'switch-client'],
    ] as const) {
      expect(CONCEPTS[concept]!.symbols.cxx, concept).toBe(symbol)
      expect(CONCEPTS[concept]!.absent?.cxx, concept).toBeUndefined()
      expect(tmuxSymbolSends('cxx', symbol).map((send) => send.command), symbol).toEqual([command])
      expect(CONCEPTS[concept]!.notes!.cxx, concept).toContain(`\`${command} -`)
    }
    // `Server::run` sends the `CommandRequest` it is given, so it names no command of its own.
    expect(CONCEPTS['server-cmd']!.symbols.cxx).toBe('libtmux::Server::run')
    expect(CONCEPTS['server-cmd']!.absent?.cxx).toBeUndefined()
    const run = API_MODELS.cxx!.symbols.find((symbol) => symbol.id === 'libtmux::Server::run')!
    expect(run.signatures.map((signature) => signature.params[0]?.type)).toEqual(['const CommandRequest &'])
    expect(tmuxSymbolSends('cxx', 'libtmux::Server::run')).toEqual([])
  })

  it('maps C++\'s buffer read and delete to the `Buffer` methods that send them, and its socket path and pane directory to their accessors', () => {
    // Each is a method of every `Buffer` that `ServerBuffers::list` returns, so its note says so and names what it sends.
    for (const [concept, symbol, command] of [
      ['show-buffer', 'libtmux::Buffer::contents', 'show-buffer'],
      ['delete-buffer', 'libtmux::Buffer::remove', 'delete-buffer'],
    ] as const) {
      expect(CONCEPTS[concept]!.symbols.cxx, concept).toBe(symbol)
      expect(CONCEPTS[concept]!.absent?.cxx, concept).toBeUndefined()
      expect(coverage(concept).pages, concept).toContain('cxx')
      expect(tmuxSymbolSends('cxx', symbol).map((send) => send.command), symbol).toEqual([command])
      expect(CONCEPTS[concept]!.notes!.cxx, concept).toContain('`ServerBuffers::list`')
      expect(CONCEPTS[concept]!.notes!.cxx, concept).toContain(`\`${command} -b\``)
    }
    // `Server::socket_path` returns the path its handle pins, and `Pane::path` the `pane_current_path` its listing read.
    for (const [concept, symbol] of [['socket-path', 'libtmux::Server::socket_path'], ['pane-current-path', 'libtmux::Pane::path']] as const) {
      expect(CONCEPTS[concept]!.symbols.cxx, concept).toBe(symbol)
      expect(CONCEPTS[concept]!.absent?.cxx, concept).toBeUndefined()
      expect(coverage(concept).pages, concept).toContain('cxx')
    }
    // `pane_current_path` is the directory the pane's process is in now, not the path the pane was started in.
    expect(conceptsFor('cxx', 'libtmux::Pane::path')).toEqual([CONCEPTS['pane-current-path']])
    expect(referenceAlternatives('cxx', 'libtmux::Pane::path')).toHaveLength(1)
    expect(CONCEPTS['pane-path']!.symbols.cxx).toBeUndefined()
    expect(CONCEPTS['pane-path']!.absent!.cxx).toContain('`pane_current_path`')
  })

  it('maps C++\'s pane split to `Pane::split`, which targets that pane, and its window split to `Window::split`', () => {
    expect(CONCEPTS['split-pane']!.symbols.cxx).toBe('libtmux::Pane::split')
    expect(CONCEPTS['split-pane']!.absent?.cxx).toBeUndefined()
    expect(coverage('split-pane').pages).toContain('cxx')
    expect(tmuxSymbolSends('cxx', 'libtmux::Pane::split').map((send) => send.command)).toEqual(['split-window'])
    const split = API_MODELS.cxx!.symbols.find((symbol) => symbol.id === 'libtmux::Pane::split')!
    expect(split.doc?.summary).toBe('Split this exact pane rather than whichever pane in its window happens to be active.')
    expect(conceptsFor('cxx', 'libtmux::Pane::split')).toEqual([CONCEPTS['split-pane']])
    expect(conceptsFor('cxx', 'libtmux::Window::split')).toEqual([CONCEPTS['split-window']])
    expect(CONCEPTS['split-pane']!.notes!.cxx).toContain('refused against psmux')
  })

  it('maps C++\'s liveness check and tmux release to `Server::check_alive` and `tmux_version`, and names the two calls that resize a pane', () => {
    for (const [concept, symbol] of [['raise-if-dead', 'libtmux::Server::check_alive'], ['server-version', 'libtmux::Server::tmux_version']] as const) {
      expect(CONCEPTS[concept]!.symbols.cxx, concept).toBe(symbol)
      expect(CONCEPTS[concept]!.absent?.cxx, concept).toBeUndefined()
      expect(coverage(concept).pages, concept).toContain('cxx')
      expect(conceptsFor('cxx', symbol), symbol).toEqual([CONCEPTS[concept]])
    }
    expect(tmuxSymbolSends('cxx', 'libtmux::Server::check_alive').map((send) => send.command)).toEqual(['list-sessions'])
    // `tmux_version` asks a running daemon before the executable, so it can report the server's release.
    expect(CONCEPTS['server-version']!.notes!.cxx).toContain('`#{version}`')
    // Each dimension is its own call on its own row, so a pane resize names both and maps neither.
    expect(CONCEPTS['resize-pane']!.symbols.cxx).toBeUndefined()
    expect(CONCEPTS['resize-pane']!.absent!.cxx).toContain('`Pane::set_width`')
    expect(CONCEPTS['resize-pane']!.absent!.cxx).toContain('`Pane::set_height`')
    for (const [concept, symbol] of [['set-pane-width', 'libtmux::Pane::set_width'], ['set-pane-height', 'libtmux::Pane::set_height']] as const) {
      expect(conceptsFor('cxx', symbol), symbol).toEqual([CONCEPTS[concept]])
      expect(tmuxSymbolSends('cxx', symbol).map((send) => send.command), symbol).toEqual(['resize-pane'])
    }
  })

  it('maps C++\'s linked window to `Window::linked_sessions`, and says its environment reads reach only the global one', () => {
    expect(CONCEPTS['window-linked']!.symbols.cxx).toBe('libtmux::Window::linked_sessions')
    expect(CONCEPTS['window-linked']!.absent?.cxx).toBeUndefined()
    expect(coverage('window-linked').pages).toContain('cxx')
    expect(conceptsFor('cxx', 'libtmux::Window::linked_sessions')).toEqual([CONCEPTS['window-linked']])
    // A count of sessions, not a flag, so the note says how to read it.
    const count = API_MODELS.cxx!.symbols.find((symbol) => symbol.id === 'libtmux::Window::linked_sessions')!
    expect(count.signatures[0]?.returns).toBe('long long')
    expect(count.doc?.body).toMatch(/^More than one means the same window is shown in several places/)
    expect(CONCEPTS['window-linked']!.notes!.cxx).toContain('above one')
    // `ServerEnvironment::list` reads the server's global table, and no `Session` call reads an environment.
    expect(CONCEPTS['session-get-environment']!.symbols.cxx).toBeUndefined()
    expect(CONCEPTS['session-get-environment']!.absent!.cxx).toMatch(/^no equivalent on `Session`/)
    expect(CONCEPTS['session-get-environment']!.absent!.cxx).toContain('`ServerEnvironment` reaches only the global environment')
    expect(CONCEPTS['server-get-environment']!.symbols.cxx).toBeUndefined()
    expect(CONCEPTS['server-get-environment']!.absent!.cxx).toContain('`Server::expand` reads one as `#{NAME}`')
    expect(API_MODELS.cxx!.symbols.find((symbol) => symbol.id === 'libtmux::ServerEnvironment::list')!.doc?.summary).toMatch(/^The global environment/)
    expect(tmuxSymbolSends('cxx', 'libtmux::ServerEnvironment::list').map((send) => send.command)).toEqual(['show-environment'])
    expect(API_MODELS.cxx!.symbols.filter((symbol) => symbol.id.startsWith('libtmux::Session::') && /environment/i.test(symbol.name))).toEqual([])
  })

  it('maps C++\'s Enter to `Pane::send_line`, and leaves out `Window::activity`, which is a flag', () => {
    expect(CONCEPTS['press-enter']!.symbols.cxx).toBe('libtmux::Pane::send_line')
    expect(CONCEPTS['press-enter']!.absent?.cxx).toBeUndefined()
    expect(coverage('press-enter').pages).toContain('cxx')
    expect(CONCEPTS['press-enter']!.notes!.cxx).toMatch(/^With empty text it sends Enter alone/)
    const line = API_MODELS.cxx!.symbols.find((symbol) => symbol.id === 'libtmux::Pane::send_line')!
    expect(line.doc?.body).toContain('Empty text sends Enter alone')
    expect(tmuxSymbolSends('cxx', 'libtmux::Pane::send_line').map((send) => send.command)).toEqual(['send-keys'])
    // The row is a time. C++'s accessor returns whether tmux flagged the window.
    expect(CONCEPTS['window-activity']!.symbols.cxx).toBeUndefined()
    expect(CONCEPTS['window-activity']!.absent!.cxx).toContain('`window_activity_flag`')
    expect(API_MODELS.cxx!.symbols.find((symbol) => symbol.id === 'libtmux::Window::activity')!.signatures[0]?.returns).toBe('bool')
    expect(conceptsFor('cxx', 'libtmux::Window::activity')).toEqual([])
  })

  it('gives Python its reason while its Server and its free functions hold no snapshot, hierarchy, tree or capture', () => {
    expect(CONCEPTS.snapshot!.symbols.py).toBeUndefined()
    expect(reaching('py', 'libtmux.server.Server')).toEqual([])
  })

  it('shows the Rust, Swift, C# and F# pages from a Ruby `Server#snapshot`, and a reason where a port has none', () => {
    const fromRuby = referenceAlternatives('ruby', 'LibTmux::Server#snapshot')
    expect(fromRuby).toHaveLength(1)
    const links = Object.fromEntries(fromRuby[0]!.ports.map((entry) => [entry.port, entry]))
    expect(links.rs).toMatchObject({ publicId: 'libtmux.tokio.Server.hierarchy', href: expect.stringMatching(/\/rs\/reference\/libtmux-tokio-server-hierarchy[^/]*\/$/), note: CONCEPTS.snapshot!.notes!.rs })
    expect(links.swift).toMatchObject({ publicId: 'Server.snapshot()', href: expect.stringContaining('/swift/') })
    expect(links.csharp).toMatchObject({ publicId: 'LibTmux.Server.CaptureSnapshotAsync' })
    expect(links.erlang).toMatchObject({ publicId: 'tmux_server:snapshot/1', href: expect.stringContaining('/erlang/') })
    expect(links.fsharp).toMatchObject({ publicId: 'LibTmux.FSharp.Server.capture' })
    expect(links.py).toMatchObject({ href: undefined, absent: 'no equivalent on `Server`' })
    expect(links.cxx).toMatchObject({ publicId: 'libtmux::Server::snapshot', href: expect.stringContaining('/cxx/'), note: CONCEPTS.snapshot!.notes!.cxx })
    // And back: the Rust page lists the others.
    const fromRust = referenceAlternatives('rs', 'libtmux.tokio.Server.hierarchy')
    expect(fromRust.map((group) => group.label)).toEqual(['Capture the tmux hierarchy'])
    expect(fromRust[0]!.ports.find((entry) => entry.port === 'ruby')?.href).toMatch(/\/ruby\/(?:.*\/)?libtmux-server-snapshot[^/]*\/$/)
  })

  it('has a page for every port a concept maps, and a reason for every port it does not', () => {
    const missing: string[] = []
    for (const [name, concept] of Object.entries(CONCEPTS)) {
      for (const port of ORDER) {
        const symbol = concept.symbols[port]
        if (symbol ? !referenceHref(port, symbol) : !concept.absent?.[port]) missing.push(`${name} ${port}: ${symbol ?? 'no reason'}`)
      }
    }
    expect(missing).toEqual(testData.newer ?? [])
  })

  it('links local selection, filtering and cardinality operations in the port switcher', () => {
    const filterCoverage = coverage('filter-selection')
    expect(filterCoverage.pages).toHaveLength(24)
    expect(filterCoverage.reasons).toEqual(['java'])

    for (const slug of ['tmux-selection-filter', 'tmux-selection-matching']) {
      const links = pagePortLinks({ pagePath: `reference/${slug}`, portSlug: 'lean', version: 'latest', docs: [] })
      const byPort = Object.fromEntries(links.map((entry) => [entry.port, entry.links]))
      expect(byPort.py?.map((link) => link.api)).toEqual(['libtmux._internal.query_list.QueryList.filter'])
      expect(byPort.ts?.map((link) => link.api)).toEqual(['selection.Selection.filter'])
      expect(byPort.rs?.map((link) => link.api)).toEqual(['libtmux_core.query.QueryIteratorExt.matching'])
      expect(byPort.go?.map((link) => link.api)).toEqual(['tmuxq.Where'])
      expect(byPort.ruby?.map((link) => link.api)).toEqual(['LibTmux::Selection#filter'])
      expect(byPort.elixir?.map((link) => link.api)).toEqual(['LibTmux.Selection.filter/2'])
      expect(byPort.erlang?.map((link) => link.api)).toEqual(['tmux_select:filter/2'])
      expect(byPort.java).toEqual([])
    }

    const oneLinks = pagePortLinks({ pagePath: 'reference/tmux-selection-one', portSlug: 'lean', version: 'latest', docs: [] })
    expect(oneLinks.filter((entry) => entry.links.length)).toHaveLength(22)

    const atMostOneLinks = pagePortLinks({ pagePath: 'reference/tmux-selection-one-question', portSlug: 'lean', version: 'latest', docs: [] })
    expect(atMostOneLinks.filter((entry) => entry.links.length)).toHaveLength(18)
  })
})
