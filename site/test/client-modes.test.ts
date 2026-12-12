import { describe, expect, it } from 'vitest'
import type { ApiModel, ApiSymbol } from '@libtmux/api-model'
import { clientOf, declaringModule, extraFeatures, memberDiff, menuFeatures, requiredFeatures, rustPublicPath, twinsOf } from '../src/lib/client-modes'
import { PORT_BY_SLUG } from '../src/lib/ports'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'
import { parseHtml } from './header-page'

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

  it('groups only return errors and keeps argument, success type and callback differences', async () => {
    const pair = (name: string, left: string, right: string) => [
      method(blockingServer.id, name, `pub fn ${name}${left}`),
      method(tokioServer.id, name, `pub async fn ${name}${right}`, ['async']),
    ]
    const compared = { ...model, symbols: [
      blockingServer, tokioServer,
      ...pair('size', '(&self) -> u8', '(&self) -> u8'),
      ...pair('cmd', '(&self) -> Result<Vec<core::Output>, ObjectError>', '(&self) -> Result<Vec<crate::tokio::Output>, Error>'),
      ...pair('send', '(&self) -> Result<(), OperationError>', '(&self) -> Result<(), Error>'),
      ...pair('accept', '(&self, e: ObjectError)', '(&self, e: Error)'),
      ...pair('read', '(&self) -> Result<ObjectError, Error>', '(&self) -> Result<Error, Error>'),
      ...pair('with', '(&self, f: impl FnOnce())', '(&self, f: impl AsyncFnOnce())'),
    ] }
    const diff = memberDiff(compared, blockingServer, tokioServer)
    expect(diff.shared).toBe(6)
    expect(diff.asyncOnly).toBe(1)
    expect(diff.errorChanges).toEqual([
      { here: 'ObjectError', there: 'Error', count: 1 },
      { here: 'OperationError', there: 'Error', count: 1 },
    ])
    expect(diff.reshaped.map((row) => row.name)).toEqual(['accept', 'read', 'with'])
    const template = await loadAstroTemplate('components/api/ApiClientCompare.astro')
    const { document } = parseHtml(await renderAstroTemplate(template, { props: {
      own: modes.clients[0], clients: modes.clients, twin: tokioServer, diff, hrefFor: (symbol: ApiSymbol) => '/' + symbol.id,
    } }))
    expect(document.querySelectorAll('tbody tr')).toHaveLength(3)
    expect(document.querySelector('tbody')?.textContent).not.toContain('OperationError')
    expect(document.querySelector('.api-client-compare')?.textContent).toContain('OperationError')
    const callback = document.querySelector('tbody tr:last-child')!
    expect([...callback.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual(['FnOnce', 'async', 'AsyncFnOnce'])
    expect(callback.querySelector('td')?.textContent).toContain('fn with(&self, f: impl FnOnce())')
    const reverse = parseHtml(await renderAstroTemplate(template, { props: {
      own: modes.clients[1], clients: modes.clients, twin: blockingServer, diff: memberDiff(compared, tokioServer, blockingServer),
      hrefFor: (symbol: ApiSymbol) => '/' + symbol.id,
    } })).document
    const labels = reverse.querySelectorAll('tbody tr:last-child .api-client-compare__label')
    expect([...labels].map((label) => label.textContent)).toEqual(['Blocking', 'Tokio'])
    expect(reverse.querySelector('tbody tr:last-child td a')?.getAttribute('href')).toContain('blocking')
    expect(reverse.querySelector('tbody tr:nth-child(2) wbr')).not.toBeNull()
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
