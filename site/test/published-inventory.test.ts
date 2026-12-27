import { execFile, execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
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

// Each case starts a server and a Node process of its own, which takes seconds on a busy machine.
describe('downloading what each tree published', { timeout: 30_000 }, () => {
  /** A site that answers with `files`, or with `status` for everything. */
  async function fetchFrom(files: Record<string, string>, { args = [] as string[], status = 0 } = {}) {
    const asked: string[] = []
    const server = createServer((request, response) => {
      asked.push(request.url!)
      const body = files[request.url!]
      response.writeHead(status || (body === undefined ? 404 : 200)).end(body)
    })
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
    const out = temporary()
    try {
      const { stdout } = await promisify(execFile)(process.execPath, [join(root, 'scripts/fetch-published.mjs'), out, ...args],
        { env: { ...process.env, LIBTMUX_DOCS_SITE: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, LIBTMUX_DOCS_RETRY_MS: '1' } })
      return { out, asked, stdout }
    } finally { server.close() }
  }
  const record = (contents: Record<string, string>) => JSON.stringify({ files: Object.entries(contents).map(([path, body]) => ({ path, sha256: sha256(body) })) })
  const go = record({ 'index.html': '', 'docs.json': '{"pages":[]}' }), tmux = record({ 'targets.json': '{}' })
  const files = { '/go/build-provenance.json': go, '/go/docs.json': '{"pages":[]}', '/tmux/latest/build-provenance.json': tmux, '/tmux/latest/targets.json': '{}' }

  it('keeps each tree\'s record and data, and names the build of each', async () => {
    const { out, stdout } = await fetchFrom(files)
    expect(JSON.parse(readFileSync(join(out, 'trees.json'), 'utf8'))).toEqual({
      docs: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
      trees: { go: sha256(go), 'tmux/latest': sha256(tmux) },
    })
    expect(readFileSync(join(out, 'go/docs.json'), 'utf8')).toBe('{"pages":[]}')
    expect(existsSync(join(out, 'go/targets.json'))).toBe(false)
    expect(stdout).toMatch(/^2 published trees; not published: .*\bpy\b/)
  })

  it('asks only for the records when only a change is in question', async () => {
    const { asked } = await fetchFrom(files, { args: ['--records'] })
    expect(asked).toHaveLength(PORTS.length + TMUX.length)
    expect(asked.every((path) => path.endsWith('/build-provenance.json'))).toBe(true)
  })

  it.each([403, 500])('stops on HTTP %i, which is not an absent tree', async (status) => {
    await expect(fetchFrom(files, { status })).rejects.toThrow(`HTTP ${status}`)
  })

  it.each([
    ['holds other bytes than', { ...files, '/go/docs.json': '{"pages":[1]}' }],
    ['is missing from the site but not from', Object.fromEntries(Object.entries(files).filter(([path]) => path !== '/go/docs.json'))],
  ])('stops when a file %s the tree\'s record', async (_, served) => {
    await expect(fetchFrom(served)).rejects.toThrow('go/docs.json does not match go/build-provenance.json')
  })
})

describe('links from the shared pages into published trees', () => {
  const check = (pages: Record<string, string>, treeDocs = 'a'.repeat(40)) => {
    const path = temporary()
    for (const [file, href] of Object.entries(pages)) write(path, `site/${file}`, `<a href="${href}">link</a>`)
    write(path, 'trees/trees.json', { docs: 'a'.repeat(40), trees: { go: 'a', 'tmux/3.7c': 'b' } })
    write(path, 'trees/go/build-provenance.json', { docs: { sha: treeDocs }, files: [{ path: 'index.html' }, { path: 'guides/index.html' }, { path: 'llms.txt' }] })
    write(path, 'trees/tmux/3.7c/build-provenance.json', { files: [{ path: 'manual/new-session/index.html' }] })
    const { status, stdout } = spawnSync(process.execPath, [join(root, 'scripts/check-published-links.mjs'), '--site', join(path, 'site'), '--trees', join(path, 'trees'), '--docs', 'a'.repeat(40)], { encoding: 'utf8' })
    return { status, stdout, ...JSON.parse(stdout.split('\n')[0]) as { links: number; missing: number } }
  }

  it.each(['/go/', '/go/guides/', '/go/guides', '/go/llms.txt', '/tmux/3.7c/manual/new-session/#Options'])('accepts %s', (href) => {
    expect(check({ 'index.html': href })).toMatchObject({ status: 0, links: 1, missing: 0 })
  })

  it.each(['/go/latest/guides/', '/go/gone/'])('refuses %s', (href) => {
    expect(check({ 'index.html': href })).toMatchObject({ status: 1, links: 1, missing: 1 })
  })

  it.each([['/go/new-guide/', 'b'.repeat(40)], ['/tmux/3.7c/manual/new/', undefined]])('reports %s without stopping when its tree was built from another docs commit', (href, docs) => {
    const { status, stdout, missing } = check({ 'index.html': href }, docs)
    expect([status, missing]).toEqual([0, 1])
    expect(stdout).toContain(`::warning::${href}`)
  })

  it('leaves a link alone when it is the site\'s own or its tree has not published', () => {
    expect(check({ 'index.html': '/guides/', 'a/index.html': '/py/guides/', 'b/index.html': '/tmux/concepts/' })).toMatchObject({ status: 0, links: 0 })
  })
})

describe('the data a port publishes for the shared pages', () => {
  /** A checkout holding `data`, beside the script, which reads and writes the data next to it. */
  function checkout(data: Record<string, object | string>) {
    const path = temporary()
    write(path, 'scripts/port-data.mjs', readFileSync(join(root, 'scripts/port-data.mjs')))
    mkdirSync(join(path, 'site/src/data'), { recursive: true })
    for (const code of ['lib', 'plugins']) symlinkSync(join(root, 'site/src', code), join(path, 'site/src', code))
    write(path, 'site/src/data/example-sources.json', {})
    write(path, 'site/src/data/landing-examples.json', { go: { mcp: { file: 'agent.go', lang: 'go', from: 'func Agent', to: '=}' }, workspace: { missing: 'none' } } })
    for (const [file, value] of Object.entries(data)) write(path, `site/src/data/${file}`, value)
    const run = (...args: string[]) => execFileSync(process.execPath, [join(path, 'scripts/port-data.mjs'), ...args], { cwd: path, encoding: 'utf8', stdio: 'pipe' })
    return { path, run, data: (file: string) => JSON.parse(readFileSync(join(path, 'site/src/data', file), 'utf8')) }
  }
  const bundle = (value: object) => gzipSync(JSON.stringify({ schema: 1, port: 'go', files: {}, examples: {}, ...value }))
  const unpack = (value: object, committed: Record<string, object | string> = {}) => {
    const target = checkout(committed)
    write(target.path, 'published/go/port-data.json.gz', bundle(value))
    target.run('unpack', 'published/go/port-data.json.gz')
    return target
  }

  it('carries the guides with the model, because a build refuses the two at different revisions', () => {
    const port = checkout({ 'api/go.json': { revision: 'new' }, 'port-guides/go.json': { source: { revision: 'new' } }, 'port-guides/py.json': { source: { revision: 'other' } } })
    mkdirSync(join(port.path, 'published/go'), { recursive: true })
    port.run('pack', 'go', 'published/go/port-data.json.gz')
    const shared = checkout({ 'api/go.json': { revision: 'old' }, 'port-guides/go.json': { source: { revision: 'old' } }, 'port-guides/py.json': { source: { revision: 'kept' } } })
    shared.run('unpack', join(port.path, 'published/go/port-data.json.gz'))
    expect([shared.data('api/go.json').revision, shared.data('port-guides/go.json').source.revision, shared.data('port-guides/py.json').source.revision]).toEqual(['new', 'new', 'kept'])
  })

  it('keeps the committed copy of an example the port was built too early to publish', () => {
    const { data } = unpack({ examples: { 'go:a.go': { revision: 'new' } } }, { 'example-sources.json': { 'go:a.go': { revision: 'old' }, 'go:b.go': { revision: 'old' }, 'py:a.py': { revision: 'old' } } })
    expect(data('example-sources.json')).toEqual({ 'go:a.go': { revision: 'new' }, 'go:b.go': { revision: 'old' }, 'py:a.py': { revision: 'old' } })
  })

  it.each([
    ['takes', 'still holds', 'go/mcp:agent.go', 'func Agent() {\n}\n', 'new'],
    ['keeps the committed copy of', 'no longer holds', 'go/mcp:agent.go', 'func Agent(\n) {\n', 'old'],
    ['takes', 'still holds', 'go:pane.go', 'output.WaitFor()\n', 'new'],
    ['keeps the committed copy of', 'no longer holds', 'go:pane.go', 'output.Await()\n', 'old'],
  ])('%s an example that %s the lines a page quotes: %s', (_, __, key, content, revision) => {
    const { data } = unpack({ examples: { [key]: { revision: 'new', content } } }, {
      'example-sources.json': { [key]: { revision: 'old', content: 'the committed copy' } },
      '../content/docs/ports/go/examples/pane.md': '```go title="wait" file="pane.go" from="output.WaitFor"\n```\n',
    })
    expect(data('example-sources.json')[key].revision).toBe(revision)
  })

  it.each([
    ['another port\'s bundle', { port: 'py' }, 'holds the data of py'],
    ['another port\'s model', { files: { 'api/py.json': {} } }, 'go may not write api/py.json'],
    ['another port\'s dependency', { files: { 'api-dependencies/py.tmuxp.json': {} } }, 'go may not write api-dependencies/py.tmuxp.json'],
    ['another port\'s example', { examples: { 'py:a.py': {} } }, 'go may not write the example py:a.py'],
  ])('refuses %s', (_, value, message) => {
    expect(() => unpack(value)).toThrow(message)
  })

  it.each(['go/reference/index.html', 'ts/../go/reference/index.html'])('refuses the search record %s, or a page, outside the tree it came from', (record) => {
    const path = temporary()
    write(path, 'published/ts/search.ndjson.gz', gzipSync(JSON.stringify({ path: record, content: '<p>Go</p>' })))
    expect(() => execFileSync(process.execPath, [join(root, 'scripts/index-search.mjs'), '--out', join(path, 'index'), '--trees', join(path, 'published')], { encoding: 'utf8', stdio: 'pipe' }))
      .toThrow(`ts may not index ${record}`)
    write(path, 'docs.json', { site: 'https://libtmux.org', pages: [{ url: 'https://libtmux.org/guides/' }] })
    write(path, 'published/ts/docs.json', { pages: ['https://libtmux.org/ts/core/', 'https://libtmux.org/go/core/', 'https://libtmux.org/ts/../go/core/', 'https://example.com/ts/core/'].map((url) => ({ url })) })
    execFileSync(process.execPath, [join(root, 'scripts/compose-published-docs.mjs'), '--root', join(path, 'docs.json'), '--trees', join(path, 'published')], { stdio: 'pipe' })
    expect(JSON.parse(readFileSync(join(path, 'docs.json'), 'utf8')).pages.map(({ url }: { url: string }) => url)).toEqual(['https://libtmux.org/guides/', 'https://libtmux.org/ts/core/'])
  })
})
