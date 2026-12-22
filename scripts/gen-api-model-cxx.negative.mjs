#!/usr/bin/env node
/** Exercise the Doxygen release guards against a libtmux-cxx checkout with built XML. No tmux or network. */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const option = (name) => args.includes(name) ? args[args.indexOf(name) + 1] : undefined
const checkout = resolve(option('--checkout') ?? process.env.LIBTMUX_DOCS_CHECKOUT_CXX ?? '')
assert(option('--checkout') || process.env.LIBTMUX_DOCS_CHECKOUT_CXX, 'Provide --checkout with a libtmux-cxx checkout whose Doxygen XML is built')
assert.equal(args.length % 2, 0, 'Each option requires a value')
assert(args.every((arg, index) => index % 2 ? !arg.startsWith('--') : ['--checkout', '--generator'].includes(arg)), 'Unknown argument')
const generator = resolve(option('--generator') ?? join(root, 'scripts/gen-api-model.mjs'))
const indexBytes = readFileSync(join(checkout, 'xml/index.xml'))
const tested = /<doxygenindex\b[^>]*\bversion="([^"]+)"/.exec(indexBytes.toString('utf8'))?.[1]
assert(tested, 'xml/index.xml must name the Doxygen release that wrote it')
const head = execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const scratch = mkdtempSync(join(tmpdir(), 'libtmux-cxx-doxygen-'))

try {
  const docs = join(scratch, 'docs')
  const port = join(scratch, 'port')
  mkdirSync(join(docs, 'scripts'), { recursive: true })
  mkdirSync(join(docs, 'site/src/data/api'), { recursive: true })
  mkdirSync(join(docs, 'site/src/lib'), { recursive: true })
  symlinkSync(join(root, 'packages'), join(docs, 'packages'), 'dir')
  symlinkSync(join(root, 'node_modules'), join(docs, 'node_modules'), 'dir')
  symlinkSync(join(root, 'scripts/lib'), join(docs, 'scripts/lib'), 'dir')
  for (const name of readdirSync(join(root, 'site/src/lib'))) {
    symlinkSync(join(root, 'site/src/lib', name), join(docs, 'site/src/lib', name))
  }
  const script = join(docs, 'scripts/gen-api-model.mjs')
  writeFileSync(script, readFileSync(generator))
  execFileSync('git', ['clone', '--quiet', '--shared', '--no-checkout', checkout, port], { stdio: 'pipe' })
  execFileSync('git', ['-C', port, 'checkout', '--quiet', '--detach', head], { stdio: 'pipe' })
  // Copied after the checkout, so the XML is newer than the headers it describes.
  cpSync(join(checkout, 'xml'), join(port, 'xml'), { recursive: true })
  // The generator's own temporary directories land here, so a run that leaves one behind is seen.
  const temporary = join(scratch, 'tmp')
  mkdirSync(temporary)
  const env = { ...process.env, LIBTMUX_DOCS_PORT: 'cxx', TMPDIR: temporary,
    LIBTMUX_DOCS_CHECKOUT_CXX: port, LIBTMUX_DOCS_SOURCE_SHA: head, LIBTMUX_DOCS_SOURCE_REF: head }
  const run = (overrides = {}) => spawnSync(process.execPath, [script, '--port', 'cxx'], {
    cwd: docs, env: { ...env, ...overrides }, encoding: 'utf8', timeout: 300_000, maxBuffer: 16 * 1024 * 1024,
  })
  const control = run()
  assert.equal(control.status, 0, `XML and a doxygen from the tested release must pass:\n${control.stderr}`)
  assert.equal(JSON.parse(readFileSync(join(docs, 'site/src/data/api/cxx.json'))).revision, head)
  assert.deepEqual(readdirSync(temporary), [], 'A passing run left a temporary directory')
  console.log(`ok   XML and doxygen from Doxygen ${tested} produce the selected model`)
  const outputDirectory = join(docs, 'site/src/data/api')
  const outputs = () => Object.fromEntries(readdirSync(outputDirectory).sort().map((name) =>
    [name, digest(readFileSync(join(outputDirectory, name)))]))
  const baseline = outputs()
  const rejected = (name, expected, overrides) => {
    const result = run(overrides)
    assert.ifError(result.error)
    assert.equal(result.signal, null, name)
    assert(Number.isInteger(result.status) && result.status !== 0, name)
    assert.match(result.stderr, expected, name)
    assert.deepEqual(outputs(), baseline, `${name}: output changed before rejection`)
    assert.deepEqual(readdirSync(temporary), [], `${name}: left a temporary directory`)
    console.log(`ok   ${name}; output unchanged`)
  }

  renameSync(join(port, 'xml'), join(port, 'xml.saved'))
  rejected('no Doxygen XML', /cxx has no Doxygen XML at xml\b/)
  renameSync(join(port, 'xml.saved'), join(port, 'xml'))

  const index = join(port, 'xml/index.xml')
  writeFileSync(index, indexBytes.toString('utf8').replace(`version="${tested}"`, 'version="1.9.8"'))
  rejected('XML from another Doxygen release', new RegExp(`produced by Doxygen 1\\.9\\.8, not ${tested.replaceAll('.', '\\.')}`))
  writeFileSync(index, indexBytes)

  // The workspace and MCP headers go through the doxygen on PATH, not the one that wrote xml/.
  const bin = join(scratch, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'doxygen'), '#!/bin/sh\necho 1.9.8\n', { mode: 0o755 })
  rejected('another Doxygen release first on PATH', /with the doxygen on PATH\. Expected tested Doxygen [^,]+, got 1\.9\.8/,
    { PATH: `${bin}${delimiter}${process.env.PATH}` })
} finally {
  rmSync(scratch, { recursive: true, force: true })
  assert(!existsSync(scratch), 'Temporary checkout remains')
}
console.log('gen-api-model-cxx.negative: the tested release and three rejection controls pass; temporary checkouts removed')
