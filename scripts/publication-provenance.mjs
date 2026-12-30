#!/usr/bin/env node
/** Deterministic build inputs and bytes. What a run is called stays outside the tree. */
import { lstatSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { LEAN_EXPORTER } from '../site/src/lib/lean-revisions.ts'
import { PORT_BY_SLUG, portTree } from '../site/src/lib/ports.ts'
import { checkoutIdentity } from './lib/checkout-identity.mjs'
import { committedBytes } from './lib/port-checkout.mjs'

export { checkoutIdentity }

export const RECORD = 'build-provenance.json'
const SHA = /^[0-9a-f]{40}$/
const NATIVE_GENERATOR_PORTS = new Set(['ruby', 'lua', 'powershell', 'julia', 'perl', 'lean'])
const segment = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/
const fail = (message) => { throw new Error(`publication-provenance: ${message}`) }
const check = (condition, message) => { if (!condition) fail(message) }
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
export const digest = (bytes) => createHash('sha256').update(bytes).digest('hex')
const write = (file, value) => writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)

function validateVersion(version) {
  check(typeof version === 'string' && segment.test(version) && !/[\r\n]/.test(version) && !version.includes('..'), 'invalid version')
}

export function docsIdentity(repository, sha) {
  check(repository === 'libtmux/docs' && SHA.test(sha ?? ''),
    'the builder must be libtmux/docs at a full commit SHA')
  return { repository, sha }
}

/**
 * One of this repository's own files as REVISION holds it. A downloaded action has no history to ask, so its
 * files are taken to be those of the commit it was downloaded at.
 */
export function docsFile(docsRoot, revision, path, env = process.env) {
  if (!env.LIBTMUX_DOCS_ACTION_SHA) return committedBytes(docsRoot, revision, path)
  check(revision === env.LIBTMUX_DOCS_ACTION_SHA, `${path} comes from ${env.LIBTMUX_DOCS_ACTION_SHA}, not ${revision}`)
  return readFileSync(join(docsRoot, path))
}

export function snapshot(docsRoot, env = process.env) {
  const port = PORT_BY_SLUG[env.LIBTMUX_DOCS_PORT]
  check(port, 'unknown source port')
  validateVersion(env.LIBTMUX_DOCS_VERSION)
  const core = checkoutIdentity(env[`LIBTMUX_DOCS_CHECKOUT_${port.slug.toUpperCase()}`])
  // Fork pull requests can build, but publication still requires the catalog's
  // owning repository in verifyBuild(). Record the selected checkout's origin.
  const sourceRepository = env.LIBTMUX_DOCS_SOURCE_REPOSITORY || port.repo
  check(core.repository === sourceRepository, `source repository must be ${sourceRepository}`)
  check(core.sha === env.LIBTMUX_DOCS_SOURCE_SHA, 'source SHA differs from actual checkout HEAD')
  const sources = [{ product: 'core', ...core }]
  if (port.slug === 'py') {
    for (const [product, variable, fallback, repository] of [
      ['workspace', 'LIBTMUX_DOCS_WORKSPACE_PY', 'work/python/tmuxp', 'tmux-python/tmuxp'],
      ['mcp', 'LIBTMUX_DOCS_MCP_PY', 'work/python/libtmux-mcp', 'tmux-python/libtmux-mcp'],
    ]) {
      const input = checkoutIdentity(env[variable] || join(homedir(), fallback))
      check(input.repository === repository, `source repository must be ${repository}`)
      sources.push({ product, ...input })
    }
  }
  // GitHub hands an action over without its history, so the commit it was asked for stands in for one read here.
  const docs = env.LIBTMUX_DOCS_ACTION_SHA
    ? { ...docsIdentity('libtmux/docs', env.LIBTMUX_DOCS_ACTION_SHA), dirty: false }
    : checkoutIdentity(docsRoot)
  check(docs.repository === 'libtmux/docs', 'docs checkout must belong to libtmux/docs')
  const generator = port.slug === 'lean'
    ? env.LIBTMUX_DOCS_CHECKOUT_LEAN_EXPORTER || join(homedir(), port.worktree.slice(2))
    : env.LIBTMUX_DOCS_GENERATOR_CHECKOUT || env[`LIBTMUX_DOCS_CHECKOUT_${port.slug.toUpperCase()}`]
  const nativeGenerator = NATIVE_GENERATOR_PORTS.has(port.slug) ? checkoutIdentity(generator) : undefined
  if (port.slug === 'lean') check(nativeGenerator.sha === LEAN_EXPORTER &&
    (!env.LIBTMUX_DOCS_LEAN_EXPORTER_SHA || nativeGenerator.sha === env.LIBTMUX_DOCS_LEAN_EXPORTER_SHA),
  'unexpected Lean exporter revision')
  if (nativeGenerator) check(nativeGenerator.repository === port.repo, `native generator repository must be ${port.repo}`)
  const current = { schema: 1, port: port.slug, version: env.LIBTMUX_DOCS_VERSION, docs, sources,
    ...(nativeGenerator ? { nativeGenerator } : {}),
  }
  if (!env.LIBTMUX_DOCS_INPUT_SNAPSHOT) return current
  const captured = json(env.LIBTMUX_DOCS_INPUT_SNAPSHOT)
  // The shared builder captures inputs before native generators emit files
  // such as Swift symbolgraph/. Their output must not masquerade as a source
  // edit. Recheck every actual HEAD when assembly consumes that snapshot.
  const revisions = (value) => ({ ...value,
    docs: { ...value.docs, dirty: undefined },
    ...(value.nativeGenerator ? { nativeGenerator: { ...value.nativeGenerator, dirty: undefined } } : {}),
    sources: value.sources.map((source) => ({ ...source, dirty: undefined })),
  })
  check(JSON.stringify(revisions(captured)) === JSON.stringify(revisions(current)), 'input snapshot no longer matches checkout revisions')
  check(typeof captured.docs.dirty === 'boolean' && captured.sources.every((source) => typeof source.dirty === 'boolean') &&
    (!nativeGenerator || typeof captured.nativeGenerator?.dirty === 'boolean'), 'input snapshot has no dirty state')
  return captured
}

function paths(root, prefix = '') {
  const result = []
  for (const name of readdirSync(join(root, prefix)).sort()) {
    const path = prefix ? `${prefix}/${name}` : name
    check(!path.includes('\\') && !/[\r\n]/.test(path), `unsafe file path: ${path}`)
    const stat = lstatSync(join(root, path))
    check(!stat.isSymbolicLink(), `symlink is forbidden: ${path}`)
    if (stat.isDirectory()) result.push(...paths(root, path))
    else { check(stat.isFile(), `non-regular file: ${path}`); result.push(path) }
  }
  return result.sort()
}

export function inventory(root) {
  return paths(root).filter((path) => path !== RECORD).map((path) => {
    const bytes = readFileSync(join(root, path))
    return { path, size: bytes.length, sha256: digest(bytes) }
  })
}

export function normalize(root) {
  for (const path of paths(root).filter((path) => /\.(html|css)$/.test(path))) {
    const file = join(root, path)
    const before = readFileSync(file, 'utf8')
    const after = before.replace(/(['"(])(?:https?:\/\/libtmux\.org)?\/_shell\//g, '$1/_shell/')
    if (before !== after) writeFileSync(file, after)
  }
}

export function recordBuild(root, inputs) {
  normalize(root)
  const href = `/${portTree(inputs.port, inputs.version)}${RECORD}`
  const link = `<link data-libtmux-provenance rel="describedby" type="application/json" href="${href}">`
  for (const path of paths(root).filter((path) => path.endsWith('.html'))) {
    const file = join(root, path)
    const before = readFileSync(file, 'utf8').replace(/<link data-libtmux-provenance[^>]*>/g, '')
    const after = /<\/head>/i.test(before) ? before.replace(/<\/head>/i, `${link}</head>`)
      : /^(\s*<!doctype[^>]*>)/i.test(before) ? before.replace(/^(\s*<!doctype[^>]*>)/i, `$1${link}`) : `${link}${before}`
    writeFileSync(file, after)
  }
  const record = { ...inputs, files: inventory(root) }
  check(record.files.some((file) => file.path === 'index.html'), 'version tree has no index.html')
  write(join(root, RECORD), record)
  return record
}

/** What a tree built from this repository alone holds. It has no source of its own to name. */
export function recordFiles(root) {
  const record = { schema: 1, files: inventory(root) }
  write(join(root, RECORD), record)
  return record
}

export function verifyBuild(root, expected) {
  validateVersion(expected.version)
  const record = json(join(root, RECORD))
  const port = PORT_BY_SLUG[expected.port]
  check(port?.repo === expected.repository, 'caller repository does not own this port')
  docsIdentity(expected.publisherRepository, expected.publisherSha)
  check(record.schema === 1 && record.port === expected.port && record.version === expected.version,
    'build identity differs from publication destination')
  check(record.docs?.repository === expected.publisherRepository && record.docs?.sha === expected.publisherSha,
    'the build names another docs commit than the one publishing it')
  check(record.docs.dirty === false, 'docs inputs are dirty')
  if (NATIVE_GENERATOR_PORTS.has(record.port)) {
    check(record.nativeGenerator?.repository === port.repo && SHA.test(record.nativeGenerator?.sha ?? ''), 'missing or invalid native generator repository/SHA')
    check(record.nativeGenerator.dirty === false, 'native generator inputs are dirty')
    if (record.port === 'lean') check(record.nativeGenerator.sha === LEAN_EXPORTER, 'unexpected Lean exporter revision')
  } else check(record.nativeGenerator === undefined, 'unexpected native generator')
  const products = record.port === 'py' ? ['core', 'workspace', 'mcp'] : ['core']
  check(JSON.stringify(record.sources?.map((source) => source.product)) === JSON.stringify(products), 'missing or unexpected source products')
  const repositories = [port.repo, 'tmux-python/tmuxp', 'tmux-python/libtmux-mcp']
  record.sources.forEach((source, index) => {
    check(source.repository === repositories[index] && SHA.test(source.sha ?? ''), 'invalid source repository/SHA')
    check(source.dirty === false, 'source inputs are dirty')
  })
  check(record.sources[0].sha === expected.sourceSha, 'the build names another source commit than the one selected')
  check(expected.prefix === portTree(record.port, record.version).slice(0, -1), 'destination prefix differs from build')
  // Normalization must already have happened in the builder. Any byte changed
  // here makes the inventory fail, rather than silently publishing other bytes.
  normalize(root)
  check(Array.isArray(record.files) && record.files.some((file) => file.path === 'index.html'), 'version tree has no index.html')
  check(JSON.stringify(record.files) === JSON.stringify(inventory(root)), 'content inventory differs (changed, missing, extra, or duplicate files)')
  return record
}

function main() {
  const [command, first, second] = process.argv.slice(2)
  const env = process.env
  if (command === 'snapshot') write(first, snapshot(second, env))
  else if (command === 'record') recordBuild(first, json(second))
  else if (command === 'record-files') recordFiles(first)
  else fail(`unknown command: ${command}`)
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
