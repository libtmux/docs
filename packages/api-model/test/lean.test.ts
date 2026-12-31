import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { leanReleases, leanRules } from '../src/languages/lean-claims.ts'
import { extractLeanArtifact, leanSlugBasis, leanSpans } from '../src/languages/lean.ts'

const repository = 'libtmux/libtmux-lean'
const revision = '1'.repeat(40)
const producer = '2'.repeat(40)
const digest = (path: string) => ({ path, sha256: '3'.repeat(64) })
const expr = (text: string, ...references: string[]) => ({ text, references })
const binder = (name: string, binding: string, type: ReturnType<typeof expr>, value: string | null = null) =>
  ({ name, binding, type, default: value })

/**
 * Use the checked-in rules and a tiny synthetic Lean environment. The fixture
 * exercises forms that may never occur in the library, including universe
 * arguments, an instance and a binder whose type depends on an earlier one.
 */
function fixture() {
  const { nativeProvenance: { claims, exporter: { compiler, compilerRevision } } } = JSON.parse(readFileSync(
    new URL('../../../site/src/data/api/lean.json', import.meta.url), 'utf8'))
  const declaration = (name: string, kind = 'def') => ({
    name, kind, module: 'Tmux.Model', namespace: name.slice(0, name.lastIndexOf('.')),
    doc: 'First paragraph.\n\nRead `Tmux.Selection`.', imports: ['Tmux.Pure', 'Tmux'],
    signature: { raw: `${name} : Type`, result: expr('Type'), universes: [] as string[],
      binders: [] as ReturnType<typeof binder>[] },
    source: { file: 'Tmux/Model.lean', line: 1, column: 0, selectionLine: 2, selectionColumn: 5,
      endLine: 3, endColumn: 22 },
  })
  const dependent = declaration('Tmux.Selection.χ?')
  dependent.signature = {
    raw: 'Tmux.Selection.χ?.{u} {α : Type u} [inst : Inhabited α] ⦃n : Nat⦄ (i : Fin n) ' +
      '(s : Tmux.Selection α) (k : Nat := 1) : Option α',
    result: expr('Option α', 'Option'), universes: ['u'],
    binders: [
      binder('α', 'implicit', expr('Type u')), binder('inst', 'instance', expr('Inhabited α', 'Inhabited')),
      binder('n', 'strictImplicit', expr('Nat')), binder('i', 'explicit', expr('Fin n')),
      binder('s', 'explicit', expr('Tmux.Selection α', 'Tmux.Selection')), binder('k', 'explicit', expr('Nat'), '1'),
    ],
  }
  const apis = new Set<string>([...claims.capabilities, ...claims.workarounds].flatMap((rule) => rule.apis))
  return {
    schema: 'libtmux-lean-api/1', port: 'lean', repo: repository, revision,
    compiler, compilerRevision,
    nativeProvenance: {
      library: { repository, revision, workingTree: false },
      exporter: { repository, revision: producer, files: ['scripts/Reference.lean', 'docbuild/Export.lean'].map(digest) },
      files: ['lean-toolchain', 'lakefile.toml', 'capabilities.json', 'scripts/tmux-versions.txt', 'Tmux.lean',
        'Tmux/Model.lean'].map(digest),
    },
    excluded: { private: 5, synthetic: 2 }, claims,
    symbols: [dependent, declaration('Tmux.Selection', 'structure'), declaration('Tmux.Selection.one'),
      declaration('Tmux.Selection.one?'), declaration('Tmux.Selection.size', 'field'),
      declaration('Tmux.Error', 'inductive'), declaration('Tmux.Error.unsupported', 'constructor'),
      declaration('Tmux.TmuxIO', 'abbrev'), declaration('Tmux.Selection.one_iff', 'theorem'),
      ...[...apis].map((id) => declaration(id))],
  }
}

describe('Lean compiler adapter', () => {
  it('reads each reviewed compiler build and names it', () => {
    const patched = { ...fixture(), compiler: '4.37.1', compilerRevision: '6be762c4573d467cf3159beda61a8e74cc269a36' }
    expect(extractLeanArtifact(patched, revision).extractor).toBe('Lean 4.37.1 · libtmux-lean-api/1')
  })

  it('preserves binder order, defaults, native text, imports, kind and declaration ownership', () => {
    const input = fixture()
    const model = extractLeanArtifact(input, revision)
    const symbol = (id: string) => model.symbols.find((row) => row.id === id)!
    const s = symbol('Tmux.Selection.χ?')
    const sig = s.signatures[0]!
    expect(s).toMatchObject({
      parent: 'Tmux.Selection', namespaceImports: ['Tmux.Pure', 'Tmux'],
      doc: { summary: 'First paragraph.', body: 'Read `Tmux.Selection`.' },
      references: [{ target: 'Tmux.Selection', kind: 'type' }],
    })
    expect(sig.nativeSpans!.map((part) => part.text).join('')).toBe(input.symbols[0]!.signature.raw)
    expect(sig.nativeSpans!.filter((part) => part.target)).toEqual([{ text: 'Tmux.Selection', target: 'Tmux.Selection' }])
    expect(sig.typeParams).toEqual(['u'])
    expect(sig.params!.map((arg) => arg.leanBinding)).toEqual([
      'implicit', 'instance', 'strictImplicit', 'explicit', 'explicit', 'explicit',
    ])
    expect(sig.params![3]).toEqual({ name: 'i', leanBinding: 'explicit', type: 'Fin n' })
    expect(sig.params![5]).toMatchObject({ optional: true, default: '1' })
    expect(symbol('Tmux.Error.unsupported').signatures[0]).toMatchObject({ methodKind: 'constructor' })
    expect(symbol('Tmux.Selection.size').kind).toBe('property')
    expect(symbol('Tmux.TmuxIO').kind).toBe('typealias')
    expect(symbol('Tmux.Selection.one_iff').signatures[0]?.leanKind).toBe('theorem')
    expect(model.pruned?.dropped).toBe(7)
    expect(model.revision).toBe(revision)
    expect(model.nativeProvenance!.exporter.revision).toBe(producer)
  })

  it('keeps punctuation distinct and links whole names only, outside string literals', () => {
    const names = ['Tmux.Selection.one', 'Tmux.Selection.one?', 'Tmux.Selection.one!']
    expect(new Set(names.map(leanSlugBasis)).size).toBe(3)
    const raw = 'Tmux.f (s : String := "Tmux.Δ") (d : Tmux.Δ) (x : Tmux.Δ.extra) : Tmux.«α β»'
    const spans = leanSpans(raw, 'Tmux.f', new Set(['Tmux.Δ', 'Tmux.«α β»']))
    expect(spans.map((s) => s.text).join('')).toBe(raw)
    expect(spans.flatMap((s) => s.target ?? [])).toEqual(['Tmux.Δ', 'Tmux.«α β»'])
    expect(spans.filter((s) => s.href)).toEqual([
      { text: 'String', href: 'https://lean-lang.org/doc/reference/4.37.0/Basic-Types/Strings/#String___ofByteArray' },
    ])
    const quoted = 'Tmux.f (x : Names.String) (s : «String» := "String") : String'
    expect(leanSpans(quoted, 'Tmux.f', new Set(), new Set(['String'])).some((s) => s.href)).toBe(false)
  })

  type Input = ReturnType<typeof fixture>
  const invalid: [string, (input: Input) => void, RegExp][] = [
    ['source SHA', (a) => { a.revision = producer }, /revision/],
    ['retired compiler', (a) => { a.compiler = '4.36.0'; a.compilerRevision = '611c117bfaf7b7ae1cfcf246ce6fba31e8f509e9' }, /unreviewed compiler/],
    ['newer compiler', (a) => { a.compiler = '4.38.0' }, /unreviewed compiler/],
    ['build of the reviewed compiler', (a) => { a.compilerRevision = producer }, /unreviewed compiler/],
    ['dirty library', (a) => { a.nativeProvenance.library.workingTree = true }, /identity/],
    ['producer', (a) => { a.nativeProvenance.exporter.revision = 'master' }, /identity/],
    ['traversal', (a) => { a.nativeProvenance.files.push(digest('../bad')) }, /digest/],
    ['stale module', (a) => { a.symbols[0]!.source.file = 'Tmux.lean' }, /source range/],
    ['reversed columns', (a) => { a.symbols[0]!.source.endLine = 2; a.symbols[0]!.source.endColumn = 1 }, /source range/],
    ['invisible import', (a) => { a.symbols[0]!.imports = ['Tmux.Internal'] }, /imports/],
    ['duplicate symbol', (a) => { a.symbols.push(a.symbols[0]!) }, /duplicate/],
    ['mismatched declaration', (a) => { a.symbols[0]!.signature.raw = 'Tmux.Selection.χ : Nat' }, /declaration/],
    ['binder', (a) => { a.symbols[0]!.signature.binders[0]!.binding = 'guessed' }, /binder/],
    ['missing docs', (a) => { a.symbols[0]!.doc = ' ' }, /docstring/],
    ['refusal', (a) => { a.symbols = a.symbols.filter((s) => s.name !== 'Tmux.Error.unsupported') }, /unresolved refusal/],
  ]
  it.each(invalid)('refuses an invalid %s', (_case, mutate, message) => {
    const a = fixture()
    mutate(a)
    expect(() => extractLeanArtifact(a, revision)).toThrow(message)
  })
})

describe('Lean capability tables', () => {
  it('distinguishes a minimum version from an exact patch-level defect', () => {
    const a = fixture()
    const rules = leanRules(a.claims, new Set(a.symbols.map((s) => s.name)))
    const cells = (id: string) => rules.find((rule) => rule.id === id)!.cells
    expect(rules).toHaveLength(15)
    const v = leanReleases.indexOf('3.7')
    expect(cells('control-pane-off').slice(v - 1, v + 2)).toEqual(['refused', 'allowed', 'allowed'])
    expect(cells('control-mode').every((cell) => cell === 'allowed')).toBe(true)
    expect(cells('break-pane-misnames-windows').slice(v - 1, v + 2)).toEqual(['unaffected', 'refused', 'unaffected'])
    expect(cells('layout-json').slice(-3)).toEqual(['refused', 'allowed', 'allowed'])
  })

  it('reads the program rows from a manifest that has them and accepts one that predates them', () => {
    const a = fixture()
    const names = new Set([...a.symbols.map((s) => s.name), 'Tmux.Connection.startProgram', 'Tmux.OwnedProgram.wait'])
    const program = (id: string, apis: string[], commands: { command: string; flags?: string[] }[]) => ({
      id, name: id, summary: 'Run a program.', since: '3.3a', handling: 'refuse', error: 'Tmux.Error.unsupported',
      apis, commands,
    })
    const rows = [
      program('program-argv', ['Tmux.Connection.startProgram'], [{ command: 'respawn-pane', flags: ['-k'] }]),
      program('program-owned', ['Tmux.Connection.startProgram', 'Tmux.OwnedProgram.wait'], [
        { command: 'new-window', flags: ['-d'] }, { command: 'set-option', flags: ['-p'] }, { command: 'pipe-pane' },
        { command: 'respawn-pane', flags: ['-k'] }, { command: 'list-panes', flags: ['-f'] },
        { command: 'capture-pane', flags: ['-S'] }, { command: 'kill-pane' },
      ]),
    ]
    // The laid manifest has the rows once the library has published them, so start from one without them.
    const before = a.claims.capabilities.filter((rule: { id: string }) => !rule.id.startsWith('program-'))
    const run = (capabilities: unknown[]) => leanRules({ ...a.claims, capabilities }, names)
    expect(run(before)).toHaveLength(before.length + a.claims.workarounds.length)
    const rules = run([...before, ...rows])
    expect(rules).toHaveLength(before.length + 2 + a.claims.workarounds.length)
    for (const id of ['program-argv', 'program-owned']) {
      expect(rules.find((rule) => rule.id === id)!.cells.every((cell) => cell === 'allowed')).toBe(true)
    }
    rows[1]!.commands.pop()
    expect(() => run([...before, ...rows])).toThrow('program-owned: different commands or flags')
  })

  it('reports every bad claim, including missing or duplicate IDs and changed release boundaries', () => {
    const a = fixture()
    const { capabilities, workarounds } = a.claims
    capabilities[0].apis = ['Tmux.removed']
    capabilities[0].error = 'Tmux.Error.typo'
    capabilities[1].commands[0].flags = ['-Q']
    capabilities[2].since = '3.8a'
    capabilities[3].handling = 'allowed'
    capabilities.push(capabilities[0])
    workarounds[0].releases = ['3.8']
    workarounds[1].id = 'unreviewed'
    const run = () => leanRules(a.claims, new Set(a.symbols.map((s) => s.name)))
    for (const reason of ['Tmux.removed', 'Tmux.Error.typo', 'commands or flags', 'minimum release',
      'incorrect handling', 'duplicate ID', 'exact releases', 'unknown workarounds', 'missing ']) {
      expect(run).toThrow(reason)
    }
  })
})
