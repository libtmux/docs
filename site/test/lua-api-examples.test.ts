import type { ApiModel } from '@libtmux/api-model'
import { createHash } from 'node:crypto'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { describe, expect, it } from 'vitest'
import lua from '../src/data/api/lua.json'
import receipt from './fixtures/api-examples.json'
import { symbolMarkdown } from '../src/lib/symbol-markdown'

const model = lua as unknown as ApiModel
const examples = receipt.examples.filter((example) => example.port === 'lua')
type Receipt = (typeof examples)[number]
const hash = (code: string) => createHash('sha256').update(code).digest('hex')

/** The symbols the model shows a complete program for: the targets the receipts must cover, one each. */
const targets = model.symbols.filter((symbol) => symbol.doc?.examples?.length)

/** The program blocks of a symbol's examples, by index, as `index path sha256`. */
const programBlocks = (symbol: (typeof targets)[number]) => (symbol.doc?.examples ?? [])
  .flatMap((block, index) => (block.sourcePath ? [`${index} ${block.sourcePath} ${hash(block.code)}`] : []))

/**
 * How the receipts disagree with the model: a target with no receipt or several, a receipt for a symbol the model
 * shows no program for, or a receipt whose files are not the target's program blocks at the indices it records.
 */
function receiptProblems(receipts: Receipt[]): string[] {
  const problems: string[] = []
  const bySymbol = Map.groupBy(receipts, (example) => example.symbol)
  for (const symbol of targets) {
    const own = bySymbol.get(symbol.id) ?? []
    if (own.length !== 1) {
      problems.push(`${symbol.id}: ${own.length} receipts`)
      continue
    }
    const recorded = own[0].files
      .map((file) => `${file.block} ${'sourceFile' in file ? file.sourceFile : ''} ${file.sha256}`).sort()
    const shown = programBlocks(symbol).sort()
    if (recorded.join('\n') !== shown.join('\n')) {
      problems.push(`${symbol.id}: receipt files ${JSON.stringify(recorded)}, model programs ${JSON.stringify(shown)}`)
    }
  }
  for (const symbol of bySymbol.keys()) {
    if (!targets.some((target) => target.id === symbol)) problems.push(`${symbol}: no program in the model`)
  }
  return problems
}

describe('verified complete Lua API programs', () => {
  it('attaches each source program to every native API target the model shows it on', () => {
    expect(targets.length).toBeGreaterThan(0)
    expect(receiptProblems(examples)).toEqual([])
    expect(examples).toHaveLength(targets.length)
    const programs = new Set(targets.flatMap(programBlocks).map((entry) => entry.split(' ')[1]))
    expect(new Set(examples.map((example) => example.sourceFile))).toEqual(programs)
    expect(new Set(examples.map((example) => example.symbol)).size).toBe(examples.length)
    expect(targets.map((symbol) => symbol.id).sort()).toEqual(examples.map((example) => example.symbol).sort())
  })

  it('fails the derived comparison for a dropped, extra, edited or moved receipt', () => {
    const [first, ...rest] = examples
    const edited = (change: (file: Receipt['files'][number]) => void) => {
      const copy = structuredClone(first)
      change(copy.files[0])
      return [copy, ...rest]
    }
    expect(receiptProblems(rest)).toEqual([`${first.symbol}: 0 receipts`])
    expect(receiptProblems([...examples, { ...first, symbol: 'libtmux.Missing:example' }]))
      .toEqual(['libtmux.Missing:example: no program in the model'])
    expect(receiptProblems([...examples, first])).toEqual([`${first.symbol}: 2 receipts`])
    expect(receiptProblems(edited((file) => { file.sha256 = hash('stale\n') }))).toHaveLength(1)
    expect(receiptProblems(edited((file) => { file.block += 1 }))).toHaveLength(1)
  })

  it.each(examples)('preserves the executed $symbol files and setup', (example) => {
    const symbols = model.symbols.filter((symbol) => symbol.id === example.symbol)
    expect(symbols).toHaveLength(1)
    const symbol = symbols[0]
    const blocks = symbol.doc?.examples ?? []
    const markdown = symbolMarkdown({ model, symbol })
    const exported = fromMarkdown(markdown).children.filter((node) => node.type === 'code')
    expect(symbol.source.revision).toBe(example.sourceRevision)
    expect(model.repo).toBe(example.sourceRepository)
    expect(example.page).toBe(`ports/lua/reference/${symbol.slug}`)
    // Setup, program, run, and expected output.
    expect(blocks.map((block) => block.lang)).toEqual(['console', 'lua', 'console', 'text'])
    expect(example.consoleBlocks).toEqual(blocks.flatMap((block, index) => (block.lang === 'console' ? [index] : [])))
    expect(example.files.map((file) => file.block)).toEqual(blocks.flatMap((block, index) => (block.sourcePath ? [index] : [])))
    for (const file of example.files) {
      if (!('clipboardSha256' in file) || !('sourceFile' in file)) {
        throw new Error(`${example.symbol}/${file.name}: Lua source receipt is incomplete`)
      }
      const block = blocks[file.block]
      expect(block.code.endsWith('\n') && !block.code.endsWith('\n\n')).toBe(true)
      expect(block.code).not.toContain('\r')
      expect(hash(block.code), `${example.symbol}/${file.name}`).toBe(file.sha256)
      expect(hash(block.code.slice(0, -1))).toBe(file.clipboardSha256)
      expect(exported.some((entry) => hash(entry.value + '\n') === file.sha256),
        `${example.symbol}/${file.name} Markdown`).toBe(true)
      expect(block.sourceUrl).toBe(`https://github.com/${model.repo}/blob/${example.sourceRevision}/${file.sourceFile}`)
      expect(markdown).toContain(`[Source example](${block.sourceUrl}).`)
      expect(block.intro).toContain(file.name)
      for (const line of block.code.split('\n').filter((line) => /^\s*(?:--|#)/.test(line))) {
        expect(line.length).toBeLessThanOrEqual(100)
      }
      // Each program runs on the luv adapter's loop and releases the tmux it holds: it stops the private server it
      // starts, lets a server scope stop its own, and closes a connection it keeps.
      expect(block.code).toContain('require("libtmux.runtime.luv")')
      expect(block.code).toMatch(/\b(?:adapter|luv)\.run\(/)
      if (block.code.includes(':start_server(')) expect(block.code).toMatch(/\bowned:stop\(\):await\(\)/)
      else expect(block.code).toContain(':with_server(')
      if (block.code.includes('local server = must(runtime:connect(')) expect(block.code).toContain('server:close():await()')
    }
    expect(blocks.filter((block) => block.lang === 'console')
      .map((block) => block.code.replace(/^\$ /gm, '').trim())).toEqual(example.shellRecipe)
    for (const index of example.consoleBlocks ?? []) {
      expect(exported.some((entry) => entry.value + '\n' === blocks[index].code)).toBe(true)
    }
  })
})
