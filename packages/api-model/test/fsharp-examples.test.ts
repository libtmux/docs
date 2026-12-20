import { describe, expect, it } from 'vitest'
import { attachCompleteFSharpExamples } from '../src/languages/fsharp-examples.ts'
import type { ApiSymbol } from '../src/model.ts'

const source = { repo: 'libtmux/libtmux-dotnet', revision: 'a'.repeat(40) }
const fixture = () => {
  const program = {
    id: 'fsharp-SnapshotAccess', profile: 'fsharp', title: 'Read captured state',
    description: 'Read captured state without confusing it with an uncaptured relation.',
    sourceFile: 'examples/LibTmux.FSharp.Examples/Programs/SnapshotAccess.fs',
    targets: ['M:LibTmux.FSharp.Snapshot.relation``1(LibTmux.CapturedRelation{``0})',
      'T:LibTmux.FSharp.CaptureState`1'], output: 'captured\n',
  }
  const manifest = {
    schemaVersion: 1,
    profiles: { fsharp: { package: 'LibTmux.FSharp', projectFile: 'examples/api/fsharp/Example.fsproj', entrypoint: 'Program.fs' } },
    setupFiles: ['global.json', 'examples/api/NuGet.config'], examples: [program],
  }
  const files = new Map([
    ['global.json', '{"sdk":{"version":"10.0.302"}}\n'],
    ['examples/api/NuGet.config', '<?xml version="1.0"?>\n<configuration />\n'],
    ['examples/api/fsharp/Example.fsproj', '<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <TargetFrameworks>net10.0;net11.0</TargetFrameworks>\n  </PropertyGroup>\n  <ItemGroup>\n    <PackageReference Include="LibTmux.FSharp" Version="[0.0.0-alpha.24]" />\n  </ItemGroup>\n</Project>\n'],
    [program.sourceFile, '\n// Complete source file, including every blank line.\nopen LibTmux.FSharp\n\n'],
  ])
  const symbols: ApiSymbol[] = [
    { id: 'LibTmux.FSharp.Snapshot.relation', name: 'relation', kind: 'function', modifiers: [],
      signatures: [], source: { file: 'Library.fsi' }, slug: 'snapshot-relation',
      doc: { summary: 'Native function documentation.', examples: [{ lang: 'fsharp', code: 'existing inline example' }] } },
    { id: 'LibTmux.FSharp.CaptureState', name: 'CaptureState', kind: 'enum', modifiers: [],
      signatures: [], source: { file: 'Library.fsi' }, slug: 'capturestate',
      doc: { summary: 'Native type documentation.' } },
  ]
  const read = (path: string) => path === 'examples/api/manifest.json' ? JSON.stringify(manifest) : files.get(path)
  return { manifest, files, symbols, read }
}

describe('complete F# API programs', () => {
  it('maps source-verified XML IDs to stable source identities and appends exact complete files', () => {
    const { manifest, files, symbols, read } = fixture()
    const before = structuredClone(symbols)
    attachCompleteFSharpExamples(symbols, read, source)
    for (const [index, symbol] of symbols.entries()) {
      const original = before[index].doc?.examples ?? []
      expect({ ...symbol, doc: before[index].doc }).toEqual(before[index])
      const all = symbol.doc!.examples!
      expect(all.slice(0, original.length)).toEqual(original)
      const blocks = all.slice(original.length)
      expect(blocks).toHaveLength(4)
      for (const [i, path] of ['examples/api/fsharp/Example.fsproj', manifest.examples[0].sourceFile].entries()) {
        expect(blocks[i].code).toBe(files.get(path))
        expect(blocks[i].sourceUrl).toBe(`https://github.com/${source.repo}/blob/${source.revision}/${path}`)
      }
      expect(blocks[0].intro).toContain('the .NET 10 SDK or newer, and the .NET 10 and 11 runtimes')
      expect(blocks[0].intro).toContain('0.0.0-alpha.24 release of `LibTmux.FSharp` on NuGet')
      expect(blocks.some((block) => /git clone|libtmux-source|NuGet\.config|global\.json/.test(block.code))).toBe(false)
      expect(blocks[1].lang).toBe('fsharp')
      expect(blocks[1].intro).toContain('`Program.fs`')
      expect(blocks[2].code).toBe('$ dotnet build Example.fsproj --configuration Release && \\\n' +
        '  dotnet bin/Release/net10.0/Example.dll && \\\n  dotnet bin/Release/net11.0/Example.dll\n')
      expect(blocks[3].code).toBe(manifest.examples[0].output)
    }
  })

  it('preserves a second complete program on the same API page', () => {
    const { manifest, files, symbols, read } = fixture()
    const first = manifest.examples[0]
    const second = { ...first, id: 'fsharp-LookupFailures',
      sourceFile: first.sourceFile.replace('SnapshotAccess', 'LookupFailures'), targets: [first.targets[0]], output: 'failure kept\n' }
    files.set(second.sourceFile, 'printfn "failure kept"\n')
    manifest.examples.push(second)
    attachCompleteFSharpExamples(symbols, read, source)
    const blocks = symbols[0].doc!.examples!
    expect(blocks).toHaveLength(9)
    expect(blocks[2].code).toBe(files.get(first.sourceFile))
    expect(blocks[6].code).toBe(files.get(second.sourceFile))
    expect(blocks[8].code).toBe('failure kept\n')
    expect(symbols[1].doc!.examples).toHaveLength(4)
  })

  it('states the tmux release each program requires, from its manifest entry', () => {
    const { manifest, files, symbols, read } = fixture()
    const first = manifest.examples[0]
    const control = { ...first, id: 'fsharp-WatchPanes', requiresTmux: '3.7',
      sourceFile: first.sourceFile.replace('SnapshotAccess', 'WatchPanes'), targets: [first.targets[1]] }
    files.set(control.sourceFile, 'printfn "watched"\n')
    manifest.examples.push(control)
    attachCompleteFSharpExamples(symbols, read, source)
    expect(symbols[0].doc!.examples![1].intro).toContain('with tmux 3.3a or newer,')
    expect(symbols[1].doc!.examples![0].intro).toContain('with tmux 3.3a or newer,')
    expect(symbols[1].doc!.examples![4].intro).toContain('with tmux 3.7 or newer,')
    for (const requiresTmux of ['', 'v3.7', 'latest', 3.7]) {
      const invalid = fixture()
      Object.assign(invalid.manifest.examples[0], { requiresTmux })
      expect(() => attachCompleteFSharpExamples(invalid.symbols, invalid.read, source)).toThrow('Invalid F# example metadata')
    }
  })

  it('leaves historical source without an opt-in manifest unchanged', () => {
    const { symbols } = fixture()
    const before = structuredClone(symbols)
    attachCompleteFSharpExamples(symbols, () => undefined, source)
    expect(symbols).toEqual(before)
  })

  it('rejects missing, ambiguous and wrong-kind targets instead of attaching by short name', () => {
    for (const target of ['M:LibTmux.FSharp.Other.relation(System.String)', 'T:LibTmux.FSharp.Snapshot.relation']) {
      const { manifest, symbols, read } = fixture()
      manifest.examples[0].targets = [target]
      expect(() => attachCompleteFSharpExamples(symbols, read, source)).toThrow('must resolve once with its native kind')
    }
    const ambiguous = fixture()
    ambiguous.symbols.push(structuredClone(ambiguous.symbols[0]))
    expect(() => attachCompleteFSharpExamples(ambiguous.symbols, ambiguous.read, source)).toThrow('must resolve once')
  })

  it('rejects repeated targets, including two compiler signatures mapping to one source name', () => {
    for (const target of [fixture().manifest.examples[0].targets[0], 'M:LibTmux.FSharp.Snapshot.relation(System.String)']) {
      const { manifest, symbols, read } = fixture()
      manifest.examples[0].targets.push(target)
      expect(() => attachCompleteFSharpExamples(symbols, read, source)).toThrow('Duplicate F# example target')
    }
  })

  it('rejects incomplete source files and unsafe paths without trimming or repairing the program', () => {
    for (const bytes of ['', 'no final newline', 'windows\r\n']) {
      const { manifest, files, symbols, read } = fixture()
      files.set(manifest.examples[0].sourceFile, bytes)
      expect(() => attachCompleteFSharpExamples(symbols, read, source)).toThrow('complete LF-terminated')
    }
    const invalid = fixture()
    invalid.manifest.examples[0].sourceFile = 'examples/../private.fs'
    expect(() => attachCompleteFSharpExamples(invalid.symbols, invalid.read, source)).toThrow('Invalid F# example metadata')
  })

  it('requires the exact source revision, SDK and setup contract', () => {
    const invalid = fixture()
    expect(() => attachCompleteFSharpExamples(invalid.symbols, invalid.read, { ...source, revision: 'main' }))
      .toThrow('full source revision')
    invalid.manifest.setupFiles.pop()
    expect(() => attachCompleteFSharpExamples(invalid.symbols, invalid.read, source)).toThrow('Invalid F# example manifest')
    const sdk = fixture()
    sdk.files.set('global.json', '{"sdk":{"version":"latest"}}\n')
    expect(() => attachCompleteFSharpExamples(sdk.symbols, sdk.read, source)).toThrow('pinned SDK')
  })

  it('refuses a consumer project that does not reference one exact release', () => {
    for (const project of ['<Project Sdk="Microsoft.NET.Sdk" />\n',
      '<Project><ItemGroup><PackageReference Include="LibTmux.Other" Version="[0.0.0-alpha.24]" /></ItemGroup></Project>\n']) {
      const { files, symbols, read } = fixture()
      files.set('examples/api/fsharp/Example.fsproj', project)
      expect(() => attachCompleteFSharpExamples(symbols, read, source)).toThrow('must reference one exact')
    }
  })

  it('refuses a consumer project that does not name the two frameworks the reader runs', () => {
    for (const frameworks of ['', '<TargetFrameworks>net10.0</TargetFrameworks>',
      '<TargetFrameworks>net10.0;netstandard2.1</TargetFrameworks>']) {
      const { files, symbols, read } = fixture()
      const project = files.get('examples/api/fsharp/Example.fsproj')!
      files.set('examples/api/fsharp/Example.fsproj',
        project.replace('<TargetFrameworks>net10.0;net11.0</TargetFrameworks>', frameworks))
      expect(() => attachCompleteFSharpExamples(symbols, read, source)).toThrow('must target two frameworks')
    }
  })
})
