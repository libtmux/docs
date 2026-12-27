import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import { describe, expect, it, vi } from 'vitest'
import { compareMembers, membersOf, memberSignals } from '@libtmux/api-model/reference'
import mentions from '../src/data/mentions.json'
import { API_MODELS, API_NAV, OWNER_KINDS, topLevelTypesOf } from '../src/lib/api-models'
import { apiTreeVersion, bucketForSymbol, firstEntry, membersByType, navTree, referenceNavigation, referenceIndexSections, referenceTree } from '../src/lib/api-tree'
import { API_MODEL_PORTS } from '../src/lib/ports'
import { CORE_HOME } from '../src/lib/core-home'
import type { ApiTreeBucket, ApiTreeJson } from '../src/lib/api-search'
import { tmuxReferenceContext, tmuxReferenceTree } from '../src/lib/tmux-reference'
import { GET as referenceTreeRoute } from '../src/pages/reference/tree.json'
import { SITE_BUILT, sitePath } from './site-root'

const PRIMARY_OBJECT_BUCKETS = new Set(['server', 'session', 'window', 'pane', 'client'])
const PORTS = API_MODEL_PORTS.map((port) => port.slug)

const segments = (id: string) => id.split(/::|[.:/]/).filter(Boolean)

const primaryServerId = (port: string) => {
  const binding = CORE_HOME[port].objects!.server
  if (typeof binding === 'string') return binding
  const known = new Set(API_MODELS[port].symbols.map((symbol) => symbol.publicId ?? symbol.id))
  return binding.find((id) => known.has(id)) ?? binding[0]!
}

// The sidebar's catalog is kept per inventory, so an inventory made anew for each page would rebuild it on every page.
describe('API sidebar inventory', () => {
  it.each(PORTS)('is made once for %s, not for each page', (port) => {
    expect(referenceTree(port)).toBe(referenceTree(port))
  })

  it('is made once for each tmux version', () => {
    expect(tmuxReferenceContext('latest').inventory).toBe(tmuxReferenceTree('latest'))
    expect(tmuxReferenceTree('latest')).toBe(tmuxReferenceTree('latest'))
  })
})

// Every reference page carries this version, so whatever it covers uploads all of them again when it changes.
describe('the version that keeps saved sidebar rows', () => {
  const version = (port: string, change: (json: string) => string = (json) => json) =>
    apiTreeVersion(JSON.parse(change(JSON.stringify(API_MODELS[port]))), navTree(port))

  it.each(PORTS)('is the same for %s at another commit', (port) => {
    expect(version(port, (json) => json.replace(/(?<![0-9a-f])[0-9a-f]{40}(?![0-9a-f])/g, 'f'.repeat(40)))).toBe(version(port))
  })

  it('is the same after an edit that no row shows', () => {
    const { symbols } = API_MODELS.go
    const edited = symbols.map((symbol) => ({ ...symbol, doc: { ...symbol.doc, summary: 'Reworded.' },
      ...(symbol.source ? { source: { ...symbol.source, line: (symbol.source.line ?? 0) + 9 } } : {}) }))
    expect(apiTreeVersion({ ...API_MODELS.go, symbols: edited }, navTree('go'))).toBe(version('go'))
  })

  it('is new when a row would read, link or sort differently', () => {
    const { symbols, ...rest } = API_MODELS.go
    const [first, ...others] = symbols
    const changed = [
      [{ ...first, name: 'Renamed' }, ...others], [{ ...first, slug: 'moved' }, ...others], [{ ...first, kind: 'enum' as const }, ...others],
      others, [...others, first],
    ].map((list) => apiTreeVersion({ ...rest, symbols: list }, navTree('go')))
    const versions = [version('go'), ...changed, apiTreeVersion({ ...rest, symbols: [...symbols] }, navTree('go').toReversed()),
      apiTreeVersion({ ...rest, symbols: [...symbols] }, navTree('go'), { [first.id]: '/elsewhere/' })]
    expect(new Set(versions).size).toBe(versions.length)
  })
})

describe('active API sidebar category', () => {
  it.each(PORTS)('honors the explicit placement of each %s declaration', (port) => {
    const model = API_MODELS[port]
    const nav = API_NAV[port]
    for (const symbol of model.symbols) {
      const expected = nav.placement[symbol.publicId ?? symbol.id]
      if (expected !== undefined) expect(bucketForSymbol(model, nav, symbol), symbol.id).toBe(expected)
    }
  })

  it.each([
    ['Connect-TmuxServer', 'server'], ['Get-TmuxPane', 'pane'],
    ['Get-TmuxClient', 'client'], ['Connect-TmuxControl', 'control'],
  ])('opens %s in %s instead of its parent module under Other', (name, expected) => {
    const model = API_MODELS.powershell
    const symbol = model.symbols.find((item) => item.name === name)!
    expect(symbol.parent).toBe('LibTmux')
    expect(API_NAV.powershell.placement.LibTmux).toBe('__unplaced')
    expect(bucketForSymbol(model, API_NAV.powershell, symbol)).toBe(expected)
  })

  it('falls back to the nearest placed owner and stops at missing or cyclic parents', () => {
    const original = API_MODELS.powershell
    const owner = original.symbols.find((item) => item.name === 'Get-TmuxPane')!
    const member = { ...owner, id: 'pane-member', parent: owner.id, publicId: undefined }
    const model = { ...original, symbols: [...original.symbols, member] }
    expect(bucketForSymbol(model, API_NAV.powershell, member)).toBe('pane')
    expect(bucketForSymbol(model, API_NAV.powershell, { ...member, parent: 'missing' })).toBeUndefined()
    const cycle = { ...member, parent: member.id }
    expect(bucketForSymbol({ ...model, symbols: [cycle] }, API_NAV.powershell, cycle)).toBeUndefined()
    expect(bucketForSymbol(undefined, undefined, undefined)).toBeUndefined()
  })
})

describe('Lua API sidebar', () => {
  it('files exported Server under its public tmux domain', () => {
    const tree = navTree('lua')
    const server = tree.find((bucket) => bucket.id === 'server')
    const internal = tree.find((bucket) => bucket.id === 'internal')

    expect(server).toBeDefined()
    expect(server!.entries.map((entry) => entry.id)).toContain('libtmux.Server')
    expect(internal?.entries.some((entry) => entry.id === 'libtmux.Server') ?? false).toBe(false)
  })

  it('keeps field records and command results out of the Server domain', () => {
    const tree = navTree('lua')
    const ids = (id: string) => tree.find((bucket) => bucket.id === id)?.entries.map((entry) => entry.id) ?? []

    // The handle `start_server` returns for a server the caller owns sits beside Server.
    expect(ids('server')).toEqual(['libtmux.Server', 'libtmux.OwnedServer'])
    expect(ids('formats')).toEqual(expect.arrayContaining(['libtmux.Fields.Server', 'libtmux.Fields.Pane']))
    expect(ids('commands')).toContain('libtmux.CommandOutcome')
  })

  it('opens each tmux object domain on its handle class', () => {
    const tree = navTree('lua')
    for (const [bucket, id] of [
      ['session', 'libtmux.Session'],
      ['window', 'libtmux.Window'],
      ['pane', 'libtmux.Pane'],
      ['client', 'libtmux.Client'],
    ]) {
      expect(tree.find((b) => b.id === bucket)?.entries[0]?.id, bucket).toBe(id)
    }
  })
})

describe('Haskell API sidebar', () => {
  it('groups by the shared tmux roles and opens Server on its module', () => {
    const tree = navTree('haskell')
    expect(tree.slice(0, 5).map((bucket) => bucket.id)).toEqual(['server', 'session', 'window', 'pane', 'client'])
    expect(tree.some((bucket) => bucket.label.startsWith('LibTmux'))).toBe(false)
    expect(tree.slice(0, 4).map((bucket) => firstEntry(bucket)?.id)).toEqual([
      'LibTmux.Server', 'LibTmux.Snapshot#t:Session', 'LibTmux.Snapshot#t:Window', 'LibTmux.Snapshot#t:Pane',
    ])
  })

  it('keeps handle ownership in Server and groups scoped operations by object', () => {
    const model = API_MODELS.haskell
    const nav = API_NAV.haskell
    const exported = model.symbols.filter((symbol) => symbol.parent === 'LibTmux.Server')
    for (const symbol of exported) expect(bucketForSymbol(model, nav, symbol), symbol.id).toBeDefined()
    for (const [bucket, names] of [
      ['server', ['v:withServer', 'v:withRuntime', 'v:capture']],
      ['control', ['v:withControl']],
      ['capabilities', ['v:serverCapabilities']],
      ['session', ['v:createSession', 'v:createSessionWith', 'v:killSession']],
      ['window', ['v:createWindow', 'v:linkWindow', 'v:selectWindowLink', 'v:resizeWindow']],
      ['pane', ['v:splitPane', 'v:sendKeys', 'v:capturePane', 'v:waitForText', 't:PaneWaitOptions', 'v:resizePane']],
      ['environment', ['v:getEnvironment', 'v:setEnvironment', 'v:unsetEnvironment']],
      ['options-functions', ['v:readOption', 'v:setOptionWith', 'v:unsetOptionWith']],
      ['hooks', ['v:readHook', 'v:setHookWith', 'v:unsetHookWith']],
      ['buffers', ['v:loadBuffer', 'v:readBuffer', 'v:pasteBufferWith']],
      ['layout', ['t:NamedLayout']],
      ['errors', ['t:TmuxException']],
    ] as const) for (const name of names) {
      const id = `LibTmux.Server#${name}`
      const symbol = model.symbols.find((entry) => entry.id === id)
      expect(symbol, id).toBeDefined()
      expect(bucketForSymbol(model, nav, symbol), id).toBe(bucket)
    }
    const recovery = model.symbols.find((entry) => entry.id === 'LibTmux.Recovery#t:CreationRecovery')!
    expect(recovery).toBeDefined()
    expect(bucketForSymbol(model, nav, recovery)).toBe('server')
  })
})

describe('shared reference index sections', () => {
  it.each(PORTS)('leads the %s index and exports with its Server', (port) => {
    const sections = referenceIndexSections(port)
    if (port === 'haskell') {
      expect([...sections[0].types, ...sections[0].free][0]).toMatchObject({ id: 'LibTmux.Server', kind: 'module' })
    } else if (port === 'powershell') expect(sections[0].free.map((symbol) => symbol.name))
      .toEqual(expect.arrayContaining(['Connect-TmuxServer', 'Get-TmuxServer', 'New-TmuxServer']))
    else if (port === 'ocaml') {
      expect(sections[0].types).toEqual([])
      expect(sections[0].free.slice(0, 2).map((symbol) => [symbol.id, symbol.kind]))
        .toEqual([['Libtmux_unix.Client', 'module'], ['Libtmux_eio.Client', 'module']])
      expect(firstEntry(navTree(port)[0]!)?.id).toBe('Libtmux_unix.Client')
    } else if (port === 'clojure') expect(sections[0].types[0].name).toBe('libtmux.core')
    else if (port === 'erlang') expect(sections[0].types[0]).toMatchObject({ name: 'tmux_server', kind: 'module' })
    else if (port !== 'haskell') expect(sections[0].types[0].publicId ?? sections[0].types[0].id).toBe(primaryServerId(port))
    expect(sections[0].id).toBe('server')
    const ids = sections.flatMap((section) => [...section.types, ...section.free]).map((symbol) => symbol.id)
    expect(new Set(ids).size).toBe(ids.length)
    const available = new Set(sections.map((section) => section.id))
    expect(sections.map((section) => section.id).filter((id) => PRIMARY_OBJECT_BUCKETS.has(id)))
      .toEqual([...PRIMARY_OBJECT_BUCKETS].filter((id) => available.has(id)))
  })

  it('lists every core PowerShell cmdlet under its module without workspace-only commands', () => {
    const expected = API_MODELS.powershell.symbols.filter((symbol) => symbol.command && symbol.product === 'core').map((symbol) => symbol.id).sort()
    const listed = referenceIndexSections('powershell').flatMap((section) => [...section.types, ...section.free])
      .filter((symbol) => symbol.command).map((symbol) => symbol.id).sort()
    expect(expected).toHaveLength(58)
    expect(listed).toEqual(expected)
  })
})

describe('core reference inventory', () => {
  it.each(PORTS)('publishes every reachable %s core declaration without product-only records', async (port) => {
    const navigation = referenceNavigation(port)!
    const model = navigation.model
    const core = model.symbols.filter((symbol) =>
      !['mcp', 'workspace'].includes(symbol.product ?? 'core') || symbol.apiScope === 'internal')
    const coreIds = new Set(core.map((symbol) => symbol.id))
    // A tuple variant's positional fields are its payload: its page shows them and the tree does not.
    const tuples = new Set(model.symbols.filter((symbol) => symbol.variant === 'tuple').map((symbol) => symbol.id))
    const payload = new Set(core.filter((symbol) => tuples.has(symbol.parent!) && /^\d+$/.test(symbol.name)).map((symbol) => symbol.id))
    const expected = [...coreIds].filter((id) => !payload.has(id)).sort()
    const identities = new Map(model.symbols.flatMap((symbol) =>
      [[symbol.id, symbol.id], [symbol.publicId ?? symbol.id, symbol.id]] as const))
    const allMembers = navigation.members
    const before = structuredClone([...membersByType(port)])
    vi.stubEnv('LIBTMUX_DOCS_PORT', port)
    let tree: ApiTreeJson
    try {
      const response = await referenceTreeRoute({} as never)
      expect(response.status).toBe(200)
      tree = await response.json()
    } finally {
      vi.unstubAllEnvs()
    }
    const roots = (buckets: ApiTreeBucket[]): string[] => buckets.flatMap((bucket) =>
      [...bucket.types.map((entry) => entry.id), ...roots(bucket.children)])
    const listed = [...roots(tree.buckets), ...Object.values(tree.members).flatMap((rows) => rows.map((row) => row[2]!))]
    expect([...new Set(listed.map((id) => identities.get(id) ?? id))].sort()).toEqual(expected)
    const reachable = new Set<string>()
    const visit = (id: string) => {
      if (reachable.has(id)) return
      reachable.add(id)
      for (const row of tree.members[id] ?? []) visit(row[2]!)
    }
    roots(tree.buckets).forEach(visit)
    expect([...new Set([...reachable].map((id) => identities.get(id) ?? id))].sort()).toEqual(expected)
    for (const [owner, rows] of Object.entries(tree.members)) {
      expect(reachable.has(owner), `${port}: orphan owner ${owner}`).toBe(true)
      // A member that owns members of its own is listed by the public id its lazy branch is keyed by.
      expect(rows.map((row) => row.slice(0, 3))).toEqual(allMembers.get(owner)!
        .filter((member) => coreIds.has(member.id))
        .map((member) => {
          const publicId = model.symbols.find((symbol) => symbol.id === member.id)?.publicId
          return [member.name, member.slug, publicId && tree.members[publicId] ? publicId : member.id]
        }))
    }
    expect([...membersByType(port)]).toEqual(before)
  })
})

describe('enum members in the tree', () => {
  // The ranking by use puts a method between two cases of an enum in each of these ports, and in Rust a variant that the
  // docs mention above the methods and the others below.
  it.each(['rs', 'java', 'swift'])('lists the variants of every %s enum together, ahead of its other members, in their ranked order', (port) => {
    const model = API_MODELS[port]
    const byId = new Map(model.symbols.map((symbol) => [symbol.id, symbol]))
    const variant = (symbol: { variant?: string; kind: string }) => Boolean(symbol.variant || symbol.kind === 'constant')
    const partitioned = (flags: boolean[]) => [...flags].sort((a, b) => Number(b) - Number(a))
    const signals = memberSignals(port, mentions.mentions)
    const members = membersByType(port)
    const enums = model.symbols.filter((symbol) => symbol.kind === 'enum' && members.has(symbol.publicId ?? symbol.id))
    expect(enums.length).toBeGreaterThan(0)
    const ranked = enums.filter((owner) => {
      const flags = membersOf(model, owner, signals).map(variant)
      return flags.some((flag, i) => flag !== partitioned(flags)[i])
    })
    expect(ranked.length, `${port}: an enum whose ranked order interleaves variants and methods`).toBeGreaterThan(0)
    for (const owner of enums) {
      const rows = members.get(owner.publicId ?? owner.id)!
      const flags = rows.map((row) => variant(byId.get(row.id)!))
      expect(flags, `${owner.id}: variants, then the rest`).toEqual(partitioned(flags))
      // Each group keeps the order the ranking gave it.
      const order = membersOf(model, owner, signals).map((symbol) => symbol.id)
      for (const group of [true, false]) {
        const ids = rows.filter((row) => variant(byId.get(row.id)!) === group).map((row) => row.id)
        expect(ids, `${owner.id}: ${group ? 'variants' : 'other members'} keep their order`).toEqual(order.filter((id) => ids.includes(id)))
      }
    }
  })
})

describe('major tmux object domains', () => {
  it('exposes Julia snapshot discovery in Server without inventing Server methods', () => {
    const server = navTree('julia').find((bucket) => bucket.id === 'server')!
    expect(server.entries.slice(0, 6).map((entry) => entry.name)).toEqual([
      'Server', 'snapshot', 'sessions', 'windows', 'panes', 'clients',
    ])
    expect(API_NAV.julia.placement['LibTmux.sessions']).toBe('session')
    expect(membersByType('julia').get('LibTmux.Server')?.map((member) => member.name))
      .not.toContain('sessions')
    const sections = referenceIndexSections('julia')
    for (const name of ['sessions', 'windows', 'panes', 'clients']) {
      const entries = sections.flatMap((section) => [...section.types, ...section.free])
        .filter((symbol) => symbol.id === `LibTmux.${name}`)
      expect(entries, name).toHaveLength(1)
      expect(entries[0].signatures.some((signature) => signature.params.some((param) => param.type === 'LibTmux.Snapshot'))).toBe(true)
    }
  })

  it.each([
    ['session', ['sessions', 'session', 'new_session', 'rename_session', 'kill_session']],
    ['window', ['windows', 'window', 'new_window', 'split_window', 'select_window', 'rename_window']],
    ['pane', ['panes', 'select_pane', 'resize_pane', 'move_pane', 'swap_pane', 'respawn_pane', 'kill_pane']],
    ['client', ['clients', 'switch_client', 'detach_client']],
  ])('puts Julia %s operations before supporting identities and predicates', (id, names) => {
    const bucket = navTree('julia').find((bucket) => bucket.id === id)!
    expect(bucket.entries.slice(0, names.length).map((entry) => entry.name))
      .toEqual(names)
    expect(firstEntry(bucket)?.name).toBe(names[0])
  })

  it.each([
    ['server', ['New-TmuxServer', 'Get-TmuxServer', 'Connect-TmuxServer', 'Stop-TmuxServer']],
    ['session', ['Get-TmuxSession', 'Select-TmuxSession', 'New-TmuxSession', 'Enter-TmuxSession', 'Rename-TmuxSession', 'Remove-TmuxSession']],
    ['window', ['Get-TmuxWindow', 'Select-TmuxWindow', 'New-TmuxWindow', 'New-TmuxWindowLink', 'Set-TmuxWindowSize', 'Move-TmuxWindow', 'Rename-TmuxWindow', 'Remove-TmuxWindowLink', 'Remove-TmuxWindow']],
    ['pane', ['Get-TmuxPane', 'Select-TmuxPane', 'Get-TmuxPaneContent', 'Split-TmuxPane', 'Send-TmuxText', 'Invoke-TmuxPaneCommand', 'Wait-TmuxPaneText', 'Update-TmuxPane', 'Set-TmuxPaneSize', 'Remove-TmuxPane']],
    ['control', ['Connect-TmuxControl', 'Watch-TmuxEvent', 'Wait-TmuxChannel', 'Invoke-TmuxControlCommand', 'Disconnect-TmuxControl']],
  ])('orders PowerShell %s cmdlets around reading, selection, work and teardown', (id, names) => {
    const bucket = navTree('powershell').find((bucket) => bucket.id === id)!
    expect(bucket.entries.map((entry) => entry.name)).toEqual(names)
    expect(firstEntry(bucket)?.name).toBe(names[0])
  })

  it('puts Kotlin handles before builders and Rust Server before helpers', () => {
    // Rust has a Server in each client, labelled by its module, and both lead the bucket.
    for (const [port, bucket, name] of [['rs', 'server', '…blocking::Server'], ['kotlin', 'session', 'Session'], ['kotlin', 'window', 'Window']]) {
      expect(navTree(port).find((entry) => entry.id === bucket)?.entries[0].name).toBe(name)
    }
    expect(navTree('rs').find((entry) => entry.id === 'server')?.entries.slice(0, 2).map((entry) => entry.id))
      .toEqual(['libtmux.blocking.Server', 'libtmux.tokio.Server'])
    expect(navTree('rs').find((entry) => entry.id === 'server')?.entries.some((entry) => entry.name.startsWith('__fuzz_'))).toBe(false)
    // The fuzz hooks are #[doc(hidden)] and outside the crates' public inventory, so no bucket lists one.
    expect(API_MODELS.rs.symbols.some((entry) => entry.name.startsWith('__fuzz_'))).toBe(false)
    expect(navTree('rs').flatMap((entry) => entry.entries).some((entry) => entry.name.startsWith('__fuzz_'))).toBe(false)
  })
  it('distinguishes Scala variants without long package labels', () => {
    const names = navTree('scala').find((entry) => entry.id === 'window')!.entries.map((entry) => entry.name)
    expect(names).toContain('Window (Direct API)')
    expect(names).toContain('Window (Cats Effect)')
    expect(names).toContain('Window (Ox)')
  })
  it('covers every reference port in both the model and navigation', () => {
    expect(Object.keys(API_MODELS).sort()).toEqual([...PORTS].sort())
    expect(Object.keys(API_NAV).sort()).toEqual([...PORTS].sort())
  })
  it('separates OCaml live server connections from captured client observations', () => {
    const buckets = navTree('ocaml')
    expect(buckets.find((bucket) => bucket.id === 'server')!.entries.slice(0, 2).map((entry) => entry.id))
      .toEqual(['Libtmux_unix.Client', 'Libtmux_eio.Client'])
    expect(buckets.find((bucket) => bucket.id === 'client')!.entries.map((entry) => entry.id))
      .toContain('Libtmux.Client_observation')
    expect(API_MODELS.ocaml.symbols.some((symbol) => symbol.kind === 'class' && symbol.name === 'Server')).toBe(false)
  })
  it.each(PORTS)('uses the same useful member order for %s pages and lazy branches', (port) => {
    const model = API_MODELS[port]!
    const branches = membersByType(port)
    const compare = compareMembers(memberSignals(port, mentions.mentions))
    const primaryNames = port === 'lean' ? ['Connection', 'Session', 'Window', 'WindowLink', 'Pane', 'AttachedClient', 'Snapshot']
      : port === 'lisp' ? ['client', 'session', 'window', 'pane', 'snapshot'] : ['Server', 'Session', 'Window', 'Pane', 'Client', 'Snapshot']
    const owners = model.symbols.filter((symbol) => ['powershell', 'clojure', 'erlang'].includes(port)
      ? symbol.kind === 'module'
      : port === 'haskell' ? OWNER_KINDS.has(symbol.kind)
      : OWNER_KINDS.has(symbol.kind) && [...primaryNames, ...(port === 'ocaml' ? ['Client_observation', 'Window_link'] : [])].includes(symbol.name))
    if (port === 'powershell') expect(owners.map((owner) => owner.name).sort()).toEqual(['LibTmux', 'LibTmux.Workspace'])
    else if (port === 'ocaml') expect(owners.filter((owner) => owner.name === 'Client').map((owner) => owner.id))
      .toEqual(['Libtmux_eio.Client', 'Libtmux_unix.Client'])
    else if (port === 'haskell') expect(owners.map((owner) => owner.name))
      .toEqual(expect.arrayContaining(['LibTmux.Id', 'LibTmux.Value', 'LibTmux.Version', 'IdError']))
    else if (port === 'clojure') expect(owners.map((owner) => owner.name).sort())
      .toEqual(['libtmux.async', 'libtmux.control', 'libtmux.core', 'libtmux.core-async', 'libtmux.data', 'libtmux.spec'])
    else if (port === 'erlang') expect(owners.map((owner) => owner.name)).toEqual(expect.arrayContaining(['tmux_server', 'tmux_snapshot']))
    else expect(owners.some((owner) => (owner.publicId ?? owner.id) === primaryServerId(port)), port).toBe(true)
    for (const owner of owners) {
      const displayed = membersOf(model, owner, memberSignals(port, mentions.mentions)).sort(compare)
      expect(branches.get(owner.publicId ?? owner.id)?.map((member) => member.id) ?? [], `${port}:${owner.id}`)
        .toEqual(displayed.map((member) => member.id))
    }
  })
  it.each(['kotlin', 'scala', 'ts'])('puts %s listings first in lazily expanded branches', (port) => {
    // Scala's Ox package names the direct Server through a plain alias, which lists no members of its own.
    const servers = API_MODELS[port]!.symbols.filter((symbol) => symbol.name === 'Server' && !symbol.parent &&
      !(symbol.kind === 'typealias' && !symbol.modifiers.includes('opaque')))
    expect(servers.length).toBeGreaterThan(0)
    for (const server of servers) {
      const names = membersByType(port).get(server.publicId ?? server.id)!.map((member) => member.name)
      for (const listing of ['sessions', 'windows', 'panes', 'clients']) {
        expect(names.indexOf(listing), `${server.id}.${listing}`).toBeGreaterThanOrEqual(0)
        expect(names.indexOf(listing), `${server.id}.${listing}`).toBeLessThan(names.indexOf('newSession'))
      }
      expect(names.indexOf('newSession'), server.id).toBeLessThan(names.indexOf(port === 'ts' ? 'toString' : 'asJava'))
    }
  })
  it('puts a domain’s shallowest primary object first across ports', () => {
    for (const port of PORTS) {
      for (const bucket of navTree(port).filter((candidate) => PRIMARY_OBJECT_BUCKETS.has(candidate.id))) {
        const primary = bucket.entries
          .filter((entry) => OWNER_KINDS.has(entry.kind) && segments(entry.id).at(-1)?.toLowerCase() === bucket.label.toLowerCase())
          .toSorted((left, right) => segments(left.id).length - segments(right.id).length)[0]

        if (primary) expect(bucket.entries[0]?.id, `${port}:${bucket.id}`).toBe(primary.id)
      }
    }
  })
})

describe.skipIf(!SITE_BUILT)('rendered reference ordering', () => {
  it.each(PORTS)('keeps %s index cards and lazy navigation in the curated order', (port) => {
    const window = new Window()
    try {
      // A template keeps scripts and preload links inert during this HTML audit.
      const template = window.document.createElement('template')
      template.innerHTML = readFileSync(sitePath(port, 'reference/index.html'), 'utf8')
      const lazy = JSON.parse(readFileSync(sitePath(port, 'reference/tree.json'), 'utf8'))
      const navigation = referenceNavigation(port)!
      const tree = navTree(port).filter((bucket) => PRIMARY_OBJECT_BUCKETS.has(bucket.id))
      const cardIds = new Set(topLevelTypesOf(API_MODELS[port]!).map((symbol) => symbol.publicId ?? symbol.id))
      for (const bucket of tree) {
        const section = template.content.getElementById(`section-${bucket.id}`)?.closest('details')
        const cards = [...section?.querySelectorAll('.api-index-card__link') ?? []]
          .map((link) => new URL(link.getAttribute('href')!, 'https://libtmux.org').pathname.split('/').filter(Boolean).at(-1))
        const types = bucket.entries.filter((entry) => !entry.shortcut && cardIds.has(entry.id))
        const free = bucket.entries.filter((entry) => !entry.shortcut && !cardIds.has(entry.id))
        expect(cards, `${port}:${bucket.id}`).toEqual([...types, ...free].map((entry) => entry.slug))
        const declarations = [...section?.querySelectorAll(':scope > div > dl > dt[id]') ?? []]
          .map((entry) => entry.id)
        expect(declarations, `${port}:${bucket.id} inline declarations`)
          .toEqual([])
        for (const entry of free) {
          expect(template.content.getElementById(entry.id)?.querySelector('.api-index-card__link')?.getAttribute('href'),
            `${port}:${entry.id} retains its index fragment`).toContain(`/${entry.slug}/`)
        }
        expect(lazy.buckets.find((entry: { id: string }) => entry.id === bucket.id)?.types.map((entry: { id: string }) => entry.id))
          .toEqual(navigation.tree.find((entry) => entry.id === bucket.id)!.entries.map((entry) => entry.id))
      }
      const coreIds = new Set(navigation.model.symbols.filter((symbol) =>
        !['mcp', 'workspace'].includes(symbol.product ?? 'core') || symbol.apiScope === 'internal')
        .flatMap((symbol) => [symbol.id, symbol.publicId ?? symbol.id]))
      const coreMembers = [...navigation.members].filter(([owner]) => coreIds.has(owner))
        .map(([owner, members]) => [owner, members.filter((member) => coreIds.has(member.id))] as const)
        .filter(([, members]) => members.length)
      expect(Object.keys(lazy.members), `${port}: core owner keys`).toEqual(coreMembers.map(([owner]) => owner))
      for (const [owner, members] of coreMembers) {
        expect(lazy.members[owner]?.map((member: string[]) => member.slice(0, 2)), `${port}:${owner}`)
          .toEqual(members.map((member) => [member.name, member.slug]))
      }
    } finally {
      window.happyDOM.abort()
    }
  })
})
