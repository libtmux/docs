import { describe, expect, it } from 'vitest'
import type { ApiModelBase, ApiSymbol } from '@libtmux/api-model'
import type { PortNavData } from '../src/lib/api-models'
import { bucketTotal, cutAtSeparators, firstEntry, membersByTypeFor, navTreeFor, referenceBreadcrumbs, referenceIndexSectionsFor, referenceTreeFor } from '../src/lib/api-tree'
import { searchApi } from '../src/lib/api-search'

const symbol = (id: string, kind: ApiSymbol['kind'], parent?: string): ApiSymbol => ({
  id, name: id, qualifiedName: id, kind, parent, slug: id.replaceAll(':', '-'),
  apiScope: 'internal', modifiers: [], signatures: [], source: { file: 'tmux.h' },
})
const model: ApiModelBase = { extractor: 'fixture', symbols: [
  symbol('value', 'union'), symbol('value:nested', 'union', 'value'),
  symbol('value:nested:integer', 'attribute', 'value:nested'), symbol('read', 'function'),
  { ...symbol('one:callback', 'function'), name: 'callback' },
  { ...symbol('two:callback', 'function'), name: 'callback' },
] }
const entry = (id: string) => {
  const item = model.symbols.find((candidate) => candidate.id === id)!
  return { id, name: item.name, kind: item.kind, slug: item.slug! }
}
const nav: PortNavData = {
  port: 'tmux',
  buckets: [{ id: 'source', label: 'Source', collapsed: false, children: [
    { id: 'header', label: 'Header', collapsed: true, children: [
      { id: 'types', label: 'Types', collapsed: true },
    ] },
  ] }],
  assignments: { source: [entry('read'), entry('one:callback'), entry('two:callback')], header: [], types: [entry('value')] },
  placement: { read: 'source', 'one:callback': 'source', 'two:callback': 'source', value: 'types' },
  unplaced: [],
}

describe('source catalog reference navigation', () => {
  it.each([
    ['rs', 'blocking.Runtime', 'Runtime', 'blocking.Runtime.spawn', 'spawn', 'libtmux::blocking::Runtime', 'Runtime::spawn'],
    ['ts', 'client.Client', 'Client', 'client.Client.session', 'session', 'Client', 'Client.session'],
    ['ruby', 'LibTmux::Async', 'Async', 'LibTmux::Async::ControlConnection', 'ControlConnection', 'LibTmux::Async', 'Async::ControlConnection'],
    ['cxx', 'libtmux::FilterExpr', 'FilterExpr', 'libtmux::FilterExpr::Node', 'Node', 'libtmux::FilterExpr', 'FilterExpr::Node'],
  ])('serializes native %s picker names while retaining identities and links', (port, ownerId, ownerName, childId, childName, qualified, short) => {
    const owner = { ...symbol(ownerId, 'class'), name: ownerName, source: { file: 'crates/libtmux/src/lib.rs' } }
    const child = { ...symbol(childId, 'class', ownerId), name: childName, source: owner.source }
    const catalog = { extractor: 'fixture', symbols: [owner, child] }
    const json = referenceTreeFor(port, catalog, [{ id: 'objects', label: 'Objects', collapsed: false, children: [],
      entries: [{ id: ownerId, name: ownerName, kind: owner.kind, slug: owner.slug! }] }])
    const records = searchApi(json, '')
    expect(records.find((record) => record.id === ownerId)?.qualifiedName).toBe(qualified)
    expect(records.find((record) => record.id === childId)?.shortName).toBe(short)
    expect(records.map((record) => [record.id, record.slug])).toEqual([[ownerId, owner.slug], [childId, child.slug]])
    // A nested type that is itself a category entry carries the same spelling on that entry.
    const nested = referenceTreeFor(port, catalog, [{ id: 'objects', label: 'Objects', collapsed: false, children: [],
      entries: [owner, child].map((item) => ({ id: item.id, name: item.name, kind: item.kind, slug: item.slug! })) }])
    expect(nested.buckets[0]!.types.map((entry) => [entry.id, entry.shortName])).toEqual([[ownerId, ownerName], [childId, short]])
    expect(searchApi(nested, '').find((record) => record.id === childId)?.shortName).toBe(short)
  })

  it('shares ordered sections, counts, search and nested union members without a library port', () => {
    const tree = navTreeFor(model, nav)
    expect(tree[0].entries.map((item) => item.name)).toEqual(['read', 'one:callback', 'two:callback'])
    expect(bucketTotal(tree[0])).toBe(4)
    expect(firstEntry(tree[0])?.slug).toBe('value')
    const sections = referenceIndexSectionsFor(model, tree)
    expect(sections.map((section) => [section.id, section.name, section.collapsed])).toEqual([
      ['source', 'Source', false], ['types', 'Source — Header — Types', true],
    ])
    expect(sections[1].types.map((item) => item.id)).toEqual(['value'])
    const json = referenceTreeFor('tmux:3.7c', model, tree)
    expect(json.port).toBe('tmux:3.7c')
    expect(json.members.value[0].slice(0, 5)).toEqual(['value:nested', 'value-nested', 'value:nested', 'union', 'types'])
    expect(json.members['value:nested'][0][2]).toBe('value:nested:integer')
    expect(searchApi(json, '').map((item) => item.id).sort()).toEqual(model.symbols.map((item) => item.id).sort())
    expect(searchApi(json, 'value:nested', 'types').map((item) => item.id)).toContain('value:nested')
    expect(searchApi(json, 'value:nested:integer', 'members').map((item) => item.id)).toEqual(['value:nested:integer'])
    expect(model).not.toHaveProperty('port')
  })

  it('does not share member caches between releases with the same scope', () => {
    const first = membersByTypeFor('tmux', model)
    const next: ApiModelBase = { ...model, symbols: model.symbols.filter((item) => item.id !== 'value:nested:integer') }
    const second = membersByTypeFor('tmux', next)
    expect(first.get('value:nested')?.map((item) => item.id)).toEqual(['value:nested:integer'])
    expect(second.has('value:nested')).toBe(false)
    expect(membersByTypeFor('tmux', model)).toEqual(first)
  })

  it.each([
    [false, false, false, false],
    [false, true, false, true],
    [false, false, true, true],
    [true, false, false, true],
  ])('inherits closed sections for parent=%s child=%s grandchild=%s', (parent, child, grandchild, expected) => {
    const compiled = structuredClone(nav)
    compiled.buckets[0].collapsed = parent
    compiled.buckets[0].children![0].collapsed = child
    compiled.buckets[0].children![0].children![0].collapsed = grandchild
    const sections = referenceIndexSectionsFor(model, navTreeFor(model, compiled))
    expect(sections.map((section) => section.id)).toEqual(['source', 'types'])
    expect(sections[0].collapsed).toBe(parent)
    expect(sections[1].collapsed).toBe(expected)
    expect(sections[1].types.map((item) => item.id)).toEqual(['value'])
  })

  it('filters products only when requested and preserves internal declarations and input records', () => {
    const catalog: ApiModelBase = { extractor: 'fixture', symbols: [
      { ...symbol('workspace', 'struct'), product: 'workspace', apiScope: 'exported' },
      { ...symbol('workspace:public', 'attribute', 'workspace'), product: 'workspace', apiScope: 'exported' },
      { ...symbol('internal', 'union'), product: 'workspace' },
      symbol('internal:field', 'attribute', 'internal'),
    ] }
    const compiled: PortNavData = { port: 'fixture', buckets: [{ id: 'all', label: 'All', collapsed: false }],
      assignments: { all: catalog.symbols.filter((item) => !item.parent).map((item) => ({ id: item.id, name: item.name, kind: item.kind, slug: item.slug! })) },
      placement: { workspace: 'all', internal: 'all' }, unplaced: [] }
    const cached = membersByTypeFor('fixture', catalog)
    const before = structuredClone([...cached])
    const all = referenceTreeFor('fixture', catalog, navTreeFor(catalog, compiled))
    expect(searchApi(all, '').map((item) => item.id).sort()).toEqual(catalog.symbols.map((item) => item.id).sort())
    const core = referenceTreeFor('fixture', catalog, navTreeFor(catalog, compiled, { excludeProducts: true }), { excludeProducts: true, members: cached })
    expect(searchApi(core, '').map((item) => item.id)).toEqual(['internal', 'internal:field'])
    expect(Object.keys(core.members)).toEqual(['internal'])
    expect([...cached]).toEqual(before)
  })
})

describe('a colliding name cut at its separators', () => {
  it('keeps the shortest right end no peer shares, in the port\'s own spelling', () => {
    const peers = ['libtmux.tokio.Server', 'libtmux.blocking.Server']
    expect(peers.map((id) => cutAtSeparators(id, peers, '::'))).toEqual(['…tokio::Server', '…blocking::Server'])
    expect(peers.map((id) => cutAtSeparators(id, peers))).toEqual(['…tokio.Server', '…blocking.Server'])
  })

  it('writes a path that no cut tells apart in full, keeping its own separators', () => {
    expect(cutAtSeparators('one:callback', ['one:callback', 'two:callback'])).toBe('one:callback')
    expect(cutAtSeparators('one.callback', ['one.callback', 'two.callback'], '::')).toBe('one::callback')
  })
})

describe('a Rust client twin in the sidebar', () => {
  // `Server` is declared in the `server` module of one client and in the client's root module in the other, and each is
  // imported as `libtmux::<client>::Server`.
  const twin = (id: string, publicId: string): ApiSymbol => ({ ...symbol(id, 'struct'), name: 'Server', publicId, qualifiedName: id })
  const twins: ApiModelBase = { extractor: 'fixture', symbols: [
    twin('libtmux.tokio.server.Server', 'libtmux.tokio.Server'), twin('libtmux.blocking.Server', 'libtmux.blocking.Server'),
  ] }
  const compiled: PortNavData = { port: 'rs', buckets: [{ id: 'clients', label: 'Clients', collapsed: false }],
    assignments: { clients: twins.symbols.map((item) => ({ id: item.publicId!, name: item.name, kind: item.kind, slug: item.slug! })) },
    placement: { 'libtmux.tokio.Server': 'clients', 'libtmux.blocking.Server': 'clients' }, unplaced: [] }

  it('reads as the runtime it is imported through, however deep its declaring module is', () => {
    const [bucket] = navTreeFor(twins, compiled, { scope: 'rs' })
    expect(bucket.entries.map((item) => [item.name, item.path])).toEqual([
      ['…tokio::Server', 'libtmux::tokio::Server'], ['…blocking::Server', 'libtmux::blocking::Server'],
    ])
  })

  it('is written out in full in the trail, not as the cut the sidebar draws', () => {
    const tree = navTreeFor(twins, compiled, { scope: 'rs' })
    const crumbs = referenceBreadcrumbs(twins, compiled, tree, twins.symbols[0], '/en/rs/latest/reference/', (item) => `/en/rs/latest/reference/${item.slug}/`)
    expect(crumbs.map((item) => item.name)).toEqual(['Clients', 'libtmux::tokio::Server'])
  })

  it('finds the public member path and favors the current owner and client for a bare method', () => {
    const owners = [...twins.symbols, ...twins.symbols.map((item) => ({
      ...twin(item.id.replace('server.', 'pane.').replace('Server', 'Pane'), item.publicId!.replace('Server', 'Pane')), name: 'Pane',
    }))]
    const methods = owners.map((owner) => ({
      ...symbol(`${owner.id}.capture`, 'method', owner.id), name: 'capture', publicId: `${owner.publicId}.capture`,
    }))
    const entries = owners.map((owner) => ({ id: owner.publicId!, name: owner.name, kind: owner.kind, slug: owner.slug! }))
    const tree = referenceTreeFor('rs', { ...twins, symbols: [...owners, ...methods] }, [{
      id: 'clients', label: 'Clients', entries, children: [], collapsed: false,
    }])
    const result = (active?: string) => searchApi(tree, 'capture', 'all', active).map((item) => item.qualifiedName)
    expect(result()[0]).toContain('::Pane::capture')
    expect(result('libtmux.blocking.Server').slice(0, 2)).toEqual(['libtmux::blocking::Server::capture', 'libtmux::blocking::Pane::capture'])
    expect(result('libtmux.tokio.pane.Pane.capture')[0]).toBe('libtmux::tokio::Pane::capture')
    expect(searchApi(tree, 'libtmux::tokio::Server::capture')[0].id).toBe('libtmux.tokio.server.Server.capture')
  })
})
