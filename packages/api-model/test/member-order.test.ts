import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { API_MODEL_PORTS } from '../../../site/src/lib/ports.ts'
import { CONCEPTS } from '../src/concepts.ts'
import { compareMembers, membersOf, memberSignals, memberTier, type MemberSignals } from '../src/member-order.ts'
import type { ApiModel, ApiSymbol } from '../src/model.ts'

const here = dirname(fileURLToPath(import.meta.url))
const DATA = join(here, '../../../site/src/data')
const PORTS = API_MODEL_PORTS.map((port) => port.slug)
const LISTINGS = ['list-sessions', 'list-windows', 'list-panes']
const TOP = 3
const available = existsSync(join(DATA, 'api/py.json'))
const d = available ? describe : describe.skip

type Compare = (signals: MemberSignals) => (a: ApiSymbol, b: ApiSymbol) => number

const models = new Map<string, ApiModel>()
const model = (port: string) => {
  if (!models.has(port)) models.set(port, JSON.parse(readFileSync(join(DATA, `api/${port}.json`), 'utf8')) as ApiModel)
  return models.get(port)!
}
const alphabetical: Compare = () => (a, b) => a.name.localeCompare(b.name)

/**
 * What a member order must get right on every port, as named failures.
 *
 * Returned rather than asserted so the same function runs against the real
 * comparator and against plain alphabetical order: a property that the old
 * order also satisfied would prove nothing about the new one.
 */
function violations(compare: Compare): string[] {
  const mentions = JSON.parse(readFileSync(join(DATA, 'mentions.json'), 'utf8')).mentions
  const found: string[] = []
  for (const port of PORTS) {
    const { symbols } = model(port)
    const signals = memberSignals(port, mentions)
    const cmp = compare(signals)
    const children = new Map<string, ApiSymbol[]>()
    for (const s of symbols) if (s.parent) children.set(s.parent, [...(children.get(s.parent) ?? []), s])
    const byId = new Map(symbols.map((s) => [s.publicId ?? s.id, s]))

    for (const concept of LISTINGS) {
      const listing = byId.get(CONCEPTS[concept]!.symbols[port] ?? '')
      if (!listing?.parent) continue
      const ordered = [...children.get(listing.parent)!].sort(cmp)
        .filter((member) => memberTier(member, signals) !== 'parent')
      // Erlang and Lean group physical listings and contextual traversals
      // on one snapshot. The Lean test below checks all six in order.
      const top = port === 'erlang' || port === 'lean'
        ? Math.max(TOP, ordered.filter((member) => memberTier(member, signals) === 'listing').length)
        : TOP
      const rank = ordered.indexOf(listing)
      if (rank >= top) found.push(`${port}: ${concept} is #${rank + 1} on ${listing.parent}`)
    }
    for (const [owner, members] of children) {
      const sorted = [...members].sort(cmp)
      const firstHidden = sorted.findIndex((s) => ['private', 'special'].includes(memberTier(s, signals)))
      const lastShown = sorted.findLastIndex((s) => !['private', 'special'].includes(memberTier(s, signals)))
      if (firstHidden !== -1 && firstHidden < lastShown) {
        found.push(`${port}: ${sorted[firstHidden]!.name} ranks above public members of ${owner}`)
      }
    }
  }
  return found
}

d('member order', () => {
  it('breaks equal-name ties by public identity, independent of input order', () => {
    const symbol = model('ts').symbols.find((entry) => entry.name === 'Server')!
    const left = { ...symbol, name: 'handle', id: 'a.handle', publicId: 'a.handle', doc: undefined }
    const right = { ...left, id: 'b.handle', publicId: 'b.handle' }
    const compare = compareMembers(memberSignals('ts'))
    expect([right, left].sort(compare)).toEqual([left, right])
    expect([left, right].sort(compare)).toEqual([left, right])
  })
  it('leads operations with listing accessors and ends with private members on every port', () => {
    expect(violations(compareMembers)).toEqual([])
  })

  it('fails alphabetical order for the reasons it exists', () => {
    const found = violations(alphabetical)
    expect(found.some((v) => /^py: list-sessions is #\d+ on libtmux\.server\.Server$/.test(v))).toBe(true)
    expect(found.some((v) => /^py: __\w+__ ranks above public members/.test(v))).toBe(true)
    expect(found.some((v) => /^erlang: list-(sessions|windows|panes) is #/.test(v))).toBe(true)
  })

  it.each(PORTS)('puts %s listings and queries before creation and utility methods', (port) => {
    const { symbols } = model(port)
    const signals = memberSignals(port)
    const listingIds = new Set(LISTINGS.map((id) => CONCEPTS[id]!.symbols[port]))
    const groups = symbols
      .filter((symbol) => ['Server', 'Session', 'Window', 'Pane', 'Client', 'Snapshot'].includes(symbol.name))
      .map((owner) => ({ id: owner.id, members: symbols.filter((symbol) => symbol.parent === owner.id) }))
    // Cmdlets and Common Lisp generic functions belong to their modules;
    // Julia's operations are free functions.
    // Erlang functions belong to native modules, not entity classes.
    if (port === 'erlang') groups.push(...symbols.filter((owner) => owner.kind === 'module')
      .map((owner) => ({ id: owner.id, members: symbols.filter((symbol) => symbol.parent === owner.id) })))
    if (port === 'powershell') groups.push({ id: 'LibTmux', members: symbols.filter((symbol) => symbol.parent === 'LibTmux') })
    if (port === 'clojure') for (const id of ['libtmux.core', 'libtmux.data']) {
      groups.push({ id, members: symbols.filter((symbol) => symbol.parent === id) })
    }
    if (port === 'lisp') groups.push({ id: 'libtmux', members: symbols.filter((symbol) => symbol.parent === 'libtmux') })
    if (port === 'julia') groups.push({
      id: 'LibTmux free functions',
      members: symbols.filter((symbol) => !symbol.parent && symbol.kind === 'function' && symbol.id.startsWith('LibTmux.')),
    })
    if (port === 'haskell') groups.push({
      id: 'LibTmux.Snapshot',
      members: symbols.filter((symbol) => symbol.parent === 'LibTmux.Snapshot'),
    })
    let checked = 0
    for (const { id, members } of groups) {
      const ordered = members.toSorted(compareMembers(signals))
      const routine = members.filter((symbol) => ['New-TmuxSession', 'New-TmuxWindow', 'Remove-TmuxServer', 'Disconnect-TmuxControl', 'Base.close'].includes(symbol.name) ||
        /^(new[-_]?session|new[-_]?window|create[-_]?session|create[-_]?window|close|dispose|asjava|tostring|__enter__|kill[-_]?server)$/.test(
          symbol.name.replace(/\(.*$/, '').replace(/\/\d+$/, '').replace(/Async$/, '').replace(/[-!?]/g, '').toLowerCase()))
      const priority = members.filter((symbol) => symbol.doc?.deprecated === undefined && !symbol.modifiers?.includes('deprecated') && (
        listingIds.has(symbol.publicId ?? symbol.id) ||
        /^(?:list_?|get)?(?:sessions|windows|panes|clients|buffers)$/.test(symbol.name.replace(/\(.*$/, '').replace(/\/\d+$/, '').replace(/Async$/, '').replace(/[!?]$/, '').toLowerCase()) ||
        /^(search-|snapshot$)/.test(signals.conceptIds.get(symbol.publicId ?? symbol.id) ?? '')))
      for (const listing of priority) for (const helper of routine) {
        expect(ordered.indexOf(listing), `${id}: ${listing.name} before ${helper.name}`).toBeLessThan(ordered.indexOf(helper))
        checked++
      }
      // F# currently exposes listPanes without creation or lifecycle helpers.
      if (priority.length && !routine.length) {
        expect(priority, id).toContain(ordered.find((member) => memberTier(member, signals) !== 'parent'))
        checked++
      }
    }
    expect(checked, `${port} must exercise at least one real listing or query`).toBeGreaterThan(0)
  })

  it('keeps distinct server entities and both contextual traversals together on a Lean snapshot', () => {
    const signals = memberSignals('lean')
    const members = model('lean').symbols.filter((s) => s.parent === 'Tmux.Snapshot').sort(compareMembers(signals))
    expect(members.slice(0, 7).map((s) => s.name)).toEqual([
      'sessionFor?', 'sessions', 'windows', 'panes', 'attachedClients', 'panesIn', 'windowsLinkedTo',
    ])
    expect(members.slice(1, 7).map((s) => signals.listingConcepts.get(s.id))).toEqual([
      'list-sessions', 'list-server-windows', 'list-server-panes', 'list-clients', 'list-panes', 'list-windows',
    ])
  })

  it('leads a Lua Server, which has no sessions accessor, with its queries', () => {
    const server = model('lua').symbols.filter((s) => s.parent === 'libtmux.Server')
    const order = server.sort(compareMembers(memberSignals('lua'))).map((s) => s.name)
    expect(order.slice(0, 3).sort()).toEqual(['query', 'query_panes', 'snapshot'])
  })

  it('ranks by concept breadth inside the concept tier', () => {
    const server = model('py').symbols.filter((s) => s.parent === 'libtmux.server.Server')
    const order = server.sort(compareMembers(memberSignals('py'))).map((s) => s.name)
    expect(order.indexOf('new_session')).toBeLessThan(order.indexOf('bind_key'))
    expect(order.indexOf('sessions')).toBeLessThan(10)
  })

  it.each([
    ['py', 'libtmux.pane.Pane', ['window', 'session', 'server']],
    ['ts', 'pane.Pane', ['window', 'session', 'server']],
    ['rs', 'libtmux.tokio.pane.Pane', ['window', 'session']],
    ['go', 'tmux.Pane', ['Window', 'ResolveWindow', 'Session', 'ResolveSession', 'Server']],
    ['java', 'io.github.libtmux.Pane.Pane', ['window', 'server']],
    ['kotlin', 'io.github.libtmux.kotlin.Pane', ['window', 'server']],
    ['scala', 'io.github.libtmux.scaladsl.Pane', ['window', 'server']],
    ['scala', 'io.github.libtmux.scaladsl.catseffect.Pane', ['window', 'server']],
    ['csharp', 'LibTmux.Pane', ['Window', 'Session', 'Server']],
    ['cxx', 'libtmux::Pane', ['window', 'session', 'server']],
    ['cxx', 'libtmux::Window', ['session', 'server']],
    ['cxx', 'libtmux::Session', ['server']],
    ['cxx', 'libtmux::Client', ['session', 'server']],
    ['ruby', 'LibTmux::Pane', ['server']],
    ['ruby', 'LibTmux::PaneSnapshot', ['window']],
    ['ruby', 'LibTmux::WindowLink', ['window', 'session', 'server']],
    ['ruby', 'LibTmux::WindowLinkSnapshot', ['window', 'session']],
    ['lua', 'libtmux.SnapshotPane', ['window']],
    ['lua', 'libtmux.SnapshotWindowLink', ['window', 'session']],
    ['swift', 'WindowAppearance', ['window']],
  ] as const)('puts %s %s parents first, walking toward the server', (port, owner, expected) => {
    const signals = memberSignals(port)
    const api = model(port)
    const members = membersOf(api, api.symbols.find((symbol) => symbol.id === owner)!, signals)
    expect(members.slice(0, expected.length).map((member) => member.name)).toEqual(expected)
    expect(members.filter((member) => memberTier(member, signals) === 'parent').map((member) => member.name)).toEqual(expected)
  })

  it.each(PORTS)('puts every mapped %s parent before collections and operations', (port) => {
    const signals = memberSignals(port)
    const symbols = model(port).symbols
    const parents = symbols.filter((symbol) => memberTier(symbol, signals) === 'parent')
    // F#/PowerShell use .NET handles; Julia's and Elixir's relationships are
    // read from a captured snapshot, not through accessors on an entity.
    // Haskell resolves detached references through snapshot functions.
    expect(parents.length > 0).toBe(!['fsharp', 'powershell', 'julia', 'elixir', 'erlang', 'haskell', 'clojure', 'lisp'].includes(port))
    for (const parent of parents) {
      const siblings = symbols.filter((symbol) => symbol.parent === parent.parent).toSorted(compareMembers(signals))
      for (const sibling of siblings.filter((symbol) => memberTier(symbol, signals) !== 'parent')) {
        expect(siblings.indexOf(parent), `${parent.id} before ${sibling.id}`).toBeLessThan(siblings.indexOf(sibling))
      }
    }
  })

  it('retains PowerShell listing roles when the same cmdlet also represents an entity', () => {
    const api = model('powershell')
    const signals = memberSignals('powershell')
    const owner = api.symbols.find((symbol) => symbol.id === 'LibTmux')!
    expect(owner.kind).toBe('module')
    const ordered = membersOf(api, owner, signals)
    const expected = ['Get-TmuxSession', 'Get-TmuxWindow', 'Get-TmuxPane']
    expect(ordered.slice(0, 3).map((symbol) => symbol.name)).toEqual(expected)
    for (const [index, name] of expected.entries()) {
      const symbol = ordered[index]
      expect(symbol.parent).toBe(owner.id)
      expect(symbol.kind).toBe('function')
      expect(signals.conceptIds.get(symbol.id)).toBe(['session', 'window', 'pane'][index])
      expect(memberTier(symbol, signals), name).toBe('listing')
    }
  })

  it('keeps PowerShell parent relationships on the returned native .NET handles', () => {
    const api = model('powershell')
    for (const [cmdlet, receiver, result] of [
      ['Get-TmuxSession', 'Server', 'Session'],
      ['Get-TmuxWindow', 'Session', 'Window'],
      ['Get-TmuxPane', 'Window', 'Pane'],
    ]) {
      const symbol = api.symbols.find((entry) => entry.id === `LibTmux\\${cmdlet}`)!
      expect(symbol).toMatchObject({ kind: 'function', parent: 'LibTmux' })
      expect(symbol.signatures.some((signature) => signature.returns === `LibTmux.${result}` &&
        signature.params.some((param) => param.name === receiver && param.type === `LibTmux.${receiver}`))).toBe(true)
      expect(api.symbols.some((entry) => entry.id === `LibTmux.${result}`)).toBe(false)
      const handle = model('csharp').symbols.find((entry) => entry.id === `LibTmux.${result}`)!
      expect(handle, result).toBeDefined()
      expect(membersOf(model('csharp'), handle).some((entry) => entry.name === 'Server' &&
        memberTier(entry, memberSignals('csharp')) === 'parent')).toBe(true)
    }
  })

  it('checks Julia captured relationships as free functions with their native receivers', () => {
    const api = model('julia')
    for (const [name, receiverTypes] of [
      ['sessions', ['Snapshot']],
      ['windows', ['SessionSnapshot', 'Snapshot']],
      ['panes', ['Snapshot', 'WindowSnapshot']],
      ['window', ['PaneSnapshot', 'WindowLink']],
      ['session', ['ClientSnapshot', 'WindowLink']],
    ] as const) {
      const symbol = api.symbols.find((entry) => entry.id === `LibTmux.${name}`)!
      expect(symbol.kind).toBe('function')
      expect(symbol.parent).toBeUndefined()
      expect(symbol.signatures.map((signature) => signature.params[0].type).sort())
        .toEqual(receiverTypes.map((type) => `LibTmux.${type}`).sort())
      for (const type of receiverTypes) {
        const owner = api.symbols.find((entry) => entry.id === `LibTmux.${type}`)!
        expect(owner, type).toBeDefined()
        expect(membersOf(api, owner).some((entry) => entry.id === symbol.id)).toBe(false)
      }
    }
  })

  it('leads the Erlang snapshot module with its physical listings and relationship traversal', () => {
    const api = model('erlang')
    const owner = api.symbols.find((symbol) => symbol.id === 'tmux_snapshot')!
    expect(owner.kind).toBe('module')
    const first = membersOf(api, owner).slice(0, 4)
    expect(first.map((symbol) => symbol.name)).toEqual(['sessions/1', 'windows/1', 'panes/1', 'related/3'])
    for (const symbol of first) {
      expect(symbol.kind).toBe('function')
      expect(symbol.parent).toBe(owner.id)
    }
  })

  it('does not promote scalar names, query fields, downward lookups, private or deprecated parents', () => {
    for (const [port, id] of [
      ['go', 'tmux.Client.Session'], ['go', 'tmux.Pane.SessionID'],
      ['java', 'io.github.libtmux.Server.Server.session'], ['rs', 'libtmux.tokio.Session.window'],
      ['kotlin', 'io.github.libtmux.kotlin.Window.Companion.session'],
      ['scala', 'io.github.libtmux.scaladsl.generated.WindowFields.session'],
      ['ts', 'selection.PaneWhere.window'], ['swift', 'Pane.windowID'],
    ]) {
      const symbol = model(port).symbols.find((entry) => (entry.publicId ?? entry.id) === id)!
      expect(symbol, id).toBeDefined()
      expect(memberTier(symbol, memberSignals(port)), id).not.toBe('parent')
    }
    const symbol = model('ts').symbols.find((entry) => entry.id === 'pane.Pane.server')!
    expect(memberTier({ ...symbol, modifiers: ['private'] }, memberSignals('ts'))).toBe('private')
    expect(memberTier({ ...symbol, apiScope: 'internal' }, memberSignals('ts'))).toBe('private')
    expect(memberTier({ ...symbol, doc: { summary: '', deprecated: 'Use another handle.' } }, memberSignals('ts'))).toBe('deprecated')
  })

  it('retains the parent relation when a broader concept also names the symbol', () => {
    const symbol = model('ts').symbols.find((entry) => entry.id === 'pane.Pane.server')!
    const signals = memberSignals('ts', [], {
      broad: { label: 'Generic access', symbols: { ts: symbol.id, py: 'other' } },
      parent: { label: 'Owning server', symbols: { ts: symbol.id }, parentObject: 'server' },
    })
    expect(signals.conceptIds.get(symbol.id)).toBe('broad')
    expect(memberTier(symbol, signals)).toBe('parent')
  })

  it('lists each Raku -async twin directly after its synchronous method', () => {
    const api = model('raku')
    const mentions = JSON.parse(readFileSync(join(DATA, 'mentions.json'), 'utf8')).mentions
    const owner = api.symbols.find((symbol) => symbol.id === 'LibTmux::Server')!
    const names = membersOf(api, owner, memberSignals('raku', mentions)).map((member) => member.name)
    const twins = names.filter((name) => name.endsWith('-async') && names.includes(name.slice(0, -'-async'.length)))
    expect(twins.length).toBeGreaterThan(5)
    for (const twin of twins) expect(names.indexOf(twin), twin).toBe(names.indexOf(twin.slice(0, -'-async'.length)) + 1)
  })

  it('ranks the Raku Server members that realise a shared concept above the rest', () => {
    const api = model('raku')
    const signals = memberSignals('raku')
    const owner = api.symbols.find((symbol) => symbol.id === 'LibTmux::Server')!
    const tiers = Object.fromEntries(membersOf(api, owner, signals).map((member) => [member.name, memberTier(member, signals)]))
    for (const name of ['options', 'hooks', 'environment', 'open-control', 'attach-async']) expect(tiers[name], name).toBe('concept')
    for (const name of ['query-sessions', 'query-windows', 'query-panes', 'query', 'query-async']) expect(tiers[name], name).toBe('query')
    // A window link is a placement, not a window, and an endpoint is a record, not a socket path.
    for (const name of ['query-window-links', 'endpoint', 'explain']) expect(tiers[name], name).toBe('public')
  })

  it('ranks a twin with its original even when guides discuss only the original', () => {
    const [symbol] = model('raku').symbols
    const member = (name: string) => ({ ...symbol!, id: `Owner.${name}`, publicId: `Owner.${name}`, name, kind: 'method' as const, parent: 'Owner', doc: undefined })
    const owner = { ...symbol!, id: 'Owner', publicId: 'Owner', name: 'Owner', kind: 'class' as const, parent: undefined }
    const symbols = ['zeta', 'close-async', 'close-all', 'close', 'menu-async'].map(member)
    const mentions = ['Owner.close', 'Owner.close-all', 'Owner.zeta'].map((id) => ({ port: 'raku', symbol: id }))
    const signals = memberSignals('raku', mentions, {})
    const ordered = membersOf({ port: 'raku', symbols: [owner, ...symbols] } as unknown as ApiModel, owner, signals)
    // `close-all` is another method: it follows the pair, and `menu-async` has no `menu`, so it stays public.
    expect(ordered.map((entry) => entry.name)).toEqual(['close', 'close-async', 'close-all', 'zeta', 'menu-async'])
    expect(ordered.map((entry) => memberTier(entry, signals))).toEqual(['discussed', 'discussed', 'discussed', 'discussed', 'public'])
    // A twin the guides mention as often as its original counts its own mentions, not the original's as well.
    const both = memberSignals('raku', [...mentions, { port: 'raku', symbol: 'Owner.close-async' }], {})
    expect([both.mentions.get('Owner.close'), both.mentions.get('Owner.close-async')]).toEqual([1, 1])
    expect(membersOf({ port: 'raku', symbols: [owner, ...symbols] } as unknown as ApiModel, owner, both).map((entry) => entry.name).slice(0, 2))
      .toEqual(['close', 'close-async'])
    // The convention is Raku's: another port's `close-async` is an unrelated name.
    expect(membersOf({ port: 'ts', symbols: [owner, ...symbols] } as unknown as ApiModel, owner, memberSignals('ts', mentions.map((m) => ({ ...m, port: 'ts' })), {}))
      .map((entry) => entry.name)).toEqual(['close', 'close-all', 'zeta', 'close-async', 'menu-async'])
  })

  it('exposes only explicit C++ public using declarations and keeps their original targets', () => {
    const api = model('cxx')
    const before = JSON.stringify(api)
    const source = api.symbols.find((entry) => entry.id === 'libtmux::detail::Row::server')!
    const owner = api.symbols.find((entry) => entry.id === 'libtmux::Pane')!
    const inherited = membersOf(api, owner).filter((member) => member.inheritedFrom)
    expect(inherited).toEqual([{ ...source, parent: owner.id, inheritedFrom: 'libtmux::detail::Row' }])
    const privateReceiver = { ...owner, id: 'libtmux::PrivateRow', publicId: 'libtmux::PrivateRow' }
    expect(membersOf({ ...api, symbols: [...api.symbols, privateReceiver] }, privateReceiver)).toEqual([])
    const override = { ...source, id: `${owner.id}::server`, publicId: `${owner.id}::server`, parent: owner.id }
    expect(membersOf({ ...api, symbols: [...api.symbols, override] }, owner).filter((member) => member.name === 'server')).toEqual([override])
    expect(JSON.stringify(api)).toBe(before)
  })
})
