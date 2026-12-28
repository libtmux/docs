/** Verify rendered Rust copy payloads, then run the source-bound external consumers. */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { Window } from 'happy-dom'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { parse } from 'smol-toml'
import { pageSlug } from '../packages/api-model/src/prose.ts'
import { rustExampleSources } from '../packages/api-model/src/languages/rust-examples.ts'
import { rustWorkspaceLayout } from '../packages/api-model/src/languages/rust-workspace.ts'
import { assertCompleteApiExample, readCompleteApiExample } from '../site/scripts/check-clipboard.mjs'

import { sourceHistory } from './source-commits.mjs'
import { verifyArchiveRecord } from './verify-rust-archives.mjs'
export { verifyArchiveRecord } from './verify-rust-archives.mjs'

const hash = (bytes) => createHash('sha256').update(bytes).digest('hex')
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const commands = (code) => code.replace(/^\$ /gm, '').trim()
const Parser = new Window().DOMParser

/** Check the mixed reader's client features against its source layout. */
export function verifyMixedConsumerFeatures(metadata, split = true) {
  const selected = {}
  if (!split) assert(!metadata.packages.some(({ name }) => ['libtmux-blocking', 'libtmux-tokio'].includes(name)),
    'unified mixed reader resolves no retired driver packages')
  for (const name of split ? ['libtmux', 'libtmux-tokio'] : ['libtmux']) {
    const packages = metadata.packages.filter((entry) => entry.name === name)
    assert.equal(packages.length, 1, `one mixed reader ${name}`)
    const node = metadata.resolve.nodes.find((entry) => entry.id === packages[0].id)
    assert(Array.isArray(node?.features) && !node.features.includes('test-support'), `mixed reader ${name}: no test-support`)
    if (name === 'libtmux') assert(['blocking', 'tokio'].every((feature) => node.features.includes(feature)), 'both public clients enabled')
    selected[name] = node.features
  }
  return selected
}

/** Read the exact copy payload for each driver's pane-key example in both exports. */
export function collectDriverReferenceExamples(model, renderedRoot) {
  return Object.fromEntries(['blocking', 'tokio'].map((client) => {
    const publicId = `libtmux.${client}.Server.pane_by_key`
    const symbol = model.symbols.find((entry) => entry.publicId === publicId)
    assert(symbol, `${publicId}: public reference owner`)
    const blocks = symbol.doc?.examples?.filter((block) => block.lang === 'rust')
    assert.equal(blocks?.length, 1, `${publicId}: one Rust example`)
    const code = blocks[0].code.trimEnd()
    const slug = symbol.slug ?? pageSlug(publicId)
    const html = readFileSync(join(renderedRoot, 'reference', slug, 'index.html'), 'utf8')
    const rendered = readCompleteApiExample({ html, symbol: publicId }, Parser)
    assert.deepEqual(rendered?.files, [code], `${publicId}: HTML clipboard bytes`)
    const markdown = readFileSync(join(renderedRoot, 'reference', `${slug}.md`), 'utf8')
    const fences = fromMarkdown(markdown).children.filter((node) => node.type === 'code' && node.lang === 'rust')
    assert.deepEqual(fences.map((fence) => fence.value), [code], `${publicId}: Markdown code bytes`)
    return [client, hash(code)]
  }))
}

/**
 * Match every source-owned target page to native files and both rendered exports.
 *
 * A built tree cites each file at the last commit that changed it, and installs the last commit that changed the port.
 * `history` finds those commits. Without one, the pages name the model's own commit.
 */
export function collectRustExampleProof({ model, sourceRoot, renderedRoot, history }) {
  assert(model.port === 'rs' && model.repo === 'libtmux/libtmux-rs' && /^[a-f0-9]{40}$/.test(model.revision), 'exact Rust model identity')
  const read = (file) => existsSync(join(sourceRoot, file)) ? readFileSync(join(sourceRoot, file), 'utf8') : undefined
  const layout = rustWorkspaceLayout(read)
  const examples = []
  const pages = []
  for (const { name, directory } of rustExampleSources(layout)) {
    const manifest = json(join(sourceRoot, directory, 'manifest.json'))
    assert.equal(manifest.schemaVersion, 1)
    for (const program of manifest.examples) {
      assert(/^rust-[a-z]+$/.test(program.id) && program.cargoExample === program.id.replace('rust-', 'api_'), 'source program identity')
      assert.equal(program.sourceFile, `crates/${name}/examples/${program.cargoExample}.rs`)
      const native = readFileSync(join(sourceRoot, program.sourceFile))
      assert(native.at(-1) === 10 && !native.includes(13), 'complete LF source file')
      const url = `https://github.com/${model.repo}/blob/${model.revision}/${program.sourceFile}`
      const citedRevision = history ? history.changed(model.revision, program.sourceFile) : model.revision
      const citedUrl = `https://github.com/${model.repo}/blob/${citedRevision}/${program.sourceFile}`
      const owners = model.symbols.flatMap((symbol) => (symbol.doc?.examples ?? [])
        .flatMap((block, index) => block.sourceUrl === url ? [{ symbol, block, index }] : []))
      assert.equal(owners.length, program.targets.length, `${program.id}: every native target has one attached program`)
      assert.equal(new Set(owners.map(({ symbol }) => symbol.id)).size, owners.length, 'unique native target owners')
      if (layout) assert.deepEqual(owners.map(({ symbol }) => symbol.publicId ?? symbol.id).sort(),
        program.targets.map((target) => target.replaceAll('::', '.')).sort(), 'native target owners')
      let selected
      for (const { symbol, block, index } of owners) {
        assert(Buffer.from(block.code).equals(native), `${program.id}: model program equals native file`)
        const blocks = symbol.doc.examples
        assert.deepEqual(blocks.slice(index - 1, index + 3).map((entry) => entry.lang), ['console', 'rust', 'console', 'text'])
        assert.equal(blocks[index + 2].code, `${program.expectedOutput}\n`)
        assert.equal(commands(blocks[index + 1].code), manifest.runCommand, 'source-owned run recipe')
        const slug = symbol.slug ?? pageSlug(symbol.publicId ?? symbol.id)
        const htmlFile = join(renderedRoot, `reference/${slug}/index.html`)
        const markdownFile = join(renderedRoot, `reference/${slug}.md`)
        const publicId = symbol.publicId ?? symbol.id
        const rendered = readCompleteApiExample({ html: readFileSync(htmlFile, 'utf8'), symbol: publicId }, Parser)
        assert(rendered, `${program.id}: rendered Examples section`)
        const installRevision = history ? rendered.files[index - 1]?.match(/ --rev ([a-f0-9]{40}) /)?.[1] : model.revision
        assert(!history || (installRevision && history.port(installRevision) === history.port(model.revision)),
          `${program.id}: the install command names a commit with every change to the port`)
        const example = {
          port: 'rs', symbol: symbol.id, publicId,
          page: `ports/rs/reference/${slug}`, sourceProgramId: program.id,
          sourceRepository: model.repo, sourceRevision: model.revision, installRevision, sourceFile: program.sourceFile,
          files: [{ block: index, name: 'src/main.rs', path: 'src/main.rs', sourceFile: program.sourceFile,
            sha256: hash(native), clipboardSha256: hash(native.subarray(0, -1)) }],
          consoleBlocks: [index - 1, index + 1],
          shellRecipe: [commands(blocks[index - 1].code).replaceAll(model.revision, installRevision), commands(blocks[index + 1].code)],
          expectedOutputs: [[], [program.expectedOutput]],
          expectedOutputHex: Buffer.from(`${program.expectedOutput}\n`).toString('hex'),
          ...(layout && name === 'libtmux' && program.id === 'rust-mixed' && manifest.runCommand !== 'cargo run --quiet'
            ? { externalSocket: true } : {}),
        }
        if (layout) assert(example.shellRecipe[0].includes(`--rev ${installRevision}`), 'source-pinned install recipe')
        assertCompleteApiExample(rendered, { ...example, sourceRevision: citedRevision })
        assert.equal(rendered.files[index + 2], program.expectedOutput, 'HTML expected-output bytes')
        const markdown = readFileSync(markdownFile, 'utf8')
        const fences = fromMarkdown(markdown).children.filter((node) => node.type === 'code')
        const nativeFences = fences.flatMap((entry, at) => entry.lang === 'rust' && hash(`${entry.value}\n`) === hash(native) ? [at] : [])
        assert.equal(nativeFences.length, 1, 'Markdown program equals one native file')
        const at = nativeFences[0]
        assert(fences[at + 2]?.lang === 'text' && `${fences[at + 2].value}\n` === blocks[index + 2].code, 'Markdown expected-output bytes')
        assert(fences[at - 1]?.lang === 'console' && commands(fences[at - 1].value) === example.shellRecipe[0], 'Markdown install recipe')
        assert(fences[at + 1]?.lang === 'console' && commands(fences[at + 1].value) === example.shellRecipe[1], 'Markdown run recipe')
        assert(markdown.includes(`](${citedUrl})`), 'Markdown pinned source citation')
        pages.push({ symbol: symbol.id, htmlSha256: hash(readFileSync(htmlFile)), markdownSha256: hash(readFileSync(markdownFile)) })
        selected ??= example
      }
      assert(selected, `${program.id}: one complete program to execute`)
      examples.push(selected)
    }
  }
  const expectedArchivePackages = readdirSync(join(sourceRoot, 'crates')).flatMap((name) => {
    const raw = read(`crates/${name}/Cargo.toml`)
    if (!raw) return []
    const manifest = parse(raw)
    return manifest.package?.publish === false ? [] : [manifest.package.name]
  }).sort()
  const unified = layout && !layout.some((entry) => entry.name === 'libtmux-tokio')
  return { sourceRevision: model.revision, expectedArchivePackages,
    recorderSha256: hash(readFileSync(new URL('./example_tmux_sandbox.py', import.meta.url))), examples, pages,
    ...(unified ? { driverReferenceExamples: collectDriverReferenceExamples(model, renderedRoot) } : {}) }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  const option = (name) => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1] }
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  const sourceRoot = resolve(option('--source') ?? '')
  const renderedRoot = resolve(option('--rendered') ?? '')
  const output = resolve(option('--output-dir') ?? '')
  assert(option('--source') && option('--rendered') && option('--output-dir'), '--source, --rendered and --output-dir are required')
  assert(!option('--archive-record') || option('--archive-dir'), '--archive-record requires --archive-dir')
  const modelFile = join(root, 'site/src/data/api/rs.json')
  const model = json(modelFile)
  assert.equal(execFileSync('git', ['-C', sourceRoot, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), model.revision, 'source checkout HEAD')
  // A published build moves its citations before it writes its record.
  const history = existsSync(join(renderedRoot, 'build-provenance.json')) ? sourceHistory(sourceRoot) : undefined
  const proof = collectRustExampleProof({ model, sourceRoot, renderedRoot, history })
  proof.modelSha256 = hash(readFileSync(modelFile))
  // GitHub unpacks an action without its history, so the action names its own commit.
  proof.docsRevision = process.env.LIBTMUX_DOCS_ACTION_SHA ||
    execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  mkdirSync(output, { recursive: true })
  const receipt = join(output, 'examples.json')
  writeFileSync(receipt, `${JSON.stringify(proof, null, 2)}\n`)
  const results = []
  if (!args.includes('--check-only')) for (const example of proof.examples) {
    const target = join(output, example.sourceProgramId)
    execFileSync('python3', [join(root, 'scripts/check-example-prose.py'), '--example', 'api', '--port', 'rs',
      '--program', example.sourceProgramId, '--verification-manifest', receipt, '--api-model', modelFile,
      '--output-dir', target, example.sourceProgramId === 'rust-mixed' ? '--native-capture' : '--native-stdio'],
    { cwd: root, stdio: 'inherit', env: { ...process.env, CARGO_TARGET_DIR: join(output, 'cargo-target') } })
    const native = json(join(target, 'native/result.json'))
    assert(native.passed && native.stdoutHex === example.expectedOutputHex, 'native copied program stdout and cleanup')
    let publicClientFeatures
    if (proof.expectedArchivePackages.includes('libtmux-core')) {
      const metadata = JSON.parse(execFileSync('cargo', ['metadata', '--locked', '--format-version', '1'], { cwd: target, encoding: 'utf8' }))
      const cores = metadata.packages.filter((entry) => entry.name === 'libtmux-core')
      assert(cores.length === 1 && cores[0].source?.endsWith(`#${example.installRevision}`), 'one installed core at the pinned Git source')
      if (example.externalSocket) publicClientFeatures = verifyMixedConsumerFeatures(metadata,
        proof.expectedArchivePackages.includes('libtmux-tokio'))
    }
    results.push({ program: example.sourceProgramId, sourceSha256: example.files[0].sha256, native, publicClientFeatures })
  }
  if (option('--archive-record')) verifyArchiveRecord(proof, json(option('--archive-record')), option('--archive-dir'))
  writeFileSync(join(output, 'proof.json'), `${JSON.stringify({ ...proof, results,
    archiveRecordSha256: option('--archive-record') ? hash(readFileSync(option('--archive-record'))) : undefined }, null, 2)}\n`)
  console.log(`Rust copy proof: ${proof.examples.length} programs, ${proof.pages.length} HTML/Markdown pages${args.includes('--check-only') ? '' : ', native Git readers passed'}`)
}
