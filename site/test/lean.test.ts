import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse } from 'smol-toml'
import { describe, expect, it } from 'vitest'
import { leanCompatibility, leanExamples, leanGuideSource, leanReadme, leanReferenceEnvironment } from '../../scripts/lib/lean-reference.mjs'
import { scanLean } from '../../scripts/lib/tmux-usage-lean.mjs'
import examples from '../src/data/home-examples.json'
import guides from '../src/data/port-guides/lean.json'
import usage from '../src/data/tmux-usage/lean.json'
import nav from '../src/data/api/lean.nav.json'
import { API_MODELS, createApiIndex } from '../src/lib/api-models'
import { apisUsed } from '../src/lib/core-apis'
import { LEAN_EXPORTER, LEAN_REVISION, leanLibraryRevision } from '../src/lib/lean-revisions'
import { PORT_BY_SLUG, productAvailable } from '../src/lib/ports'
import { installsFor, installSelection, registryFor } from '../src/lib/registry'
import { symbolMarkdown } from '../src/lib/symbol-markdown'

const port = PORT_BY_SLUG.lean!
const model = API_MODELS.lean!
const symbol = (name: string) => model.symbols.find((s) => s.id === name)!
const index = createApiIndex(model, (s) => `/en/lean/latest/reference/${s.slug}/`)
const digest = (s: string) => createHash('sha256').update(s).digest('hex')
const hashes = new Map(model.nativeProvenance!.files.map((file) => [file.path, file.sha256]))

describe('reading a Lean library with an exporter from another commit', () => {
  it('compiles with the library\'s own toolchain, whichever one the exporter names', () => {
    const library = mkdtempSync(join(tmpdir(), 'libtmux-lean-library-'))
    try {
      writeFileSync(join(library, 'lean-toolchain'), 'leanprover/lean4:v4.99.0\n')
      expect(leanReferenceEnvironment(library, 'b'.repeat(40))).toMatchObject({
        ELAN_TOOLCHAIN: 'leanprover/lean4:v4.99.0', LIBTMUX_DOCS_SOURCE_SHA: 'b'.repeat(40), LIBTMUX_DOCS_LEAN_EXPORTER_SHA: LEAN_EXPORTER,
      })
    } finally { rmSync(library, { recursive: true, force: true }) }
  })
})

describe('Lean installation from Git', () => {
  it('only advertises the core library', () => {
    expect(port.packages?.map((pkg) => [pkg.name, pkg.require])).toEqual([['libtmux', 'Tmux']])
    expect(productAvailable(port, 'mcp')).toBe(false)
    expect(productAvailable(port, 'workspace')).toBe(false)
    expect(registryFor(port)).toMatchObject({ status: 'unpublished', maturity: 'unreleased', version: null, tag: null })
    expect(Object.values(nav.placement).some((group) => group.startsWith('workspace'))).toBe(false)
    expect(nav.unplaced).toEqual([])
  })

  it('quotes the selected commit once in both the Lake block and the README', () => {
    const request = (revision: string) => installSelection(port, [], {
      LIBTMUX_DOCS_PORT: 'lean', LIBTMUX_DOCS_SOURCE_SHA: revision,
    })
    expect(() => request('master')).toThrow(/SHA/)
    // A selected release may also contain the exporter. Exercise both that
    // case and the usual case of two independent checkouts.
    for (const revision of [LEAN_REVISION, LEAN_EXPORTER, 'b'.repeat(40)]) {
      const code = installsFor(port, request(revision))[0]!.code
      const readme = leanReadme(guides.guides.find((g) => g.path === 'README.md')!.content, revision)
      expect(parse(code).require).toEqual([{ name: 'libtmux', git: 'https://github.com/libtmux/libtmux-lean.git', rev: revision }])
      expect(code.match(/^rev = ".+"$/gm)).toEqual([`rev = "${revision}"`])
      expect(readme).toContain(code)
    }
    expect(installsFor(port)[0]!.code).toBe(installsFor(port, request(LEAN_REVISION))[0]!.code)
    const independent = 'a'.repeat(40)
    expect(installsFor(port, request(independent))[0]!.code).not.toContain(LEAN_EXPORTER)
    expect(() => leanReadme('## Install from Git\nrev = "master"', LEAN_REVISION)).toThrow('Git install')
    // A README that leads with its recipes keeps them: the install section names "the four programs above".
    const pin = `rev = "${'c'.repeat(40)}"`
    const lake = `git = "https://github.com/libtmux/libtmux-lean.git"\n${pin}`
    const leading = leanReadme(`# libtmux\n\nIntro.\n\n## Quick recipes\n\n### Count panes\n\n## Install from Git\n\n${lake}\n`, LEAN_REVISION)
    expect(leading.startsWith('## Quick recipes')).toBe(true)
    expect(leading).not.toContain('Intro.')
    expect(leanReadme(`# libtmux\n\n## Install from Git\n\n${lake}\n\n## Quick recipes\n`, LEAN_REVISION).startsWith('## Install from Git')).toBe(true)
    expect(() => leanReadme(`## Quick recipes\n\n${lake}\n`, LEAN_REVISION)).toThrow('Git install')
  })

  it('keeps the header, prompts, program and example links on the selected commit', () => {
    const other = 'b'.repeat(40)
    const selected = { LIBTMUX_DOCS_PORT: 'lean', LIBTMUX_DOCS_SOURCE_SHA: other }
    expect(leanLibraryRevision(selected)).toBe(other)
    expect(leanLibraryRevision({ ...selected, LIBTMUX_DOCS_PORT: 'py' })).toBe(leanLibraryRevision({}))
    expect(() => leanLibraryRevision({ ...selected, LIBTMUX_DOCS_SOURCE_SHA: 'master' })).toThrow(/SHA/)
    expect(port.installForms.git.code).toContain(`rev = "${LEAN_REVISION}"`)
    expect(port.packages![0]!.source!.ref).toBe(LEAN_REVISION)
    const page = readFileSync(new URL('../src/content/docs/ports/lean/examples/index.md', import.meta.url), 'utf8')
    const home = examples.lean
    const next = { ...model, revision: other }
    const tree = '3'.repeat(40)
    const result = leanExamples(next, tree, home, page)
    expect(result.home).toMatchObject({ sourceRevision: other, libraryRevision: other, sourceTree: tree })
    const file = result.home.files.find((f: { name: string }) => f.name === 'lakefile.toml')
    expect(parse(file.code).require).toEqual(parse(installsFor(port, { revision: other })[0]!.code).require)
    expect(result.page.split(`/blob/${other}/`)).toHaveLength(12)
    expect(leanExamples(next, tree, result.home, result.page)).toEqual(result)
    expect(() => leanExamples(next, tree, { ...home, expectedOutput: 'stale' }, page)).toThrow('Linked.expected')
    expect(() => leanExamples(next, tree, home, page.replace('Examples/First.lean', 'Examples/Typo.lean'))).toThrow('Examples/Typo.lean')
    expect(() => leanExamples(next, tree, home, page.replace('Examples/First.lean', 'Examples/Cancel.lean'))).toThrow(/duplicate/)
  })

  it('installs the compiler the port builds with, once that compiler has been reviewed', () => {
    const page = readFileSync(new URL('../src/content/docs/ports/lean/examples/index.md', import.meta.url), 'utf8')
    const at = (compiler: string) => {
      const next = structuredClone({ ...model, revision: 'b'.repeat(40) })
      next.nativeProvenance!.exporter.compiler = compiler
      next.nativeProvenance!.files.find((file) => file.path === 'lean-toolchain')!.sha256 = digest(`leanprover/lean4:v${compiler}\n`)
      return leanExamples(next, '3'.repeat(40), examples.lean, page).home
    }
    const home = at('4.37.1')
    expect(home.files.find((f: { name: string }) => f.name === 'lean-toolchain').code).toBe('leanprover/lean4:v4.37.1\n')
    expect(home.prerequisites).toContain('Lean 4.37.1 with Lake')
    expect(() => at('4.38.0')).toThrow('Retest the Lean homepage program')
  })

  it('binds the clipboard program and all eleven executable guide pairs to compiler inputs', () => {
    const home = examples.lean
    expect([home.libraryRevision, home.sourceRevision, guides.source.revision]).toEqual(Array(3).fill(LEAN_REVISION))
    const file = (name: string) => home.files.find((f) => f.name === name)!.code
    expect(parse(file('lakefile.toml')).require).toEqual(parse(installsFor(port)[0]!.code).require)
    expect(digest(file('Main.lean'))).toBe(hashes.get('Examples/Linked.lean'))
    expect(digest(home.expectedOutput)).toBe(hashes.get('Examples/Linked.expected'))
    const seen = new Set<string>()
    for (const { path, content } of guides.guides) {
      expect(digest(content), path).toBe(hashes.get(path))
      for (const match of content.matchAll(/<!-- example (Examples\/\w+\.(lean|expected)) -->\n```(lean|text)\n([\s\S]*?\n)```/g)) {
        expect(match[3]).toBe(match[2] === 'lean' ? 'lean' : 'text')
        expect(digest(match[4]!), match[1]).toBe(hashes.get(match[1]!))
        seen.add(match[1]!)
      }
    }
    expect(seen.size).toBe(22)
  })
})

describe('Lean reference and guide provenance', () => {
  it('rejects retired guide bytes, mismatched revisions and unresolved public claims', () => {
    expect(model.revision).toBe(LEAN_REVISION)
    expect(model.nativeProvenance!.exporter.revision).toBe(LEAN_EXPORTER)
    const changed = structuredClone(guides)
    changed.guides[0]!.content += 'stale'
    expect(() => leanGuideSource(model, changed, new Map())).toThrow('Stale Lean guide')
    expect(() => leanGuideSource({ ...model, revision: '0'.repeat(40) }, guides, new Map())).toThrow('same commit')
    expect(() => leanCompatibility({ ...model, symbols: model.symbols.filter((s) => s.id !== 'Tmux.Error.unsupported') }))
      .toThrow('unresolved refusal')
    const table = leanCompatibility(model)
    expect(table).toContain('../../reference/tmux-error-unsupported/')
    expect(table.match(/^\| 3\.7a \|/gm)).toHaveLength(5)
  })

  it('links dependent arguments to earlier binders and builtins to the selected toolchain', () => {
    const send = symbol('Tmux.Command.sendText')
    const spans = index.linkType('String', send)
    expect(spans[0]?.link?.href).toBe('https://lean-lang.org/doc/reference/4.37.0/Basic-Types/Strings/#String___ofByteArray')
    const sig = send.signatures![0]!
    expect(sig.nativeSpans?.find((s) => s.text === 'String')?.href).toBe(spans[0]?.link?.href)
    const dependent = { ...sig, params: [
      { name: 'n', type: 'Nat' }, { name: 'h', type: 'n > 0' }, { name: 'x', type: 'List Nat' },
    ] }
    expect(index.linkType('n > 0', send, dependent)[0]?.link?.href).toMatch(/#Tmux\.Command\.sendText\.parameter\.n$/)
    expect(index.linkType('x', send, { ...dependent, params: [{ name: 'x', type: 'x' }] })[0]?.link).toBeUndefined()
    expect(index.linkType('"Nat"', send).some((span) => span.link)).toBe(false)
  })

  it('links exact names in one? without inventing references inside .ok none', () => {
    const one = symbol('Tmux.Selection.one')
    const optional = symbol('Tmux.Selection.one?')
    expect(one.slug).toBe('tmux-selection-one')
    expect(optional.slug).toBe('tmux-selection-one-question')
    expect(index.resolve('Selection.one?', 'any', one)?.href).toBe(`/en/lean/latest/reference/${optional.slug}/`)
    expect(index.resolve('Selection.one', 'any', optional)?.href).toBe(`/en/lean/latest/reference/${one.slug}/`)
    const md = symbolMarkdown({ model, index, symbol: optional })
    expect(md).toContain('`.ok none`')
    expect(md).toContain('[`Selection.one`](/en/lean/latest/reference/tmux-selection-one/)')
    expect(md).toContain('`import Tmux.Pure`')
    expect(md).not.toContain('tmux-control-block-ok')
  })

  it('retains native spans and source revisions on unique public pages', () => {
    expect(new Set(model.symbols.map((s) => s.slug)).size).toBe(model.symbols.length)
    expect(model.symbols.length).toBeGreaterThan(600)
    for (const entry of model.symbols) {
      expect(entry.doc?.summary.trim(), entry.id).toBeTruthy()
      expect(entry.source.revision).toBe(model.revision)
      expect(hashes.has(entry.source.file), entry.id).toBe(true)
      const sig = entry.signatures[0]!
      expect(sig.nativeSpans?.map((part) => part.text).join('')).toBe(sig.raw)
      for (const part of sig.nativeSpans ?? []) {
        if (part.target) expect(index.resolve(part.target)?.href, entry.id).toBe(`/en/lean/latest/reference/${symbol(part.target).slug}/`)
      }
    }
  })

  it('accepts calls after open and rejects names found only in comments or longer identifiers', () => {
    const ids = ['Tmux.withPrivateServer', 'Tmux.Selection.one']
    expect(apisUsed('lean', ids, 'open Tmux\nwithPrivateServer {}\nrows.one', 'latest').shown.map((s) => s.id)).toEqual(ids)
    expect(() => apisUsed('lean', ids, 'withPrivateServer {}\n/- /- x -/ rows.one -/\n"one"\nrows.one?', 'latest')).toThrow(/never uses/)
  })
})

describe('Lean tmux command citations', () => {
  it('keeps builders pure and distinguishes a server listing from a single window', () => {
    expect(usage.revision).toBe(model.revision)
    expect(usage.symbols).not.toHaveProperty(['Tmux.Command.sendKeys'])
    expect(usage.symbols['Tmux.Connection.sendKeys'].map((s) => s.command)).toContain('send-keys')
    expect(usage.symbols['Tmux.Connection.snapshot']).toContainEqual(expect.objectContaining({ command: 'list-panes', scope: 'server' }))
    expect(usage.symbols['Tmux.Connection.windowLayout']).toContainEqual(expect.objectContaining({ command: 'list-panes', scope: 'window' }))
  })

  it('records every public operation, or names it as one with no command of its own', () => {
    // These send the command their caller supplies, so no command page can name them.
    const generic = [...['raw', 'rawBatch', 'rawGroup', 'rawUnchecked', 'run'].map((name) => `Connection.${name}`),
      ...['raw', 'rawUnchecked', 'run'].flatMap((name) => [`Control.${name}`, `TmuxClient.${name}`])]
    // Methods of the class that Connection and Control implement. Their own versions carry the claims.
    const implemented = ['captureBytes', 'captureText', 'project', 'snapshot'].map((name) => `TmuxClient.${name}`)
    // These use a token, a counter, captured rows, the environment or user ID, the queue, or the caller's own probe or action.
    const local = [...['cancel', 'isCancelled', 'new'].map((name) => `CancelToken.${name}`),
      ...['clientCount', 'linkRef', 'oneLinkRef', 'onePaneRef', 'oneSessionRef', 'oneWindowRef', 'paneRef', 'resolve', 'sessionRef',
        'waitFor', 'windowRef'].map((name) => `Connection.${name}`),
      'Control.nextEvent', 'Control.nextOutput', 'Endpoint.default?', 'Endpoint.fromEnv?', 'Selection.oneIO', 'Selection.oneIO?',
      ...['ofExcept', 'ofIO', 'run'].map((name) => `TmuxIO.${name}`)]
    const unrecorded = model.symbols.filter(({ id, signatures: [signature] }) => ['def', 'field'].includes(signature?.leanKind ?? '')
      && /\b(TmuxIO|BaseIO|IO)\b/.test(signature.returns ?? '') && !Object.hasOwn(usage.symbols, id)).map(({ id }) => id)
    expect(unrecorded.sort()).toEqual([...generic, ...implemented, ...local].map((name) => `Tmux.${name}`).sort())
    // Opening a connection probes the daemon, which is not what a reader of run-shell is looking for.
    const uses = usage.symbols as Record<string, { command: string; incidental?: boolean }[]>
    for (const name of ['withConnection', 'withConnectionReport', 'withCurrentServer', 'withDefaultServer', 'withPrivateServer', 'withPrivateServerReport']) {
      expect(uses[`Tmux.${name}`]!.map(({ command, incidental }) => `${command}${incidental ? ' incidental' : ''}`), name)
        .toEqual([...(name.includes('Private') ? ['new-session'] : []), 'run-shell incidental'])
    }
  })

  it('reads only direct dispatches inside a verified effectful declaration', () => {
    const text = [
      'def run := do',
      '  /- execute c b #[#["kill-pane"]] /- nested -/ -/',
      '  if failed then throw (.protocol "kill-pane")',
      '  execute c b #[#["list-panes", "-a"]]',
      'def another := execute c b #[#["kill-pane"]]',
    ].join('\n')
    const decl = { name: 'run', namespace: 'Tmux', signatures: [{ leanKind: 'def', returns: 'Tmux.TmuxIO Unit' }],
      source: { line: 1, selectionLine: 1, endLine: 4 } }
    const native = { digest: digest(text), declarations: [decl] }
    const commands = new Set(['kill-pane', 'list-panes'])
    expect(scanLean(text, native, commands).functions[0]!.sites).toEqual([
      { command: 'list-panes', line: 4, flags: 'a', dispatch: { name: 'execute', line: 4 } },
    ])
    expect(() => scanLean(text + ' ', native, commands)).toThrow(/compiler ranges/)
    decl.signatures[0]!.returns = 'Tmux.Command Unit'
    expect(scanLean(text, native, commands).functions).toEqual([])
  })
})
