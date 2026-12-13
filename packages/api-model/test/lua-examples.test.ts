import { describe, expect, it } from 'vitest'
import type { ApiSymbol } from '../src/model.ts'
import { attachCompleteLuaExamples, type LuaExampleManifest } from '../src/languages/lua-examples.ts'

const source = { repository: 'libtmux/libtmux-lua', revision: 'a'.repeat(40) }
const taggedSource = { ...source, releaseRock: '0.1.1-1' }
const program = 'local text = "<literal>"\nprint(text)\n'
const launcher = '#!/bin/sh\nset -eu\nlua "$1"\n'
const launcherPath = 'examples/api/run.sh'
const files = [
  { path: 'examples/api/connect.lua', content: program },
  { path: 'examples/ordinary.lua', content: 'print("not a complete example")\n' },
]
const releaseFiles = [...files, { path: launcherPath, content: launcher }]
const manifest = (): LuaExampleManifest => ({
  schema: 1,
  setup: { lua: '5.5.1', luv: '1.52.1-0' },
  examples: [{ id: 'connect', symbols: ['libtmux.Runtime:connect'], file: 'examples/api/connect.lua',
    description: 'Connect to a tmux daemon.', stdout: 'connected\n' }],
})
const releaseManifest = (path = launcherPath) => {
  const value = manifest()
  return { ...value, setup: { ...value.setup, launcher: path } }
}
const target = (): ApiSymbol => ({
  id: 'libtmux.Runtime:connect', name: 'connect', kind: 'method', modifiers: [], signatures: [],
  source: { file: 'lua/libtmux/_internal/runtime.lua', revision: source.revision },
  doc: { summary: 'Existing native documentation.' },
})

describe('complete Lua API examples from native artifacts', () => {
  it('keeps the source build and direct command for programs that own their server', () => {
    const symbol = target()
    attachCompleteLuaExamples([symbol], manifest(), files, source)
    expect(symbol.doc?.summary).toBe('Existing native documentation.')
    const examples = symbol.doc!.examples!
    expect(examples.map((example) => example.lang)).toEqual(['console', 'lua', 'console', 'text'])
    expect(examples[1].code).toBe(program)
    expect(examples[1].sourceUrl).toBe(`https://github.com/${source.repository}/blob/${source.revision}/examples/api/connect.lua`)
    expect(examples[0].code).toBe('$ luarocks --tree ./rocks install luv 1.52.1-0 &&\n' +
      '  rocks="$PWD/rocks" &&\n' +
      '  (cd ../libtmux-lua && luarocks --tree "$rocks" make rockspecs/libtmux-scm-1.rockspec)\n')
    expect(examples[0].intro).toContain(`https://github.com/${source.repository}/tree/${source.revision}`)
    expect(examples[0].intro).toContain('Lua 5.1 to 5.5 or LuaJIT')
    expect(examples[0].intro).toContain('tmux 3.3a or newer')
    expect(examples[0].intro).not.toContain('launcher prerequisites')
    expect(examples[1].intro).toContain('`connect.lua`')
    expect(examples[1].intro).toContain('starts its own private tmux server')
    expect(examples[1].intro).not.toMatch(/launcher/i)
    expect(examples[2].intro).toContain('Run the saved program.')
    expect(examples[2].intro).toContain('`TMUX_BIN`')
    expect(examples[2].code).toBe('$ eval "$(luarocks --tree ./rocks path)" &&\n  lua connect.lua\n')
    expect(examples.some((example) => example.lang === 'sh' || example.code.includes('run.sh'))).toBe(false)
    expect(examples.some((example) => example.code.includes('not a complete example'))).toBe(false)
  })

  it('retains the legacy launcher bytes, numbered rock and quoted run command', () => {
    const symbol = target()
    attachCompleteLuaExamples([symbol], releaseManifest(), releaseFiles, taggedSource)
    const examples = symbol.doc!.examples!
    expect(examples.map((example) => example.lang)).toEqual(['console', 'sh', 'lua', 'console', 'text'])
    expect(examples[0].code).toBe('$ luarocks --tree ./rocks install luv 1.52.1-0 &&\n' +
      '  luarocks --tree ./rocks install libtmux 0.1.1-1 &&\n' +
      '  eval "$(luarocks --tree ./rocks path)"\n')
    expect(examples[0].intro).toContain(`https://github.com/${source.repository}/blob/${source.revision}/examples/api/README.md`)
    expect(examples[1].code).toBe(launcher)
    expect(examples[1].sourceUrl).toBe(`https://github.com/${source.repository}/blob/${source.revision}/${launcherPath}`)
    expect(examples[2].code).toBe(program)
    expect(examples[2].intro).toContain('The launcher owns its lifetime')
    expect(examples[3].intro).toContain('The launcher uses tmux on `PATH` unless `TMUX_BIN` selects another binary.')
    expect(examples[3].code).toBe('$ eval "$(luarocks --tree ./rocks path)" &&\n  sh run.sh "connect.lua"\n')
  })

  it('installs the numbered rock for a tag with a standalone example', () => {
    const symbol = target()
    attachCompleteLuaExamples([symbol], manifest(), files, taggedSource)
    const examples = symbol.doc!.examples!
    expect(examples[0].code).toContain('luarocks --tree ./rocks install libtmux 0.1.1-1')
    expect(examples[2].code).toContain('lua connect.lua')
  })

  it('builds the captured source for a checkout with a launcher', () => {
    const symbol = target()
    attachCompleteLuaExamples([symbol], releaseManifest(), releaseFiles, source)
    const examples = symbol.doc!.examples!
    expect(examples[0].code).toContain('make rockspecs/libtmux-scm-1.rockspec')
    expect(examples[3].code).toContain('sh run.sh "connect.lua"')
  })

  it('uses the checkout that supplied a local example', () => {
    const symbol = target()
    attachCompleteLuaExamples([symbol], manifest(), files, { ...source, localCheckout: true })
    const examples = symbol.doc!.examples!
    expect(examples[0].intro).toContain('the local Lua checkout that produced this preview')
    expect(examples[0].intro).not.toContain('https://github.com/')
    expect(examples[0].code).toBe('$ luarocks --tree ./rocks install luv 1.52.1-0 &&\n' +
      '  luarocks --tree ./rocks make rockspecs/libtmux-scm-1.rockspec\n')
    expect(examples[1]).toMatchObject({ lang: 'lua', code: program })
    expect(examples[1].intro).toContain('`examples/api/connect.lua`')
    expect(examples[1].sourceUrl).toBeUndefined()
    expect(examples[2].intro).toContain('Run the program from that checkout.')
    expect(examples[2].code).toBe('$ eval "$(luarocks --tree ./rocks path)" &&\n  lua examples/api/connect.lua\n')
  })

  it('uses local launcher files when a checkout at a tag has working changes', () => {
    const symbol = target()
    attachCompleteLuaExamples([symbol], releaseManifest(), releaseFiles, { ...taggedSource, localCheckout: true })
    const examples = symbol.doc!.examples!
    expect(examples[0].intro).toContain('`examples/api/README.md`')
    expect(examples[0].intro).not.toContain('https://github.com/')
    expect(examples[0].code).not.toContain('install libtmux 0.1.1-1')
    expect(examples[1].sourceUrl).toBeUndefined()
    expect(examples[2].sourceUrl).toBeUndefined()
    expect(examples[3].code).toContain('sh examples/api/run.sh "examples/api/connect.lua"')
  })

  it.each([
    ['the clean source lacks the program', manifest(), files, false, 'examples/api/connect.lua', undefined],
    ['the working program has changed', manifest(), files, true, 'examples/api/connect.lua', program + '-- edited\n'],
    ['the launcher has changed', releaseManifest(), releaseFiles, true, launcherPath, launcher + '# edited\n'],
  ] as const)('refuses a stale export when %s', (_label, selected, bundled, localCheckout, path, actual) => {
    const checkout = new Map(bundled.map((row) => [row.path, row.content]))
    if (actual === undefined) checkout.delete(path)
    else checkout.set(path, actual)
    expect(() => attachCompleteLuaExamples([target()], selected, bundled, {
      ...source,
      localCheckout,
      matchesExample: (file: string, content: string) => checkout.get(file) === content,
    })).toThrow(`${path} differs from the selected checkout; regenerate the native Lua docs artifact`)
  })

  it('accepts a numbered prerelease rock', () => {
    const symbol = target()
    attachCompleteLuaExamples([symbol], releaseManifest(), releaseFiles, { ...source, releaseRock: '0.1.0alpha4-1' })
    expect(symbol.doc?.examples?.[0].code).toContain('luarocks --tree ./rocks install libtmux 0.1.0alpha4-1')
  })

  it('renders the example-specific tmux floor and recorded output', () => {
    const symbol = target()
    const base = manifest()
    const value = { ...base, examples: [{ ...base.examples[0], min_tmux: '3.7' }] }
    attachCompleteLuaExamples([symbol], value, files, source)
    const examples = symbol.doc!.examples!
    expect(examples[0].intro).toContain('tmux 3.7 or newer')
    expect(examples.at(-1)).toEqual({ lang: 'text', intro: 'Expected output.', code: 'connected\n' })
  })

  it('preserves historical native artifacts without the opt-in manifest', () => {
    const symbol = target()
    const before = structuredClone(symbol)
    attachCompleteLuaExamples([symbol], undefined, files, source)
    expect(symbol).toEqual(before)
  })

  it('rejects missing or ambiguous full-file payloads and changed line endings', () => {
    for (const invalid of [files.slice(1), [...files, files[0]],
      files.map((file) => ({ ...file, content: file.content.replaceAll('\n', '\r\n') }))]) {
      expect(() => attachCompleteLuaExamples([target()], manifest(), invalid, source)).toThrow()
    }
  })

  it('rejects unknown and duplicate API targets', () => {
    expect(() => attachCompleteLuaExamples([], manifest(), files, source)).toThrow(/resolve once/)
    const value = manifest()
    value.examples[0].symbols.push('libtmux.Runtime:connect')
    expect(() => attachCompleteLuaExamples([target()], value, files, source)).toThrow(/duplicate API target/)
  })

  it('rejects unsafe paths and absent runtime or output contracts', () => {
    for (const mutate of [
      (value: LuaExampleManifest) => { value.examples[0].file = '../../connect.lua' },
      (value: LuaExampleManifest) => { value.setup.lua = 'latest' },
      (value: LuaExampleManifest) => { value.setup.luv = 'latest' },
      (value: LuaExampleManifest) => { value.examples[0].min_tmux = 'current' },
      (value: LuaExampleManifest) => { value.examples[0].stdout = '' },
      (value: LuaExampleManifest) => { value.examples[0].description = '' },
    ]) {
      const value = manifest()
      mutate(value)
      expect(() => attachCompleteLuaExamples([target()], value, files, source)).toThrow()
    }
    expect(() => attachCompleteLuaExamples([target()], manifest(), files, { ...source, revision: 'main' }))
      .toThrow(/full revision/)
    expect(() => attachCompleteLuaExamples([target()], manifest(), files, { ...source, repository: 'other/repo' }))
      .toThrow(/Lua repository/)
  })

  it('requires exactly one complete file at the supported launcher path', () => {
    for (const payload of [files, [...releaseFiles, { path: launcherPath, content: launcher }]]) {
      expect(() => attachCompleteLuaExamples([target()], releaseManifest(), payload, source))
        .toThrow(/resolve once: examples\/api\/run\.sh/)
    }
    const badLineEndings = [...files, { path: launcherPath, content: launcher.replaceAll('\n', '\r\n') }]
    expect(() => attachCompleteLuaExamples([target()], releaseManifest(), badLineEndings, source))
      .toThrow(/complete LF bytes: examples\/api\/run\.sh/)
    for (const path of ['../run.sh', 'examples/api/other.sh', '']) {
      expect(() => attachCompleteLuaExamples([target()], releaseManifest(path), releaseFiles, source))
        .toThrow(/unexpected launcher path/)
    }
    expect(() => attachCompleteLuaExamples([target()], releaseManifest(), releaseFiles, { ...source, releaseRock: 'scm-1' }))
      .toThrow(/numbered rock argument/)
  })
})
