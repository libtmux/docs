import { describe, expect, it } from 'vitest'
import { OWNER_KINDS } from '../src/lib/api-models'
import { searchApi } from '../src/lib/api-search'
import { referenceNavigation, referenceTree } from '../src/lib/api-tree'
import { CORE_HOME } from '../src/lib/core-home'
import { API_MODEL_PORTS } from '../src/lib/ports'
import { nativeKind } from '../src/lib/api-labels'

describe('reference symbol search', () => {
  it('finds Java source-qualified names while retaining stable result identities and URLs', () => {
    const tree = referenceTree('java')
    for (const [query, id, slug] of [
      ['io.github.libtmux.Server', 'io.github.libtmux.Server.Server', 'io-github-libtmux-server-server'],
      ['io.github.libtmux.Server.Builder', 'io.github.libtmux.Server.Server.Builder', 'io-github-libtmux-server-server-builder-dv7l'],
      ['io.github.libtmux.Server.sessions', 'io.github.libtmux.Server.Server.sessions', 'io-github-libtmux-server-server-sessions'],
    ]) {
      expect(searchApi(tree, query)[0]).toMatchObject({ id, qualifiedName: query, slug })
      expect(searchApi(tree, id)[0].id).toBe(id)
    }
  })
  it.each(['Server.panes', 'Server panes'])('finds an owner and member from %s', (query) => {
    const found = searchApi(referenceTree('ts'), query)
    expect(found[0].id).toBe('server.Server.panes')
  })

  it.each(['new session', 'newSession', 'newsession'])('finds a creation method from %s', (query) => {
    const found = searchApi(referenceTree('ts'), query)
    expect(found[0].id).toBe('server.Server.newSession')
  })

  it('distinguishes Scala variants and ranks qualified matches first', () => {
    const found = searchApi(referenceTree('scala'), 'catseffect.Server.panes')
    expect(found[0].id).toMatch(/\.catseffect\.Server\.panes$/)
    expect(found[0].category).toBe('members')
  })

  it('uses core APIs before builders for a broad query', () => {
    const found = searchApi(referenceTree('kotlin'), 'session').map((symbol) => symbol.id)
    const position = (suffix: string) => found.findIndex((id) => id.endsWith(suffix))
    expect(position('.Session')).toBeGreaterThanOrEqual(0)
    expect(position('.Session')).toBeLessThan(position('.SessionBuilder'))
    expect(position('.Server.sessions')).toBeLessThan(position('.SessionBuilder'))
  })

  it('keeps Swift listings ahead of operators for an owner query', () => {
    const inventory = referenceTree('swift')
    const found = searchApi(inventory, 'Server').map((symbol) => symbol.id)
    expect(found.indexOf('Server.sessions()')).toBeGreaterThanOrEqual(0)
    expect(found.indexOf('Server.sessions()')).toBeLessThan(found.indexOf('Server.==(_:_:)'))
    expect(searchApi(inventory, 'Server.==(_:_:)')[0].id).toBe('Server.==(_:_:)')
    expect(searchApi(inventory, '==').every((symbol) => symbol.name.includes('=='))).toBe(true)
  })

  it('ranks exact-name types ahead of members and name matches ahead of summary matches', () => {
    const inventory = referenceTree('go')
    const pane = searchApi(inventory, 'Pane').map((symbol) => symbol.id)
    expect(pane[0]).toBe('tmux.Pane')
    const capture = searchApi(inventory, 'Capture').map((symbol) => symbol.id)
    expect(capture.indexOf('tmux.Pane.CaptureBytes')).toBeGreaterThanOrEqual(0)
    expect(capture.indexOf('tmux.Pane.CaptureBytes')).toBeLessThan(capture.indexOf('tmux.Server.RunShell'))
    expect(capture.indexOf('tmux.Pane.CaptureBytes')).toBeLessThan(capture.indexOf('tmux.Pane.OpenObservation'))
  })

  it.each(API_MODEL_PORTS.map((port) => port.slug))('retains %s native kinds and searchable identities', (port) => {
    const inventory = referenceTree(port)
    const symbols = new Map(referenceNavigation(port)!.model.symbols.flatMap((symbol) =>
      [[symbol.id, symbol], [symbol.publicId ?? symbol.id, symbol]] as const))
    const results = searchApi(inventory, '')
    expect(results.length).toBeGreaterThan(0)
    expect(new Set(results.map((entry) => entry.id)).size).toBe(results.length)
    for (const result of results) {
      const symbol = symbols.get(result.id)
      expect(symbol, result.id).toBeDefined()
      expect(result.kind, result.id).toBe(nativeKind(symbol!, port))
      expect(result.category, result.id).toBe(OWNER_KINDS.has(symbol!.kind) ? 'types' : 'members')
    }
    expect(searchApi(inventory, '', 'types').every((entry) => entry.category === 'types')).toBe(true)
    expect(searchApi(inventory, '', 'members').every((entry) => entry.category === 'members')).toBe(true)
    if (port === 'haskell' || port === 'ocaml') {
      const typeName = port === 'ocaml' ? 'Libtmux_unix.Client' : 'PaneId'
      const server = searchApi(inventory, typeName)[0]
      expect(server.category, `${port}: primary server declaration category`).toBe('types')
      expect(symbols.get(server.id)?.name).toBe(port === 'ocaml' ? 'Client' : typeName)
      if (port === 'ocaml') expect(server).toMatchObject({ id: 'Libtmux_unix.Client', kind: 'module' })
      return
    }
    const primaryBinding = CORE_HOME[port].objects!.server
    const primaryId = typeof primaryBinding === 'string'
      ? primaryBinding
      : primaryBinding.find((id) => symbols.has(id)) ?? primaryBinding[0]!
    const primary = symbols.get(primaryId)!
    const server = searchApi(inventory, primaryId)[0]
    expect(server.id, `${port}: native server role is searchable`).toBe(primaryId)
    expect(server.kind).toBe(primary.kind)
    expect(server.category).toBe(OWNER_KINDS.has(primary.kind) ? 'types' : 'members')
  })
})
