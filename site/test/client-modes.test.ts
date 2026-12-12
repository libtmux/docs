import { describe, expect, it } from 'vitest'
import type { ApiModel, ApiSymbol } from '@libtmux/api-model'
import { clientOf, declaringModule, extraFeatures, memberDiff, menuFeatures, requiredFeatures, rustPublicPath, twinsOf } from '../src/lib/client-modes'
import { PORT_BY_SLUG } from '../src/lib/ports'

// Rust's one `libtmux` crate offers one interface as a blocking and a Tokio client.
const modes = PORT_BY_SLUG.rs.clientModes!

const symbol = (id: string, fields: Partial<ApiSymbol> = {}): ApiSymbol =>
  ({ id, name: id.split('.').at(-1)!, kind: 'struct', ...fields }) as ApiSymbol
const method = (owner: string, name: string, raw: string, modifiers: string[] = []): ApiSymbol =>
  symbol(`${owner}.${name}`, { kind: 'method', parent: owner, modifiers, signatures: [{ raw }] } as Partial<ApiSymbol>)

const blockingServer = symbol('libtmux.blocking.server.Server', { publicId: 'libtmux.blocking.Server' })
const tokioServer = symbol('libtmux.tokio.server.Server', { publicId: 'libtmux.tokio.Server' })
const blockingOnly = symbol('libtmux.blocking.session.Session', { publicId: 'libtmux.blocking.Session' })
const control = symbol('libtmux.tokio.control.ControlClient', { signatures: [{ raw: '#[cfg(feature = "control-mode")]\npub struct ControlClient' }] } as Partial<ApiSymbol>)
const shared = symbol('libtmux.PaneId')

const model = {
  symbols: [
    blockingServer, tokioServer, blockingOnly, control, shared,
    method(blockingServer.id, 'capture', 'pub fn capture(&self, target: &PaneKey) -> Result<Capture, Error>'),
    method(blockingServer.id, 'close_ordinary', 'pub fn close_ordinary(&self)'),
    method(blockingServer.id, 'panes', 'pub fn panes(&self) -> PaneIter'),
    method(tokioServer.id, 'capture', 'pub async fn capture(&self, target: &PaneKey) -> Result<Capture, Error>', ['async']),
    method(tokioServer.id, 'sessions', 'pub async fn sessions(&self) -> Result<Vec<Session>, Error>', ['async']),
    method(tokioServer.id, 'panes', 'pub fn panes(&self) -> PaneStream'),
  ],
  sources: [{ features: ['default', 'blocking', 'tokio', 'query', 'plan', 'control-mode', 'serde', 'derive', 'schema', 'test-support', 'full'], version: '0.2.0' }],
} as unknown as ApiModel

describe('a library that offers its interface as several clients', () => {
  it('names the client a symbol belongs to by the segment after the crate, and none for a shared type', () => {
    expect(clientOf(modes, blockingServer)?.id).toBe('blocking')
    expect(clientOf(modes, tokioServer)?.id).toBe('tokio')
    expect(clientOf(modes, shared)).toBeUndefined()
  })

  it('finds the twin at the same public path in the other client, and says when it has none', () => {
    expect(twinsOf(modes, model, blockingServer).map((twin) => [twin.client.id, twin.symbol?.id])).toEqual([['tokio', tokioServer.id]])
    expect(twinsOf(modes, model, blockingOnly).map((twin) => [twin.client.id, twin.symbol])).toEqual([['tokio', undefined]])
    expect(twinsOf(modes, model, shared)).toEqual([])
  })

  it('names a symbol by the path a reader imports, and the module it is declared in when that differs', () => {
    expect(rustPublicPath(blockingServer)).toBe('libtmux::blocking::Server')
    expect(declaringModule(blockingServer)).toBe('libtmux::blocking::server')
    expect(declaringModule(shared)).toBeUndefined()
  })

  it('lines up a type with its twin by member name, separating async from other differences', () => {
    const diff = memberDiff(model, blockingServer, tokioServer)
    expect(diff.shared).toBe(2)
    expect(diff.onlyHere.map((row) => row.name)).toEqual(['close_ordinary'])
    expect(diff.onlyThere.map((row) => row.name)).toEqual(['sessions'])
    expect(diff.asyncOnly).toBe(1)
    expect(diff.reshaped.map((row) => row.name)).toEqual(['panes'])
  })

  it('lists the Cargo features a symbol needs beyond a plain dependency', () => {
    expect(requiredFeatures(modes, blockingServer)).toEqual(['blocking'])
    expect(extraFeatures(modes, blockingServer)).toEqual([])
    expect(requiredFeatures(modes, control)).toEqual(['tokio', 'control-mode'])
    expect(extraFeatures(modes, control)).toEqual(['tokio', 'control-mode'])
    expect(extraFeatures(modes, shared)).toEqual([])
  })

  it('offers the crate\'s public features in the build menu, in manifest order', () => {
    expect(menuFeatures(modes, model)).toEqual(['blocking', 'tokio', 'query', 'plan', 'control-mode', 'serde', 'derive', 'schema'])
  })
})
