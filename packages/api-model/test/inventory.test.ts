import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { inventoryType, parseTargetCatalog, readInventory, writeInventoryEntries, writeTargetCatalog, type InventoryEntry } from '../src/inventory.ts'
import { compatibilityEntries, targetEntries, targetKey, type InventoryTarget } from '../src/targets.ts'
import type { ApiSymbol } from '../src/model.ts'

const entry: InventoryEntry = { name: 'sample', type: 'std:label', priority: 1, uri: 'guide/#sample', dispname: 'Example' }
const options = { project: 'libtmux', version: 'test' }
const target: InventoryTarget = { scope: 'cxx', product: 'core', category: 'api', identity: 'libtmux::Pane', display: 'Pane', href: '/pr-42/en/cxx/v0.1.0/reference/pane/#Pane', version: 'v0.1.0' }

describe('inventory records', () => {
  it('is byte-stable regardless of collection order and preserves spaces in option names', () => {
    const option = { ...entry, name: 'tmux-workspace load --detached', type: 'std:cmdoption' }
    const first = writeInventoryEntries([entry, option], options)
    expect(first).toEqual(writeInventoryEntries([option, entry], options))
    expect(readInventory(first).entries.map((entry) => entry.name)).toContain(option.name)
  })
  it('escapes a literal terminal dollar instead of letting Sphinx substitute a name', () => {
    const result = readInventory(writeInventoryEntries([{ ...entry, uri: 'guide/#literal$' }], options))
    expect(result.entries[0].uri).toBe('guide/#literal%24')
  })
  it('represents the mapping root with an empty URI', () => {
    const result = readInventory(writeInventoryEntries([{ ...entry, uri: '' }], options))
    expect(result.entries[0].uri).toBe('')
    expect(result.entries[0].dispname).toBe('Example')
  })
  it.each(['', '   '])('keeps a record whose display text is %j', (dispname) => {
    const result = readInventory(writeInventoryEntries([{ ...entry, dispname }], options))
    expect(result.entries).toHaveLength(1)
    expect(result.entries[0].dispname).toBe(entry.name)
  })
  it.each(['cpp:struct', 'cpp:var', 'cpp:namespace', 'rs:struct', 'mcp:tool', 'py:label'])('rejects the unregistered type %s', (type) => {
    expect(() => writeInventoryEntries([{ ...entry, type }], options)).toThrow('unsupported object type')
  })
  it('rejects duplicate records and standard-role case collisions', () => {
    expect(() => writeInventoryEntries([entry, entry], options)).toThrow('duplicate reference')
    expect(() => writeInventoryEntries([entry, { ...entry, name: 'Sample' }], options)).toThrow('duplicate reference')
  })
  it('maps C++ declaration kinds to object types rather than role names', () => {
    const symbol = (kind: ApiSymbol['kind']) => ({ kind, modifiers: [] }) as unknown as ApiSymbol
    expect(inventoryType(symbol('struct'), 'cxx')).toBe('cpp:class')
    expect(inventoryType(symbol('constant'), 'cxx')).toBe('cpp:member')
    expect(inventoryType(symbol('constant'), 'cxx', 'enum')).toBe('cpp:enumerator')
    expect(inventoryType(symbol('module'), 'cxx')).toBe('std:label')
    expect(inventoryType(symbol('trait'), 'rs')).toBe('std:label')
  })
})

describe('durable portable references', () => {
  it('preserves unambiguous C spellings in legacy inventories without choosing a file-local duplicate', () => {
    const named = { ...target, scope: 'tmux@latest', identity: 'c:function:global', native: [{ type: 'c:function', name: 'global' }], legacy: [{ type: 'c:function', name: 'c:function:global' }] }
    const local = { ...named, identity: 'file:local', native: [{ type: 'c:function', name: 'local' }], legacy: [{ type: 'c:function', name: 'file:local' }], href: named.href + '-local' }
    const other = { ...local, identity: 'other:local', legacy: [{ type: 'c:function', name: 'other:local' }], href: named.href + '-other' }
    const names = compatibilityEntries([named, local, other], '/pr-42/en/').map((entry) => entry.name)
    expect(names).toEqual(['c:function:global', 'global', 'file:local', 'other:local'])
  })
  it('preserves case, separators, literal percent escapes, and Unicode under lowercase processing', () => {
    const keys = ['Pane', 'pane', '%50ane', 'p:ane', 'p%3aane', 'Päne', 'päne'].map((identity) => targetKey({ ...target, identity }))
    expect(new Set(keys.map((key) => key.toLowerCase())).size).toBe(keys.length)
    expect(targetKey(target)).toBe('cxx:core:api:libtmux%3a%3a%50ane')
  })
  it('separates identity and display from the current page URL', () => {
    const moved = { ...target, display: 'A new title', href: '/pr-42/en/cxx/v0.1.0/new-page/#retained' }
    expect(targetKey(moved)).toBe(targetKey(target))
    expect(targetEntries([moved], '/pr-42/en/')[0].uri).toBe('cxx/v0.1.0/new-page/#retained')
  })
  it('normalizes glossary aliases for the case-insensitive standard term role', () => {
    const entries = targetEntries([{ ...target, native: [{ type: 'std:term', name: 'Blocking Call' }] }], '/pr-42/en/', true)
    expect(entries.filter((entry) => entry.type === 'std:term').map((entry) => entry.name)).toEqual(['cxx:core:blocking call', 'cxx:blocking call', 'blocking call'])
  })
  it('exports canonical program option names alongside explicit human names', () => {
    const option = { ...target, scope: 'py', product: 'workspace', native: [{ type: 'std:cmdoption', name: 'tmuxp load --append' }] }
    const names = targetEntries([option], '/pr-42/en/', true).filter((entry) => entry.type === 'std:cmdoption').map((entry) => entry.name)
    expect(names).toEqual(expect.arrayContaining([
      'py:workspace:tmuxp load --append', 'tmuxp load --append',
      'py:workspace:tmuxp-load.--append', 'py:tmuxp-load.--append', 'tmuxp-load.--append',
    ]))
  })
  it('does not choose between commands whose Sphinx program names collide', () => {
    const spaced = { ...target, native: [{ type: 'std:cmdoption', name: 'tmuxp load --append' }] }
    const dashed = { ...spaced, identity: 'other-command', href: target.href + '-other', native: [{ type: 'std:cmdoption', name: 'tmuxp-load --append' }] }
    const names = targetEntries([spaced, dashed], '/pr-42/en/', true).filter((entry) => entry.type === 'std:cmdoption').map((entry) => entry.name)
    expect(names).toEqual(expect.arrayContaining(['tmuxp load --append', 'tmuxp-load --append']))
    for (const name of ['cxx:core:tmuxp-load.--append', 'cxx:tmuxp-load.--append', 'tmuxp-load.--append']) expect(names).not.toContain(name)
  })
  it('keeps unqualified options and existing canonical names unchanged', () => {
    const names = targetEntries([{ ...target, native: [
      { type: 'std:cmdoption', name: '--help' },
      { type: 'std:cmdoption', name: 'tmuxp-load.--append' },
    ] }], '/pr-42/en/', true).filter((entry) => entry.type === 'std:cmdoption').map((entry) => entry.name)
    expect(names).toHaveLength(6)
    expect(names).toEqual(expect.arrayContaining(['--help', 'tmuxp-load.--append']))
  })
  it('rejects a target escaping the configured preview or mapping scope', () => {
    expect(() => targetEntries([target], '/en/')).toThrow('escapes')
    expect(() => targetEntries([target], '/pr-42/en/cxx/latest/')).toThrow('escapes')
  })
  it('retains qualified native aliases when short names are ambiguous across products', () => {
    const core = { ...target, native: [{ type: 'cpp:class', name: 'Pane' }] }
    const workspace = { ...core, product: 'workspace', href: core.href.replace('reference/', 'workspace/reference/') }
    const names = targetEntries([core, workspace], '/pr-42/en/cxx/v0.1.0/', true).filter((entry) => entry.type === 'cpp:class').map((entry) => entry.name)
    expect(names).toEqual(['cxx:core:Pane', 'cxx:workspace:Pane'])
  })
})

describe('target catalogs', () => {
  it('are written with the bytes JSON.stringify gives them, past the size of one write', () => {
    const directory = mkdtempSync(join(tmpdir(), 'target-catalog-'))
    try {
      const header = { schema: 1, base: '/en/', defaults: { rs: 'latest' }, coverage: { inputs: [{ port: 'rs' }], missing: [] } }
      // About 6 MB of targets, so the writer flushes more than once.
      const targets = Array.from({ length: 40_000 }, (_, index) => ({ key: `rs:latest:${index}`, href: `/en/rs/latest/reference/${'x'.repeat(100)}-${index}/`, aliases: ['é', '"quoted"'] }))
      for (const [name, contents] of [['full', targets], ['empty', []]] as const) {
        const file = join(directory, `${name}.json`)
        writeTargetCatalog(file, header, contents)
        expect(readFileSync(file, 'utf8')).toBe(`${JSON.stringify({ ...header, targets: contents })}\n`)
      }
      const bare = join(directory, 'bare.json')
      writeTargetCatalog(bare, {}, targets.slice(0, 2))
      expect(readFileSync(bare, 'utf8')).toBe(`${JSON.stringify({ targets: targets.slice(0, 2) })}\n`)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
  it('are read back a target at a time, keeping only the targets asked for', () => {
    const directory = mkdtempSync(join(tmpdir(), 'target-catalog-'))
    try {
      const header = { schema: 1, base: '/en/', coverage: { inputs: [{ catalog: '/en/rs/latest/targets.json' }] } }
      // Strings that hold the delimiters the reader counts, an escaped quote and multi-byte characters.
      const awkward = { scope: 'site', key: 'site:"targets":[', aliases: ['{[', '\\', ']}', 'é', '\u2028'], native: [{ type: 'std:label' }] }
      const targets = [awkward, ...Array.from({ length: 3 }, (_, index) => ({ scope: 'rs', key: `rs:latest:${index}` }))]
      for (const [name, head, contents] of [['header', header, targets], ['bare', {}, targets], ['empty', header, []]] as const) {
        const file = join(directory, `${name}.json`)
        writeTargetCatalog(file, head, contents)
        expect(parseTargetCatalog(readFileSync(file))).toEqual({ ...head, targets: contents })
        expect(parseTargetCatalog(readFileSync(file), (target) => target.scope === 'site')).toEqual({ ...head, targets: contents.filter((target) => target.scope === 'site') })
      }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
  it('never decode the whole catalog at once', () => {
    const directory = mkdtempSync(join(tmpdir(), 'target-catalog-'))
    const decode = vi.spyOn(Buffer.prototype, 'toString')
    try {
      const file = join(directory, 'targets.json')
      writeTargetCatalog(file, { schema: 1 }, Array.from({ length: 50 }, (_, index) => ({ scope: 'rs', key: `rs:latest:${index}` })))
      const bytes = readFileSync(file)
      decode.mockClear()
      expect(parseTargetCatalog(bytes).targets).toHaveLength(50)
      const longest = Math.max(...decode.mock.contexts.map((buffer) => (buffer as Buffer).length))
      expect(longest).toBeLessThan(bytes.length / 10)
    } finally {
      decode.mockRestore()
      rmSync(directory, { recursive: true, force: true })
    }
  })
  it.each([
    ['pretty-printed', JSON.stringify({ schema: 1, targets: [{ key: 'a' }] }, null, 2)],
    ['targets first', '{"targets":[{"key":"a"}],"schema":1}'],
    ['targets between header members', '{"base":"/en/","targets":[{"key":"a"}],"version":"latest"}'],
    ['a nested targets key first', '{"h":{"targets":[1]},"targets":[{"key":"a"}]}'],
    ['the key text inside a header string', '{"x\\"targets":[1],"targets":[{"key":"a"}]}'],
  ])('parse a catalog laid out with %s exactly as JSON.parse does', (_, text) => {
    expect(parseTargetCatalog(Buffer.from(text))).toEqual(JSON.parse(text))
  })
  it('read a catalog without targets as having none', () => {
    expect(parseTargetCatalog(Buffer.from('{"schema":1}'))).toEqual({ schema: 1, targets: [] })
  })
  it.each([
    ['an object', '{"targets":{"key":"a"}}'],
    ['a string', '{"targets":"abc"}'],
    ['scalar elements', '{"targets":[1,{"key":"a"}]}'],
    ['a null element', '{"targets":[{"key":"a"},null]}'],
    ['an array element', '{"targets":[[{"key":"a"}]]}'],
    ['null', '{"targets":null}'],
  ])('reject targets that are %s', (_, text) => {
    expect(() => parseTargetCatalog(Buffer.from(text))).toThrow(new TypeError('Target catalog: targets is not an array of objects'))
  })
  it.each([['null'], ['5'], ['true'], ['"targets"'], ['[{"key":"a"}]']])('reject a catalog that is %s rather than an object', (text) => {
    expect(() => parseTargetCatalog(Buffer.from(text))).toThrow(new TypeError('Target catalog: the catalog is not a JSON object'))
  })
  it.each([
    ['a missing comma between targets', '{"targets":[{"key":"a"}{"key":"b"}]}'],
    ['text between targets', '{"targets":[{"key":"a"} junk ,{"key":"b"}]}'],
    ['a missing comma before the key', '{"schema":1 "targets":[{"key":"a"}]}'],
    ['a comma opening the header', '{,"targets":[{"key":"a"}]}'],
    ['a spaced comma opening the header', '{ ,"targets":[{"key":"a"}]}'],
    ['a trailing comma', '{"targets":[{"key":"a"},]}'],
    ['no closing brackets', '{"targets":[{"key":"a"}'],
    ['a trailing no-break space', '{"targets":[{"key":"a"}]}\u00a0'],
  ])('reject a catalog with %s, as JSON.parse does', (_, text) => {
    expect(() => JSON.parse(text)).toThrow(SyntaxError)
    expect(() => parseTargetCatalog(Buffer.from(text))).toThrow(SyntaxError)
  })
  it('name the byte where an invalid target starts', () => {
    expect(() => parseTargetCatalog(Buffer.from('{"schema":1,"targets":[{"key":"a"},{"key":}]}'))).toThrow(/invalid target at byte 35/)
  })
})
