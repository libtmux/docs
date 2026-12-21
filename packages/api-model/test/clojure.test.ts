import { describe, expect, it } from 'vitest'
import { extractClojure } from '../src/languages/clojure.ts'
import { attachCompleteClojureExamples } from '../src/languages/clojure-examples.ts'
import { SymbolIndex } from '../src/link.ts'

const revision = '1'.repeat(40)
const repo = 'libtmux/libtmux-java'
const coordinate = 'io.github.libtmux:libtmux-clojure'
const location = (namespace: string) => ({
  file: `libtmux-clojure/src/main/clojure/${namespace.replaceAll('.', '/')}.clj`,
  line: 1, revision, repo,
})
const namespace = (name: string) => ({
  id: name, publicId: name, qualifiedName: name, name, namespace: name, publicOwner: name,
  kind: 'module', modifiers: [], signatures: [{ raw: `(ns ${name})`, params: [] }],
  package: coordinate, product: 'core', apiScope: 'exported', docstring: 'Captured operations.', source: location(name),
})
const callable = (owner: string, name: string, arities: string[][], docstring = 'Owns a resource.') => ({
  ...namespace(owner), id: `${owner}/${name}`, publicId: `${owner}/${name}`, qualifiedName: `${owner}/${name}`,
  parent: owner, name, kind: 'function', docstring,
  modifiers: arities.length > 1 ? ['overload'] : [],
  signatures: arities.map((params) => ({ raw: `(${name} ${params.join(' ')})`, params: params.map((name) => ({ name })) })),
})
function artifact() {
  return {
    schema: 'libtmux.clojure-api/1', port: 'clojure', repo, revision, compiler: '1.12.6',
    extractor: 'clojure-public-var-metadata/1',
    sources: [{ product: 'core', package: coordinate, repo, revision, extractedRevision: revision, version: '0.1.2-SNAPSHOT' }],
    nativeProvenance: {
      files: ['core', 'control', 'data'].map((name) => ({ path: location(`libtmux.${name}`).file, sha256: 'a'.repeat(64) })),
      exporter: { name: 'clojure-public-var-metadata', revision: `sha256:${'b'.repeat(64)}`,
        files: [{ path: 'packages/api-model/scripts/export-clojure.clj', sha256: 'c'.repeat(64) }] },
    },
    symbols: [
      namespace('libtmux.core'), namespace('libtmux.control'), namespace('libtmux.data'),
      callable('libtmux.core', 'close!', [['server']]),
      callable('libtmux.control', 'close!', [['resource']], 'Closes the subscription.\nSee [[close!]] and [[libtmux.core/close!]]. `:signalled` is a value.'),
      callable('libtmux.data', 'matching', [['expression'], ['expression', 'entries']]),
    ],
  }
}

describe('compiled Clojure artifact', () => {
  it('keeps var names and local arguments out of Java signature links', () => {
    const input = artifact()
    input.symbols.push(
      callable('libtmux.control', 'send!', [['connection', 'argv', 'timeout']]),
      callable('libtmux.data', 'one-or-none', [['values']]),
      callable('libtmux.core', 'join-pane!', [['pane', 'window']]),
      callable('libtmux.core', 'ready?', [['timeout-ms']]),
    )
    const model = extractClojure(input, revision)
    const index = new SymbolIndex(model.symbols, (symbol) => `/${symbol.id}/`, 'clojure')
    index.addInventory('/en/java/latest/reference/', ['timeout', 'values', 'join', 'or', 'none'].map((name) => ({
      name, type: 'std:label', priority: 1, uri: `${name}/`, dispname: name,
    })), ['clojure'], 'libtmux Java')
    index.addInventory('https://docs.oracle.com/en/java/javase/25/docs/api/', [{
      name: 'java.util.concurrent.CompletionStage', type: 'std:label', priority: 1,
      uri: 'java.base/java/util/concurrent/CompletionStage.html', dispname: '-',
    }], ['clojure'], 'Java SE')
    for (const id of ['libtmux.control/send!', 'libtmux.data/one-or-none', 'libtmux.core/join-pane!', 'libtmux.core/ready?']) {
      const symbol = model.symbols.find((entry) => entry.id === id)!
      const signature = symbol.signatures[0]!
      const spans = index.linkType(signature.raw!, symbol, signature)
      expect(spans.some((span) => span.link), signature.raw).toBe(false)
      expect(spans.map((span) => span.text).join('')).toBe(signature.raw)
      expect(spans.find((span) => span.text === symbol.name)?.declaration).toBe(true)
      for (const parameter of signature.params) {
        expect(spans.find((span) => span.text === parameter.name)?.declaration, parameter.name).toBe(true)
      }
    }
    expect(index.linkType('java.util.concurrent.CompletionStage')[0]?.link?.href)
      .toContain('java/util/concurrent/CompletionStage.html')
    expect(index.docSpans('See [[libtmux.core/close!]].')[1]?.link?.symbol?.id).toBe('libtmux.core/close!')
  })

  it('keeps keywords literal when their names match callable declarations', () => {
    const input = artifact()
    input.symbols.push(callable('libtmux.core', 'timeout', [['value']]))
    const model = extractClojure(input, revision)
    const index = new SymbolIndex(model.symbols, (symbol) => `/${symbol.id}/`, 'clojure')
    for (const text of [':timeout', '::timeout', ':libtmux.core/timeout', '{:timeout 100 :request/timeout 200}']) {
      for (const parts of [index.linkType(text), index.linkLiteral(text)]) {
        expect(parts.map((part) => part.text).join('')).toBe(text)
        expect(parts.some((part) => part.link), text).toBe(false)
      }
      const spans = index.docSpans(`Use \`${text}\`.`)
      expect(spans.some((span) => span.link || span.parts?.some((part) => part.link)), text).toBe(false)
    }
    expect(index.resolve('timeout')?.symbol?.id).toBe('libtmux.core/timeout')
    expect(index.docSpans('See [[libtmux.core/close!]].')[1]?.link?.symbol?.id).toBe('libtmux.core/close!')
  })

  it('keeps every arity, native call spelling, package, source and docstring link', () => {
    const model = extractClojure(artifact(), revision)
    expect(model.symbols.find((symbol) => symbol.name === 'matching')?.signatures.map((signature) => signature.raw))
      .toEqual(['(matching expression)', '(matching expression entries)'])
    const close = model.symbols.find((symbol) => symbol.id === 'libtmux.control/close!')!
    expect(close.package).toBe(coordinate)
    expect(close.source.revision).toBe(revision)
    expect(close.doc?.body).toContain('[[libtmux.core/close!]]')
    expect(close).not.toHaveProperty('docstring')
    const index = new SymbolIndex(model.symbols, (symbol) => `/${symbol.id}/`, 'clojure')
    const references = index.docSpans(close.doc!.body!, close)
      .filter((span) => span.kind === 'ref' && span.explicit)
    expect(references.map((span) => span.kind === 'ref' ? span.link?.symbol?.id : undefined))
      .toEqual(['libtmux.control/close!', 'libtmux.core/close!'])
  })

  it.each(['private', 'source', 'reference', 'provenance'] as const)('rejects a broken %s boundary', (boundary) => {
    const input = artifact()
    if (boundary === 'private') input.symbols[3]!.modifiers.push('private')
    if (boundary === 'source') input.symbols[3]!.source.file = '../private.clj'
    if (boundary === 'reference') input.symbols[4]!.docstring = 'See [[missing-var]].'
    if (boundary === 'provenance') input.nativeProvenance.files[0]!.sha256 = 'stale'
    expect(() => extractClojure(input, revision)).toThrow(/Clojure/)
  })
})

describe('Clojure example ownership', () => {
  it.each([false, true])('preserves the selected source with launcher=%s', (launcher) => {
    const symbol = extractClojure(artifact(), revision).symbols.find((entry) => entry.id === 'libtmux.core/close!')!
    const program = '(ns libtmux.examples.api.connect)\n'
    const deps = '{:mvn/local-repo "m2"\n :deps {io.github.libtmux/libtmux-clojure {:mvn/version "0.1.3-SNAPSHOT"}}\n' +
      ' :aliases {:core-async {:extra-deps {io.github.libtmux/libtmux-clojure-core-async {:mvn/version "0.1.3-SNAPSHOT"}}}}}\n'
    const setup = [
      { sourceFile: 'examples/api/clojure/deps.edn', path: 'deps.edn' },
      ...(launcher ? [{ sourceFile: 'examples/api/run.sh', path: 'run.sh' }] : []),
    ]
    const files: Record<string, string> = {
      'examples/api/clojure/manifest.json': JSON.stringify({
        schemaVersion: 1, variants: { clojure: { files: setup } },
        examples: [{ id: 'connect', variant: 'clojure', language: 'clojure', description: 'Connect.',
          mainNamespace: 'libtmux.examples.api.connect', path: 'src/main/clojure/libtmux/examples/api/connect.clj',
          sourceFile: 'examples/src/main/clojure/libtmux/examples/api/connect.clj',
          targets: [symbol.id], expectedOutput: 'connected=true\n' }],
      }),
      'examples/api/clojure/deps.edn': deps,
      'gradle.properties': 'libtmuxVersion=0.1.3-SNAPSHOT\n',
      'examples/src/main/clojure/libtmux/examples/api/connect.clj': program,
      ...(launcher ? { 'examples/api/run.sh': '#!/bin/sh\nexec "$@"\n' } : {}),
    }
    attachCompleteClojureExamples([symbol], (path) => files[path], { repo, revision, releaseTag: 'v0.1.3' })
    const blocks = symbol.doc!.examples!
    expect(blocks.find((block) => block.code === program)?.sourceUrl)
      .toBe(`https://github.com/${repo}/blob/${revision}/examples/src/main/clojure/libtmux/examples/api/connect.clj`)
    const run = blocks.filter((block) => block.lang === 'console').at(-1)!
    expect(run.code).toBe(`$ ${launcher ? 'sh run.sh ' : ''}clojure \\\n  -J-Dclojure.main.report=stderr \\\n  -M \\\n  -m libtmux.examples.api.connect\n`)
    expect(blocks.some((block) => block.sourceUrl?.endsWith('/examples/api/run.sh'))).toBe(launcher)
    const ownership = blocks.find((block) => block.code === program)!.intro!
    expect(ownership.includes('own private tmux server')).toBe(!launcher)
    expect(ownership.includes("launcher's server")).toBe(launcher)
    // The reader installs the release from Maven Central, not the checkout.
    expect(blocks.some((block) => block.code?.includes('git clone') || block.code?.includes('gradlew'))).toBe(false)
    expect(blocks[0]!.intro).toMatch(/^Connect\. Use JDK 25 or newer, the Clojure CLI and tmux on Linux or macOS, .* In an empty directory, save this file as `deps\.edn`\. It depends on the 0\.1\.3 release from Maven Central/)
    const edn = blocks.find((block) => block.intro?.includes('`deps.edn`'))!
    expect(edn.code).toBe(deps.replaceAll('0.1.3-SNAPSHOT', '0.1.3'))
    expect(edn.sourceUrl).toBeUndefined()
  })

  it.each([
    ['a deps.edn that names no libtmux-clojure dependency', '{:paths ["src/main/clojure"]}\n', 'v0.1.3',
      'Clojure example deps.edn must depend on the source build version'],
    ['a deps.edn that names a version the build does not publish', '{:deps {io.github.libtmux/libtmux-clojure {:mvn/version "0.1.2"}}}\n', 'v0.1.3',
      'Clojure example deps.edn must depend on the source build version'],
    ['a revision that contains no release tag', '{:deps {io.github.libtmux/libtmux-clojure {:mvn/version "0.1.3-SNAPSHOT"}}}\n', undefined,
      'Clojure examples require a release tag in the documented revision'],
  ])('refuses %s', (_, deps, releaseTag, message) => {
    const symbol = extractClojure(artifact(), revision).symbols.find((entry) => entry.id === 'libtmux.core/close!')!
    const files: Record<string, string> = {
      'examples/api/clojure/manifest.json': JSON.stringify({
        schemaVersion: 1, variants: { clojure: { files: [{ sourceFile: 'examples/api/clojure/deps.edn', path: 'deps.edn' }] } },
        examples: [{ id: 'connect', variant: 'clojure', language: 'clojure', description: 'Connect.',
          mainNamespace: 'libtmux.examples.api.connect', path: 'src/main/clojure/libtmux/examples/api/connect.clj',
          sourceFile: 'examples/src/main/clojure/libtmux/examples/api/connect.clj',
          targets: [symbol.id], expectedOutput: 'connected=true\n' }],
      }),
      'examples/api/clojure/deps.edn': deps,
      'gradle.properties': 'libtmuxVersion=0.1.3-SNAPSHOT\n',
      'examples/src/main/clojure/libtmux/examples/api/connect.clj': '(ns libtmux.examples.api.connect)\n',
    }
    expect(() => attachCompleteClojureExamples([symbol], (path) => files[path], { repo, revision, releaseTag }))
      .toThrow(message)
  })
})
