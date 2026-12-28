import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { parse } from 'smol-toml'
import { BUNDLE, collect, eject, lay, makeTable, pack, takeShare, toToml } from '../../scripts/port-docs.mjs'

const directories: string[] = []
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }) })
function temporary(): string {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-port-docs-'))
  directories.push(directory)
  return directory
}
const write = (file: string, content: unknown) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
}
const read = (root: string, file: string) => JSON.parse(readFileSync(join(root, file), 'utf8'))

const OWNERS = { rs: 'libtmux/libtmux-rs', go: 'libtmux/libtmux-go', java: 'libtmux/libtmux-java', kotlin: 'libtmux/libtmux-java' }
/** A renderer that knows who owns each address and holds nothing of any port. */
function renderer(owners: Record<string, string> = OWNERS): string {
  const root = temporary()
  write(join(root, 'site/src/data/ports.json'), owners)
  write(join(root, 'site/src/data/tmux/releases.json'), { repo: 'tmux/tmux', releases: ['3.7c'] })
  write(join(root, 'site/src/data/tmuxp-examples.json'), { revision: 'r', examples: {} })
  return root
}
const record = (slug: keyof typeof OWNERS, rest = {}) => ({ name: slug.toUpperCase(), repo: OWNERS[slug], ...rest })
/** A port's repository docs folder. */
function folder(ports: Record<string, object>, contents: Record<string, unknown> = {}): string {
  const docs = temporary()
  write(join(docs, 'libtmux-docs.toml'), toToml({ schema: 1, ports }))
  for (const [path, content] of Object.entries(contents)) write(join(docs, path), content)
  return docs
}
function bundles(ports: Record<string, object>): string {
  const directory = temporary()
  for (const port of Object.keys(ports)) mkdirSync(join(directory, port))
  for (const [port, bundle] of Object.entries(ports)) {
    writeFileSync(join(directory, port, BUNDLE), gzipSync(JSON.stringify({ schema: 2, port, record: { slug: port, ...record(port as keyof typeof OWNERS) }, files: {}, shares: {}, ...bundle })))
  }
  return directory
}
const page = (slug: string, path: string) => `site/src/content/docs/ports/${slug}/${path}`

describe('laying a port\'s docs folder over the renderer', () => {
  it('puts its pages, its data and its settings where the site reads them', () => {
    const root = renderer()
    const docs = folder({ go: record('go', { packageName: 'libtmux-go' }) }, {
      'pages/core/index.md': '# Go', 'data/core-home.json': { title: 'Go' }, 'data/core-recordings.json': { steps: [] },
      'data/tmux-usage-rules/claims.json': [{ port: 'go', command: 'ls' }],
    })
    expect(lay({ root, own: 'go', docs })).toEqual({ present: ['go'], absent: ['rs', 'java', 'kotlin'] })
    expect(readFileSync(join(root, page('go', 'core/index.md')), 'utf8')).toBe('# Go')
    expect(read(root, 'site/src/data/core-home.json')).toEqual({ go: { title: 'Go' } })
    expect(read(root, 'site/src/data/core-recordings/go.json')).toEqual({ steps: [] })
    expect(read(root, 'scripts/tmux-usage/claims.json')).toEqual({ schemaVersion: 1, claims: [{ port: 'go', command: 'ls' }] })
    expect(readFileSync(join(root, 'site/src/lib/registered-ports.ts'), 'utf8')).toContain('"packageName": "libtmux-go"')
  })

  it('gives each port of a repository that has several its own folder', () => {
    const docs = folder({ java: record('java'), kotlin: record('kotlin') }, { 'pages/java/index.md': 'java', 'pages/kotlin/index.md': 'kotlin' })
    const root = renderer()
    lay({ root, own: 'kotlin', docs })
    expect(readFileSync(join(root, page('kotlin', 'index.md')), 'utf8')).toBe('kotlin')
    expect(existsSync(join(root, page('java', 'index.md'))), 'its sibling is built from what that one published').toBe(false)
  })

  it('replaces the site\'s own files with the port\'s overrides, for that port\'s build alone', () => {
    const root = renderer()
    write(join(root, 'site/src/components/Hero.astro'), 'shared')
    lay({ root, own: 'go', docs: folder({ go: record('go') }, { 'overrides/components/Hero.astro': 'go' }) })
    expect(readFileSync(join(root, 'site/src/components/Hero.astro'), 'utf8')).toBe('go')
  })

  it('gives the site its own file back once an override is gone', () => {
    const root = renderer()
    write(join(root, 'site/src/components/Hero.astro'), 'shared')
    const docs = folder({ go: record('go') }, { 'overrides/components/Hero.astro': 'first', 'overrides/components/New.astro': 'added' })
    lay({ root, own: 'go', docs })
    write(join(docs, 'overrides/components/Hero.astro'), 'second')
    lay({ root, own: 'go', docs })
    expect(readFileSync(join(root, 'site/src/components/Hero.astro'), 'utf8')).toBe('second')
    lay({ root, own: 'go', docs: folder({ go: record('go') }) })
    expect(readFileSync(join(root, 'site/src/components/Hero.astro'), 'utf8')).toBe('shared')
    expect(existsSync(join(root, 'site/src/components/New.astro'))).toBe(false)
  })

  it('leaves a file alone that already says the same, so a running site reloads only what changed', () => {
    const root = renderer()
    const docs = folder({ go: record('go') }, { 'pages/a.md': 'a', 'pages/b.md': 'b' })
    lay({ root, own: 'go', docs })
    const old = new Date(0)
    for (const name of ['a.md', 'b.md']) utimesSync(join(root, page('go', name)), old, old)
    write(join(docs, 'pages/b.md'), 'changed')
    lay({ root, own: 'go', docs })
    expect(statSync(join(root, page('go', 'a.md'))).mtimeMs).toBe(0)
    expect(statSync(join(root, page('go', 'b.md'))).mtimeMs).toBeGreaterThan(0)
  })

  it('leaves nothing behind of a page the port has since removed', () => {
    const root = renderer()
    lay({ root, own: 'go', docs: folder({ go: record('go') }, { 'pages/old.md': 'old' }) })
    lay({ root, own: 'go', docs: folder({ go: record('go') }, { 'pages/new.md': 'new' }) })
    expect(existsSync(join(root, page('go', 'old.md')))).toBe(false)
  })

  it.each([
    ['a port nobody registered', 'cobol', folder.bind(null, { go: record('go') }), /unknown port 'cobol'/],
    ['a folder that describes another port', 'rs', folder.bind(null, { go: record('go') }), /describes go, not rs/],
    ['an address another repository owns', 'go', folder.bind(null, { go: { name: 'Go', repo: 'someone/else' } }), /go belongs to libtmux\/libtmux-go/],
    ['a data file nothing reads', 'go', folder.bind(null, { go: record('go') }, { 'data/core-hoem.json': {} }), /nothing reads data\/core-hoem\.json/],
    ['a CI plan, which the build makes', 'go', folder.bind(null, { go: record('go') }, { 'data/core-example-matrices.json': {} }), /nothing reads data\/core-example-matrices\.json/],
    ['rows about another port', 'go', folder.bind(null, { go: record('go') }, { 'data/tmux-usage-rules/claims.json': [{ port: 'rs' }] }), /go may not describe rs/],
  ])('refuses %s', (_, own, docs, message) => {
    expect(() => lay({ root: renderer(), own, docs: docs() })).toThrow(message)
  })
})

describe('what the other ports published', () => {
  it('is laid beside the port\'s own, in the order the ports are registered', () => {
    const root = renderer()
    const published = bundles({
      java: { shares: { 'site/src/data/core-home.json': 'java' } },
      rs: { files: { [page('rs', 'index.md')]: 'rust' }, shares: { 'site/src/data/core-home.json': 'rust' } },
    })
    expect(lay({ root, own: 'go', docs: folder({ go: record('go') }, { 'data/core-home.json': '"go"' }), bundles: published }).absent).toEqual(['kotlin'])
    expect(Object.entries(read(root, 'site/src/data/core-home.json'))).toEqual([['rs', 'rust'], ['go', 'go'], ['java', 'java']])
    expect(readFileSync(join(root, page('rs', 'index.md')), 'utf8')).toBe('rust')
  })

  it('leaves out a port whose bundle another version of the renderer wrote', () => {
    expect(lay({ root: renderer(), bundles: bundles({ rs: { schema: 1 }, go: {} }) })).toEqual({ present: ['go'], absent: ['rs', 'java', 'kotlin'] })
  })

  it.each([
    ['another port\'s page', { files: { [page('go', 'index.md')]: '' } }, /rs may not write/],
    ['a component', { files: { 'site/src/components/Hero.astro': '' } }, /rs may not write/],
    ['a page outside its folder', { files: { [page('rs', '../go/index.md')]: '' } }, /rs may not write/],
    ['a table that does not exist', { shares: { 'package.json': {} } }, /rs may not write package\.json/],
    ['another port\'s example', { shares: { 'site/src/data/example-sources.json': { 'go:main.go': {} } } }, /rs may not describe go:main\.go/],
    ['another port\'s name', { port: 'go' }, /describes go/],
  ])('refuses a bundle that carries %s', (_, bundle, message) => {
    expect(() => lay({ root: renderer(), bundles: bundles({ rs: bundle }) })).toThrow(message)
  })

  it('never stands in for what a build makes from the port\'s source, except while writing pages', () => {
    const model = { [`site/src/data/api/go.json`]: { revision: 'published' } }
    const published = bundles({ go: { files: { ...model, [page('go', 'gone.md')]: 'gone' }, shares: { 'site/src/data/registry.json': { version: '1.0.0' }, 'site/src/data/core-example-matrices.json': { revision: 'published' } } } })
    const docs = folder({ go: record('go') })
    const [build, dev] = [renderer(), renderer()]
    lay({ root: build, own: 'go', docs, bundles: published })
    expect(existsSync(join(build, 'site/src/data/api/go.json')), 'a build that failed to make its model must not pass on an old one').toBe(false)
    expect(read(build, 'site/src/data/registry.json').ports.go, 'the newest release is known before a build looks it up').toEqual({ version: '1.0.0' })
    expect(read(build, 'site/src/data/core-example-matrices.json'), 'nor on an old plan of its CI').toEqual({})
    lay({ root: dev, own: 'go', docs, bundles: published, dev: true })
    expect(read(dev, 'site/src/data/core-example-matrices.json')).toEqual({ go: { revision: 'published' } })
    expect(read(dev, 'site/src/data/api/go.json')).toEqual({ revision: 'published' })
    expect(existsSync(join(dev, page('go', 'gone.md'))), 'pages come from the folder alone').toBe(false)
  })
})

describe('sending a port out again', () => {
  it('packs all a tree holds about it, and nothing about another', async () => {
    const root = renderer()
    const docs = folder({ go: record('go') }, { 'pages/index.md': '# Go', 'data/core-home.json': '"go"' })
    lay({ root, own: 'go', docs, bundles: bundles({ rs: { shares: { 'site/src/data/core-home.json': 'rust' } } }) })
    write(join(root, 'site/src/data/api/go.json'), { revision: 'built' })
    const directory = temporary()
    mkdirSync(join(directory, 'go'))
    writeFileSync(join(directory, 'go', BUNDLE), await pack('go', root))
    const next = renderer()
    expect(lay({ root: next, bundles: directory }).present).toEqual(['go'])
    expect(collect('go', next)).toEqual(collect('go', root))
    expect(read(next, 'site/src/data/core-home.json')).toEqual({ go: 'go' })
  })

  it('ejects a folder that lays the same tree', async () => {
    const root = renderer()
    lay({ root, own: 'kotlin', docs: folder({ java: record('java'), kotlin: record('kotlin') }, { 'pages/kotlin/index.md': '# K', 'data/kotlin/mcp-transcripts.json': [1] }) })
    const docs = temporary()
    await eject(['kotlin'], docs, { root })
    const next = renderer()
    lay({ root: next, own: 'kotlin', docs })
    expect(collect('kotlin', next)).toEqual(collect('kotlin', root))
    expect(existsSync(join(docs, 'pages/index.md')), 'one port needs no folder of its own').toBe(true)
  })

  it('writes settings a person can read and edit', () => {
    const value = { schema: 1, ports: { go: { code: 'line one\n  "two" \\ three\n', quoted: "it's '''odd'''\nhere", plain: 'one' } } }
    const toml = toToml(value)
    expect(parse(toml)).toEqual(value)
    expect(toml).toContain('line one\n  "two" \\ three\n')
  })

  it('takes a share out of a table and puts it back', () => {
    for (const [table, value] of [
      [{ base: {}, at: undefined }, { rs: 1, go: 2 }],
      [{ base: { schema: 1, a: {}, b: {} }, at: ['a', 'b'] }, { schema: 1, a: { rs: 1, go: 2 }, b: { go: 3 } }],
      [{ base: { list: [] }, rows: 'list' }, { list: [{ port: 'rs' }, { port: 'go' }] }],
      [{ base: {}, prefix: true }, { 'go/mcp:x': 1, 'go:y': 2, 'rs:z': 3 }],
    ] as [Parameters<typeof takeShare>[0], object][]) {
      const shares = ['rs', 'go'].map((slug) => [slug, takeShare(table, value, slug)]).filter(([, share]) => share !== undefined)
      expect(makeTable(table, shares as [string, unknown][])).toEqual(value)
      expect(takeShare(table, value, 'java')).toBeUndefined()
    }
  })
})

describe('the workflow that builds the shared pages', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/deploy-shell.yml', import.meta.url), 'utf8')
  const jobs = workflow.slice(workflow.indexOf('\njobs:\n')).split(/^ {2}(?=[a-z-]+:$)/m).slice(1)
  const reads = /site\/src\/data\/|resolve-registry\.sh|build:site/

  it.each(jobs.filter((job) => reads.test(job)).map((job) => [job.split(':')[0]!, job]))('lays out the ports first in %s', (_name, job) => {
    expect(job).toContain('port-docs.mjs lay --bundles published')
    expect(job.indexOf('port-docs.mjs lay')).toBeLessThan(job.search(reads))
  })
})

it('styles utility classes in port pages, which Tailwind would skip because Git ignores them', () => {
  const ignored = readFileSync(new URL('../../.gitignore', import.meta.url), 'utf8').split('\n')
  const css = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8')
  expect(ignored).toContain('site/src/content/docs/ports/')
  expect(css).toContain('@source "../content/docs/ports";')
})
