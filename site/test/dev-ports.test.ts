import { once } from 'node:events'
import { createServer } from 'node:net'
import { describe, expect, it } from 'vitest'
import { parseArgs, planServers, start } from '../../scripts/dev-ports.mjs'
import { allowedRequest, COOKIE, notBuiltPage, route, upstreamHeaders } from '../../scripts/lib/dev-ports-routing.mjs'

/**
 * `pnpm dev:ports` puts several ports' dev servers behind one origin. These
 * tests cover the decision each request gets and the plan that keeps servers
 * out of each other's checkouts.
 */
type Request = Parameters<typeof route>[0]
type Upstreams = Parameters<typeof route>[1]

const upstreams: Upstreams = { servers: { rs: 4331, go: 4332, ts: 4333 }, root: 4334, assembled: 8080, names: { go: 'Go', py: 'Python' } }
const document = { 'sec-fetch-dest': 'document', accept: 'text/html' }
const script = { 'sec-fetch-dest': 'script', accept: '*/*' }

const chain = (request: Request, up = upstreams) => {
  const decision = route(request, up)
  return 'chain' in decision ? decision.chain : decision
}
const ports = (request: Request, up = upstreams) => {
  const steps = chain(request, up)
  return Array.isArray(steps) ? steps.map((step) => step.port) : steps
}

describe('dev:ports routing', () => {
  it('sends a port page to its dev server and remembers the port for the page', () => {
    expect(chain({ url: '/en/go/latest/api/', headers: document })).toEqual([{ port: 4332, slug: 'go' }])
  })

  it('sends the landing page and every other document to the root shell, then the static site', () => {
    expect(chain({ url: '/en/', headers: document })).toEqual([{ port: 4334, slug: 'root' }, { port: 8080 }])
    expect(chain({ url: '/en/py/latest/', headers: document })).toEqual([{ port: 4334, slug: 'root' }, { port: 8080 }])
    expect(route({ url: '/en/py/latest/', headers: document }, upstreams)).toMatchObject({ document: true, shell: true })
  })

  it('sends a shared asset to the root shell without taking over the cookie, then the static site', () => {
    expect(chain({ url: '/en/_astro/index.js', headers: script })).toEqual([{ port: 4334, slug: undefined }, { port: 8080 }])
    expect(ports({ url: '/en/brand/mark.svg', headers: script }, { ...upstreams, root: undefined })).toEqual([8080])
    expect(ports({ url: '/en/', headers: document }, { servers: { rs: 4331 } })).toEqual([])
  })

  it('redirects the origin root to the locale root', () => {
    expect(route({ url: '/', headers: document }, upstreams)).toEqual({ redirect: '/en/' })
    expect(route({ url: '/?utm=1', headers: document }, upstreams)).toEqual({ redirect: '/en/' })
  })

  it('routes a root-level Vite request by the Referer, ahead of the cookie', () => {
    const cookie = `${COOKIE}=ts`
    expect(ports({ url: '/@vite/client', headers: { ...script, referer: 'http://127.0.0.1:4322/en/go/latest/', cookie } })).toEqual([4332])
    expect(ports({ url: '/src/main.ts', headers: { ...script, referer: 'http://127.0.0.1:4322/en/', cookie } })).toEqual([4334])
  })

  it('routes a root-level request by the cookie when the Referer names no page', () => {
    const request = (referer: string | undefined, cookie: string | undefined) => ({ url: '/@fs/repo/site/src/x.ts', headers: { ...script, referer, cookie } })
    expect(ports(request('http://127.0.0.1:4322/@vite/client', `a=b; ${COOKIE}=ts; c=d`))).toEqual([4333])
    expect(ports(request(undefined, `${COOKIE}=root`))).toEqual([4334])
    // A module imported by another module carries that module's URL, which has no port.
    expect(ports(request('not a url', `${COOKIE}=go`))).toEqual([4332])
  })

  it('falls back to the first named port when nothing names one', () => {
    expect(ports({ url: '/node_modules/.vite/deps/x.js', headers: script })).toEqual([4331])
    expect(ports({ url: '/node_modules/.vite/deps/x.js', headers: { ...script, cookie: `${COOKIE}=py` } })).toEqual([4331])
    expect(ports({ url: '/@vite/client', headers: { ...script, cookie: `${COOKIE}=root` } }, { servers: { ts: 4333 } })).toEqual([4333])
  })

  it('routes a live-reload socket by the cookie, never as a document', () => {
    const socket = { url: '/?token=abc', headers: { upgrade: 'websocket', accept: 'text/html', cookie: `${COOKIE}=go`, 'sec-websocket-protocol': 'vite-hmr' } }
    expect(chain(socket)).toEqual([{ port: 4332 }])
    expect(route(socket, upstreams)).toMatchObject({ document: false, shell: false })
    expect(ports({ ...socket, headers: { ...socket.headers, cookie: undefined } })).toEqual([4331])
    expect(ports({ url: '/', headers: { upgrade: 'websocket', cookie: `${COOKIE}=ts` } })).toEqual([4333])
  })

  it('serves a BrowserStack device that arrives as bs-local.com', () => {
    const headers = { ...script, host: 'bs-local.com:4322', referer: 'http://bs-local.com:4322/en/ts/latest/' }
    expect(ports({ url: '/@vite/client', headers })).toEqual([4333])
    expect(upstreamHeaders(headers, 4333)).toMatchObject({ host: '127.0.0.1:4333', referer: headers.referer })
  })

  it('answers only to this address, so a rebinding page cannot reach the dev servers', () => {
    for (const host of ['127.0.0.1:4322', 'localhost:4322', '[::1]:4322', 'bs-local.com:4322']) {
      expect(allowedRequest({ host }, 4322), host).toBe(true)
      expect(allowedRequest({ host, origin: `http://${host}` }, 4322), host).toBe(true)
    }
    for (const host of ['attacker.example:4322', '127.0.0.1:4331', 'localhost', undefined]) {
      expect(allowedRequest({ host }, 4322), String(host)).toBe(false)
    }
    for (const origin of ['http://attacker.example:4322', 'http://127.0.0.1:4331', 'https://localhost:4322', 'null']) {
      expect(allowedRequest({ host: '127.0.0.1:4322', origin }, 4322), origin).toBe(false)
    }
  })

  it('names a language without a local build and links to the same path on libtmux.org', () => {
    const page = notBuiltPage('/en/py/latest/api/?a=1', upstreams)
    expect(page).toContain('<h1>Python is not built locally</h1>')
    expect(page).toContain('href="https://libtmux.org/en/py/latest/api/?a=1"')
    expect(page).toContain('<a href="/en/go/latest/">Go</a>')
    expect(notBuiltPage('/en/<img src=x>/', upstreams)).not.toContain('<img')
  })
})

it('retries a dropped read on a fresh connection and sends a write only once', async () => {
  const probe = createServer().listen(0, '127.0.0.1')
  await once(probe, 'listening')
  const address = probe.address()
  probe.close()
  await once(probe, 'close')
  if (!address || typeof address === 'string') throw new Error('Expected a TCP port')

  // The dev server closes the idle connection just as the next icon request arrives.
  const preview = await start({
    listen: address.port,
    servers: [{ name: 'root', cwd: process.cwd() }],
    command: (_, port) => ({
      command: process.execPath,
      args: ['--input-type=module', '-e', `
        import { createServer } from 'node:http'
        let requests = 0
        createServer((req, res) => {
          requests++
          if (req.socket.used) return req.socket.destroy()
          req.socket.used = true
          res.end(String(requests))
        }).listen(${port}, '127.0.0.1')
      `],
    }),
  })
  try {
    const icon = new URL('brand/languages/perl/icon.svg', preview.url)
    expect(await (await fetch(icon)).text()).toBe('1')
    expect((await fetch(icon, { method: 'POST' })).status).toBe(502)
    expect(await (await fetch(icon)).text()).toBe('3')
    expect(await (await fetch(icon)).text()).toBe('5')
  } finally { await preview.stop() }
})

describe('dev:ports plan', () => {
  const present = (paths: string[]) => (path: string) => paths.some((entry) => path === entry || path.endsWith(entry))
  const plan = (options: Partial<Parameters<typeof planServers>[0]> = {}) => planServers({
    slugs: ['rs', 'go', 'ts'], home: '/repo', base: '/work', env: {}, exists: () => true, realpath: (path: string) => path, ...options,
  })

  it('refuses to run two servers in one checkout and names the option that fixes it', () => {
    expect(() => plan()).toThrow(/rs, go, ts, root would run in one checkout[\s\S]*--worktree go=\.\.\/repo-go/)
    expect(() => plan({ worktrees: { go: '../docs-go', ts: '/repo' } })).toThrow(/rs, ts, root would run in one checkout/)
  })

  it('gives each server its own checkout, base path and port source', () => {
    const { servers, warnings } = plan({
      worktrees: { go: '../docs-go', ts: '../docs-ts', root: '../docs-root' },
      exists: present(['/libtmux-go', '/libtmux-rs', '/libtmux-ts', 'node_modules']),
    })
    expect(servers.map(({ name, cwd }) => [name, cwd])).toEqual([
      ['rs', '/repo'], ['go', '/docs-go'], ['ts', '/docs-ts'], ['root', '/docs-root'],
    ])
    expect(servers[1].env).toMatchObject({ LIBTMUX_DOCS_PORT: 'go', LIBTMUX_DOCS_BASE: '/en/go/latest/', LIBTMUX_DOCS_ROOT: '/en', LIBTMUX_DOCS_PORT_ROOT: '/en' })
    expect(servers[1].env.LIBTMUX_DOCS_CHECKOUT_GO).toMatch(/\/libtmux-go$/)
    expect(servers[3].env).toMatchObject({ LIBTMUX_DOCS_PORT: '', LIBTMUX_DOCS_BASE: '/en/', LIBTMUX_DOCS_LOCALE: 'en', LIBTMUX_DOCS_SKIP_PAGEFIND: 'true' })
    expect(warnings).toEqual([])
  })

  it('runs one server without a worktree, and warns when a port has no source checkout', () => {
    const { servers, warnings } = plan({ slugs: ['rs'], root: false, exists: present(['node_modules']) })
    expect(servers.map(({ name }) => name)).toEqual(['rs'])
    expect(warnings).toEqual([expect.stringContaining('LIBTMUX_DOCS_CHECKOUT_RS')])
  })

  it('rejects an unknown port, a misnamed worktree and a checkout without dependencies', () => {
    expect(() => plan({ slugs: ['nope'] })).toThrow(/unknown port "nope"/)
    expect(() => plan({ slugs: ['rs'], worktrees: { go: '../x' } })).toThrow(/no server named "go"/)
    expect(() => plan({ slugs: ['rs'], root: false, exists: () => false })).toThrow(/no installed dependencies/)
  })

  it('reads the options', () => {
    expect(parseArgs(['rs', '--listen', '5000', '--worktree', 'go=../a=b', '--no-root'])).toMatchObject({
      slugs: ['rs'], listen: 5000, worktrees: { go: '../a=b' }, root: false,
    })
    expect(() => parseArgs(['rs', '--listen', 'x'])).toThrow(/--listen takes a port/)
    expect(() => parseArgs([])).toThrow(/name at least one port/)
  })
})
