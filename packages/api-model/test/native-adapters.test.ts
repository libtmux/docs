import { sourceUrl } from '../src/products.ts'
import { describe, expect, it } from 'vitest'
import { extractLua } from '../src/languages/lua.ts'
import { extractRuby } from '../src/languages/ruby.ts'
import { ownersOf } from '../src/prose.ts'

const REVISION = 'a'.repeat(40)

describe('Ruby native documentation adapter', () => {
  const artifact = {
    schema: 1,
    port: 'ruby',
    source: { repository: 'libtmux/libtmux-ruby', revision: REVISION },
    exporter: { name: 'scripts/export-docs', version: 1 },
    packages: [
      { name: 'libtmux', version: '0.1.0.alpha.1', require: 'libtmux', product: 'core', rbs: '' },
      { name: 'libtmux-mcp', version: '0.1.0.alpha.1', require: 'libtmux/mcp', product: 'mcp', rbs: '' },
    ],
    namespaces: [
      {
        id: 'LibTmux::Pane', name: 'Pane', kind: 'class', package: 'libtmux', product: 'core',
        documentation: 'A pane handle.\n\nBound to one server.',
        source: { path: 'gems/libtmux/lib/libtmux/pane.rb', line: 12 },
      },
    ],
    aliases: [{
      id: 'LibTmux::Async::scope_diagnostics', name: 'scope_diagnostics', package: 'libtmux-async',
      product: 'core', type: '{ closed: bool }',
      source: { path: 'gems/libtmux-async/sig/libtmux-async.rbs', line: 7 },
    }],
    symbols: [
      {
        id: 'LibTmux::Pane#active?', owner: 'LibTmux::Pane#active?', namespace: 'LibTmux::Pane',
        name: 'active?', kind: 'method', method_kind: 'instance', package: 'libtmux', product: 'core',
        visibility: 'public', signatures: ['() -> bool'], returns: ['bool'], documentation: 'Whether this pane is active.',
        tags: [], contract: { id: 'pane-state', title: 'Pane state' },
        source: { path: 'gems/libtmux/lib/libtmux/pane.rb', line: 30 },
      },
      {
        id: 'LibTmux::Pane.active?', owner: 'LibTmux::Pane.active?', namespace: 'LibTmux::Pane',
        name: 'active?', kind: 'method', method_kind: 'singleton', package: 'libtmux', product: 'core',
        visibility: 'public', signatures: ['(name: ::String, ?force: bool) -> ::LibTmux::Pane'],
        returns: ['::LibTmux::Pane'], documentation: '', tags: [],
        contract: { id: 'pane-state', title: 'Pane state' },
        source: { path: 'gems/libtmux/lib/libtmux/pane.rb', line: 40 },
      },
    ],
    guides: [],
    examples: { manifest: {}, files: [] },
  }

  it('preserves Ruby owner punctuation, overload text, and package sources', () => {
    const model = extractRuby(artifact, REVISION)
    expect(model.port).toBe('ruby')
    expect(model.sources?.map((source) => [source.product, source.package, source.version])).toEqual([
      ['core', 'libtmux', '0.1.0.alpha.1'],
      ['mcp', 'libtmux-mcp', '0.1.0.alpha.1'],
    ])
    expect(model.symbols.map((symbol) => symbol.id)).toEqual([
      'LibTmux::Pane',
      'LibTmux::Async::scope_diagnostics',
      'LibTmux::Pane#active?',
      'LibTmux::Pane.active?',
    ])
    const singleton = model.symbols.at(-1)!
    expect(singleton.modifiers).toContain('static')
    expect(singleton.signatures[0]).toMatchObject({
      raw: '(name: ::String, ?force: bool) -> ::LibTmux::Pane',
      params: [
        { name: 'name', type: '::String' },
        { name: 'force', type: 'bool', default: 'nil' },
      ],
      returns: '::LibTmux::Pane',
    })
    expect(model.symbols[1]).toMatchObject({ package: 'libtmux-async', kind: 'typealias', apiScope: 'supporting' })
    expect(model.symbols[2]).toMatchObject({ package: 'libtmux', publicOwner: 'LibTmux::Pane#active?' })
  })

  it('reads the release a YARD @since tag names', () => {
    const [base] = artifact.symbols
    const dated = { ...base!, tags: [{ tag: 'since', text: '0.2.0' }] }
    expect(extractRuby({ ...artifact, symbols: [dated] }, REVISION).symbols.at(-1)!.doc?.since).toBe('0.2.0')
  })

  // A gem whose top-level module defines a module function exports that module as a namespace of its own.
  // Its classes would then be members of a module with no page, so the export leaves it out: the classes
  // stand at the top, as they do when the module has no function, and the function is a free one. So does a type
  // alias of that module: under a parent that is not listed, it would have no row in the sidebar.
  it('leaves the root namespace out, so its classes, type aliases and module functions stand at the top', () => {
    const [pane] = artifact.namespaces
    const root = { id: 'LibTmux', name: 'LibTmux', kind: 'module', package: 'libtmux', product: 'core', documentation: '', source: { path: 'gems/libtmux/lib/libtmux/program.rb', line: 16 } }
    const nested = { id: 'LibTmux::Async', name: 'Async', kind: 'module', package: 'libtmux-async', product: 'core', documentation: '', source: { path: 'gems/libtmux-async/lib/libtmux/async.rb', line: 41 } }
    const [instance] = artifact.symbols
    const run = { ...instance!, id: 'LibTmux.run_program', owner: 'LibTmux.run_program', namespace: 'LibTmux', name: 'run_program', method_kind: 'singleton' }
    const [scoped] = artifact.aliases
    const alias = { ...scoped!, id: 'LibTmux::cancel_token', name: 'cancel_token' }
    const model = extractRuby({ ...artifact, namespaces: [root, nested, pane!], aliases: [scoped!, alias], symbols: [run, instance!] }, REVISION)
    const parents = Object.fromEntries(model.symbols.map((symbol) => [symbol.id, symbol.parent]))
    expect(parents).toEqual({
      'LibTmux::Async': undefined,
      'LibTmux::Pane': undefined,
      'LibTmux::Async::scope_diagnostics': 'LibTmux::Async',
      'LibTmux::cancel_token': undefined,
      'LibTmux.run_program': undefined,
      'LibTmux::Pane#active?': 'LibTmux::Pane',
    })
  })

  it('reads the name an RBS positional parameter writes after its type, and not the last member of a union', () => {
    const [base] = artifact.symbols
    const signature = '(::String value, ?::Array[::String] | nil items, ::Integer | nil, Hash[Symbol, untyped] options) -> void'
    const model = extractRuby({ ...artifact, symbols: [{ ...base!, signatures: [signature] }] }, REVISION)
    expect(model.symbols.at(-1)!.signatures[0]!.params).toEqual([
      { name: 'value', type: '::String' },
      { name: 'items', type: '::Array[::String] | nil', default: 'nil' },
      { name: 'arg3', type: '::Integer | nil' },
      { name: 'options', type: 'Hash[Symbol, untyped]' },
    ])
  })

  it('rejects an artifact from a different source revision', () => {
    expect(() => extractRuby(artifact, 'b'.repeat(40))).toThrow(/source revision/i)
  })

  it.each([
    { build: 'cached', checkout: undefined, dependency: /^gem "libtmux", "\d[^"]*"$/m },
    { build: 'source', checkout: { repository: 'libtmux/libtmux-ruby', tags: [] }, dependency: new RegExp(`ref: "${REVISION}"`) },
  ])('attaches complete programs with their $build installation to their declared targets', ({ checkout, dependency }) => {
    const code = 'require "libtmux"\n\nputs :active\n'
    const input = {
      ...artifact,
      examples: {
        manifest: { programs: [{
          id: 'pane_active', path: 'examples/api/active.rb', gem: 'libtmux',
          api: {
            symbols: ['LibTmux::Pane', 'LibTmux::Pane#active?'],
            description: 'Read pane state.', output: 'active\n',
          },
        }] },
        files: [{ path: 'examples/api/active.rb', content: code }],
      },
    }
    const model = extractRuby(input, REVISION, { held: {}, checkout })
    for (const id of input.examples.manifest.programs[0].api.symbols) {
      const symbol = model.symbols.find((entry) => entry.id === id)!
      expect(symbol.doc?.examples).toHaveLength(4)
      expect(symbol.doc!.examples![0].code).toMatch(dependency)
      expect(symbol.doc!.examples![1]).toMatchObject({
        lang: 'ruby', code,
        sourceUrl: `https://github.com/libtmux/libtmux-ruby/blob/${REVISION}/examples/api/active.rb`,
      })
      expect(symbol.doc!.examples![3]).toMatchObject({ lang: 'text', code: 'active\n' })
    }
    expect(model.symbols.find((entry) => entry.id === 'LibTmux::Pane#active?')?.doc?.summary)
      .toBe('Whether this pane is active.')
    expect(model.symbols.find((entry) => entry.id === 'LibTmux::Pane.active?')?.doc?.examples)
      .toBeUndefined()
  })

  it('shows a program held for earlier exports, stating its tmux release', () => {
    const input = {
      ...artifact,
      examples: {
        manifest: { programs: [{
          id: 'control', path: 'examples/api/control.rb', gem: 'libtmux',
          api: { symbols: ['LibTmux::Pane#active?'], description: 'Attach a control client.', output: 'ready\n' },
        }] },
        files: [{ path: 'examples/api/control.rb', content: 'require "libtmux"\n' }],
        tmux_releases: { 'examples/api/control.rb': '3.7' },
      },
    }
    const symbol = extractRuby(input, REVISION).symbols.find((entry) => entry.id === 'LibTmux::Pane#active?')
    expect(symbol?.doc?.examples?.[0]?.intro).toContain('and tmux 3.7 or newer,')
  })

  it('keeps the default holds for an export without tmux releases', () => {
    // Exports of earlier Ruby releases list the three programs but cannot say
    // which tmux they need, so their pages must not show them.
    const program = (id: string, path: string, symbol: string) => ({
      id, path, gem: 'libtmux',
      api: { symbols: [symbol], description: 'A held program.', output: 'ready\n' },
    })
    const programs = [
      program('workspace_apply', 'examples/api/workspace_apply.rb', 'LibTmux::Pane'),
      program('control', 'examples/api/control.rb', 'LibTmux::Pane#active?'),
      program('async_control', 'examples/api/async_control.rb', 'LibTmux::Pane.active?'),
    ]
    const input = {
      ...artifact,
      examples: {
        manifest: { programs },
        files: programs.map((entry) => ({ path: entry.path, content: 'require "libtmux"\n' })),
      },
    }
    const model = extractRuby(input, REVISION)
    for (const entry of programs) {
      const symbol = model.symbols.find((item) => item.id === entry.api.symbols[0])
      expect(symbol?.doc?.examples, entry.path).toBeUndefined()
    }
  })
})

describe('Lua native documentation adapter', () => {
  const definition = (file: string, line: number) => ({
    file, start: [line, 0], finish: [line, 1], type: 'doc.class', visible: 'public',
  })
  const artifact = {
    schema: 1,
    port: 'lua',
    source: { repository: 'libtmux/libtmux-lua', revision: REVISION },
    exporter: { name: 'scripts/export-docs', version: 1, luals: '3.19.1' },
    package: { name: 'libtmux', version: '0.1.0alpha1-1', source_tag: 'v0.1.0alpha1' },
    declarations: [
      {
        name: 'libtmux.query', type: 'type', view: 'libtmux.query',
        defines: [definition('lua/libtmux/query.lua', 3)],
        fields: [{
          name: 'where', file: 'lua/libtmux/query.lua', start: [20, 0], type: 'setfield', view: 'function',
          rawdesc: 'Filter records.', visible: 'public',
          extends: {
            args: [{ name: 'rows', view: 'T[]' }, { name: 'criteria', view: 'libtmux.Where' }],
            returns: [{ view: 'libtmux.Selection<T>' }],
            view: 'function libtmux.query.where(rows: T[], criteria: libtmux.Where) -> libtmux.Selection<T>',
          },
        }],
      },
      {
        name: 'libtmux.Request', type: 'type', view: 'libtmux.Request<T>',
        defines: [definition('lua/libtmux/_internal/runtime.lua', 100)],
        fields: [{
          name: 'await', file: 'lua/libtmux/_internal/runtime.lua', start: [120, 0], type: 'doc.field',
          view: 'fun(self: libtmux.Request<T>, timeout?: number):T?, libtmux.Error?', rawdesc: 'Wait for completion.',
          visible: 'public', extends: {
            args: [{ name: 'self', view: 'libtmux.Request<T>' }, { name: 'timeout', view: 'number?' }],
            returns: [{ view: 'T?' }, { name: 'error', view: 'libtmux.Error?' }],
          },
        }],
      },
    ],
    guides: [],
    examples: [],
  }

  it('keeps module functions and renders receiver methods with colon identity', () => {
    const file = 'lua/libtmux/_internal/runtime.lua'
    const sha256 = 'c'.repeat(64)
    const model = extractLua({ ...artifact, source: { ...artifact.source, files: [{ path: file, sha256 }] } }, REVISION, {
      declarationSource: { revision: REVISION, sha256: () => sha256 },
    })
    expect(model.port).toBe('lua')
    expect(model.sources?.[0]).toMatchObject({ package: 'libtmux', version: '0.1.0alpha1-1' })
    expect(model.symbols.map((symbol) => symbol.id)).toEqual([
      'libtmux.query',
      'libtmux.query.where',
      'libtmux.Request',
      'libtmux.Request:await',
    ])
    const receiver = model.symbols.at(-1)!
    expect(receiver.signatures[0]).toMatchObject({
      params: [{ name: 'timeout', type: 'number?' }],
      returns: 'T?, libtmux.Error?',
    })
    expect(receiver.source).toMatchObject({ file: 'lua/libtmux/_internal/runtime.lua', line: 120 })
    expect(ownersOf(model).map((symbol) => symbol.id)).toContain('libtmux.query')
  })

  it('rejects an artifact from a different source revision', () => {
    expect(() => extractLua(artifact, 'b'.repeat(40))).toThrow(/source revision/i)
  })

  it('reads the arguments of a fun-typed field and each overload of a union', () => {
    const arg = (name: string, view: string) => ({ name: { type: 'doc.type.arg.name', view: name }, view })
    const fn = (record: string, handle: string) => ({
      type: 'doc.type.function',
      args: [arg('self', 'libtmux.Server'), arg('record', record)],
      returns: [{ view: `(${handle})?` }, { view: '(libtmux.Error)?' }],
    })
    const typed = {
      ...artifact,
      declarations: [{
        name: 'libtmux.Server', type: 'type', view: 'libtmux.Server',
        defines: [definition('lua/libtmux/_internal/server.lua', 600)],
        fields: [
          {
            name: 'new_session', file: 'lua/libtmux/_internal/server.lua', start: [610, 0], type: 'doc.field',
            view: 'fun(self: libtmux.Server, options?: libtmux.NewSessionOptions):libtmux.Request<libtmux.Creation>',
            visible: 'public',
            extends: {
              type: 'doc.type',
              view: 'fun(self: libtmux.Server, options?: libtmux.NewSessionOptions):libtmux.Request<libtmux.Creation>',
              types: [{
                type: 'doc.type.function',
                args: [arg('self', 'libtmux.Server'), arg('options', '(libtmux.NewSessionOptions)?')],
                returns: [{ view: 'libtmux.Request<libtmux.Creation>' }],
              }],
            },
          },
          {
            name: 'handle', file: 'lua/libtmux/_internal/server.lua', start: [620, 0], type: 'doc.field',
            view: 'fun(self: libtmux.Server, record: libtmux.SnapshotSession)|fun(self: libtmux.Server, record: libtmux.SnapshotPane)',
            visible: 'public',
            extends: {
              type: 'doc.type',
              types: [
                { type: 'doc.type', types: [fn('libtmux.SnapshotSession', 'libtmux.Session')] },
                { type: 'doc.type', types: [fn('libtmux.SnapshotPane', 'libtmux.Pane')] },
              ],
            },
          },
        ],
      }],
    }
    const model = extractLua(typed)
    const create = model.symbols.find((s) => s.id === 'libtmux.Server:new_session')!
    expect(create.signatures[0]).toMatchObject({
      params: [{ name: 'options', type: 'libtmux.NewSessionOptions?', default: 'nil' }],
      returns: 'libtmux.Request<libtmux.Creation>',
    })
    const handle = model.symbols.find((s) => s.id === 'libtmux.Server:handle')!
    expect(handle.modifiers).toContain('overload')
    expect(handle.signatures.map((s) => [s.params.map((p) => p.type), s.returns])).toEqual([
      [['libtmux.SnapshotSession'], 'libtmux.Session?, libtmux.Error?'],
      [['libtmux.SnapshotPane'], 'libtmux.Pane?, libtmux.Error?'],
    ])
  })

  it('credits a field LuaLS copied into a subclass to the class that declared it', () => {
    const field = (name: string, line: number) => ({
      name, file: 'lua/libtmux/_internal/entity.lua', start: [line, 0], type: 'doc.field',
      view: `fun(self: libtmux.Entity<T>)`, visible: 'public',
      extends: { args: [{ name: 'self', view: 'libtmux.Entity<T>' }], returns: [] },
    })
    const declare = (name: string, parent: string | undefined, fields: ReturnType<typeof field>[]) => ({
      name, type: 'type', view: name,
      defines: [{ ...definition('lua/libtmux/_internal/entity.lua', 1), ...(parent ? { extends: [{ view: parent }] } : {}) }],
      fields,
    })
    const hierarchy = {
      ...artifact,
      declarations: [
        declare('libtmux.Entity', undefined, [field('snapshot', 10)]),
        declare('libtmux.Configurable', 'libtmux.Entity<T>', [field('snapshot', 10), field('get_option', 20)]),
        declare('libtmux.Session', 'libtmux.Configurable<libtmux.SnapshotSession>', [
          field('snapshot', 10), field('get_option', 20), field('new_window', 30),
        ]),
      ],
    }
    const inherited = (model: ReturnType<typeof extractLua>) =>
      Object.fromEntries(model.symbols.filter((s) => s.parent === 'libtmux.Session').map((s) => [s.name, s.inheritedFrom]))
    expect(inherited(extractLua(hierarchy))).toEqual({
      snapshot: 'libtmux.Entity',
      get_option: 'libtmux.Configurable',
      new_window: undefined,
    })
    // A cycle in `extends` ends the walk instead of the stack.
    hierarchy.declarations[0]!.defines[0] = { ...hierarchy.declarations[0]!.defines[0]!, extends: [{ view: 'libtmux.Session' }] }
    expect(inherited(extractLua(hierarchy)).get_option).toBe('libtmux.Configurable')
  })

  describe('class descriptions', () => {
    // LuaLS leaves the space after `---` on every line and repeats the text on
    // the declaration and on its `doc.class` define.
    const described = (name: string, desc: string | undefined, fields: string[] = ['close']) => {
      const text = desc === undefined ? {} : { desc, rawdesc: desc }
      return {
        name, type: 'type', view: name, ...text,
        defines: [{ ...definition('lua/libtmux/_internal/server.lua', 600), ...text }],
        fields: fields.map((field) => ({
          name: field, file: 'lua/libtmux/_internal/server.lua', start: [610, 0], type: 'doc.field',
          view: `fun(self: ${name})`, visible: 'public',
          extends: { args: [{ name: 'self', view: name }], returns: [] },
        })),
      }
    }
    const overview = [
      ' A tmux server, reached through a connected runtime.',
      '',
      ' # What is on here',
      '',
      ' **Connecting.** `Server:close` closes the connections the handle owns.',
    ].join('\n')

    it('carries the class comment to the class symbol once', () => {
      const model = extractLua({ ...artifact, declarations: [described('libtmux.Server', overview)] })
      const server = model.symbols.find((s) => s.id === 'libtmux.Server')!
      expect(server.doc?.summary).toBe('A tmux server, reached through a connected runtime.')
      expect(server.doc?.body?.split('\n').map((line) => line.trim())).toEqual([
        '# What is on here',
        '',
        '**Connecting.** `Server:close` closes the connections the handle owns.',
      ])
      const carriers = model.symbols.filter((s) => JSON.stringify(s.doc ?? {}).includes('What is on here'))
      expect(carriers.map((s) => s.id)).toEqual(['libtmux.Server'])
      expect(model.symbols.find((s) => s.id === 'libtmux.Server:close')?.doc).toBeUndefined()
    })

    it('leaves an undocumented class without a description', () => {
      const model = extractLua({ ...artifact, declarations: [described('libtmux.Server', undefined)] })
      expect(model.symbols.find((s) => s.id === 'libtmux.Server')?.doc).toBeUndefined()
    })

    it('does not turn the generated listing of an alias into its description', () => {
      const listing = '```lua\nlibtmux.NamedLayout:\n    | \'tiled\'\n```'
      const alias = {
        name: 'libtmux.NamedLayout', type: 'type', view: 'libtmux.NamedLayout',
        defines: [{ ...definition('lua/libtmux/_internal/topology.lua', 690), type: 'doc.alias', desc: listing, rawdesc: listing }],
        fields: [],
      }
      const model = extractLua({ ...artifact, declarations: [alias] })
      expect(model.symbols.find((s) => s.id === 'libtmux.NamedLayout')?.doc).toBeUndefined()
    })
  })
})

describe('Lua declaration source identity', () => {
  const source = { repository: 'libtmux/libtmux-lua', revision: REVISION }
  const pinned = 'lua/libtmux/_internal/buffer.lua'
  const changed = 'lua/libtmux/_internal/server.lua'
  const added = 'lua/libtmux/_internal/program.lua'
  const pinnedHash = 'b'.repeat(64)
  const changedHash = 'c'.repeat(64)
  const artifact = {
    schema: 1,
    port: 'lua',
    source: { ...source, files: [{ path: pinned, sha256: pinnedHash }, { path: changed, sha256: changedHash }] },
    exporter: { name: 'scripts/docs/docs.lua', version: 1, luals: '3.19.1' },
    package: { name: 'libtmux', version: '0.1.1-1', source_tag: 'v0.1.1' },
    declarations: [
      { name: 'libtmux.Ticket', defines: [{ file: pinned, start: [12, 0] }], fields: [
        { name: 'read', file: changed, start: [30, 0], view: 'string', rawdesc: 'Current declaration.' },
        { name: 'wait', file: added, start: [50, 0], view: 'fun()', rawdesc: 'New declaration.' },
      ] },
    ],
  }

  const revision = 'e'.repeat(40)
  const declarationSource = { revision, sha256: (path: string) => path === pinned ? pinnedHash : 'd'.repeat(64) }

  it('links only declarations whose export matches the cited file', () => {
    const model = extractLua(artifact, source.revision, { declarationSource })
    const [type, read, wait] = model.symbols
    expect(sourceUrl(model, type)).toBe(`https://github.com/${source.repository}/blob/${revision}/${pinned}#L12`)
    expect(type.source.extractedRevision).toBe(source.revision)
    expect(sourceUrl(model, read)).toBeUndefined()
    expect(read.source).toEqual({ file: '', repo: source.repository, revision, extractedRevision: source.revision })
    expect(sourceUrl(model, wait)).toBeUndefined()
    expect(read.doc?.summary).toBe('Current declaration.')
    expect(wait.doc?.summary).toBe('New declaration.')
  })

  it('omits declaration links from legacy exports, even with a cited revision', () => {
    const model = extractLua({ ...artifact, source }, source.revision, { declarationSource })
    expect(model.symbols.map((symbol) => sourceUrl(model, symbol))).toEqual([undefined, undefined, undefined])
  })

  it('omits links until the caller verifies the cited files', () => {
    const model = extractLua(artifact, source.revision)
    expect(model.symbols.map((symbol) => sourceUrl(model, symbol))).toEqual([undefined, undefined, undefined])
  })

  it.each([
    ['null inventory', null],
    ['null entry', [null]],
    ['invalid digest', [{ path: pinned, sha256: 'short' }]],
    ['path outside Lua', [{ path: 'lua/../README.md', sha256: pinnedHash }]],
    ['duplicate path', [artifact.source.files[0], artifact.source.files[0]]],
  ])('rejects source file proof with %s', (_reason, files) => {
    expect(() => extractLua({ ...artifact, source: { ...source, files } }, source.revision, { declarationSource }))
      .toThrow(/Lua declaration source files/)
  })
})
