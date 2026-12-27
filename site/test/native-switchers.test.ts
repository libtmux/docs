import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { PORTS } from '../src/lib/ports'

const source = readFileSync(new URL('../public/_shell/shell.js', import.meta.url), 'utf8')
const windows: Window[] = []
const base = '/pr-42'
const pageLinks = {
  schema: 1,
  indexes: { py: `${base}/py/reference/`, ts: `${base}/ts/reference/` },
  symbols: {
    py: {
      'libtmux.Session': [{ port: 'ts', href: `${base}/ts/reference/session-session/`, label: 'Session' }],
      'libtmux.Session.windows': [{ port: 'ts', href: `${base}/ts/reference/session-session-windows/`, label: 'Session windows' }],
    },
  },
}

async function load(path: string, body = '', head = '', port = 'py', root = base) {
  const window = new Window({ url: `https://libtmux.org${root}/${port}/${path}` })
  windows.push(window)
  window.document.body.innerHTML = body
  window.document.head.innerHTML = head
  const initialHeader = window.document.querySelector('[data-lt-shell="header"]')
  const requests: string[] = []
  window.fetch = (async (url: unknown) => {
    requests.push(String(url))
    return { ok: true, json: async () => pageLinks }
  }) as unknown as typeof window.fetch
  window.eval(source)
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'))
  await window.happyDOM.waitUntilComplete()
  return { window, requests, document: window.document, initialHeader }
}

afterEach(async () => {
  await Promise.all(windows.splice(0).map((window) => window.happyDOM.abort()))
})

describe('native API page switchers', () => {
  it('enhances pre-rendered controls without replacing their header or footer', async () => {
    const rendered = (await load('api/libtmux.session/')).document
    const body = rendered.body.innerHTML + '<dt class="sig" id="libtmux.Session">Session</dt>'
    const { document, initialHeader } = await load('api/libtmux.session/', body, rendered.head.innerHTML)
    const header = document.querySelector('[data-lt-shell="header"]')!
    expect(document.querySelectorAll('[data-lt-shell="header"]')).toHaveLength(1)
    expect(document.querySelectorAll('[data-lt-shell="footer"]')).toHaveLength(1)
    expect(document.querySelectorAll('#lt-shell-style')).toHaveLength(1)
    expect(header).toBe(initialHeader)
    expect(header.querySelector('select')).toBeNull()
    expect(header.querySelector('nav[aria-label="Documentation destinations"]')).toBeNull()
    expect(document.querySelector(`[data-lt-shell="footer"] a[href="${base}/ts/"]`)?.textContent).toBe('TypeScript')
    expect(header.querySelector('[data-page-port-switcher] a[href$="session-session/"]')).not.toBeNull()
  })

  it('keeps the page picker without duplicate header destinations', async () => {
    const { document, requests } = await load('api/libtmux.session/')
    expect(document.querySelector('nav[aria-label="Documentation destinations"]')).toBeNull()
    expect(document.querySelectorAll('[data-page-port-switcher]')).toHaveLength(1)
    expect(document.querySelector('[data-page-port-switcher] a[aria-current]')?.getAttribute('href'))
      .toBe(`${base}/py/api/libtmux.session/`)
    expect([...document.querySelectorAll('.lt-shell-search-link')].find((link) => link.textContent === 'Search')?.getAttribute('href'))
      .toBe(`${base}/py/search/`)
    expect(requests).toEqual([`${base}/page-links.json`])
  })

  it('links MCP to the current port and drops it where the port has no server', async () => {
    const links = async (port: string) => [...(await load('api/libtmux.session/', '', '', port)).document.querySelectorAll('.lt-shell-search-link')]
      .map((link) => [link.textContent, link.getAttribute('href')])
    expect(await links('py')).toContainEqual(['MCP', `${base}/py/mcp/`])
    expect(await links('rs')).toContainEqual(['MCP', `${base}/rs/mcp/`])
    expect((await links('lua')).map(([label]) => label)).toEqual(['Reference', 'Search'])
    expect((await links('py')).filter(([, href]) => href === `${base}/mcp/`)).toEqual([])
  })

  it('stays inside a preview of its own port, and leaves it for the others', async () => {
    const { document, requests } = await load('api/libtmux.session/', '', '', 'pr-py-12', '')
    const links = [...document.querySelectorAll('a')].map((link) => link.getAttribute('href'))
    expect(links).toEqual(expect.arrayContaining(['/pr-py-12/', '/pr-py-12/mcp/', '/pr-py-12/search/', '/go/', '/reference/']))
    expect(links).not.toContain('/py/')
    expect(requests).toEqual(['/page-links.json'])
  })

  it('keeps the page equivalents when following an ordinary section heading', async () => {
    const { window, document } = await load('api/api/libtmux.session/', '<section id="sessions"><dt class="sig" id="libtmux.Session">Session</dt></section>')
    window.location.hash = '#sessions'
    window.dispatchEvent(new window.Event('hashchange'))
    expect(document.querySelector('[data-page-port-switcher] a[href$="session-session/"]')).not.toBeNull()
  })

  it('disables counterparts for an unmapped member instead of linking its class', async () => {
    const { window, document } = await load('api/api/libtmux.session/', '<dt class="sig" id="libtmux.Session">Session</dt><dt class="sig" id="libtmux.Session.unmapped">unmapped</dt>')
    window.location.hash = '#libtmux.Session.unmapped'
    window.dispatchEvent(new window.Event('hashchange'))
    const menu = document.querySelector('[data-page-port-switcher]')!
    expect(menu.querySelector('a[href$="session-session/"]')).toBeNull()
    expect(menu.querySelectorAll('[aria-disabled="true"]').length).toBe(PORTS.length - 1)
  })

  it('updates semantic equivalents when the reader follows a member anchor', async () => {
    const { window, document } = await load('api/libtmux.session/', '<dt class="sig" id="libtmux.Session">Session</dt>')
    window.location.hash = '#libtmux.Session.windows'
    window.dispatchEvent(new window.Event('hashchange'))
    const menu = document.querySelector('[data-page-port-switcher]')!
    expect(menu.querySelector('a[href$="session-session-windows/"]')).not.toBeNull()
    expect(menu.querySelector('a[href$="session-session/"]')).toBeNull()
  })
})
