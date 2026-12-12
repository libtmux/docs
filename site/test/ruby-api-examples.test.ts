import { HELD_RUBY_PROGRAMS, type ApiModel } from '@libtmux/api-model'
import { createHash } from 'node:crypto'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { describe, expect, it } from 'vitest'
import ruby from '../src/data/api/ruby.json'
import sources from '../src/data/example-sources.json'
import receipt from './fixtures/api-examples.json'
import { symbolMarkdown } from '../src/lib/symbol-markdown'

const model = ruby as unknown as ApiModel
const examples = receipt.examples.filter((example) => example.port === 'ruby')
const hash = (code: string) => createHash('sha256').update(code).digest('hex')
// Every other program owns a private server; these read a catalog, or run one program on a terminal of its own.
const serverless = new Set(['examples/api/option_catalog.rb', 'examples/api/owned_program.rb'])

describe('verified complete Ruby API programs', () => {
  it('covers every declared example target without changing public identities', () => {
    const targets = model.symbols.filter((symbol) => symbol.doc?.examples?.length)
    expect(examples.map((example) => example.symbol).sort()).toEqual(targets.map((symbol) => symbol.id).sort())
    // Each target's second block links its source file; the receipt must name the same files.
    const sourceFiles = (files: string[]) => [...new Set(files)].sort()
    expect(sourceFiles(examples.map((example) => example.sourceFile)))
      .toEqual(sourceFiles(targets.map((symbol) => symbol.doc!.examples![1]!.sourceUrl!.replace(/^.*\/blob\/[0-9a-f]{40}\//, ''))))
  })

  it.each(examples)('preserves the executed $symbol files, setup, and expected output', (example) => {
    const symbols = model.symbols.filter((symbol) => symbol.id === example.symbol)
    expect(symbols).toHaveLength(1)
    const symbol = symbols[0]
    const blocks = symbol.doc?.examples ?? []
    const markdown = symbolMarkdown({ model, symbol })
    const exported = fromMarkdown(markdown).children.filter((node) => node.type === 'code')
    expect(symbol.source.revision).toBe(example.sourceRevision)
    expect(symbol.publicId).toBe(example.symbol)
    expect(blocks).toHaveLength(4)
    for (const file of example.files) {
      if (!('clipboardSha256' in file)) {
        throw new Error(`Missing Ruby clipboard hash: ${example.symbol}/${file.name}`)
      }
      const code = blocks[file.block].code
      expect(hash(code), `${example.symbol}/${file.name}`).toBe(file.sha256)
      expect(exported.some((block) => hash(block.value + '\n') === file.sha256),
        `${example.symbol}/${file.name} Markdown`).toBe(true)
      expect(hash(code.replace(/\n$/, ''))).toBe(file.clipboardSha256)
    }
    expect(blocks.filter((block) => block.lang === 'console')
      .map((block) => block.code.replace(/^\$ /gm, '').trim())).toEqual(example.shellRecipe)
    expect(blocks[1].sourceUrl).toBe(`https://github.com/${model.repo}/blob/${example.sourceRevision}/${example.sourceFile}`)
    expect(markdown).toContain(`[Source example](${blocks[1].sourceUrl}).`)
    expect(blocks[1].code).toContain('require "libtmux"')
    if (!serverless.has(example.sourceFile)) expect(blocks[1].code).toContain('LibTmux::Server.start do')
    if (example.sourceFile === 'examples/api/capture.rb') {
      expect(blocks[1].code).toContain('raise "CLI exited with status #{status}" unless status == 0')
      expect(blocks[1].code).toContain('raise "CLI did not greet Ada" unless greeting')
    }
    expect(blocks[1].code).not.toContain('require_relative')
    expect(blocks[3].code.split('\n').slice(0, -1)).toEqual(example.expectedOutputs.at(-1))
    expect(blocks[0].code).toMatch(/^source "https:\/\/rubygems\.org"\n\ngem "libtmux[\w-]*", "\d[^"]*"\n$/)
    for (const line of blocks[1].code.split('\n').filter((line) => /^\s*#/.test(line))) {
      expect(line.length).toBeLessThanOrEqual(100)
    }
  })
})

describe('the Ruby programs on their pages', () => {
  const cache = sources as Record<string, { revision: string, content: string }>
  const manifest = cache['ruby:examples/manifest.json']!
  const capabilities = cache['ruby:capabilities.json']!
  const catalog = JSON.parse(capabilities.content) as { floor: { minimum: string }, capabilities: { id: string, since: string }[] }
  const parsed = JSON.parse(manifest.content) as {
    version: number
    programs: { path: string, api?: { symbols: string[], capabilities?: string[], minimum_tmux?: string } }[]
  }
  const selected = parsed.programs.filter((program) => program.api)
  const attached = model.symbols.flatMap((symbol) => (symbol.doc?.examples ?? []).flatMap((block) =>
    block.sourceUrl ? [{ id: symbol.id, path: block.sourceUrl.replace(/^.*\/blob\/[0-9a-f]{40}\//, ''), intro: symbol.doc!.examples![0]!.intro! }] : []))
  const held = Object.keys(HELD_RUBY_PROGRAMS)
  const release = (path: string) => {
    const api = selected.find((program) => program.path === path)!.api!
    const minimums = (api.capabilities ?? []).map((id) => {
      const capability = catalog.capabilities.find((entry) => entry.id === id)
      expect(capability, id).toBeDefined()
      return capability!.since
    })
    minimums.push(catalog.floor.minimum)
    if (api.minimum_tmux) minimums.push(api.minimum_tmux)
    return minimums.sort((left, right) => left.localeCompare(right, 'en', { numeric: true })).at(-1)!
  }

  it('are selected by a version 2 manifest with tmux requirements', () => {
    expect(manifest.revision).toBe(model.revision)
    expect(capabilities.revision).toBe(model.revision)
    expect(parsed.version).toBe(2)
    expect(held.filter((path) => !selected.some((program) => program.path === path)), 'a hold for a program that is gone').toEqual([])
    for (const path of ['examples/api/async_control.rb', 'examples/api/control.rb']) expect(release(path)).toBe('3.7')
    expect(release('examples/api/capture.rb')).toBe('3.6')
  })

  it('are shown on every page they document', () => {
    const shown = (path: string) => attached.filter((entry) => entry.path === path).map((entry) => entry.id).sort()
    for (const path of held) {
      const wanted = selected.find((program) => program.path === path)!.api!.symbols.slice().sort()
      expect(shown(path), path).toEqual(wanted)
    }
  })

  it('attach every selected program and state its minimum tmux release', () => {
    const wanted = selected.flatMap((program) => program.api!.symbols.map((id) => `${id} ${program.path}`)).sort()
    expect(attached.map(({ id, path }) => `${id} ${path}`).sort()).toEqual(wanted)
    for (const { id, path, intro } of attached) expect(intro, `${id} ${path}`).toContain(`and tmux ${release(path)} or newer, on Unix`)
  })

  it('have a receipt for their minimum tmux release and tmux 3.7c', () => {
    for (const example of examples) expect(example.tmuxVersions, example.symbol).toEqual([release(example.sourceFile), '3.7c'])
    expect(examples.filter((example) => example.sourceFile === 'examples/api/workspace_apply.rb').map((example) => example.verificationScope))
      .not.toContainEqual(expect.stringMatching(/^Not verified/))
  })
})
