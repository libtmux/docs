import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { scanPort } from '../../scripts/gen-tmux-usage.mjs'
import { verifyClaims } from '../../scripts/lib/tmux-usage-derive.mjs'

const digest = (value: string) => createHash('sha256').update(value).digest('hex')
const sources = new Map([
  ['src/LibTmux/Server.hs', 'module LibTmux.Server where\nimport Control.Exception (mask_)\nimport LibTmux.Internal.Queue qualified as Queue\nwithServer action = action ()\ncapture = mask_ $ Queue.submit Queue.ReadSnapshot\n'],
  ['internal/LibTmux/Internal/Queue.hs', 'module LibTmux.Internal.Queue where\ndata ReadCommand = ReadSnapshot | Dormant\narguments ReadSnapshot = ["display-message", "-p", "-F", "#{S:#{session_id}}"]\narguments Dormant = ["list-panes", "-a"]\nsubmit command = native (arguments command)\n'],
  ['cbits/process.c', 'int native_spawn(void) { return 0; }\n'],
  ['libtmux-haskell.cabal', 'name: libtmux-haskell\n'],
])
const directory = mkdtempSync(join(tmpdir(), 'haskell-native-usage-'))
for (const [path, content] of sources) {
  mkdirSync(dirname(join(directory, path)), { recursive: true })
  writeFileSync(join(directory, path), content)
}
const commit = (message: string, ...flags: string[]) => {
  execFileSync('git', ['-C', directory, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', ...flags, '-m', message])
  return execFileSync('git', ['-C', directory, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
}
execFileSync('git', ['init', '--quiet', directory])
execFileSync('git', ['-C', directory, 'add', '.'])
const revision = commit('Source fixture')
// A merge commit names the same tree under a new id; one changed byte names a different tree.
const sameTree = commit('Merge with the same tree', '--allow-empty')
writeFileSync(join(directory, 'src/LibTmux/Server.hs'), `${sources.get('src/LibTmux/Server.hs')}-- changed\n`)
const changedByte = commit('Change one source byte', '--all')
/** The exporter binds every citation to the selected revision: structured fields and the source links in the prose. */
const modelAt = (at: string) => {
  const source = (file: string, line: number) => ({ file, line, revision: at, extractedRevision: at })
  return { port: 'haskell', repo: 'libtmux/libtmux-haskell', revision: at,
    nativeProvenance: { exporter: { version: 2, build: { compiler: 'ghc-9.14.1' } } },
    sources: [{ product: 'core', repo: 'libtmux/libtmux-haskell', revision: at, extractedRevision: at }],
    exportGroups: [{ module: 'LibTmux.Server' }],
    symbols: [
      { id: 'LibTmux.Server#v:capture', name: 'capture', kind: 'function', source: source('src/LibTmux/Server.hs', 5),
        doc: { body: `([Source](https://github.com/libtmux/libtmux-haskell/blob/${at}/src/LibTmux/Server.hs#L5))` } },
      { id: 'LibTmux.Server#v:withServer', name: 'withServer', kind: 'function', source: source('src/LibTmux/Server.hs', 4) },
    ] }
}
const model = modelAt(revision)
const claims = [{
  port: 'haskell', symbol: 'LibTmux.Server#v:capture', command: 'display-message', scope: null,
  evidence: [
    { at: 'src/LibTmux/Server.hs:5', has: ['capture = mask_', 'Queue.submit Queue.ReadSnapshot'], in: 'LibTmux.Server#v:capture' },
    { at: 'internal/LibTmux/Internal/Queue.hs:5', has: ['submit command = native'] },
    { at: 'internal/LibTmux/Internal/Queue.hs:3', has: ['arguments ReadSnapshot', '"display-message"'] },
  ],
}]
// The catalogue is an explicit review, not an interpretation of the test's queued action.
const profile = {
  schemaVersion: 1, repository: model.repo, revision,
  files: Object.fromEntries([...sources].map(([path, content]) => [path, digest(content)])),
  modelSha256: digest(JSON.stringify({ symbols: model.symbols, sources: model.sources, exportGroups: model.exportGroups, build: model.nativeProvenance.exporter.build })),
  claimsSha256: digest(JSON.stringify(claims)),
  classifications: [
    { kind: 'sends', why: 'The snapshot request submits this fixed command.', symbols: ['LibTmux.Server#v:capture'] },
    { kind: 'caller-io', why: 'The caller supplies the action; the wrapper sends no command of its own.', symbols: ['LibTmux.Server#v:withServer'] },
  ],
}
const commands = new Set(['display-message', 'list-panes'])
const options = { port: 'haskell', model, commands, checkout: directory, known: commands, dispatch: new Set<string>(),
  builders: undefined, guards: undefined, labels: undefined, trace: undefined, nativeProfile: profile, nativeClaims: claims }
afterAll(() => rmSync(directory, { recursive: true, force: true }))

describe('reviewed native Haskell usage', () => {
  it('credits only the reviewed public request, keeping callbacks and dormant commands separate', async () => {
    const scanned = await scanPort(options)
    expect(scanned.functions.flatMap((fn) => fn.sites)).toEqual([])
    const result = verifyClaims({ claims, symbols: scanned.symbols, functions: scanned.functions, types: scanned.types, readSource: scanned.readSource })
    expect(result.problems).toEqual([])
    expect(result.entries).toHaveLength(1)
    expect(result.entries[0]).toMatchObject({ symbol: 'LibTmux.Server#v:capture', command: 'display-message', reviewed: true })
  })

  it.each([
    ['revision id', { ...profile, revision: 'main' }, /native Haskell.*revision/i],
    ['source bytes', { ...profile, files: { ...profile.files, 'cbits/process.c': '0'.repeat(64) } }, /native Haskell.*cbits\/process.c/i],
    ['missing source', { ...profile, files: Object.fromEntries(Object.entries(profile.files).filter(([path]) => !path.startsWith('internal/'))) }, /native Haskell.*source inventory/i],
    ['unclassified public action', { ...profile, classifications: profile.classifications.slice(1) }, /native Haskell.*classification/i],
    ['duplicate classification', { ...profile, classifications: [...profile.classifications, profile.classifications[0]] }, /native Haskell.*classification/i],
    ['claim drift', { ...profile, claimsSha256: '0'.repeat(64) }, /native Haskell.*claims/i],
  ])('rejects stale %s before returning a declaration index', async (_name, nativeProfile, failure) => {
    await expect(scanPort({ ...options, nativeProfile })).rejects.toThrow(failure)
  })

  it('accepts a merge commit whose bytes and public model match the profile apart from the revision', async () => {
    const scanned = await scanPort({ ...options, model: modelAt(sameTree) })
    expect(scanned.symbols.map((symbol: { id: string }) => symbol.id)).toEqual(['LibTmux.Server#v:capture', 'LibTmux.Server#v:withServer'])
  })

  it('rejects one changed source byte at a new revision', async () => {
    await expect(scanPort({ ...options, model: modelAt(changedByte) })).rejects.toThrow(/native Haskell.*source bytes changed in src\/LibTmux\/Server.hs/i)
  })

  it('ignores a changed homepage, description or packaged file list in the cabal file while rejecting compiled cabal changes', async () => {
    const cabalDir = mkdtempSync(join(tmpdir(), 'haskell-native-cabal-'))
    try {
      for (const [path, content] of sources) {
        mkdirSync(dirname(join(cabalDir, path)), { recursive: true })
        writeFileSync(join(cabalDir, path), path === 'libtmux-haskell.cabal'
          ? `${content}homepage: https://libtmux.org/haskell/\ndescription:\n  See the documentation.\n\n  It has examples.\nextra-doc-files:\n  docs/guide.md\nextra-source-files:\n  .github/workflows/docs.yml\n`
          : content)
      }
      execFileSync('git', ['init', '--quiet', cabalDir])
      execFileSync('git', ['-C', cabalDir, 'add', '.'])
      execFileSync('git', ['-C', cabalDir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'Prose-only cabal edit'])
      const proseRev = execFileSync('git', ['-C', cabalDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
      const scanned = await scanPort({ ...options, checkout: cabalDir, model: modelAt(proseRev) })
      expect(scanned.symbols.map((symbol: { id: string }) => symbol.id)).toEqual(['LibTmux.Server#v:capture', 'LibTmux.Server#v:withServer'])

      writeFileSync(join(cabalDir, 'libtmux-haskell.cabal'), `${sources.get('libtmux-haskell.cabal')}library\n  ghc-options: -O2\n`)
      execFileSync('git', ['-C', cabalDir, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--quiet', '--all', '-m', 'Compiled cabal edit'])
      const compiledRev = execFileSync('git', ['-C', cabalDir, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
      await expect(scanPort({ ...options, checkout: cabalDir, model: modelAt(compiledRev) })).rejects.toThrow(/native Haskell.*source bytes changed in libtmux-haskell\.cabal/i)
    } finally {
      rmSync(cabalDir, { recursive: true, force: true })
    }
  })

  it.each([
    ['a changed signature', (at: string) => ({ ...modelAt(at), symbols: modelAt(at).symbols.map((symbol) => ({ ...symbol, signatures: [{ raw: 'capture :: IO ()' }] })) })],
    ['a citation of the reviewed revision', (at: string) => ({ ...modelAt(at), symbols: modelAt(at).symbols.map((symbol, index) => (index ? symbol : { ...symbol, source: { ...symbol.source, revision } })) })],
    ['a citation of a third revision', (at: string) => ({ ...modelAt(at), sources: [{ ...modelAt(at).sources[0], extractedRevision: 'f'.repeat(40) }] })],
  ])('rejects %s in the model at a new revision', async (_name, changed) => {
    await expect(scanPort({ ...options, model: changed(sameTree) })).rejects.toThrow(/native Haskell.*public model or native build/i)
  })

  it('requires a reviewed profile for the native capture surface', async () => {
    await expect(scanPort({ ...options, nativeProfile: undefined })).rejects.toThrow(/native Haskell.*no reviewed profile/i)
  })

  it.each([
    { ...model, symbols: model.symbols.slice(1) },
    { ...model, symbols: model.symbols.map((symbol) => ({ ...symbol, signatures: [{ raw: 'capture :: IO ()' }] })) },
    { ...model, nativeProvenance: { exporter: { version: 2, build: { compiler: 'ghc-other' } } } },
  ])('rejects model and effect-boundary drift even when the native source is unchanged', async (changed) => {
    await expect(scanPort({ ...options, model: changed })).rejects.toThrow(/native Haskell.*public model or native build/i)
  })
})

describe('the same library under a second reviewed toolchain', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'haskell-native-rebuild-'))
  afterAll(() => rmSync(checkout, { recursive: true, force: true }))
  const git = (...command: string[]) => execFileSync('git', ['-C', checkout, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', ...command], { encoding: 'utf8' }).trim()
  const pins = (ghc: string) => `ghc ${ghc}\ncabal 3.18.2.0\n`
  const library = 'src/LibTmux/Server.hs'
  const component = (text: string) => `library\n  build-depends: text >= ${text}\n`
  const cabal = (ghc: string, text = '2.1') => `${sources.get('libtmux-haskell.cabal')}tested-with: GHC ==${ghc}\n${component(text)}`
  /** Commit the library with one toolchain pinned, optionally with other files changed as well. */
  const pinned = (ghc: string, changed: Record<string, string> = {}) => {
    const files = { ...Object.fromEntries(sources), 'libtmux-haskell.cabal': cabal(ghc), '.tool-versions': pins(ghc), ...changed }
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(checkout, path)), { recursive: true })
      writeFileSync(join(checkout, path), content)
    }
    git('add', '.')
    git('commit', '--quiet', '-m', `Pin GHC ${ghc}`)
    return git('rev-parse', 'HEAD')
  }
  execFileSync('git', ['init', '--quiet', checkout])
  const first = pinned('9.14.1')
  const second = pinned('9.14.2')
  const unreviewed = pinned('9.14.3')
  const otherLibrary = pinned('9.14.2', { [library]: `${sources.get(library)}-- changed\n` })
  const otherDependency = pinned('9.14.2', { [library]: sources.get(library)!, 'libtmux-haskell.cabal': cabal('9.14.2', '2.2') })
  const builtAt = (at: string, ghc: string) => ({ ...modelAt(at), nativeProvenance: { exporter: { version: 2, build: { compiler: `ghc-${ghc}` } } } })
  const shape = ({ symbols, sources, exportGroups, nativeProvenance }: ReturnType<typeof builtAt>) =>
    digest(JSON.stringify({ symbols, sources, exportGroups, build: nativeProvenance.exporter.build }))
  const rebuild = { revision: second, toolVersionsSha256: digest(pins('9.14.2')), modelSha256: shape(builtAt(second, '9.14.2')) }
  const nativeProfile = { ...profile, revision: first, modelSha256: shape(builtAt(first, '9.14.1')),
    files: { '.tool-versions': digest(pins('9.14.1')), ...profile.files, 'libtmux-haskell.cabal': digest(`${sources.get('libtmux-haskell.cabal')}${component('2.1')}`) }, rebuilds: [rebuild] }
  const scan = (at: string, ghc: string) => scanPort({ ...options, checkout, model: builtAt(at, ghc), nativeProfile })

  it('accepts each reviewed build of the same library source', async () => {
    for (const [at, ghc] of [[first, '9.14.1'], [second, '9.14.2']]) {
      const scanned = await scan(at, ghc)
      expect(scanned.symbols.map((symbol: { id: string }) => symbol.id)).toEqual(['LibTmux.Server#v:capture', 'LibTmux.Server#v:withServer'])
    }
  })

  it.each([
    ['a toolchain pin nobody reviewed', unreviewed, '9.14.3', /source bytes changed in \.tool-versions/],
    ['changed library code under a reviewed pin', otherLibrary, '9.14.2', /source bytes changed in src\/LibTmux\/Server\.hs/],
    ['a changed dependency under a reviewed pin', otherDependency, '9.14.2', /source bytes changed in libtmux-haskell\.cabal/],
    ['a model the pinned compiler did not build', second, '9.14.1', /public model or native build metadata differs/],
  ])('rejects %s', async (_name, at, ghc, failure) => {
    await expect(scan(at, ghc)).rejects.toThrow(failure)
  })

  it('covers the newest compiler that the exporter accepts', () => {
    const exporter = readFileSync(new URL('../../packages/api-model/scripts/export-haskell.py', import.meta.url), 'utf8')
    const table = /^QUALIFIED_TOOLCHAINS = (\{[^}]*\})/m.exec(exporter)![1]!
    const known = Object.keys(JSON.parse(table.replace(/,\s*\}/, '}'))).map((ghc) => digest(pins(ghc)))
    const reviewed = JSON.parse(readFileSync(new URL('../../scripts/tmux-usage/haskell-native.json', import.meta.url), 'utf8'))
    const held = [reviewed.files['.tool-versions'], ...(reviewed.rebuilds ?? []).map((item: typeof rebuild) => item.toolVersionsSha256)]
    expect(held).toContain(known.at(-1))
    expect(known).toEqual(expect.arrayContaining(held))
  })
})

describe('reviewed effect-free public symbols', () => {
  type Span = { text: string, href?: string, target?: string, declaration?: true, keyword?: true }
  const linked = (page: string, type: string): Span => ({ href: `https://hackage.haskell.org/package/${page}.html#t:${type}`, text: type })
  const own = (type: string): Span => ({ href: `LibTmux-Server.html#t:${type}`, target: `LibTmux.Server#t:${type}`, text: type })
  const signature = (...spans: Span[]) => ({ raw: spans.map((span) => span.text).join(''), nativeSpans: spans })
  const typed = (...spans: Span[]) => [signature({ declaration: true, text: 'describe' }, { text: ' :: ' }, ...spans)]
  const declare = (keyword: string, name: string, ...rest: Span[]) => ({ id: `LibTmux.Server#t:${name}`, name, kind: 'typealias',
    signatures: [signature({ keyword: true, text: keyword }, { text: ' ' }, { declaration: true, text: name }, ...rest)] })
  const IO = linked('base-4.22.0.0/docs/Prelude', 'IO')
  // The library's own types: a data type, a synonym for another type, and one for IO.
  const types = [declare('data', 'PIO'), declare('type', 'Name', { text: ' = ' }, linked('text-2.1.2/docs/Data-Text', 'Text')),
    declare('type', 'Action', { text: ' = ' }, IO, { text: ' ()' })]
  /** The fixture with one more public symbol, `describe`, reviewed as `kind`. */
  const reviewed = (kind: string, signatures?: ReturnType<typeof typed>) => {
    const symbols = [...model.symbols, { id: 'LibTmux.Server#v:describe', name: 'describe', kind: 'function',
      source: { file: 'src/LibTmux/Server.hs', line: 4, revision, extractedRevision: revision }, signatures }, ...types]
    const changed = { ...model, symbols }
    return { model: changed, nativeProfile: { ...profile,
      modelSha256: digest(JSON.stringify({ symbols, sources: changed.sources, exportGroups: changed.exportGroups, build: changed.nativeProvenance.exporter.build })),
      classifications: [...profile.classifications, { kind, why: 'The fixture reviews this symbol.', symbols: ['LibTmux.Server#v:describe'] }] } }
  }

  it.each(['pure', 'value'])('accepts a %s symbol whose types only resemble IO', async (kind) => {
    const signatures = typed(linked('base-4.22.0.0/docs/Data-IORef', 'IORef'), { text: ' ' }, own('PIO'), { text: ' -> IOMode -> ' }, own('Name'))
    const scanned = await scanPort({ ...options, ...reviewed(kind, signatures) })
    expect(scanned.symbols.map((symbol: { id: string }) => symbol.id)).toContain('LibTmux.Server#v:describe')
  })

  it.each([
    ['pure', 'an IO result', typed(linked('base-4.22.0.0/docs/Data-Text', 'Text'), { text: ' -> ' }, IO, { text: ' ()' })],
    ['value', 'an STM field', typed(linked('base-4.22.0.0/docs/GHC-Conc-Sync', 'STM'), { text: ' ()' })],
    ['pure', 'IO from another package', typed(linked('ghc-internal-9.1401.0/docs/GHC-Internal-Types', 'IO'), { text: ' ()' })],
    ['pure', 'unlinked qualified IO', typed({ text: 'Prelude.IO ()' })],
    ['pure', 'a synonym for IO', typed(own('Action'))],
    ['pure', 'a MonadIO constraint', typed(linked('base-4.22.0.0/docs/Control-Monad-IO-Class', 'MonadIO'), { text: ' m => m ()' })],
    ['pure', 'no signature', undefined],
  ])('rejects a %s symbol with %s', async (kind, _name, signatures) => {
    await expect(scanPort({ ...options, ...reviewed(kind, signatures) }))
      .rejects.toThrow(new RegExp(`native Haskell.*LibTmux\\.Server#v:describe is classified ${kind}`, 'i'))
  })
})
