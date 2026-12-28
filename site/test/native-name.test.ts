import { describe, expect, it } from 'vitest'
import { qualifiedNameOf, type ApiSymbol } from '@libtmux/api-model/reference'
import { API_MODELS } from '../src/lib/api-models'
import { symbolPreview } from '../src/lib/link-preview'
import { nativePackageName, nativeQualifiedName, nativeShortName } from '../src/lib/native-name'
import { productApiHref } from '../src/lib/product-api'

/**
 * The page's Qualified name row says a declaration the way the language writes it, in full: Rust spells a path with `::`
 * from its crate and TypeScript names a member by its owner, and every other port already keeps its own spelling in the
 * public id, which must stay as it was. A card's header says it in short: the owner and the member in the language's
 * separator. Clojure headings keep the namespace/var spelling.
 * Common Lisp also keeps its package colon in the page heading.
 */
const symbolNamed = (port: string, id: string) => {
  const symbol = API_MODELS[port].symbols.find((entry) => (entry.publicId ?? entry.id) === id)
  if (!symbol) throw new Error(`${port} has no ${id}`)
  return symbol
}
const name = (port: string, id: string) => nativeQualifiedName(API_MODELS[port], symbolNamed(port, id))

/** What is wrong with a Rust display name, so that a control can show the check is able to fail. */
function rustProblems(symbol: ApiSymbol, shown: string): string[] {
  const problems: string[] = []
  // A tuple field is named by its position, which a path cannot hold; rustdoc writes it after a dot.
  const tuple = /^\d+$/.test(symbol.name)
  if (/\./.test(tuple ? shown.replace(/\.\d+$/, '') : shown)) problems.push('has a dot where a path has `::`')
  if (!/^[a-z][a-z0-9_]*::/.test(shown)) problems.push('does not begin at its crate')
  if (!shown.endsWith(`${tuple ? '.' : '::'}${symbol.name}`)) problems.push('does not end with its own name')
  if (/^[a-z_]+::(?:src|mcp)(?:::|$)/.test(shown)) problems.push('keeps the extractor\'s marker for the crate root or the product')
  if (/::\d+$/.test(shown)) problems.push('writes a tuple field as a path')
  return problems
}

describe('Rust names', () => {
  it('spell the path from the crate with `::`, as `use` writes it', () => {
    expect(name('rs', 'libtmux.tokio.control.ControlSender.unmute_pane')).toBe('libtmux::tokio::control::ControlSender::unmute_pane')
    expect(name('rs', 'libtmux.blocking.Server.new')).toBe('libtmux::blocking::Server::new')
    expect(name('rs', 'libtmux.tokio.Client')).toBe('libtmux::tokio::client::Client')
    expect(name('rs', 'libtmux_core.driver.ScopeError.Creation')).toBe('libtmux_core::driver::scoped::ScopeError::Creation')
  })

  it('take the crate each product is built in, with the underscores its path uses', () => {
    expect(name('rs', 'tmux_workspace.config.ConfigError')).toBe('tmux_workspace::config::ConfigError')
    expect(name('rs', 'mcp.caller.Relation')).toBe('tmux_mcp::caller::Relation')
  })

  it('leave out the marker for the crate root and the marker for the product', () => {
    // The libtmux crate root declares nothing of its own; tmux-mcp's root keeps the extractor's marker in its id.
    const root = API_MODELS.rs.symbols.find((symbol) => (symbol.publicId ?? symbol.id).split('.').includes('src') && symbol.source.file.endsWith('/lib.rs') && !symbol.parent)!
    expect(nativeQualifiedName(API_MODELS.rs, root)).toBe(`tmux_mcp::${root.name}`)
    expect(name('rs', 'mcp.cli.Options')).toBe('tmux_mcp::cli::Options')
    expect(name('rs', 'mcp.src.TmuxTools.new')).toBe('tmux_mcp::TmuxTools::new')
  })

  it('read as a path for every symbol of the port', { timeout: 30_000 }, () => {
    for (const symbol of API_MODELS.rs.symbols) {
      const shown = nativeQualifiedName(API_MODELS.rs, symbol)
      expect(rustProblems(symbol, shown), `${qualifiedNameOf(symbol)} -> ${shown}`).toEqual([])
    }
  })

  it('has a control: the public id is not a Rust path, and the check says why', () => {
    const symbol = symbolNamed('rs', 'libtmux.tokio.control.ControlSender.unmute_pane')
    expect(rustProblems(symbol, nativeQualifiedName(API_MODELS.rs, symbol))).toEqual([])
    expect(rustProblems(symbol, qualifiedNameOf(symbol))).toEqual(['has a dot where a path has `::`', 'does not begin at its crate', 'does not end with its own name'])
  })
})

describe('Rust tuple fields', () => {
  const tuples = API_MODELS.rs.symbols.filter((symbol) => /^\d+$/.test(symbol.name))

  it('are named as rustdoc names them, after a dot, in the full name and in the short one', () => {
    expect(tuples.length).toBeGreaterThan(0)
    const field = symbolNamed('rs', 'libtmux_core.driver.ScopeError.Creation.0')
    expect(nativeQualifiedName(API_MODELS.rs, field)).toBe('libtmux_core::driver::scoped::ScopeError::Creation.0')
    expect(nativeShortName(API_MODELS.rs, field)).toBe('Creation.0')
    for (const symbol of tuples) {
      expect(nativeShortName(API_MODELS.rs, symbol), symbol.id).toMatch(/^\w+\.\d+$/)
      expect(nativeQualifiedName(API_MODELS.rs, symbol), symbol.id).not.toMatch(/::\d+$/)
    }
  })

  it('has a control: written as a path, a tuple field fails the check', () => {
    const field = symbolNamed('rs', 'libtmux_core.driver.ScopeError.Creation.0')
    expect(rustProblems(field, nativeQualifiedName(API_MODELS.rs, field))).toEqual([])
    expect(rustProblems(field, 'libtmux_core::driver::scoped::ScopeError::Creation::0')).toEqual(['does not end with its own name', 'writes a tuple field as a path'])
  })
})

describe('the package a symbol is declared in', () => {
  it('is the crate for a Rust symbol, which the Qualified name row names first', () => {
    expect(nativePackageName(API_MODELS.rs, symbolNamed('rs', 'libtmux.tokio.Server.new_session'))).toBe('libtmux')
    expect(nativePackageName(API_MODELS.rs, symbolNamed('rs', 'tmux_workspace.config.ConfigError'))).toBe('tmux_workspace')
    expect(nativePackageName(API_MODELS.rs, symbolNamed('rs', 'mcp.src.TmuxTools.new'))).toBe('tmux_mcp')
    for (const symbol of API_MODELS.rs.symbols) {
      expect(nativeQualifiedName(API_MODELS.rs, symbol).startsWith(`${nativePackageName(API_MODELS.rs, symbol)}::`), symbol.id).toBe(true)
    }
  })

  it('is what the model says for every other port, and nothing otherwise', () => {
    expect(nativePackageName(API_MODELS.powershell, symbolNamed('powershell', 'LibTmux\\Connect-TmuxControl'))).toBe('LibTmux')
    expect(nativePackageName(API_MODELS.py, API_MODELS.py.symbols[0])).toBeUndefined()
  })
})

describe('TypeScript names', () => {
  it('name a member by its owner and leave out the file it is written in', () => {
    expect(name('ts', 'client.Client.session')).toBe('Client.session')
    expect(name('ts', 'client.Client')).toBe('Client')
    expect(name('ts', 'common.isSafeInteger')).toBe('isSafeInteger')
    expect(name('ts', 'errors.TmuxTransportError.#stderr')).toBe('TmuxTransportError.#stderr')
  })

  it('leave out the file of a product that the id also prefixes', () => {
    expect(name('ts', 'mcp.server.createTmuxMcpServer')).toBe('createTmuxMcpServer')
    expect(name('ts', 'mcp.policy.Policy.tools')).toBe('Policy.tools')
  })

  it('are the end of the public id for every symbol of the port, and end with its own name', { timeout: 30_000 }, () => {
    for (const symbol of API_MODELS.ts.symbols) {
      const shown = nativeQualifiedName(API_MODELS.ts, symbol)
      expect(qualifiedNameOf(symbol).endsWith(shown), qualifiedNameOf(symbol)).toBe(true)
      expect(shown.endsWith(symbol.name), qualifiedNameOf(symbol)).toBe(true)
      // A member keeps its owner, and a declaration with none is a bare name.
      expect(shown.includes('.'), qualifiedNameOf(symbol)).toBe(!!symbol.parent)
    }
  })
})

describe('the other ports', () => {
  it('keep the public id exactly, for every symbol', { timeout: 30_000 }, () => {
    for (const [port, model] of Object.entries(API_MODELS)) {
      if (port === 'rs' || port === 'ts') continue
      for (const symbol of model.symbols) expect(nativeQualifiedName(model, symbol), `${port} ${symbol.id}`).toBe(qualifiedNameOf(symbol))
    }
  })

  // Each family keeps the separator its language writes, which the id carries.
  it.each([
    ['cxx', /::/, undefined], ['ruby', /::/, undefined], ['lua', /:/, undefined], ['lisp', /:/, undefined], ['elixir', /\//, undefined], ['erlang', /:/, /::/], ['powershell', /\\/, undefined],
    ['py', /\./, /::/], ['go', /\./, /::/], ['swift', /\./, /::/], ['java', /\./, /::/], ['csharp', /\./, /::/], ['julia', /\./, /::/],
  ] as const)('%s keeps the separator its language writes', (port, wanted, unwanted) => {
    const shown = API_MODELS[port].symbols.map((symbol) => nativeQualifiedName(API_MODELS[port], symbol))
    expect(shown.some((entry) => wanted.test(entry)), port).toBe(true)
    // A port that writes dots never gets `::` from this change.
    if (unwanted) expect(shown.some((entry) => unwanted.test(entry)), port).toBe(false)
  })

  it('keep Ruby\'s `#` for instance members and Elixir\'s arity', () => {
    expect(API_MODELS.ruby.symbols.some((symbol) => nativeQualifiedName(API_MODELS.ruby, symbol).includes('#'))).toBe(true)
    expect(API_MODELS.elixir.symbols.some((symbol) => /\/\d+$/.test(nativeQualifiedName(API_MODELS.elixir, symbol)))).toBe(true)
  })
})

const shortName = (port: string, id: string) => nativeShortName(API_MODELS[port], symbolNamed(port, id))

describe('short names', () => {
  it('name a Rust member by its owner with `::`, and a declaration with no owner by itself', () => {
    expect(shortName('rs', 'libtmux.tokio.Server.new_session')).toBe('Server::new_session')
    expect(shortName('rs', 'libtmux.tokio.control.ControlSender.unmute_pane')).toBe('ControlSender::unmute_pane')
    expect(shortName('rs', 'tmux_workspace.config.ConfigError')).toBe('ConfigError')
    expect(shortName('rs', 'mcp.src.TmuxTools.new')).toBe('TmuxTools::new')
    expect(shortName('rs', 'libtmux_core.driver.ScopeError.Creation')).toBe('ScopeError::Creation')
  })

  it('name a TypeScript member by its owner', () => {
    expect(shortName('ts', 'server.Server.newSession')).toBe('Server.newSession')
    expect(shortName('ts', 'client.Client.session')).toBe('Client.session')
    expect(shortName('ts', 'errors.TmuxTransportError.#stderr')).toBe('TmuxTransportError.#stderr')
    expect(shortName('ts', 'common.isSafeInteger')).toBe('isSafeInteger')
  })

  it.each([
    ['cxx', 'libtmux::Server::new_session', 'Server::new_session'],
    ['cxx', 'libtmux::AttachCommand', 'AttachCommand'],
    ['ruby', 'LibTmux::Server#new_session', 'Server#new_session'],
    ['ruby', 'LibTmux::Async.open', 'Async.open'],
    ['ruby', 'LibTmux::Async::ControlConnection', 'Async::ControlConnection'],
    ['lua', 'libtmux.Server:new_session', 'Server:new_session'],
    ['lua', 'libtmux.BreakPaneOptions.name', 'BreakPaneOptions.name'],
    ['go', 'tmux.Server.NewSession', 'Server.NewSession'],
    ['elixir', 'LibTmux.Capture.fetch/2', 'Capture.fetch/2'],
    ['erlang', 'tmux_server:snapshot/1', 'tmux_server:snapshot/1'],
    ['erlang', 't:tmux_model:pane/0', 'tmux_model:pane/0'],
    ['erlang', '#tmux_model:pane{}', '#tmux_model:pane{}'],
    ['powershell', 'LibTmux\\Connect-TmuxControl', 'LibTmux\\Connect-TmuxControl'],
    ['py', 'libtmux.Server.new_session', 'Server.new_session'],
    ['py', 'libtmux._internal.env.resolve_env', 'resolve_env'],
    ['java', 'io.github.libtmux.Server.Server.newSession', 'Server.newSession'],
    ['clojure', 'libtmux.core/open!', 'libtmux.core/open!'],
    ['kotlin', 'io.github.libtmux.kotlin.Server.newSession', 'Server.newSession'],
    ['csharp', 'LibTmux.TmuxBuffers.SetAsync', 'TmuxBuffers.SetAsync'],
    ['julia', 'LibTmux.BatchResult.operations', 'BatchResult.operations'],
    ['julia', 'LibTmux.cancel!', 'cancel!'],
  ] as const)('keeps the separator %s writes: %s -> %s', (port, id, expected) => {
    expect(shortName(port, id)).toBe(expected)
  })

  it('keeps Swift\'s labels, which its name carries', () => {
    const symbol = API_MODELS.swift.symbols.find((entry) => entry.name.startsWith('newSession(named:'))!
    expect(nativeShortName(API_MODELS.swift, symbol)).toBe(`Server.${symbol.name}`)
  })

  it('follow native ownership and qualification for every symbol of every port', { timeout: 30_000 }, () => {
    const separators: Record<string, string[]> = { perl: ['::'], rs: ['::'], cxx: ['::'], ruby: ['::', '.', '#'], lua: ['.', ':'], lisp: [':'], raku: ['::', '.'], php: ['::', '::$'], powershell: ['\\'], clojure: ['/'], erlang: [':', '.'] }
    for (const [port, model] of Object.entries(API_MODELS)) {
      const owners = new Map(model.symbols.map((symbol) => [symbol.id, symbol]))
      for (const symbol of model.symbols) {
        const shown = nativeShortName(model, symbol)
        if (port === 'haskell') { expect(shown, symbol.id).toBe(symbol.name); continue }
        const owner = symbol.parent ? owners.get(symbol.parent) : undefined
        if (!owner) { expect(shown, `${port} ${symbol.id}`).toBe(symbol.name); continue }
        // OCaml types group constructors and fields without qualifying their names.
        if (port === 'ocaml' && owner.kind !== 'module') continue
        if (port === 'erlang' && symbol.kind === 'struct') {
          expect(shown, symbol.id).toBe(`#${owner.name}:${symbol.name.slice(1)}`)
          continue
        }
        if (port === 'raku' && !symbol.id.startsWith(owner.id)) { expect(shown, symbol.id).toBe(symbol.id); continue }
        if (port === 'lisp' && owner.kind === 'class') { expect(shown, symbol.id).toBe(symbol.id); continue }
        expect(shown.startsWith(owner.name) && shown.endsWith(symbol.name), `${port} ${symbol.id}`).toBe(true)
        const separator = shown.slice(owner.name.length, shown.length - symbol.name.length)
        // A Rust tuple field follows its owner with a dot, as rustdoc writes it; every other Rust member with `::`.
        const allowed = port === 'rs' && /^\d+$/.test(symbol.name) ? ['.'] : separators[port] ?? ['.']
        expect(allowed, `${port} ${symbol.id}`).toContain(separator)
      }
    }
  })

  it.each([
    ['Libtmux.Cardinality.error.Multiple_matches', 'Cardinality.Multiple_matches'],
    ['Libtmux.Cardinality.error.Multiple_matches.at_least', 'Cardinality.at_least'],
    ['Libtmux.Command.view:type.Rename_session', 'Command.Rename_session'],
    ['Libtmux.Snapshot.t', 'Snapshot.t'],
    ['Libtmux_unix.Client.capture', 'Client.capture'],
  ])('writes the native OCaml namespace of %s as %s', (id, expected) => {
    expect(nativeShortName(API_MODELS.ocaml, symbolNamed('ocaml', id))).toBe(expected)
  })

  it('are the end of the full name wherever the id ends with the name, so the card is the page\'s name without its path', { timeout: 30_000 }, () => {
    for (const [port, model] of Object.entries(API_MODELS)) {
      for (const symbol of model.symbols) {
        if (!qualifiedNameOf(symbol).endsWith(symbol.name)) continue
        expect(nativeQualifiedName(model, symbol).endsWith(nativeShortName(model, symbol)), `${port} ${symbol.id}`).toBe(true)
      }
    }
  })

  it('has a control: a full name is longer than its short form wherever the declaration has a path', () => {
    const symbol = symbolNamed('rs', 'libtmux.tokio.control.ControlSender.unmute_pane')
    expect(nativeQualifiedName(API_MODELS.rs, symbol)).toBe('libtmux::tokio::control::ControlSender::unmute_pane')
    expect(nativeShortName(API_MODELS.rs, symbol)).toBe('ControlSender::unmute_pane')
    expect(nativeShortName(API_MODELS.rs, symbol).length).toBeLessThan(nativeQualifiedName(API_MODELS.rs, symbol).length)
  })
})

describe('where the name is used', () => {
  it('heads the card in short and leaves the full name to the page row', () => {
    expect(symbolPreview(API_MODELS.rs, symbolNamed('rs', 'libtmux.tokio.Server.new_session'), 'latest').title).toBe('Server::new_session')
    expect(symbolPreview(API_MODELS.rs, symbolNamed('rs', 'libtmux.tokio.control.ControlSender.unmute_pane'), 'latest').title).toBe('ControlSender::unmute_pane')
    expect(symbolPreview(API_MODELS.ts, symbolNamed('ts', 'client.Client.session'), 'latest').title).toBe('Client.session')
    for (const [port, model] of Object.entries(API_MODELS)) {
      const symbol = model.symbols.find((entry) => entry.parent) ?? model.symbols[0]
      expect(symbolPreview(model, symbol, 'latest').title, port).toBe(nativeShortName(model, symbol))
    }
  })

  it('leaves the public id, the page address and the anchor as they were', () => {
    for (const [port, id, href] of [
      ['rs', 'libtmux.tokio.control.ControlSender.unmute_pane', '/rs/reference/libtmux-tokio-control-controlsender-unmute_pane/'],
      ['ts', 'client.Client.session', '/ts/reference/client-client-session/'],
    ] as const) {
      const symbol = symbolNamed(port, id)
      expect(productApiHref(API_MODELS[port], symbol, 'latest')).toBe(href)
      expect(symbolPreview(API_MODELS[port], symbol, 'latest').href).toBe(href)
      expect(qualifiedNameOf(symbol)).toBe(id)
    }
  })
})
