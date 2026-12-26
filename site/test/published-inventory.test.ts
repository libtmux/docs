import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { promisify } from 'node:util'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { readInventory, targetKey, writeInventoryEntries } from '@libtmux/api-model/reference'
import tmuxVersions from '../src/data/tmux/versions.json'
import { PORTS } from '../src/lib/ports'

const root = resolve(import.meta.dirname, '../..')
const scratch: string[] = []
afterEach(() => { for (const path of scratch.splice(0)) rmSync(path, { recursive: true, force: true }) })
const temporary = () => { const path = mkdtempSync(join(tmpdir(), 'libtmux-published-inventory-')); scratch.push(path); return path }
const sha256 = (bytes: string | Buffer) => createHash('sha256').update(bytes).digest('hex')
const write = (path: string, file: string, value: string | Buffer | object) => {
  const target = join(path, file); mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value))
}

const target = (scope: string, href: string, identity = 'Pane') => {
  const value = { scope, version: 'latest', product: 'core', category: 'api', identity, display: identity, href: `${href}#${identity}` }
  return { ...value, key: targetKey(value), legacy: [{ type: 'std:label', name: identity }] }
}
/** The catalog a port publishes at its own root. */
const catalogOf = (port: string) => ({ schema: 1, base: `/${port}/`, scope: port, version: 'latest', targets: [target(port, `/${port}/reference/pane/`)] })

const TMUX = ['latest', ...tmuxVersions.versions.map(({ version }) => version)]
const tmuxCatalog = (version: string) => ({ schema: 1, base: `/tmux/${version}/`, scope: `tmux@${version}`, version, targets: [target(`tmux@${version}`, `/tmux/${version}/reference/cmd/`, 'cmd')] })

/** The shared pages' build, beside what `rs` and each tmux version published. */
function fixture() {
  const path = temporary()
  write(path, 'dist/targets.json', { schema: 1, base: '/', targets: [target('site', '/guides/', 'Guide'), target('site', '/tmux/concepts/', 'Pane'), target('rs', '/rs/reference/stale/', 'Stale')] })
  write(path, 'published/rs/targets.json', catalogOf('rs'))
  for (const version of TMUX) write(path, `published/tmux/${version}/targets.json`, tmuxCatalog(version))
  const read = (file: string) => readFileSync(join(path, 'dist', file))
  return { path, read, catalog: () => JSON.parse(read('targets.json').toString()) }
}
const compose = (path: string) => JSON.parse(execFileSync(process.execPath, [join(root, 'scripts/compose-published-inventory.mjs'), 'dist', 'published'],
  { cwd: path, encoding: 'utf8', stdio: 'pipe' }).trim().split('\n').at(-1)!)
const scopes = (catalog: { targets: { scope: string }[] }) => catalog.targets.map(({ scope }) => scope)

describe('composing the full inventory from what each tree published', () => {
  it('takes a port from its published catalog, not from the copy the shared pages were built with', () => {
    const { path, read, catalog } = fixture()
    expect(compose(path)).toMatchObject({ targets: 3 + TMUX.length, ports: 1 })
    expect(catalog().targets.map(({ href }: { href: string }) => href).sort()).toEqual(['/guides/#Guide', '/rs/reference/pane/#Pane', '/tmux/concepts/#Pane', ...TMUX.map((version) => `/tmux/${version}/reference/cmd/#cmd`)].sort())
    expect(readInventory(read('objects-full.inv')).entries.map(({ uri }) => uri).join()).toContain('rs/reference/pane/')
    expect(catalog().coverage.inputs).toEqual([{ port: 'rs', version: 'latest', catalog: '/rs/targets.json', sha256: sha256(readFileSync(join(path, 'published/rs/targets.json'))) }])
  })

  it('answers for tmux at /tmux/ with the shared tmux pages and the latest release', () => {
    const { path, read } = fixture()
    // What the shared pages' own build wrote, which knows none of the versions.
    write(path, 'dist/tmux/objects.inv', Buffer.from(writeInventoryEntries([{ name: 'Pane', type: 'std:label', priority: 1, uri: 'concepts/#Pane', dispname: 'Pane' }], { project: 'tmux', version: 'latest' })))
    compose(path)
    const uris = readInventory(read('tmux/objects.inv')).entries.map(({ uri }) => uri).join('\n')
    expect(uris).toContain('concepts/#Pane')
    expect(uris).toContain('latest/reference/cmd/#')
    expect(uris).not.toMatch(/\b3\.\d/)
    expect(JSON.parse(read('tmux/targets.json').toString())).toMatchObject({ base: '/tmux/', defaults: { tmux: 'latest' } })
  })

  it('replaces the entries of the older per-port inventory address', () => {
    const { path, read } = fixture()
    write(path, 'dist/reference/rs/objects.inv', Buffer.from(writeInventoryEntries(['Pane', 'Retired'].map((name) => ({
      name, type: 'std:label', priority: 1, uri: `../../rs/reference/old/#${name}`, dispname: name,
    })), { project: 'libtmux rs', version: 'latest', legacyCaseSensitiveLabels: true })))
    compose(path)
    expect(readInventory(read('reference/rs/objects.inv')).entries.map(({ name, uri }) => [name, uri])).toEqual([['Pane', '../../rs/reference/pane/#Pane']])
  })

  it('leaves out a port that has not published, and says so', () => {
    const { path, catalog } = fixture()
    write(path, 'dist/reference/py/objects.inv', 'stale')
    const { missing } = compose(path)
    expect(missing).toEqual(PORTS.map(({ slug }) => slug).filter((slug) => slug !== 'rs'))
    expect(catalog().coverage.missing).toEqual(missing)
    expect(existsSync(join(path, 'dist/reference/py/objects.inv'))).toBe(false)
  })

  it('composes the site and tmux alone when no port has published', () => {
    const { path, catalog } = fixture()
    rmSync(join(path, 'published/rs'), { recursive: true })
    expect(compose(path).ports).toBe(0)
    expect(scopes(catalog()).sort()).toEqual(['site', 'site', ...TMUX.map((version) => `tmux@${version}`)].sort())
  })

  it('leaves out a tmux version that has not published, and says so', () => {
    const { path, catalog } = fixture()
    rmSync(join(path, 'published/tmux/3.7c'), { recursive: true })
    expect(compose(path).missing[0]).toBe('tmux/3.7c')
    expect(scopes(catalog())).not.toContain('tmux@3.7c')
    expect(scopes(catalog())).toContain('tmux@latest')
  })

  it('reads a catalog stored gzip-encoded', () => {
    const plain = fixture(); compose(plain.path)
    const { path, read } = fixture()
    write(path, 'published/rs/targets.json', gzipSync(readFileSync(join(plain.path, 'published/rs/targets.json'))))
    compose(path)
    expect(read('targets.json').equals(plain.read('targets.json'))).toBe(true)
  })

  it.each([
    ['a tmux catalog is another version\'s', 'published/tmux/3.7c/targets.json', tmuxCatalog('latest'), 'wrong identity: tmux/3.7c'],
    ['a catalog names another address', 'published/rs/targets.json', { ...catalogOf('rs'), base: '/rs/other/' }, 'wrong identity: rs'],
    ['a catalog is another port\'s', 'published/rs/targets.json', catalogOf('py'), 'wrong identity: rs'],
    ['a catalog holds another port\'s page', 'published/rs/targets.json', { ...catalogOf('rs'), targets: [target('rs', '/py/reference/pane/')] }, 'outside rs'],
    ['a catalog is not readable', 'published/rs/targets.json', '{"schema":1,"targets":[{"key":}]}', 'unreadable: rs: Target catalog: invalid target at byte 23'],
  ])('stops when %s, and keeps the previous inventory', (_, file, value, message) => {
    const { path, read } = fixture()
    write(path, 'dist/objects-full.inv', 'retained')
    write(path, file, value)
    expect(() => compose(path)).toThrow(message)
    expect(read('objects-full.inv').toString()).toBe('retained')
  })

  it('composes a catalog larger than an argument list can spread', () => {
    const { path } = fixture()
    // A spread argument list overflows the stack past about 125,000 elements.
    write(path, 'published/rs/targets.json', { ...catalogOf('rs'), targets: Array.from({ length: 150_000 }, (_, index) => target('rs', '/rs/reference/pane/', `Pane${index}`)) })
    expect(compose(path).targets).toBe(150_002 + TMUX.length)
  }, 60_000)
})

describe('downloading what each tree published', () => {
  /** A site that answers with `files`, or with `status` for everything. */
  async function fetchFrom(files: Record<string, string>, { args = [] as string[], status = 0 } = {}) {
    const asked: string[] = []
    const server = createServer((request, response) => {
      asked.push(request.url!)
      const body = files[request.url!]
      // A private bucket answers 403 for an object it does not have.
      response.writeHead(status || (body === undefined ? 403 : 200)).end(body)
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const out = temporary()
    try {
      const { stdout } = await promisify(execFile)(process.execPath, [join(root, 'scripts/fetch-published.mjs'), out, ...args],
        { env: { ...process.env, LIBTMUX_DOCS_SITE: `http://127.0.0.1:${(server.address() as AddressInfo).port}` } })
      return { out, asked, stdout }
    } finally { server.close() }
  }
  const files = { '/go/build-provenance.json': '{"go":1}', '/go/docs.json': '{"pages":[]}', '/tmux/latest/build-provenance.json': '{"tmux":1}', '/tmux/latest/targets.json': '{}' }

  it('keeps each tree\'s record and data, and names the build of each', async () => {
    const { out, stdout } = await fetchFrom(files)
    expect(JSON.parse(readFileSync(join(out, 'trees.json'), 'utf8'))).toEqual({ go: sha256('{"go":1}'), 'tmux/latest': sha256('{"tmux":1}') })
    expect(readFileSync(join(out, 'go/docs.json'), 'utf8')).toBe('{"pages":[]}')
    expect(existsSync(join(out, 'go/targets.json'))).toBe(false)
    expect(stdout).toMatch(/^2 published trees; not published: .*\bpy\b/)
  })

  it('asks only for the records when only a change is in question', async () => {
    const { asked } = await fetchFrom(files, { args: ['--records'] })
    expect(asked).toHaveLength(PORTS.length + TMUX.length)
    expect(asked.every((path) => path.endsWith('/build-provenance.json'))).toBe(true)
  })

  it('stops on a server error, which is not an absent tree', async () => {
    await expect(fetchFrom(files, { status: 500 })).rejects.toThrow('HTTP 500')
  })
})

describe('links from the shared pages into published trees', () => {
  const check = (pages: Record<string, string>) => {
    const path = temporary()
    for (const [file, href] of Object.entries(pages)) write(path, `site/${file}`, `<a href="${href}">link</a>`)
    write(path, 'trees/trees.json', { go: 'a', 'tmux/3.7c': 'b' })
    write(path, 'trees/go/build-provenance.json', { files: [{ path: 'index.html' }, { path: 'guides/index.html' }, { path: 'llms.txt' }] })
    write(path, 'trees/tmux/3.7c/build-provenance.json', { files: [{ path: 'manual/new-session/index.html' }] })
    const { status, stdout } = spawnSync(process.execPath, [join(root, 'scripts/check-published-links.mjs'), '--site', join(path, 'site'), '--trees', join(path, 'trees')], { encoding: 'utf8' })
    return { status, ...JSON.parse(stdout.split('\n')[0]) as { links: number; missing: number } }
  }

  it.each(['/go/', '/go/guides/', '/go/guides', '/go/llms.txt', '/tmux/3.7c/manual/new-session/#Options'])('accepts %s', (href) => {
    expect(check({ 'index.html': href })).toMatchObject({ status: 0, links: 1, missing: 0 })
  })

  it.each(['/go/latest/guides/', '/go/gone/', '/tmux/3.7c/manual/gone/'])('refuses %s', (href) => {
    expect(check({ 'index.html': href })).toMatchObject({ status: 1, links: 1, missing: 1 })
  })

  it('leaves a link alone when it is the site\'s own or its tree has not published', () => {
    expect(check({ 'index.html': '/guides/', 'a/index.html': '/py/guides/', 'b/index.html': '/tmux/concepts/' })).toMatchObject({ status: 0, links: 0 })
  })
})
