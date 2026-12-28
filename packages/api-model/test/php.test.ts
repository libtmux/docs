import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { extractPhp } from '../src/languages/php.ts'
import { SymbolIndex } from '../src/link.ts'

const revision = '1'.repeat(40)
const repository = 'libtmux/libtmux-php'

/** The smallest export the adapter accepts: a class, a method that takes it, and a field with a row in the field guide. */
function fixture() {
  const sources: Record<string, string> = {
    'src/Server.php': '<?php\nfinal class Server\n{\n    public function pane(PaneId $target, ?int $limit = null): Pane\n}\n',
    'src/Query/PaneFields.php': '<?php\nfinal class PaneFields\n{\n    public static function title(): TextField\n}\n',
    'src/Format/Catalogue.php': '<?php\n',
    'examples/recipes.json': '{}\n',
    'docs/api.md': ['server', 'server-pane', 'panefields', 'panefields-title'].map((id) => `<a id="${id}"></a>\n`).join(''),
    'docs/fields.md': '<a id="field-pane-title"></a>\n',
  }
  const symbol = (id: string, kind: string, anchor: string, file: string, line: number, raw: string, more: object = {}) => ({
    id: `LibTmux\\${id}`, publicId: `LibTmux\\${id}`, name: id.split(/::|\\/).at(-1)!, kind, anchor, package: repository, product: 'core', modifiers: [] as string[],
    source: { file, line }, signatures: [{ raw, params: [] as { name: string }[], references: [] as { target: string; kind: string }[] }], ...more,
  })
  const pane = symbol('Server::pane', 'method', 'server-pane', 'src/Server.php', 4, 'public function pane(PaneId $target, ?int $limit = null): Pane', { parent: 'LibTmux\\Server' })
  pane.signatures[0]!.params = [{ name: 'target' }, { name: 'limit' }]
  pane.signatures[0]!.references = [{ target: 'LibTmux\\Server', kind: 'type' }]
  return {
    schema: 1, repository, revision, sources,
    exporter: { path: 'scripts/site/export.php', revision: '2'.repeat(40), sha256: '3'.repeat(64), php: '8.5.1' },
    inputs: Object.entries(sources).map(([path, text]) => ({ path, sha256: createHash('sha256').update(text).digest('hex') })),
    symbols: [
      symbol('Server', 'class', 'server', 'src/Server.php', 2, 'final class Server'), pane,
      symbol('Query\\PaneFields', 'class', 'panefields', 'src/Query/PaneFields.php', 2, 'final class PaneFields'),
      symbol('Query\\PaneFields::title', 'method', 'panefields-title', 'src/Query/PaneFields.php', 4, 'public static function title(): TextField',
        { parent: 'LibTmux\\Query\\PaneFields', fieldGuideAnchor: 'field-pane-title' }),
    ],
    fields: [{ id: 'LibTmux\\Query\\PaneFields::title', anchor: 'field-pane-title' }],
  }
}

describe('PHP export adapter', () => {
  it('keeps each declaration with its source and records which exporter read it', () => {
    const model = extractPhp(fixture(), revision)
    expect(model).toMatchObject({
      port: 'php', repo: repository, revision, sources: [{ product: 'core', package: repository, repo: repository, revision }],
      nativeProvenance: { exporter: { php: '8.5.1' }, library: { revision, workingTree: false } },
    })
    expect(model.symbols.map((symbol) => [symbol.id, symbol.source!.line])).toEqual([
      ['LibTmux\\Server', 2], ['LibTmux\\Server::pane', 4], ['LibTmux\\Query\\PaneFields', 2], ['LibTmux\\Query\\PaneFields::title', 4],
    ])
  })

  it('marks the name and each parameter where the signature spells them', () => {
    const [signature] = extractPhp(fixture(), revision).symbols[1]!.signatures
    expect(signature!.nativeSyntax!.map(({ start, end, kind, parameter }) => [signature!.raw!.slice(start, end), kind, parameter])).toEqual([
      ['pane', 'name', undefined], ['$target', 'parameter', 0], ['$limit', 'parameter', 1],
    ])
  })

  it('drops the class\'s indentation from a signature on several lines, and keeps each link on its type', () => {
    const input = fixture()
    const raw = 'public function pane(\n        PaneId $target,\n        ?Server $limit = null,\n    ): Pane'
    const [server, pane] = input.symbols
    const source = input.sources['src/Server.php']!.replace(pane!.signatures[0]!.raw, raw)
    input.sources['src/Server.php'] = source
    input.inputs[0]!.sha256 = createHash('sha256').update(source).digest('hex')
    const start = raw.indexOf('Server')
    Object.assign(pane!.signatures[0]!, { raw, references: [{ start, end: start + 6, target: server!.id }] })
    const [signature] = extractPhp(input, revision).symbols[1]!.signatures
    expect(signature!.raw).toBe('public function pane(\n    PaneId $target,\n    ?Server $limit = null,\n): Pane')
    expect(signature!.references!.map((ref) => signature!.raw!.slice(ref.start, ref.end))).toEqual(['Server'])
    expect(signature!.nativeSyntax!.map(({ start, end }) => signature!.raw!.slice(start, end))).toEqual(['pane', '$target', '$limit'])
  })

  it('leaves the field guide\'s anchors out of the model', () => {
    expect(extractPhp(fixture(), revision).symbols.filter((symbol) => 'fieldGuideAnchor' in symbol)).toEqual([])
  })

  it('links a type by its whole namespaced name', () => {
    const symbols = extractPhp(fixture(), revision).symbols
    const index = new SymbolIndex(symbols, (symbol) => `#${symbol.id}`, 'php')
    expect(index.linkType('?LibTmux\\Server|array').map(({ text, link }) => [text, link?.symbol?.id])).toEqual([
      ['?', undefined], ['LibTmux\\Server', 'LibTmux\\Server'], ['|', undefined], ['array', undefined],
    ])
    expect(index.linkType('Server::pane').map(({ text, link }) => [text, link?.symbol?.id])).toEqual([['Server::pane', 'LibTmux\\Server::pane']])
    expect(index.linkType('Server::class').map(({ text }) => text)).toEqual(['Server', '::', 'class'])
    expect(index.linkType('8_388_608').map(({ text }) => text)).toEqual(['8_388_608'])
  })

  type Export = ReturnType<typeof fixture>
  it.each<[string, (input: Export) => void, string]>([
    ['another revision', (input) => { input.revision = '4'.repeat(40) }, 'selected revision'],
    ['a source changed after export', (input) => { input.sources['src/Server.php'] += '\n' }, 'input contents src/Server.php'],
    ['a source outside the package', (input) => { input.inputs[0]!.path = 'src/../secret.php' }, 'unsafe input path'],
    ['a repeated declaration', (input) => { input.symbols.push(input.symbols[0]!) }, 'duplicate or invalid declaration'],
    ['a signature the source does not hold', (input) => { input.symbols[0]!.signatures[0]!.raw = 'final class Renamed' }, 'source spelling'],
    ['a parameter the signature does not take', (input) => { input.symbols[1]!.signatures[0]!.params.push({ name: 'gone' }) }, 'parameter LibTmux\\Server::pane'],
    ['a reference to an undeclared type', (input) => { input.symbols[1]!.signatures[0]!.references[0]!.target = 'LibTmux\\Gone' }, 'missing referenced type LibTmux\\Gone'],
    ['a declaration missing from the package reference', (input) => { input.symbols.pop(); input.fields.pop() }, 'package reference coverage'],
    ['a field missing from the field guide', (input) => { input.fields.push({ id: 'LibTmux\\Server', anchor: 'field-gone' }) }, 'catalogue field mapping'],
  ])('refuses %s', (_, change, reason) => {
    const input = fixture()
    change(input)
    expect(() => extractPhp(input, revision)).toThrow(reason)
  })
})
