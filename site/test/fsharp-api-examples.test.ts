import type { ApiModel } from '@libtmux/api-model'
import { compareTmuxVersions } from '@libtmux/api-model/tmux-capabilities'
import { createHash } from 'node:crypto'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { describe, expect, it } from 'vitest'
import data from '../src/data/api/fsharp.json'
import receipt from './fixtures/api-examples.json'
import { symbolMarkdown } from '../src/lib/symbol-markdown'

const model = data as unknown as ApiModel
const examples = receipt.examples.filter((example) => example.port === 'fsharp')
const hash = (code: string) => createHash('sha256').update(code).digest('hex')
const VERIFIED = [...new Set(examples.flatMap((example) => example.tmuxVersions))]

describe('verified complete F# API programs', () => {
  it('covers all native targets while retaining separate programs on shared lookup pages', () => {
    expect(examples).toHaveLength(63)
    expect(new Set(examples.map((example) => 'sourceProgramId' in example && example.sourceProgramId)).size).toBe(14)
    expect(new Set(examples.map((example) => example.page)).size).toBe(57)
    const covered = model.symbols.filter((symbol) => symbol.doc?.examples?.some(
      (block) => block.sourceUrl?.includes('/examples/LibTmux.FSharp.Examples/Programs/'))).map((symbol) => symbol.id)
    expect([...new Set(examples.map((example) => example.symbol))].sort()).toEqual(covered.sort())
  })

  it.each(examples)('keeps complete $sourceProgramId bytes on $symbol in Markdown and copy payloads', (example) => {
    if (!('sourceProgramId' in example) || typeof example.sourceProgramId !== 'string' ||
        !('sourceCompilerId' in example) || typeof example.sourceCompilerId !== 'string' ||
        !('consoleBlocks' in example) || !example.consoleBlocks) {
      throw new Error(`${example.symbol}: missing source program receipt`)
    }
    const symbols = model.symbols.filter((symbol) => symbol.id === example.symbol)
    expect(symbols).toHaveLength(1)
    const symbol = symbols[0]
    const blocks = symbol.doc?.examples ?? []
    const markdown = symbolMarkdown({ model, symbol })
    const exported = fromMarkdown(markdown).children.filter((node) => node.type === 'code')
    expect(symbol.source.revision).toBe(example.sourceRevision)
    expect(example.page).toBe(`ports/fsharp/reference/${symbol.slug}`)
    expect(example.sourceCompilerId.slice(2).replace(/\(.*$/, '').replace(/`{1,2}\d+$/, '')).toBe(symbol.id)
    expect(example.files).toHaveLength(2)
    for (const file of example.files) {
      const label = `${example.symbol}/${file.name}`
      if (!('clipboardSha256' in file) || !('sourceFile' in file) || !('path' in file)) {
        throw new Error(`${label}: incomplete source file receipt`)
      }
      const block = blocks[file.block]
      expect(hash(block.code), `${example.symbol}/${file.path}`).toBe(file.sha256)
      expect(hash(block.code.replace(/\n$/, ''))).toBe(file.clipboardSha256)
      expect(exported.some((entry) => hash(entry.value + '\n') === file.sha256)).toBe(true)
      expect(block.sourceUrl).toBe(`https://github.com/${model.repo}/blob/${example.sourceRevision}/${file.sourceFile}`)
      expect(markdown).toContain(`[Source example](${block.sourceUrl}).`)
      expect(block.intro).toContain(file.path)
      for (const line of block.code.split('\n').filter((line) => /^\s*\/\//.test(line))) {
        expect(line.length).toBeLessThanOrEqual(100)
      }
    }
    expect(example.consoleBlocks.map((index) => blocks[index].code.replace(/^\$ /gm, '').trim()))
      .toEqual(example.shellRecipe)
    expect(example.shellRecipe).toEqual([
      'dotnet build Example.fsproj --configuration Release && \\\n' +
      '  dotnet bin/Release/net10.0/Example.dll && \\\n  dotnet bin/Release/net11.0/Example.dll'])
    const output = blocks[example.consoleBlocks.at(-1)! + 1].code.trimEnd().split('\n')
    expect(example.expectedOutputs.at(-1)).toEqual([...output, ...output])
    for (const index of example.consoleBlocks) {
      expect(blocks[index].lang).toBe('console')
      expect(exported.some((entry) => entry.value + '\n' === blocks[index].code)).toBe(true)
    }
    // The page promises tmux from the release it states; the program passed on each verified release from there.
    const floor = /with tmux (\S+) or newer,/.exec(blocks[example.files[0].block].intro ?? '')?.[1]
    expect(floor, `${example.symbol}: stated tmux floor`).toBeDefined()
    expect(VERIFIED.filter((release) => compareTmuxVersions(release, floor!) >= 0)
      .filter((release) => !example.tmuxVersions.includes(release)), `${example.sourceProgramId} from tmux ${floor}`).toEqual([])
    const program = blocks[example.files[1].block]
    expect(program.lang).toBe('fsharp')
    // Each program owns a private server, through the F# module since 0.1.4.
    expect(program.code).toMatch(/use! owned = .*Server\.createOwned token/)
    expect(program.code).toContain('runAsync().GetAwaiter().GetResult()')
  })
})
