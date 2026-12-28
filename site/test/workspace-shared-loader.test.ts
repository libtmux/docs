import { EventEmitter } from 'node:events'
import { statSync } from 'node:fs'
import { mkdtemp, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseFrontmatter } from '@astrojs/markdown-remark'
import type { LoaderContext } from 'astro/loaders'
import { afterEach, expect, it, vi } from 'vitest'
import { PORTS as ALL_PORTS } from '../src/lib/ports'
import { workspaceDocsLoader } from '../src/loaders/workspace-shared'
import { KNOWN_PORTS } from '../src/lib/workspace-shared-slots'

// Ruby ships its own released workspace CLI and Lua has none, so the loader
// excludes both from shared-page synthesis (KNOWN_PORTS); this suite covers
// only the ports that mechanism actually reaches.
const PORTS = ALL_PORTS.filter((port) => KNOWN_PORTS.has(port.slug))

const pages = vi.hoisted(() => ({ fromDisk: false }))
vi.mock('astro/loaders', async (original) => {
  const { glob } = await original<typeof import('astro/loaders')>()
  return { glob: (options: Parameters<typeof glob>[0]) => ({ load: async (context: LoaderContext) => { if (pages.fromDisk) await glob(options).load(context) } }) }
})

const roots: string[] = []
afterEach(async () => { pages.fromDisk = false; vi.unstubAllEnvs(); await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))) })

async function fixture(docs: Record<string, string> = {}) {
  const root = await mkdtemp(join(tmpdir(), 'workspace-loader-'))
  roots.push(root)
  const shared = join(root, 'src/content/_workspace-shared')
  await mkdir(join(shared, 'workspace'), { recursive: true })
  const file = join(shared, 'workspace/index.md')
  await writeFile(file, '---\ntitle: Shared\n---\ninitial body')
  for (const [path, text] of Object.entries(docs)) {
    await mkdir(join(root, 'src/content/docs', path, '..'), { recursive: true })
    await writeFile(join(root, 'src/content/docs', path), text)
  }
  type Entry = Parameters<LoaderContext['store']['set']>[0]
  const entries = new Map<string, Entry>([['ordinary', { id: 'ordinary', data: { title: 'Ordinary' } }]])
  const watcher = Object.assign(new EventEmitter(), { add: vi.fn() })
  const writes = vi.fn((entry: Entry) => entries.set(entry.id, entry))
  const render = vi.fn(async (body: string) => ({ html: body }))
  const parseData = vi.fn(async ({ data }: { data: Record<string, unknown> }) => data)
  const infos = vi.fn()
  const errors = vi.fn()
  const context = {
    config: { root: pathToFileURL(`${root}/`), srcDir: pathToFileURL(`${root}/src/`) },
    store: {
      set: writes,
      get: (id: string) => entries.get(id),
      delete: (id: string) => entries.delete(id),
      keys: () => [...entries.keys()],
      entries: () => [...entries.entries()],
      values: () => [...entries.values()],
    },
    parseData,
    generateDigest: (body: string) => body,
    renderMarkdown: render,
    entryTypes: new Map([['.md', {
      getEntryInfo: async ({ contents }: { contents: string }) => { const { frontmatter, content } = parseFrontmatter(contents); return { data: frontmatter, body: content } },
      getRenderFunction: async () => async ({ body }: { body: string }) => render(body),
    }]]),
    logger: { info: infos, warn: vi.fn(), error: errors },
    watcher,
  } as unknown as LoaderContext
  await workspaceDocsLoader().load(context)
  const emit = async (event: string, path = file) => {
    const stats = event === 'unlink' ? undefined : statSync(path)
    await Promise.all(watcher.listeners(event).map((listener) => Promise.resolve(listener(path, stats))))
  }
  const notify = (event: string, path = file) => watcher.emit(event, path, event === 'unlink' ? undefined : statSync(path))
  const bodies = () => PORTS.map(({ slug }) => entries.get(`ports/${slug}/workspace`)?.body)
  return { context, shared, file, entries, writes, render, parseData, infos, errors, emit, notify, bodies }
}

it('removes deleted or renamed shared pages without removing ordinary docs', async () => {
  const { file, entries, emit } = await fixture()
  expect(entries.size).toBe(PORTS.length + 1)
  const renamed = join(file, '..', 'renamed.mdx')
  await rename(file, renamed)
  await emit('unlink')
  await emit('add', renamed)
  for (const { slug } of PORTS) {
    expect(entries.has(`ports/${slug}/workspace`)).toBe(false)
    expect(entries.get(`ports/${slug}/workspace/renamed`)?.body).toContain('initial body')
  }
  await rm(renamed)
  await emit('unlink', renamed)
  expect([...entries.keys()]).toEqual(['ordinary'])
})

it('does not recreate a page deleted during rendering', async () => {
  const { file, entries, writes, render, emit } = await fixture()
  writes.mockClear()
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  render.mockImplementationOnce(async (body) => {
    entered.resolve()
    await release.promise
    return { html: body }
  })
  await writeFile(file, '---\ntitle: Shared\n---\npending body')
  const change = emit('change')
  await entered.promise
  await rm(file)
  const deletion = emit('unlink')
  release.resolve()
  await Promise.all([change, deletion])
  expect([...entries.keys()]).toEqual(['ordinary'])
  expect(writes).not.toHaveBeenCalled()
})

it('converges to the latest edit when watcher events overlap', async () => {
  const { file, render, emit, bodies } = await fixture()
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  render.mockImplementationOnce(async (body) => {
    entered.resolve()
    await release.promise
    return { html: body }
  })
  await writeFile(file, '---\ntitle: Shared\n---\nfirst edit')
  const first = emit('change')
  await entered.promise
  await writeFile(file, '---\ntitle: Shared\n---\nlatest edit')
  const latest = emit('change')
  release.resolve()
  await Promise.all([first, latest])
  expect(bodies()).toEqual(PORTS.map(() => '\nlatest edit'))
})

it.each(['render', 'schema', 'render dependency'] as const)('retains complete previous entries on %s failure and recovers on the next edit', async (failure) => {
  const { file, shared, entries, render, parseData, infos, errors, emit, bodies } = await fixture()
  const original = [...entries]
  let calls = 0
  if (failure === 'schema') {
    parseData.mockImplementation(async ({ data }) => {
      if (++calls === 3) throw new Error('invalid shared metadata')
      return data
    })
  } else {
    render.mockImplementation(async (body) => {
      if (++calls === 3) throw Object.assign(new Error('invalid shared page'), { code: failure === 'render dependency' ? 'ENOENT' : undefined })
      return { html: body }
    })
  }
  await writeFile(file, '---\ntitle: Shared\n---\nbroken edit')
  await expect(emit('change')).resolves.toBeUndefined()
  expect(errors).toHaveBeenCalled()
  expect([...entries]).toEqual(original)
  await writeFile(file, '---\ntitle: Shared\n---\nrecovered edit')
  await emit('change')
  expect(bodies()).toEqual(PORTS.map(() => '\nrecovered edit'))
  render.mockClear()
  infos.mockClear()
  const sibling = `${shared}-backup/workspace/index.md`
  const text = join(shared, 'notes.txt')
  const outside = join(shared, '..', 'outside.md')
  await mkdir(join(sibling, '..'), { recursive: true })
  for (const ignored of [sibling, text, outside]) await writeFile(ignored, 'ignored')
  await emit('change', sibling)
  await emit('add', text)
  await emit('change', outside)
  expect(render).not.toHaveBeenCalled()
  expect(infos).not.toHaveBeenCalled()
  expect(await readFile(file, 'utf8')).toContain('recovered edit')
})

it('contains watcher failures when the emitter ignores the returned promise', async () => {
  const { file, render, errors, notify, emit, bodies } = await fixture()
  const logged = Promise.withResolvers<void>()
  errors.mockImplementation(() => logged.resolve())
  render.mockRejectedValueOnce(new Error('invalid shared page'))
  await writeFile(file, '---\ntitle: Shared\n---\nbroken edit')
  expect(notify('change')).toBe(true)
  await logged.promise
  await writeFile(file, '---\ntitle: Shared\n---\nrecovered edit')
  await emit('change')
  expect(bodies()).toEqual(PORTS.map(() => '\nrecovered edit'))
})

it('skips unchanged sources during a full reconciliation', async () => {
  const { shared, file, render, emit, bodies } = await fixture()
  const second = join(shared, 'workspace/second.mdx')
  await writeFile(second, '---\ntitle: Second\n---\nsecond body')
  render.mockClear()
  await emit('add', second)
  expect(render).toHaveBeenCalledTimes(PORTS.length)
  render.mockClear()
  await emit('change')
  expect(render).not.toHaveBeenCalled()
  await writeFile(file, '---\ntitle: Shared\n---\nchanged body')
  await emit('change')
  expect(render).toHaveBeenCalledTimes(PORTS.length)
  expect(bodies()).toEqual(PORTS.map(() => '\nchanged body'))
})

it('turns into HTML only the pages that the named port publishes', async () => {
  pages.fromDisk = true
  vi.stubEnv('LIBTMUX_DOCS_PORT', 'go')
  const { context, entries, render } = await fixture({
    'ports/go/guide.md': '---\ntitle: Go guide\nport: go\n---\nGo text',
    'ports/ts/guide.md': '---\ntitle: TypeScript guide\nport: ts\n---\nTypeScript text',
    'topics/targets.md': '---\ntitle: Targets\n---\nShared text',
  })
  const html = (id: string) => entries.get(id)?.rendered?.html
  expect(html('ports/go/guide')).toContain('Go text')
  expect(html('topics/targets')).toContain('Shared text')
  expect(html('ports/go/workspace')).toContain('initial body')
  expect(render).toHaveBeenCalledTimes(3)
  // The others keep the title and text that links to them are made from.
  for (const id of ['ports/ts/guide', 'ports/ts/workspace']) expect(entries.get(id)).toMatchObject({ data: { port: 'ts' }, body: expect.any(String), rendered: undefined })

  // One checkout builds the ports in turn over the same stored pages.
  vi.stubEnv('LIBTMUX_DOCS_PORT', 'ts')
  await workspaceDocsLoader().load(context)
  expect(html('ports/ts/guide')).toContain('TypeScript text')
  expect(html('ports/ts/workspace')).toContain('initial body')

  vi.stubEnv('LIBTMUX_DOCS_PORT', '')
  await workspaceDocsLoader().load(context)
  expect(['ports/go/guide', 'ports/ts/guide', 'ports/go/workspace'].map((id) => Boolean(html(id)))).toEqual([true, true, true])
})
