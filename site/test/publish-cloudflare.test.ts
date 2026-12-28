import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'

const root = new URL('../..', import.meta.url).pathname
const TOKEN = 'cfat_secret'
const directories: string[] = []
const servers: Server[] = []
afterEach(() => {
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
  for (const server of servers.splice(0)) server.close()
})

type Manifest = Record<string, { hash: string, size: number }>
interface Seen { manifest: Manifest, files: Map<string, { type: string, body: Buffer }>, uploadTokens: string[], metadata?: any, code?: string, calls: string[], deployed: [worker: string, addresses: string[]][] }

/** Cloudflare's side of a deploy: it asks for every file once, two at a time, unless told it has them. */
async function cloudflare({ holds = false, refuse = 0, busy = '' } = {}): Promise<{ url: string, seen: Seen }> {
  const seen: Seen = { manifest: {}, files: new Map(), uploadTokens: [], calls: [], deployed: [] }
  const server = createServer(async (request, response) => {
    const chunks: Buffer[] = []
    for await (const chunk of request) chunks.push(chunk as Buffer)
    const body = Buffer.concat(chunks), path = request.url!.split('?')[0]!
    const answer = (status: number, result: unknown) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(status < 300 ? { success: true, result, errors: [] } : { success: false, errors: [{ code: 1, message: 'no' }] }))
    }
    const form = () => new Response(body, { headers: { 'content-type': request.headers['content-type']! } }).formData()
    seen.calls.push(`${request.method} ${path}`)
    if (path.endsWith('/assets-upload-session')) {
      if (refuse) return answer(refuse, null)
      if (busy && seen.calls.length === 1) {
        response.setHeader('retry-after', busy)
        return answer(429, null)
      }
      seen.manifest = JSON.parse(body.toString()).manifest
      seen.files.clear()
      const hashes = [...new Set(Object.values(seen.manifest).map(({ hash }) => hash))], buckets = []
      while (hashes.length) buckets.push(hashes.splice(0, 2))
      return answer(200, { jwt: 'session', buckets: holds ? [] : buckets })
    }
    if (path.endsWith('/workers/assets/upload')) {
      seen.uploadTokens.push(request.headers.authorization!)
      for (const [name, file] of await form()) seen.files.set(name, { type: (file as File).type, body: Buffer.from(await (file as File).text(), 'base64') })
      const all = new Set(Object.values(seen.manifest).map(({ hash }) => hash)).size === seen.files.size
      return answer(all ? 201 : 202, all ? { jwt: 'complete' } : {})
    }
    const deploy = await form()
    seen.metadata = JSON.parse(await (deploy.get('metadata') as File).text())
    seen.code = await (deploy.get('worker.mjs') as File).text()
    seen.deployed.push([path.split('/').at(-1)!, Object.keys(seen.manifest).sort()])
    answer(200, {})
  })
  servers.push(server)
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
  return { url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, seen }
}

function tree(files: Record<string, string | Buffer>): string {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-docs-cloudflare-'))
  directories.push(directory)
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(dirname(join(directory, path)), { recursive: true })
    writeFileSync(join(directory, path), body)
  }
  return directory
}

function publish(url: string, args: string[], env: Record<string, string> = {}) {
  return new Promise<{ status: number | null, output: string }>((done) => {
    const child = spawn(process.execPath, [join(root, 'scripts/publish-cloudflare.mjs'), ...args], {
      env: { PATH: process.env.PATH, CLOUDFLARE_API_BASE_URL: url, CLOUDFLARE_API_TOKEN: TOKEN, CLOUDFLARE_ACCOUNT_ID: 'account', SITE: 'https://dev.libtmux.org', ...env },
    })
    let output = ''
    child.stdout.on('data', (data) => { output += data })
    child.stderr.on('data', (data) => { output += data })
    child.on('close', (status) => done({ status, output }))
  })
}

/** The headers Cloudflare adds to an address. It drops a rule whose address has more than one `*`. */
function headersFor(rules: string, address: string): string[] {
  return rules.split(/\n(?=\/)/).flatMap((rule) => {
    const [pattern, ...headers] = rule.split('\n').map((line) => line.trim()).filter(Boolean)
    const parts = pattern!.split('*')
    const applies = parts.length === 1 ? address === pattern : parts.length === 2 && address.startsWith(parts[0]!) && address.endsWith(parts[1]!)
    return applies ? headers : []
  })
}

describe('publishing a folder to a Cloudflare Worker', { timeout: 30_000 }, () => {
  it('uploads the files at their public addresses, then deploys them', async () => {
    const { url, seen } = await cloudflare()
    const files = { 'index.html': '<h1>go</h1>', '_astro/app.js': 'app()', 'reference/a[b]/index.html': '<p>b</p>' }
    const result = await publish(url, ['docs-go', tree(files), '--prefix', 'go', '--not-found', join(tree({ '404.html': 'gone' }), '404.html')])
    expect(result.status, result.output).toBe(0)
    expect(Object.keys(seen.manifest).sort()).toEqual(['/404.html', '/go/_astro/app.js', '/go/index.html', '/go/reference/a[b]/index.html'])
    const page = seen.files.get(seen.manifest['/go/index.html']!.hash)!
    expect(page.body.toString()).toBe(files['index.html'])
    expect(page.type).toBe('text/html; charset=utf-8')
    expect(seen.calls.at(-1)).toBe('PUT /accounts/account/workers/scripts/docs-go')
    expect(seen.metadata.assets.jwt).toBe('complete')
    expect(new Set(seen.uploadTokens)).toEqual(new Set(['Bearer session']))
    expect(seen.code).toContain('function handler(')
    expect(seen.code).toContain('env.ASSETS.fetch')
  })

  it('gives the same bytes a hash per file type, since Cloudflare keeps the type with the hash', async () => {
    const { url, seen } = await cloudflare()
    await publish(url, ['docs-go', tree({ 'a.html': 'same', 'a.md': 'same', 'b.md': 'same' })])
    expect(seen.manifest['/a.html']!.hash).not.toBe(seen.manifest['/a.md']!.hash)
    expect(seen.manifest['/b.md']!.hash).toBe(seen.manifest['/a.md']!.hash)
  })

  it('deploys without an upload when Cloudflare already holds every file', async () => {
    const { url, seen } = await cloudflare({ holds: true })
    expect((await publish(url, ['docs-go', tree({ 'index.html': 'x' })])).status).toBe(0)
    expect(seen.files.size).toBe(0)
    expect(seen.metadata.assets.jwt).toBe('session')
  })

  it('packs a catalog over the size limit, and says which other file it leaves out', async () => {
    const { url, seen } = await cloudflare()
    const large = Buffer.alloc(25 * 1024 * 1024 + 1, 32)
    const result = await publish(url, ['docs-go', tree({ 'targets.json': large, 'film.bin': large, 'index.html': 'x' })])
    expect(result.status, result.output).toBe(0)
    expect(Object.keys(seen.manifest).sort()).toEqual(['/index.html', '/targets.json.gz'])
    expect(gunzipSync(seen.files.get(seen.manifest['/targets.json.gz']!.hash)!.body).length).toBe(large.length)
    expect(result.output).toMatch(/::warning::.*\/film\.bin/)
  })

  it('keeps every site but libtmux.org out of search engines', async () => {
    const trial = await cloudflare(), live = await cloudflare()
    await publish(trial.url, ['docs-go', tree({ 'index.html': 'x' })])
    await publish(live.url, ['docs-go', tree({ 'index.html': 'x' })], { SITE: 'https://libtmux.org' })
    expect(trial.seen.metadata.assets.config._headers).toContain('X-Robots-Tag: noindex')
    expect(live.seen.metadata.assets.config._headers).not.toContain('noindex')
  })

  it.each([['a port', ['--prefix', 'py'], '/py'], ['the shared pages', [], '']])('lets browsers keep the hashed assets of %s for a year', async (_, args, start) => {
    const { url, seen } = await cloudflare()
    await publish(url, ['docs-py', tree({ 'index.html': 'x', '_astro/app.js': 'a', 'api/_astro/api.js': 'b' }), ...args])
    const rules = seen.metadata.assets.config._headers, year = 'Cache-Control: public, max-age=31536000, immutable'
    for (const asset of ['/_astro/app.js', '/api/_astro/api.js']) expect(headersFor(rules, start + asset), asset).toContain(year)
    expect(headersFor(rules, `${start}/index.html`)).not.toContain(year)
  })

  it('runs the redirects for a browser opening an old address, not only for other clients', async () => {
    const { url, seen } = await cloudflare()
    await publish(url, ['docs-go', tree({ 'index.html': 'x' })])
    expect(seen.metadata.compatibility_flags).toContain('assets_navigation_has_no_effect')
  })

  it('waits as long as Cloudflare asks when it is busy', async () => {
    const { url, seen } = await cloudflare({ busy: '1' }), started = Date.now()
    const result = await publish(url, ['docs-go', tree({ 'index.html': 'x' })])
    expect(result.status, result.output).toBe(0)
    expect(seen.calls.filter((call) => call.endsWith('/assets-upload-session'))).toHaveLength(2)
    expect(Date.now() - started).toBeGreaterThanOrEqual(1000)
    expect(Date.now() - started).toBeLessThan(5000)
  })

  it('stops at a refusal without repeating the token', async () => {
    const { url, seen } = await cloudflare({ refuse: 403 })
    const result = await publish(url, ['docs-go', tree({ 'index.html': 'x' })])
    expect(result.status).toBe(1)
    expect(result.output).toMatch(/::error::.*403/)
    expect(result.output).not.toContain(TOKEN)
    expect(seen.calls).toHaveLength(1)
  })

  describe('the shared pages, which one Worker cannot hold', () => {
    const missing = () => join(tree({ '404.html': 'gone' }), '404.html')

    it('gives each file to the Worker whose address answers for it, the home page last', async () => {
      const { url, seen } = await cloudflare()
      const files = ['index.html', '404.html', 'tmux/index.html', '_astro/a.css', 'pagefind/pagefind.js', 'pagefind/fragment/en_0a.pf_fragment', 'pagefind/fragment/en_7b.pf_fragment', 'pagefind/fragment/en_f1.pf_fragment']
      const result = await publish(url, ['--shared', 'docs', tree(Object.fromEntries(files.map((file) => [file, file]))), '--not-found', missing()])
      expect(result.status, result.output).toBe(0)
      expect(seen.deployed).toEqual([
        ['docs-search-0-6', ['/404.html', '/pagefind/fragment/en_0a.pf_fragment']],
        ['docs-search-7-d', ['/404.html', '/pagefind/fragment/en_7b.pf_fragment']],
        ['docs-root', ['/404.html', '/_astro/a.css', '/index.html', '/pagefind/fragment/en_f1.pf_fragment', '/pagefind/pagefind.js', '/tmux/index.html']],
      ])
    })

    it('publishes tmux\'s versions, and the styles they share, without touching the other pages', async () => {
      const { url, seen } = await cloudflare()
      const files = ['tmux/latest/index.html', 'tmux/latest/reference/c-client/index.html', 'tmux/latest/reference/c-event/index.html', 'tmux/latest/reference/c-format/index.html', 'tmux/3.2a/index.html', 'tmux/_astro/a.css']
      const result = await publish(url, ['--shared', 'docs', tree(Object.fromEntries(files.map((file) => [file, file]))), '--not-found', missing()])
      expect(result.status, result.output).toBe(0)
      expect(seen.deployed).toEqual([
        ['docs-tmux-latest', ['/404.html', '/tmux/latest/index.html', '/tmux/latest/reference/c-client/index.html']],
        ['docs-tmux-latest-reference', ['/404.html', '/tmux/latest/reference/c-event/index.html', '/tmux/latest/reference/c-format/index.html']],
        ['docs-tmux-3-2a', ['/404.html', '/tmux/3.2a/index.html', '/tmux/_astro/a.css']],
      ])
    })

    // tmux's build renders its guides too, and those belong to the shared pages.
    it('publishes only the folders it is given', async () => {
      const { url, seen } = await cloudflare()
      const files = ['tmux/latest/index.html', 'tmux/_astro/a.css', 'tmux/index.html', 'tmux/capabilities.md', 'tmux/latest-guide/index.html', '_astro/b.css']
      const result = await publish(url, ['--shared', 'docs', tree(Object.fromEntries(files.map((file) => [file, file]))), '--only', 'tmux/latest', '--only', 'tmux/_astro', '--not-found', missing()])
      expect(result.status, result.output).toBe(0)
      expect(seen.deployed).toEqual([
        ['docs-tmux-latest', ['/404.html', '/tmux/latest/index.html']],
        ['docs-tmux-3-2a', ['/404.html', '/tmux/_astro/a.css']],
      ])
    })

    it('stops when a folder it is given is not in the build', async () => {
      const { url, seen } = await cloudflare()
      const result = await publish(url, ['--shared', 'docs', tree({ 'tmux/latest/index.html': 'x' }), '--only', 'tmux/latest', '--only', 'tmux/3.7c', '--not-found', missing()])
      expect(result.status).toBe(1)
      expect(result.output).toMatch(/::error::.*tmux\/3\.7c/)
      expect(seen.calls).toEqual([])
    })

    // A deploy removes what the Worker held, so these few files would replace every shared page.
    it('sends nothing when a tmux version has no Worker of its own', async () => {
      const { url, seen } = await cloudflare()
      const result = await publish(url, ['--shared', 'docs', tree({ 'tmux/latest/index.html': 'x', 'tmux/9.9/index.html': 'x' }), '--not-found', missing()])
      expect(result.status).toBe(1)
      expect(result.output).toMatch(/::error::.*tmux\/9\.9\/index\.html.*infra\/cloudflare-workers\.json/)
      expect(seen.calls).toEqual([])
    })
  })

  it.each([['CLOUDFLARE_API_TOKEN'], ['CLOUDFLARE_ACCOUNT_ID']])('needs %s', async (name) => {
    const { url, seen } = await cloudflare()
    const result = await publish(url, ['docs-go', tree({ 'index.html': 'x' })], { [name]: '' })
    expect(result.status).toBe(1)
    expect(result.output).toContain(name)
    expect(seen.calls).toEqual([])
  })
})
