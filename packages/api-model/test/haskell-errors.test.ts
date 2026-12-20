import { describe, expect, it } from 'vitest'
import artifact from './fixtures/haskell-errors-native/artifact.json'
import { extractHaskellArtifact } from '../src/languages/haskell'

const revision = '160a0e97a6f5dd0cdaf9613deec2b982abe6397b'
const source = (file: string, line: number) => `https://github.com/libtmux/libtmux-haskell/blob/${revision}/${file}#L${line}`
const link = (name: string, id: string) => `:obj:\`${name} <${id}>\``
const nativeSymbol = (changed: typeof artifact, id: string) => changed.symbols.find((entry) => entry.id === id)!

describe('the native Haskell Error facade profile', () => {
  const model = extractHaskellArtifact(artifact, revision)
  const symbol = (id: string) => model.symbols.find((entry) => entry.id === id)!

  it('keeps type classes and their methods as their own kinds', () => {
    expect(symbol('LibTmux.Error#t:ToDomainError')).toMatchObject({ kind: 'class', parent: 'LibTmux.Error' })
    expect(symbol('LibTmux.Error#t:ToDomainError').signatures[0]!.raw).toBe('class ToDomainError e where')
    expect(symbol('LibTmux.Error#v:toDomainError')).toMatchObject({ kind: 'method', parent: 'LibTmux.Error#t:ToDomainError' })
    expect(symbol('LibTmux.Error#v:toDomainError').signatures[0]!.raw).toBe('toDomainError :: e -> DomainError')
    expect(symbol('LibTmux.Options#t:OptionTargetFor')).toMatchObject({ kind: 'class', parent: 'LibTmux.Options' })
    expect(symbol('LibTmux.Options#t:OptionTargetFor').signatures[0]!.raw).toBe('class OptionTargetFor (scope :: k) target where')
    expect(symbol('LibTmux.Options#v:toOptionTarget')).toMatchObject({ kind: 'method', parent: 'LibTmux.Options#t:OptionTargetFor' })
    expect(model.symbols.filter((entry) => entry.kind === 'class').map((entry) => entry.id))
      .toEqual(['LibTmux.Error#t:ToDomainError', 'LibTmux.Options#t:OptionTargetFor'])
  })

  it('lists each OptionTargetFor instance with both of its parameters', () => {
    const body = symbol('LibTmux.Options#t:OptionTargetFor').doc!.body!
    expect(body.match(/^- instance /gm)).toHaveLength(10)
    expect(body).toContain(`- instance ${link('OptionTargetFor', 'LibTmux.Options#t:OptionTargetFor')} `
      + `${link('WindowOrPane', 'LibTmux.Options#t:WindowOrPane')} ${link('PaneStore', 'LibTmux.Options#t:PaneStore')} `
      + `([Source](${source('src/LibTmux/Options.hs', 200)}))`)
  })

  it('sources ToDomainError IdError beside its class in LibTmux.Error', () => {
    expect(symbol('LibTmux.Id#t:IdError').doc!.body).toContain(`- instance ${link('ToDomainError', 'LibTmux.Error#t:ToDomainError')} `
      + `${link('IdError', 'LibTmux.Id#t:IdError')} ([Source](${source('src/LibTmux/Error.hs', 69)}))`)
  })

  it('groups the selected error exports of four modules', () => {
    const reexports = symbol('LibTmux.Error').doc!.body!.split('## Reexports\n\n')[1]!.split('\n\n')[0]
    expect(reexports).toBe(['Server', 'Control', 'Program', 'Capabilities']
      .map((name) => `- ${link(`LibTmux.${name}`, `LibTmux.${name}`)} (selected exports)`).join('\n'))
  })

  it('rejects the previous fields layout', () => {
    const changed = structuredClone(artifact)
    changed.schema = 'libtmux.haskell-api/11'
    changed.profile = 'fields/1'
    changed.nativeProvenance.exporter.version = 11
    expect(() => extractHaskellArtifact(changed)).toThrow(/module profile/)
  })

  it('rejects a class method marked as a constructor', () => {
    const changed = structuredClone(artifact)
    Object.assign(nativeSymbol(changed, 'LibTmux.Error#v:toDomainError').signatures[0]!, { methodKind: 'constructor' })
    expect(() => extractHaskellArtifact(changed)).toThrow(/invalid public parent for LibTmux.Error#v:toDomainError/)
  })

  it('rejects an instance declared beside neither its class nor its type', () => {
    const changed = structuredClone(artifact)
    const instance = nativeSymbol(changed, 'LibTmux.Id#t:IdError').instances!.find((item) => item.raw === 'instance ToDomainError IdError')!
    instance.source.file = 'internal/LibTmux/Internal/Command.hs'
    expect(() => extractHaskellArtifact(changed)).toThrow(/instance source differs for LibTmux.Id#t:IdError/)
  })

  it('rejects an instance head that differs from the class and types it links', () => {
    const changed = structuredClone(artifact)
    const instance = nativeSymbol(changed, 'LibTmux.Id#t:IdError').instances!.find((item) => item.raw === 'instance ToDomainError IdError')!
    instance.raw = 'instance ToDomainError e => ToDomainError (Maybe IdError)'
    expect(() => extractHaskellArtifact(changed)).toThrow(/instance head, links or owner differ for LibTmux.Id#t:IdError/)
  })

  it('rejects a selected reexport from a module outside the error profile', () => {
    const changed = structuredClone(artifact)
    const error = changed.modules.find((module) => module.name === 'LibTmux.Error')!
    const capabilities = error.reexports!.find((item) => item.module === 'LibTmux.Capabilities')!
    Object.assign(capabilities, { module: 'LibTmux.Id', href: 'LibTmux-Id.html', members: ['LibTmux.Id#t:IdError'] })
    expect(() => extractHaskellArtifact(changed)).toThrow(/invalid module reexports for LibTmux.Error/)
  })

  it.each([['ee', true], ['e\u00e9', false]])('reads class parameter %s as the exporter does: ASCII only', (parameter, accepted) => {
    const changed = structuredClone(artifact)
    const head = nativeSymbol(changed, 'LibTmux.Error#t:ToDomainError').signatures[0]!
    head.raw = `class ToDomainError ${parameter} where`
    head.nativeSpans.find((span) => span.text === ' e ')!.text = ` ${parameter} `
    const extract = () => extractHaskellArtifact(changed)
    if (accepted) expect(extract).not.toThrow()
    else expect(extract).toThrow(/unsupported type class representation or missing instances for LibTmux.Error#t:ToDomainError/)
  })
})
