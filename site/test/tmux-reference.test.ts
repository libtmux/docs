import { describe, expect, it, vi } from 'vitest'
vi.mock('astro:content', () => ({ getCollection: async () => [] }))
import { readInventory, sourceUrl, writeInventory } from '@libtmux/api-model/reference'
import { tmuxCommandSources, tmuxReferenceContext, tmuxReferenceIndex, tmuxReferencePaths, tmuxReferencePreview, tmuxReferenceTree, tmuxReferenceUrl, tmuxReferenceVersionUrl, tmuxSourceCommands, tmuxSourceModel } from '../src/lib/tmux-reference'
import { tmuxManual, tmuxManualUrl } from '../src/lib/tmux-manual-data'
import { referenceIndexSectionsFor } from '../src/lib/api-tree'
import { searchApi } from '../src/lib/api-search'
import { symbolMarkdown } from '../src/lib/symbol-markdown'
import { relatedApiTypes } from '../src/lib/api-sections'
import { PORTS } from '../src/lib/ports'
import { linkPreviewTarget } from '../src/lib/link-preview-paint'
import { highlightedPreview } from '../src/lib/link-preview'
import { limitPreviewSignature, PREVIEW_SIGNATURE_CHARS, PREVIEW_SIGNATURE_LINES } from '../src/lib/preview-signature'
import { TMUX_VERSIONS } from '../src/lib/tmux-manual-data'
import { GET, getStaticPaths } from '../src/pages/tmux/[version]/reference/[...slug].preview.json'
import { getStaticPaths as genericPreviewPaths } from '../src/pages/[...slug].preview.json'

describe.each(['3.7c', '3.2a'])('tmux %s through the shared API system', (version) => {
  const model = tmuxSourceModel(version)
  const byId = new Map(model.symbols.map((symbol) => [symbol.id, symbol]))

  it('preserves one addressable declaration per ID and native ownership', () => {
    expect(new Set(model.symbols.map((symbol) => symbol.id)).size).toBe(model.symbols.length)
    expect(new Set(model.symbols.map((symbol) => symbol.slug)).size).toBe(model.symbols.length)
    expect(model.symbols.filter((symbol) => !symbol.slug || (symbol.parent && !byId.has(symbol.parent)))).toEqual([])
    expect(model.symbols.flatMap((symbol) => symbol.references ?? []).filter((reference) => !byId.has(reference.target))).toEqual([])
    expect(model).not.toHaveProperty('port')
    expect(PORTS.some((port) => port.slug as string === 'tmux' || port.slug as string === 'c')).toBe(false)
  })

  it('uses the shared bucket index and searchable tree without losing declarations', () => {
    const context = tmuxReferenceContext(version)
    const sections = referenceIndexSectionsFor(model, context.tree)
    const indexed = sections.flatMap((section) => [...section.types, ...section.free]).map((symbol) => symbol.id)
    expect(indexed.toSorted()).toEqual(model.symbols.filter((symbol) => !symbol.parent).map((symbol) => symbol.id).toSorted())
    const tree = tmuxReferenceTree(version)
    expect(searchApi(tree, '').map((entry) => entry.id).toSorted()).toEqual(model.symbols.map((symbol) => symbol.id).toSorted())
    expect(searchApi(tree, 'window_pane')[0].id).toBe('c:struct:window_pane')
    expect(context.nav.placement['c:struct:window_pane']).toBe('pane')
    expect(context.tree.find((bucket) => bucket.id === 'pane')?.entries[0].id).toBe('c:struct:window_pane')
    expect(context.tree.slice(0, 5).map((bucket) => bucket.id)).toEqual(['server', 'session', 'window', 'pane', 'client'])
    expect(context.tree.find((bucket) => bucket.id === 'session')?.entries.slice(0, 4).map((entry) => entry.name))
      .toEqual(['session', 'session_create', 'session_find', 'session_find_by_id'])
    expect(context.tree.find((bucket) => bucket.id === 'session')?.children[0].entries.map((entry) => entry.name)).toContain('session_cmp')
    expect(sections.find((section) => section.id === 'session-support')?.collapsed).toBe(true)
    expect(context.nav.diagnostics).toMatchObject({ unmatched: [], ambiguous: [], deadBuckets: [] })
    expect(tree.relationships?.['c:function:server_start']?.some((edge) => edge.kind === 'call')).toBe(true)
  })

  it('exposes genuine code paths without promoting callback references into calls', () => {
    const paths = tmuxReferencePaths(version)
    expect(paths).toHaveLength(3)
    expect(paths[0].edges.every((kind) => kind === 'call')).toBe(true)
    expect(paths[2].edges.every((kind) => kind === 'call')).toBe(true)
    // This guarded expression is outside the conservative call projection.
    // The native relationship stays a reference instead of being guessed.
    expect(paths[1].edges).toEqual(['reference', 'call', 'call'])
    const text = symbolMarkdown({ model, symbol: byId.get('c:function:spawn_pane')!, index: tmuxReferenceIndex(version),
      hrefFor: (symbol) => tmuxReferenceUrl(version, symbol), paths })
    expect(text).toContain('## Called by')
    expect(text).toContain('## Calls')
    expect(text).toContain('## Paths through the source')
    expect(text).toContain(tmuxReferenceUrl(version, byId.get('c:function:window_add_pane')))
  })

  it('links command registrations and callbacks to the matching manual version', () => {
    expect(model.commands.map((command) => command.name).toSorted()).toEqual(tmuxManual(version).commands.map((command) => command.name).toSorted())
    const capture = model.commands.find((command) => command.name === 'capture-pane')!
    const clear = model.commands.find((command) => command.name === 'clear-history')!
    expect(capture.callback).toBe(clear.callback)
    expect(tmuxReferenceContext(version, byId.get(capture.callback)).pagePorts.some((port) => port.links.length > 0)).toBe(true)
    expect(tmuxCommandSources(version, 'capture-pane').map((entry) => entry.href)).toEqual([
      tmuxReferenceUrl(version, byId.get(capture.entry)), tmuxReferenceUrl(version, byId.get(capture.callback)),
    ])
    expect(tmuxSourceCommands(version, byId.get(capture.callback)!)).toContainEqual({ name: 'capture-pane', href: tmuxManualUrl(version, 'capture-pane') })
  })

  it('copies native C syntax and links types in the selected version', () => {
    const symbol = byId.get('c:function:server_start')!
    const index = tmuxReferenceIndex(version)
    expect(index.linkType('struct tmuxproc *', symbol).find((span) => span.link)?.link?.symbol?.id).toBe('c:struct:tmuxproc')
    const text = symbolMarkdown({ model, symbol, index, version,
      source: sourceUrl(model, symbol), hrefFor: (entry) => tmuxReferenceUrl(version, entry) })
    expect(text).toContain('```c\nint server_start(')
    expect(text).not.toContain('client: struct tmuxproc')
    expect(text).toContain(`/blob/${model.revision}/server.c#L`)
    expect(relatedApiTypes(symbol, [], index, undefined, { includeInternal: true }).map((entry) => entry.id)).toContain('c:struct:tmuxproc')
  })

  it('uses the same compressed inventory writer with the C domain and symbol pages', () => {
    const buffer = writeInventory(model, { project: 'tmux', version, uriFor: (symbol) => `${symbol.slug}/` })
    const inventory = readInventory(buffer)
    expect(inventory.entries).toHaveLength(model.symbols.length)
    expect(inventory.entries.find((entry) => entry.name === 'window_pane')).toMatchObject({
      type: 'c:struct', uri: 'c-struct-window_pane/',
    })
    expect(inventory.entries.find((entry) => entry.name === 'server_start')?.type).toBe('c:function')
    const nestedUnion = model.symbols.find((symbol) => symbol.kind === 'union' && symbol.parent)!
    expect(inventory.entries.find((entry) => entry.uri === `${nestedUnion.slug}/`)?.type).toBe('c:union')
    expect(inventory.entries.find((entry) => entry.name === 'session.name')?.type).toBe('c:member')
    const enumerator = model.symbols.find((symbol) => symbol.kind === 'constant' && byId.get(symbol.parent ?? '')?.kind === 'enum')!
    expect(inventory.entries.find((entry) => entry.uri === `${enumerator.slug}/`)?.type).toBe('c:enumerator')
    expect(new Set(inventory.entries.map((entry) => `${entry.type}:${entry.name}`)).size).toBe(inventory.entries.length)
  })
})

it('separates version indexes and preserves only existing symbol counterparts', () => {
  const current = tmuxSourceModel('latest')
  const old = tmuxSourceModel('3.2a')
  const session = current.symbols.find((symbol) => symbol.id === 'c:struct:session')!
  expect(tmuxReferenceVersionUrl('3.2a', 'latest', session.slug)).toBe(tmuxReferenceUrl('3.2a', old.symbols.find((symbol) => symbol.id === session.id)))
  const absent = current.symbols.find((symbol) => !old.symbols.some((entry) => entry.id === symbol.id))!
  expect(tmuxReferenceVersionUrl('3.2a', 'latest', absent.slug)).toBe(tmuxReferenceUrl('3.2a'))
  expect(tmuxReferenceIndex('latest')).not.toBe(tmuxReferenceIndex('3.7c'))
  expect(tmuxReferenceIndex('latest').resolve('c:struct:session')?.href).toBe(tmuxReferenceUrl('latest', session))
  expect(tmuxReferenceIndex('3.7c').resolve('c:struct:session')?.href).toBe(tmuxReferenceUrl('3.7c', session))
})

it('describes an anonymous C value without converting it to a function signature', () => {
  const model = tmuxSourceModel('latest')
  const symbol = model.symbols.find((entry) => entry.name === 'window_copy_cmd_table' && entry.kind === 'attribute')!
  const text = symbolMarkdown({ model, symbol, index: tmuxReferenceIndex() })
  expect(text).toContain('window_copy_cmd_table: anonymous struct.')
  expect(text).not.toContain('window_copy_cmd_table()')
})

describe('the card a link to a C declaration opens', () => {
  const origin = 'https://libtmux.org'
  /** The addresses the preview route answers at: the page's path with `.preview.json`, as the link policy asks for it. */
  const served = (paths: { params: { version: string; slug: string } }[]) => new Set(paths.map(({ params }) => `/tmux/${params.version}/reference/${params.slug}.preview.json`))
  /** The links, among `hrefs`, that the policy marks for a card and that no preview address answers. */
  const unanswered = (hrefs: string[], answered: Set<string>) => hrefs.filter((href) => {
    const target = linkPreviewTarget(href, origin)
    return target !== undefined && !answered.has(target.endpoint)
  })
  const answered = served(getStaticPaths() as never)

  it('answers for every function, struct, enum, constant and attribute of every version, at the address the policy asks for', () => {
    expect(TMUX_VERSIONS).toContain('latest')
    for (const version of TMUX_VERSIONS) {
      const hrefs = tmuxSourceModel(version).symbols.map((symbol) => tmuxReferenceUrl(version, symbol))
      expect(hrefs.length, version).toBeGreaterThan(1000)
      // Every link is marked for a card, so each one must have a payload behind it.
      expect(hrefs.filter((href) => linkPreviewTarget(href, origin) === undefined), version).toEqual([])
      expect(unanswered(hrefs, answered), version).toEqual([])
    }
    expect(new Set(tmuxSourceModel('latest').symbols.map((symbol) => symbol.kind))).toEqual(new Set(['function', 'struct', 'enum', 'constant', 'attribute', 'typealias', 'union']))
  })

  it('serves a card for the C function a method links to, with its signature, highlighted as C', async () => {
    const symbol = tmuxSourceModel('latest').symbols.find((entry) => entry.name === 'cmd_list_panes_server')!
    const href = tmuxReferenceUrl('latest', symbol)
    expect(href).toBe('/tmux/latest/reference/c-function-cmd-list-panes-c-cmd_list_panes_server/')
    const endpoint = linkPreviewTarget(href, origin)!.endpoint
    expect(endpoint).toBe('/tmux/latest/reference/c-function-cmd-list-panes-c-cmd_list_panes_server.preview.json')
    const path = getStaticPaths().find(({ params }) => `/tmux/${params.version}/reference/${params.slug}.preview.json` === endpoint)!
    expect(path).toBeDefined()
    const response = await GET(path as never)
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8')
    const card = await response.json()
    // What the browser requires of a payload before it shows a card.
    expect(card).toMatchObject({ schema: 1, title: 'cmd_list_panes_server', kind: 'function', href, signature: 'static void cmd_list_panes_server(struct cmd *, struct cmdq_item *)', signatureLanguage: 'c' })
    expect(typeof card.description).toBe('string')
    expect(new URL(card.href, origin).origin).toBe(origin)
    expect(card.detail).toMatch(/^Defined in cmd-list-panes\.c, line \d+ of tmux \d/)
    expect(card.signatureHighlight.language).toBe('c')
    expect(card.signatureHighlight.lines.map((line: { content: string }[]) => line.map((token) => token.content).join('')).join('\n')).toBe(card.signature)
    // A macro shows its definition, and a declaration with no signature to show gets a card without one, not an invented one.
    const model = tmuxSourceModel('latest')
    const macro = model.symbols.find((entry) => entry.name === 'ARGS_ENTRY_OPTIONAL_VALUE')!
    expect(tmuxReferencePreview('latest', macro).signature).toBe(macro.signatures[0].raw)
    const bare = model.symbols.find((entry) => !entry.signatures[0]?.raw && entry.value === undefined)!
    expect(tmuxReferencePreview('latest', bare)).toMatchObject({ schema: 1, title: bare.name, signature: undefined, signatureLanguage: undefined })
  })

  it('shows the head of a declaration too long for a card, and keeps one that fits whole', async () => {
    expect(limitPreviewSignature('static void f(void)')).toBe('static void f(void)')
    const lines = Array.from({ length: PREVIEW_SIGNATURE_LINES + 5 }, (_, index) => `line ${index}`)
    expect(limitPreviewSignature(lines.join('\n'))).toBe(`${lines.slice(0, PREVIEW_SIGNATURE_LINES).join('\n')}\n…`)
    expect(limitPreviewSignature(lines.slice(0, PREVIEW_SIGNATURE_LINES).join('\n'))).toBe(lines.slice(0, PREVIEW_SIGNATURE_LINES).join('\n'))
    expect(limitPreviewSignature('x'.repeat(PREVIEW_SIGNATURE_CHARS * 3))).toBe(`${'x'.repeat(PREVIEW_SIGNATURE_CHARS)}\n…`)
    // The key-code enum of tmux 3.7c is one signature of over three hundred thousand characters: its card carries the head, not all of it.
    const model = tmuxSourceModel('3.7c')
    const keycodes = model.symbols.reduce((longest, entry) => (entry.signatures[0]?.raw?.length ?? 0) > (longest.signatures[0]?.raw?.length ?? 0) ? entry : longest)
    expect(keycodes.signatures[0].raw!.length).toBeGreaterThan(300_000)
    const card = tmuxReferencePreview('3.7c', keycodes)
    expect(card.signature!.length).toBeLessThanOrEqual(PREVIEW_SIGNATURE_CHARS + 2)
    expect(card.signature!.endsWith('\n…')).toBe(true)
    expect(card.detail).toContain('first lines')
    expect(JSON.stringify(await highlightedPreview(card)).length).toBeLessThan(40_000)
    // The control: a function that fits has no cut and says nothing of one.
    const small = tmuxReferencePreview('3.7c', model.symbols.find((entry) => entry.name === 'cmd_list_panes_server')!)
    expect(small.signature).toBe('static void cmd_list_panes_server(struct cmd *, struct cmdq_item *)')
    expect(small.detail).not.toContain('first lines')
    // No declaration of any version shows more than the limit.
    for (const version of TMUX_VERSIONS) {
      const over = tmuxSourceModel(version).symbols.filter((entry) => (tmuxReferencePreview(version, entry).signature ?? '').length > PREVIEW_SIGNATURE_CHARS + 2)
      expect(over.map((entry) => entry.name), version).toEqual([])
    }
  })

  it('catches a link with no card behind it, and the preview route that the generic one never covered', async () => {
    const real = tmuxReferenceUrl('latest', tmuxSourceModel('latest').symbols.find((entry) => entry.name === 'cmd_list_panes_server')!)
    const invented = '/tmux/latest/reference/c-function-no-such-declaration/'
    // The control: the policy marks the invented address for a card, and nothing answers there.
    expect(linkPreviewTarget(invented, origin)).toBeDefined()
    expect(unanswered([real, invented], answered)).toEqual([invented])
    // Before this route, the generic one was all there was, and it answers at no declaration's address.
    const generic = new Set((await genericPreviewPaths()).map((path) => `/${path.params.slug}.preview.json`))
    expect(generic.size).toBeGreaterThan(100)
    expect(unanswered([real], generic)).toEqual([real])
  })
})

it('keeps tmux source previews in general English documentation', () => {
  vi.stubEnv('LIBTMUX_DOCS_PORT', '')
  vi.stubEnv('LIBTMUX_DOCS_LOCALE', 'en')
  try {
    vi.stubEnv('LIBTMUX_DOCS_SOURCE_SHA', undefined)
    expect(getStaticPaths().length).toBeGreaterThan(0)
    vi.stubEnv('LIBTMUX_DOCS_SOURCE_SHA', 'a'.repeat(40))
    expect(getStaticPaths().length).toBe(0)
  } finally {
    vi.unstubAllEnvs()
  }
})
