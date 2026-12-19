import type { ApiModel } from '@libtmux/api-model'
import { createHash } from 'node:crypto'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { describe, expect, it } from 'vitest'
import data from '../src/data/api/csharp.json'
import receipt from './fixtures/api-examples.json'
import { symbolMarkdown } from '../src/lib/symbol-markdown'

const model = data as unknown as ApiModel
const examples = receipt.examples.filter((example) => example.port === 'csharp')
const hash = (code: string) => createHash('sha256').update(code).digest('hex')
/**
 * Two comment lines of the released v0.1.2 programs run past the 100-column example limit. They are in the
 * released InputCapture and ServerQueries programs and cannot change here, so the limit is waived for each
 * line, at that length, in that program at that source revision. Any other wide comment, a change to a
 * waived line's text or length, or a new pin is checked again.
 */
const WAIVED = [
  {
    programId: 'csharp-InputCapture',
    sourceFile: 'examples/LibTmux.Examples/Programs/InputCapture.cs',
    revision: '43a15f53c12fcde92760f196a5c3c96829a60954',
    line: '// PS1 rides on the command because a non-interactive bash default-shell drops it from the environment.',
    length: 103,
  },
  {
    programId: 'csharp-ServerQueries',
    sourceFile: 'examples/LibTmux.Examples/Programs/ServerQueries.cs',
    revision: '43a15f53c12fcde92760f196a5c3c96829a60954',
    line: '// tmux reports the shell that starts a pane until the shell has become cat. Echo goes off before the',
    length: 101,
  },
]
const commentLines = (code: string) => code.split('\n').filter((line) => /^\s*\/\//.test(line))
/** The comment lines of a displayed program that are wider than an example comment may be. */
const tooWide = (code: string, programId: string, revision: string) => commentLines(code).filter((line) =>
  line.length > 100 && !WAIVED.some((waived) => programId === waived.programId && revision === waived.revision
    && line === waived.line && line.length === waived.length))

describe('verified complete C# API programs', () => {
  it('covers all native targets while grouping native overloads onto their existing pages', () => {
    expect(examples).toHaveLength(29)
    expect(new Set(examples.map((example) => 'sourceProgramId' in example && example.sourceProgramId)).size).toBe(7)
    expect(new Set(examples.map((example) => example.page)).size).toBe(29)
    const covered = model.symbols.filter((symbol) => symbol.doc?.examples?.some(
      (block) => block.sourceUrl?.includes('/examples/LibTmux.Examples/Programs/'))).map((symbol) => symbol.id)
    expect([...new Set(examples.map((example) => example.symbol))].sort()).toEqual(covered.sort())
    const targets = examples.flatMap((example) => 'sourceCompilerIds' in example ? example.sourceCompilerIds : [])
    expect(targets).toHaveLength(32)
    expect(new Set(targets).size).toBe(32)
  })

  it.each(examples)('keeps complete $sourceProgramId bytes on $symbol in Markdown and copy payloads', (example) => {
    if (!('sourceProgramId' in example) || typeof example.sourceProgramId !== 'string' ||
        !('sourceCompilerIds' in example) || !Array.isArray(example.sourceCompilerIds) ||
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
    expect(example.page).toBe(`ports/csharp/reference/${symbol.slug}`)
    for (const target of example.sourceCompilerIds) {
      expect(target.slice(2).replace(/\(.*$/, '').replace(/`{1,2}\d+/g, '')).toBe(symbol.id)
    }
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
      expect(tooWide(block.code, example.sourceProgramId, example.sourceRevision), `${example.symbol}/${file.path}`).toEqual([])
    }
    expect(example.consoleBlocks.map((index) => blocks[index].code.replace(/^\$ /gm, '').trim()))
      .toEqual(example.shellRecipe)
    expect(example.shellRecipe).toEqual([
      'dotnet build Example.csproj --configuration Release && \\\n' +
      '  dotnet bin/Release/net8.0/Example.dll && \\\n  dotnet bin/Release/net10.0/Example.dll'])
    const output = blocks[example.consoleBlocks.at(-1)! + 1].code.trimEnd().split('\n')
    expect(example.expectedOutputs.at(-1)).toEqual([...output, ...output])
    for (const index of example.consoleBlocks) {
      expect(blocks[index].lang).toBe('console')
      expect(exported.some((entry) => entry.value + '\n' === blocks[index].code)).toBe(true)
    }
    const program = blocks[example.files[1].block]
    expect(program.lang).toBe('csharp')
    expect(program.code).toContain('Server.CreateOwnedAsync')
    expect(program.code).toContain('await using')
    expect(program.code).toContain('using System;')
    expect(program.code).toContain('CancellationTokenSource')
  })

  it('waives the two released comment lines and nothing else', () => {
    const displayed = examples.flatMap((example) => example.files.map((file) => ({
      programId: 'sourceProgramId' in example ? example.sourceProgramId : '',
      sourceFile: 'sourceFile' in file ? file.sourceFile : '',
      revision: example.sourceRevision,
      code: (model.symbols.find((symbol) => symbol.id === example.symbol)?.doc?.examples ?? [])[file.block]?.code ?? '',
    })))
    // Each waiver is still needed: its line is displayed, in its program's file, and they are the only lines over the limit.
    const wide = displayed.flatMap((entry) => commentLines(entry.code).filter((line) => line.length > 100)
      .map((line) => ({ programId: entry.programId, sourceFile: entry.sourceFile, revision: entry.revision, line, length: line.length })))
    expect(wide.length).toBeGreaterThan(0)
    expect(new Set(wide.map((entry) => JSON.stringify(entry)))).toEqual(new Set(WAIVED.map((entry) => JSON.stringify(entry))))
    for (const waived of WAIVED) {
      expect(waived.line).toHaveLength(waived.length)

      // A second wide comment in the same program at the same revision fails, as does the waived line
      // anywhere else, at another revision, or at another length.
      const second = `// ${'x'.repeat(98)}`
      expect(second).toHaveLength(101)
      const code = `${waived.line}\n${second}\n`
      expect(tooWide(code, waived.programId, waived.revision)).toEqual([second])
      expect(tooWide(code, 'csharp-ServerListings', waived.revision)).toEqual([waived.line, second])
      expect(tooWide(code, waived.programId, '1'.repeat(40))).toEqual([waived.line, second])
      expect(tooWide(`${waived.line}.\n`, waived.programId, waived.revision)).toEqual([`${waived.line}.`])
      expect(tooWide(`  ${waived.line}\n`, waived.programId, waived.revision)).toEqual([`  ${waived.line}`])
    }
    // One program's waiver does not cover the other program's line.
    expect(tooWide(`${WAIVED[1]!.line}\n`, WAIVED[0]!.programId, WAIVED[0]!.revision)).toEqual([WAIVED[1]!.line])
    expect(tooWide(`${WAIVED[0]!.line}\n`, WAIVED[1]!.programId, WAIVED[1]!.revision)).toEqual([WAIVED[0]!.line])
    // Control: a comment within the limit is not reported.
    expect(tooWide(`// ${'x'.repeat(97)}\n`, 'csharp-ServerQueries', WAIVED[0]!.revision)).toEqual([])
  })
})
