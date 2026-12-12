import { describe, expect, it } from 'vitest'
import { Window } from 'happy-dom'
import type { ApiModel, ApiSymbol } from '@libtmux/api-model'
import { initializeApiBuild } from '../src/components/api/api-build'
import { crateVersion, dimmedBy, extraFeatures, hasComparisonRows, memberDiff, requiredFeatures } from '../src/lib/client-modes'
import { PORT_BY_SLUG } from '../src/lib/ports'

const modes = PORT_BY_SLUG.rs.clientModes!
const symbol = (id: string, fields: Partial<ApiSymbol> = {}): ApiSymbol =>
  ({ id, name: id.split('.').at(-1)!, kind: 'struct', ...fields }) as ApiSymbol

describe('the Cargo features a symbol needs from its module', () => {
  it('reads a module feature from every segment after the crate, including the one right after it', () => {
    expect(extraFeatures(modes, symbol('libtmux.plan.Plan'))).toEqual(['plan'])
    expect(requiredFeatures(modes, symbol('libtmux.tokio.control.ControlClient'))).toEqual(['tokio', 'control-mode'])
  })

  it('reads an item\'s cfg for the features it requires: a lone feature or all(...), never any(...) or not(...)', () => {
    const gated = (raw: string) => extraFeatures(modes, symbol('libtmux_core.formats.Item', { signatures: [{ raw }] } as Partial<ApiSymbol>))
    expect(gated('#[cfg(feature = "plan")]\npub fn run()')).toEqual(['plan'])
    expect(gated('#[cfg(all(feature = "plan", feature = "control-mode"))]\npub fn run()')).toEqual(['plan', 'control-mode'])
    expect(gated('#[cfg(any(test, feature = "conformance"))]\npub fn run()')).toEqual([])
    expect(gated('#[cfg(not(feature = "plan"))]\npub fn run()')).toEqual([])
    expect(gated('#[cfg_attr(feature = "serde", derive(Serialize))]\npub struct Item')).toEqual([])
  })

  it('does not read a feature from the symbol\'s own name or its owner type', () => {
    expect(requiredFeatures(modes, symbol('libtmux.blocking.Query'))).toEqual(['blocking'])
    expect(requiredFeatures(modes, symbol('libtmux.blocking.Plan.query', { parent: 'libtmux.blocking.Plan', kind: 'method' } as Partial<ApiSymbol>))).toEqual(['blocking'])
  })

  it('cuts the crate version to major and minor, as a dependency line writes it', () => {
    const model = { sources: [{ features: ['blocking', 'tokio'], version: '0.2.0' }] } as unknown as ApiModel
    expect(crateVersion(modes, model)).toBe('0.2')
  })
})

describe('what a page draws from the Cargo features and the comparison', () => {
  it('dims a row only by features a build can turn on: hidden ones are named, never dimmed', () => {
    const testOnly = symbol('libtmux.blocking.test.Harness')
    expect(extraFeatures(modes, testOnly)).toEqual(['test-support'])
    expect(dimmedBy(modes, testOnly, [])).toEqual([])
    const conformance = symbol('libtmux.blocking.Item', { signatures: [{ raw: '#[cfg(feature = "conformance")]\npub fn run()' }] } as Partial<ApiSymbol>)
    expect(dimmedBy(modes, conformance, [])).toEqual([])
    const control = symbol('libtmux.tokio.control.ControlMode')
    expect(dimmedBy(modes, control, [])).toEqual(['tokio', 'control-mode'])
    expect(dimmedBy(modes, control, ['tokio'])).toEqual(['control-mode'])
  })

  it('has a comparison to draw only when a member is on one side or differs beyond async', () => {
    const method = (owner: string, name: string, raw: string, modifiers: string[] = []) =>
      symbol(`${owner}.${name}`, { kind: 'method', parent: owner, modifiers, signatures: [{ raw }] } as Partial<ApiSymbol>)
    const blocking = symbol('libtmux.blocking.pane.Pane', { publicId: 'libtmux.blocking.Pane' })
    const tokio = symbol('libtmux.tokio.pane.Pane', { publicId: 'libtmux.tokio.Pane' })
    const model = (...extra: ApiSymbol[]) => ({ symbols: [blocking, tokio, method(blocking.id, 'kill', 'pub fn kill(&self)'), method(tokio.id, 'kill', 'pub async fn kill(&self)', ['async']), ...extra] }) as unknown as ApiModel
    const asyncOnly = model()
    expect(memberDiff(asyncOnly, blocking, tokio).asyncOnly).toBe(1)
    expect(hasComparisonRows(memberDiff(asyncOnly, blocking, tokio))).toBe(false)
    const oneSided = model(method(tokio.id, 'stream', 'pub async fn stream(&self)', ['async']))
    expect(hasComparisonRows(memberDiff(oneSided, blocking, tokio))).toBe(true)
    const reshaped = model(method(blocking.id, 'size', 'pub fn size(&self) -> u8'), method(tokio.id, 'size', 'pub fn size(&self) -> u16'))
    expect(hasComparisonRows(memberDiff(reshaped, blocking, tokio))).toBe(true)
  })
})

describe('the build menu', () => {
  const page = (stored?: string | Error) => {
    const win = new Window({ url: 'https://example.test/' })
    const { document } = win
    document.body.innerHTML = `
      <details data-api-build data-crate="libtmux" data-version="0.2" data-defaults="blocking query" data-implies='{"derive":["query"]}'>
        <summary>Build</summary>
        <label><input type="checkbox" data-api-build-feature="blocking" checked disabled></label>
        <label><input type="checkbox" data-api-build-feature="tokio" disabled></label>
        <label><input type="checkbox" data-api-build-feature="query" checked disabled></label>
        <div class="api-copy-line"><code>libtmux = "0.2"</code><button data-api-copy-name='libtmux = "0.2"'></button></div>
      </details>
      <span data-api-build-subject="tokio"></span>
      <span data-api-build-subject="blocking"></span>
      <li data-requires="tokio"></li><li data-requires="blocking query"></li>`
    if (stored instanceof Error) {
      Object.defineProperty(win, 'localStorage', { get() { throw stored } })
    } else if (stored !== undefined) {
      win.localStorage.setItem('libtmux-docs.cargo-build.libtmux', stored)
    }
    // The inline script runs in the page, where these are globals.
    Object.assign(globalThis, { window: win, document })
    const menu = document.querySelector('details') as unknown as HTMLDetailsElement
    initializeApiBuild(menu)
    const box = (feature: string) => document.querySelector(`[data-api-build-feature="${feature}"]`) as unknown as HTMLInputElement
    const line = () => document.querySelector('.api-copy-line > code')!.textContent
    const dimmed = () => [...document.querySelectorAll('li')].map((li) => li.classList.contains('is-outside-build'))
    const note = (feature = 'tokio') => document.querySelector(`[data-api-build-subject="${feature}"]`)!.hasAttribute('data-outside')
    const toggle = (feature: string) => { const input = box(feature); input.checked = !input.checked; input.dispatchEvent(new win.Event('change') as unknown as Event) }
    return { win, menu, box, line, dimmed, note, toggle }
  }

  it('starts on the default build: boxes enabled, the plain line, rows needing tokio dimmed and the note shown', () => {
    const { box, line, dimmed, note, menu } = page()
    expect(box('tokio').disabled).toBe(false)
    expect(line()).toBe('libtmux = "0.2"')
    expect(dimmed()).toEqual([true, false])
    expect(note()).toBe(true)
    expect(menu.hasAttribute('data-custom')).toBe(false)
    expect(document.querySelector('[data-api-build-subject]')?.hasAttribute('data-custom')).toBe(false)
  })

  it('writes the dependency line for the chosen build and dims by it', () => {
    const { toggle, line, dimmed, note, menu } = page()
    toggle('tokio')
    expect(line()).toBe('libtmux = { version = "0.2", features = ["tokio"] }')
    expect(dimmed()).toEqual([false, false])
    expect(note()).toBe(false)
    expect(note('blocking')).toBe(false)
    expect(menu.hasAttribute('data-custom')).toBe(true)
    expect(document.querySelector('[data-api-build-subject]')?.hasAttribute('data-custom')).toBe(true)
    toggle('blocking')
    expect(note('blocking')).toBe(true)
    expect(line()).toBe('libtmux = { version = "0.2", default-features = false, features = ["tokio", "query"] }')
    expect(dimmed()).toEqual([false, true])
    toggle('blocking')
    toggle('tokio')
    expect(document.querySelector('[data-api-build-subject]')?.hasAttribute('data-custom')).toBe(false)
  })

  it('restores a stored build, and ignores a store that refuses to be read or written', () => {
    expect(page('["query","tokio"]').line()).toBe('libtmux = { version = "0.2", default-features = false, features = ["tokio", "query"] }')
    const refused = page(new Error('denied'))
    expect(() => refused.toggle('tokio')).not.toThrow()
    expect(refused.line()).toBe('libtmux = { version = "0.2", features = ["tokio"] }')
  })
})
