import { describe, expect, it } from 'vitest'
import type { ApiModel } from '../src/model.ts'
import { LinkedOwners, pageMentions, proseMentions, type LinkedOwner } from '../src/mentions.ts'
import { Resolver, notASymbol } from '../src/resolver.ts'
import { parentInventory } from '../src/parent-inventory.ts'
import { isLikelyReference, notApiInContext, notApiReason } from '../src/prose.ts'

const LABELS = { Python: 'py', TypeScript: 'ts', Go: 'go' }

describe('prose mentions', () => {
  it('reports exact source spans without including frontmatter or fenced code', () => {
    const source = '---\ntitle: `Server`\n---\nUse ``Server`` and `Session.panes`.\n\n```python\n`Server`\n```'
    const mentions = proseMentions(source, LABELS)
    expect(mentions.map(({ start, end }) => source.slice(start, end))).toEqual(['``Server``', '`Session.panes`'])
  })

  it('keeps authored links in task headings without inferring links from bare code', () => {
    const source = [
      '## Lean',
      '### [`Query.fetch`](../../reference/tmux-query-fetch/) reloads `Pane` rows',
      'Use `Selection.filter`.',
      '### [`Plan.run`][plan] sends input',
      '',
      '[plan]: ../../reference/tmux-plan-run/',
    ].join('\n')
    const mentions = proseMentions(source, { Lean: 'lean' })
    expect(mentions.map(({ line, port, text, href }) => ({ line, port, text, href }))).toEqual([
      { line: 2, port: 'lean', text: 'Query.fetch', href: '../../reference/tmux-query-fetch/' },
      { line: 3, port: 'lean', text: 'Selection.filter', href: undefined },
      { line: 4, port: 'lean', text: 'Plan.run', href: '../../reference/tmux-plan-run/' },
    ])
    expect(mentions.map(({ start, end }) => source.slice(start, end))).toEqual(['`Query.fetch`', '`Selection.filter`', '`Plan.run`'])
  })

  it('retains port context through nested sections and resets it at sibling sections', () => {
    const source = [
      '## Python',
      'Use `Session.panes`.',
      '### Windows',
      'Read `Session.windows`.',
      '## Go',
      'Use `Session.Panes`.',
      '## Shared concepts',
      'A `Session` contains windows.',
    ].join('\n')
    expect(proseMentions(source, LABELS).map(({ port, text, line }) => ({ port, text, line }))).toEqual([
      { port: 'py', text: 'Session.panes', line: 2 },
      { port: 'py', text: 'Session.windows', line: 4 },
      { port: 'go', text: 'Session.Panes', line: 6 },
      { port: undefined, text: 'Session', line: 8 },
    ])
  })

  it('keeps sentence context and table port labels', () => {
    const source = "Python uses `Session.panes`.\n\n| Go | `Session.Panes` |"
    expect(proseMentions(source, LABELS).map(({ start: _start, end: _end, ...mention }) => mention)).toEqual([
      { text: 'Session.panes', port: undefined, before: 'Python uses ', line: 1 },
      { text: 'Session.Panes', port: 'go', before: '| Go | ', line: 3 },
    ])
  })

  it('ignores frontmatter and fenced examples but keeps a fence language for subsequent prose', () => {
    const source = [
      '---', 'description: "`Server`"', '---',
      '~~~python', '`not_a_reference`', '~~~',
      'Read `Server.sessions`.',
      '## Other material',
      'Read `Server`.',
    ].join('\n')
    expect(proseMentions(source, LABELS).map(({ port, text }) => ({ port, text }))).toEqual([
      { port: 'py', text: 'Server.sessions' },
      { port: undefined, text: 'Server' },
    ])
  })

  it('keeps a reference when its inline code wraps onto another source line', () => {
    const source = '## Python\nUse `Session.new_window(name,\nattach=False)` to create it.'
    expect(proseMentions(source, LABELS).map(({ start: _start, end: _end, ...mention }) => mention)).toEqual([
      { text: 'Session.new_window(name, attach=False)', port: 'py', before: 'Use ', line: 2 },
    ])
  })

  it('retains authored destinations for inline, reference and descriptive links', () => {
    const source = [
      '[`capture_pane`](/julia/latest/mcp/tools/capture_pane/)',
      '[`error.effects`][effects]',
      '[Read `Session` details](<../reference/session/#members> "Session")',
      '[`Server`][] and [`Pane`].',
      '',
      '[effects]: /julia/latest/mcp/tools/run_operations/#output',
      '[`Server`]: https://example.org/server',
      '[`Pane`]: /reference/pane/',
    ].join('\n')
    expect(proseMentions(source, LABELS).map(({ text, linked, href }) => ({ text, linked, href }))).toEqual([
      { text: 'capture_pane', linked: true, href: '/julia/latest/mcp/tools/capture_pane/' },
      { text: 'error.effects', linked: true, href: '/julia/latest/mcp/tools/run_operations/#output' },
      { text: 'Session', linked: true, href: '../reference/session/#members' },
      { text: 'Server', linked: true, href: 'https://example.org/server' },
      { text: 'Pane', linked: true, href: '/reference/pane/' },
    ])
  })

  it('does not read image alt text or escaped code delimiters as API mentions', () => {
    const source = '![`Server`](server.svg) and \\`Pane\\` beside `Window`.'
    expect(proseMentions(source, LABELS).map(({ text }) => text)).toEqual(['Window'])
  })
})

describe('spans that are code but not API', () => {
  it('recognizes filenames and explicit data syntax without hiding qualified API names', () => {
    for (const text of ['tmux.conf', 'tmux.sock', 'llms.txt', 'dist/libtmux-source.tar.gz', 'libtmux.asd', 'src/query.lisp']) {
      expect(notASymbol(text), text).toBe('a filename')
    }
    for (const text of ['capture:0.0', '=work:editor', 'LC_ALL=C.UTF-8', 'libtmux.lisp.filter/1', '#()', '@[A-Za-z0-9_.-]+']) {
      expect(notASymbol(text, 'lisp'), text).toBeTruthy()
    }
    for (const text of ['Nope.thing()', 'libtmux:fetch-snapshot', 'libtmux.query:compile-filter']) {
      expect(notASymbol(text, 'lisp'), text).toBeUndefined()
    }
  })
  it('names tmux releases and variable expressions, which otherwise read as references', () => {
    for (const text of ['3.3a', '3.8-rc2', '3.3a-rc', 'next-3.9', 'next-3.3a']) {
      expect(isLikelyReference(text), text).toBe(true)
      expect(notApiReason(text), text).toBe('tmux release name')
    }
    for (const text of ['$captured.Windows[0]', '$server.Sessions', '$_.Panes.Count']) {
      expect(isLikelyReference(text), text).toBe(true)
      expect(notApiReason(text), text).toBe('variable expression')
    }
  })

  it('names the C compiler variable, which is too short for the general environment variable rule', () => {
    expect(isLikelyReference('CC')).toBe(true)
    expect(notApiReason('CC')).toBe('environment variable')
    expect(notApiReason('CFLAGS')).toBe('environment variable')
    // Another two-letter name is a candidate symbol: Elixir's `IO` is a module.
    for (const text of ['IO', 'CD', 'CCx']) expect(notApiReason(text), text).toBeUndefined()
  })

  it('leaves qualified names and versioned identifiers to the resolver', () => {
    for (const text of ['Server.panes', 'LibTmux.Server', 'v3.3a', '3.3a.Server', 'Version.next', 'TmuxVersion.V3_3a']) {
      expect(notApiReason(text), text).toBeUndefined()
    }
  })
})

describe('distribution files, wire format names and query paths', () => {
  it('are not API, so an unresolved one is not reported', () => {
    expect(notApiReason('Changes')).toBe('CPAN changelog file')
    expect(notApiReason('libtmux.where/v1')).toBe('wire format name')
    expect(notApiReason('pane.where.width.-gte')).toBe('query path')
    // The controls: a type, a qualified name and a field path stay candidates.
    for (const text of ['ChangeSet', 'Changes.parse', 'libtmux.where', 'pane.where.width', 'Mod.fun/1']) {
      expect(notApiReason(text), text).toBeUndefined()
    }
  })
})

describe('Elixir lifecycle prose', () => {
  it('leaves the known non-API spans plain without hiding unknown names', () => {
    for (const text of ['Query', 'Batch', 'Plan', 'Observation', 'Tracker']) {
      expect(notApiReason(text, 'elixir'), text).toBe('planned Elixir feature')
      expect(notApiReason(text, 'ruby'), text).toBeUndefined()
    }
    expect(notApiReason('ApplicationConnection', 'elixir')).toBe('example module')
    expect(notApiReason('r1:N', 'elixir')).toBe('capture row prefix')
    for (const text of ['LibTmux.Query', 'MissingApi', 'Enum.not_defined/1']) {
      expect(notApiReason(text, 'elixir'), text).toBeUndefined()
    }
  })
})

describe('a Raku core type', () => {
  const raku = { port: 'raku', version: '0', symbols: [{ id: 'LibTmux::Server', name: 'Server', kind: 'class', signatures: [], docs: [] }] }
  const models = { raku } as unknown as Record<string, ApiModel>
  const resolver = new Resolver(Object.values(models))
  const read = (body: string) => pageMentions({
    body, portByLabel: { Raku: 'raku' }, page: '/raku/latest/guides/getting-started/', authoredPort: 'raku', nativeTmux: false, resolver, models, authoredTarget: () => undefined,
  })

  it('links to the Raku documentation, and an undefined name is still reported', () => {
    const page = read('Asynchronous operations return `Promise` values through a `Supply`, unlike `MissingApi`.')
    expect(page.dangling.map(({ text }) => text)).toEqual(['MissingApi'])
  })
})

describe('the assertion helper of an example program', () => {
  it('is a fixture, whichever member is named', () => {
    for (const text of ['Example', 'Example()', 'Example.check', 'Example.check_all', 'Example.ready?']) {
      expect(notApiReason(text), text).toBe('test or example fixture')
    }
    // Only the fixture itself: a type that ends or begins with the word is the resolver's.
    for (const text of ['Examples.check', 'ExampleServer.check', 'MyExample.check']) expect(notApiReason(text), text).toBeUndefined()
  })
})

describe('a span its sentence says is not API', () => {
  const ruby = { port: 'ruby', version: '0', symbols: [{ id: 'LibTmux::Pane', name: 'Pane', kind: 'class', signatures: [], docs: [] }] }
  const models = { ruby } as unknown as Record<string, ApiModel>
  const resolver = new Resolver(Object.values(models))
  const read = (body: string) => pageMentions({
    body, portByLabel: LABELS, page: '/ruby/latest/guides/core/', authoredPort: 'ruby', nativeTmux: false, resolver, models, authoredTarget: () => undefined,
  })
  const dangling = (body: string) => read(body).dangling.map(({ text }) => text)

  it('reads a key named as one, and a field of JSON output, as neither a type nor a method', () => {
    expect(dangling('`send_keys` sends tmux key\nnames such as `Enter`.')).toEqual([])
    expect(dangling('The keys include `Enter`, but key names like `Escape` or `Tab` also work.')).toEqual(['Enter'])
    expect(dangling('With `--json`, the refusal is in `error.message`.')).toEqual([])
  })

  it('reports the same spellings when the sentence says nothing of the kind', () => {
    expect(dangling('Type `Enter` to continue.')).toEqual(['Enter'])
    expect(dangling('Use `send-keys` through `MissingApi`.')).toEqual(['MissingApi'])
    expect(dangling('The screen contains `MissingApi()`.')).toEqual(['MissingApi()'])
    expect(dangling('The refusal is in `error.message`.')).toEqual(['error.message'])
  })

  it('keeps the cue to its own sentence, and to a span shaped like what it names', () => {
    expect(dangling('Send key names such as `Enter`. Then read `Window`.')).toEqual(['Window'])
    expect(dangling('Print JSON. Then read `error.message`.')).toEqual(['error.message'])
    expect(dangling('Send key names such as `Pane.send_keys`.')).toEqual(['Pane.send_keys'])
  })

  it('still links a name the port defines', () => {
    const found = read('Send key names such as `Pane` or as JSON, for `Pane`.')
    expect(found.dangling).toEqual([])
    expect(found.targets).toEqual([{ port: 'ruby', symbol: 'LibTmux::Pane' }, { port: 'ruby', symbol: 'LibTmux::Pane' }])
  })

  it('asks nothing of a sentence for a name outside both shapes', () => {
    expect(notApiInContext('Enter', 'key names such as ')).toBe('tmux key name')
    expect(notApiInContext('error.message', 'in the JSON, ')).toBe('field of JSON output')
    expect(notApiInContext('Enter', undefined)).toBeUndefined()
    expect(notApiInContext('Pane.send_keys', 'key names such as ')).toBeUndefined()
    expect(notApiInContext('error.message', 'Print JSON. Then read ')).toBeUndefined()
  })
})

describe('a name that earlier links on the page gave an owner', () => {
  const WAIT: LinkedOwner = { port: 'csharp', symbol: 'LibTmux.PaneWaitOutcome.PaneExited' }
  const RUN: LinkedOwner = { port: 'csharp', symbol: 'LibTmux.PaneRunResult.PaneExited' }
  const OWNERS: Record<string, LinkedOwner> = { '/csharp/latest/reference/wait/': WAIT, '/csharp/latest/reference/run/': RUN }

  // Two C# types declare PaneExited, so the bare name is ambiguous in the C# model, and PowerShell, which
  // wraps that library, defines nothing of the name.
  const model = (port: string, symbols: { id: string; name: string; kind: string; parent?: string }[]) =>
    ({ port, version: '0', symbols: symbols.map((symbol) => ({ ...symbol, signatures: [], docs: [] })) })
  const models = {
    csharp: model('csharp', [
      { id: 'LibTmux.PaneWaitOutcome', name: 'PaneWaitOutcome', kind: 'enum' },
      { id: 'LibTmux.PaneWaitOutcome.PaneExited', name: 'PaneExited', kind: 'constant', parent: 'LibTmux.PaneWaitOutcome' },
      { id: 'LibTmux.PaneRunResult', name: 'PaneRunResult', kind: 'class' },
      { id: 'LibTmux.PaneRunResult.PaneExited', name: 'PaneExited', kind: 'property', parent: 'LibTmux.PaneRunResult' },
    ]),
    powershell: model('powershell', [{ id: 'LibTmux\\Get-TmuxPane', name: 'Get-TmuxPane', kind: 'function' }]),
  } as unknown as Record<string, ApiModel>
  const resolver = new Resolver(Object.values(models))

  /** The page mentions the generator would record, with links to the owners above. */
  function page(body: string, portAt?: (offset: number) => string | undefined, authoredTarget = (href?: string) => OWNERS[href ?? '']) {
    return pageMentions({ body, portAt, portByLabel: LABELS, page: '/topics/waits/', nativeTmux: false, resolver, models, authoredTarget })
  }
  const unresolved = (port: string) => [expect.objectContaining({ port, text: 'PaneExited', page: '/topics/waits/' })]

  it('keeps that owner when the name recurs bare in the same section', () => {
    const body = '[`PaneExited`](/csharp/latest/reference/wait/) is a result. A killed server ends as `PaneExited`.'
    expect(page(body, () => 'powershell')).toEqual({ targets: [WAIT, WAIT], dangling: [] })
    // Control: the bare name alone is ambiguous, and is reported.
    expect(page('A killed server ends as `PaneExited`.', () => 'powershell')).toEqual({ targets: [], dangling: unresolved('powershell') })
  })

  it('keeps a link in one port section from naming the same word in another', () => {
    const body = '[`PaneExited`](/csharp/latest/reference/wait/) is a result.\n\nA killed server ends as `PaneExited`.'
    const split = body.indexOf('\n\n')
    expect(page(body, (offset) => (offset < split ? 'csharp' : 'powershell'))).toEqual({ targets: [WAIT], dangling: unresolved('powershell') })
    // Control: with both in the PowerShell section the bare name inherits.
    expect(page(body, () => 'powershell')).toEqual({ targets: [WAIT, WAIT], dangling: [] })
  })

  it('does not choose between two owners that links gave the name', () => {
    const both = '[`PaneExited`](/csharp/latest/reference/wait/) and [`PaneExited`](/csharp/latest/reference/run/) then `PaneExited`.'
    expect(page(both, () => 'powershell')).toEqual({ targets: [WAIT, RUN], dangling: unresolved('powershell') })
    // Control: the same owner linked twice is still one owner.
    const twice = '[`PaneExited`](/csharp/latest/reference/wait/) and [`PaneExited`](/csharp/latest/reference/wait/) then `PaneExited`.'
    expect(page(twice, () => 'powershell')).toEqual({ targets: [WAIT, WAIT, WAIT], dangling: [] })
  })

  it('gives no owner to a bare name that comes before its link, or whose link has no owner', () => {
    const before = 'A killed server ends as `PaneExited`. [`PaneExited`](/csharp/latest/reference/wait/) is a result.'
    expect(page(before, () => 'powershell')).toEqual({ targets: [WAIT], dangling: unresolved('powershell') })
    const unowned = '[`PaneExited`](https://example.org/outcome) is a result. A killed server ends as `PaneExited`.'
    expect(page(unowned, () => 'powershell')).toEqual({ targets: [], dangling: unresolved('powershell') })
  })

  it('tells names apart by their text', () => {
    const owners = new LinkedOwners()
    owners.link('csharp', 'PaneExited', WAIT)
    expect(owners.recur('csharp', 'PaneExited')).toBe(WAIT)
    expect(owners.recur('csharp', 'PollingFallback')).toBeUndefined()
    expect(owners.recur(undefined, 'PaneExited')).toBeUndefined()
  })
})

describe('a bare member after the qualified type its paragraph names', () => {
  const sym = (id: string, kind: string, product = 'core') => ({ id, name: id.split('.').at(-1), kind, product, slug: id.toLowerCase().replaceAll('.', '-'), signatures: [], docs: [] })
  const csharp = { port: 'csharp', version: '0', symbols: [
    sym('LibTmux.TmuxUnsupportedOnReleaseException', 'class'),
    sym('LibTmux.TmuxUnsupportedOnReleaseException.Command', 'property'),
    sym('LibTmux.SelectLayoutRequest', 'class'),
    sym('LibTmux.SelectLayoutRequest.Command', 'property'),
    sym('LibTmux.Workspace.WorkspaceFormatException', 'class', 'workspace'),
    sym('LibTmux.Workspace.WorkspaceFormatException.Command', 'property', 'workspace'),
  ] }
  const powershell = { port: 'powershell', version: '0', symbols: [sym('LibTmux\\Get-TmuxPane', 'function')] }
  const models = { csharp, powershell } as unknown as Record<string, ApiModel>
  const resolver = new Resolver([csharp, powershell] as unknown as ApiModel[])
  resolver.addInventory('Library API', '', parentInventory(csharp as unknown as ApiModel, (s) => `/reference/csharp/${s.slug}/`), ['powershell'])
  const page = (body: string) => pageMentions({
    body, portAt: () => 'powershell', portByLabel: LABELS, page: '/guide/', nativeTmux: false, resolver, models, authoredTarget: () => undefined,
  }).dangling.map((row) => row.text)

  it('resolves a name only one named type has, and names a workspace type by either of its names', () => {
    expect(page('Raises `LibTmux.TmuxUnsupportedOnReleaseException`. It carries `Command`.')).toEqual([])
    expect(page('See `LibTmux.Workspace.WorkspaceFormatException`.')).toEqual([])
    expect(page('See `WorkspaceFormatException`.')).toEqual([])
  })

  it('leaves the name unresolved when no named type, or two, has it', () => {
    // Controls: nothing named before it, a type without the member, and two types with it.
    expect(page('It carries `Command`.')).toEqual(['Command'])
    expect(page('Raises `LibTmux.Workspace.Missing`. It carries `Command`.')).toEqual(['LibTmux.Workspace.Missing', 'Command'])
    expect(page('Raises `LibTmux.TmuxUnsupportedOnReleaseException` or `LibTmux.SelectLayoutRequest`. It carries `Command`.')).toEqual(['Command'])
  })

  it('names a workspace type by its short name only when nothing else in the parent carries it', () => {
    const uris = (symbols: ReturnType<typeof sym>[], name: string) =>
      parentInventory({ port: 'csharp', version: '0', symbols } as unknown as ApiModel, (s) => `/reference/csharp/${s.slug}/`)
        .filter((entry) => entry.name === name).map((entry) => entry.uri)
    const alone = [sym('LibTmux.Workspace.Plan', 'class', 'workspace'), sym('LibTmux.Workspace.Plan.Steps', 'property', 'workspace')]
    expect(uris(alone, 'Plan')).toEqual(['reference/csharp/libtmux-workspace-plan/'])
    // Controls: its member keeps the qualified name only, and a core type or a second workspace or MCP type with the
    // short name leaves it to the core's type or to nothing, while each qualified name still resolves.
    expect(uris(alone, 'Steps')).toEqual([])
    expect(uris(alone, 'LibTmux.Workspace.Plan.Steps')).toHaveLength(1)
    expect(uris([...alone, sym('LibTmux.Plan', 'class')], 'Plan')).toEqual(['reference/csharp/libtmux-plan/'])
    expect(uris([...alone, sym('LibTmux.Mcp.Plan', 'class', 'mcp')], 'Plan')).toEqual([])
    expect(uris([...alone, sym('LibTmux.Mcp.Plan', 'class', 'mcp')], 'LibTmux.Workspace.Plan')).toHaveLength(1)
  })

  it('gives a short name to the top-level type, not to a type declared in another type', () => {
    // libtmux-java's sealed Notification, and the record of the same name inside ControlProtocol.
    const nested = (id: string, kind: string, parent: string) => ({ ...sym(id, kind), parent })
    const java = [
      sym('io.github.libtmux.control.Notification', 'interface'),
      sym('io.github.libtmux.control.ControlProtocol', 'class'),
      nested('io.github.libtmux.control.ControlProtocol.Notification', 'class', 'io.github.libtmux.control.ControlProtocol'),
    ]
    const model = { port: 'java', version: '0', symbols: java } as unknown as ApiModel
    const uris = (symbols: typeof java, name: string) => parentInventory({ ...model, symbols } as unknown as ApiModel, (s) => `/reference/java/${s.slug}/`)
      .filter((entry) => entry.name === name).map((entry) => entry.uri)
    expect(uris(java, 'Notification')).toEqual(['reference/java/io-github-libtmux-control-notification/'])
    expect(uris(java, 'ControlProtocol.Notification')).toEqual(['reference/java/io-github-libtmux-control-controlprotocol-notification/'])
    // Controls: two top-level types, or two types each declared in another, still share the name, so neither has it.
    expect(uris([...java, sym('io.github.libtmux.event.Notification', 'class')], 'Notification')).toEqual([])
    expect(uris([java[1]!, java[2]!, nested('io.github.libtmux.control.ControlReply.Notification', 'class', 'io.github.libtmux.control.ControlReply'),
      sym('io.github.libtmux.control.ControlReply', 'class')], 'Notification')).toEqual([])

    const clojure = { port: 'clojure', version: '0', symbols: [] }
    const resolver = new Resolver([model, clojure] as unknown as ApiModel[])
    resolver.addInventory('Library API', '', parentInventory(model, (s) => `/reference/java/${s.slug}/`), ['clojure'])
    const dangling = (body: string) => pageMentions({
      body, portAt: () => 'clojure', portByLabel: LABELS, page: '/clojure/guide/', nativeTmux: false, resolver,
      models: { java: model, clojure } as unknown as Record<string, ApiModel>, authoredTarget: () => undefined,
    }).dangling.map((row) => row.text)
    expect(dangling('A structural notification is one of the other `Notification` subtypes.')).toEqual([])
  })
})
