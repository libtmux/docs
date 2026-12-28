#!/usr/bin/env node
/** Cache example files at the exact revision recorded by each port's documentation. */
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const plugin = join(root, 'site/src/plugins/remark-port-code.mjs')
const { LANG_TO_PORT, checkoutFor, parseMeta } = await import(`file://${plugin}`)
const { exampleSourceKey } = await import(`file://${join(root, 'site/src/lib/example-source.ts')}`)
const { landingCacheKey } = await import(`file://${join(root, 'site/src/lib/port-landing.ts')}`)
const { capabilityApplies, capabilityFiles, planStep } = await import(`file://${join(root, 'site/src/lib/core-capabilities.ts')}`)

const CONTENT = join(root, 'site/src/content/docs')
const outArg = process.argv.indexOf('--out')
const OUT = outArg === -1 ? join(root, 'site/src/data/example-sources.json') : resolve(process.argv[outArg + 1])
const MATRICES = join(root, 'site/src/data/core-example-matrices.json')
const check = process.argv.includes('--check')

/** Every Markdown file under the content collection. */
function markdownFiles(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) out.push(...markdownFiles(full))
    else if (/\.mdx?$/.test(name)) out.push(full)
  }
  return out
}

/*
 * Every (port, file) a fence names. The region is deliberately dropped: the
 * cache holds whole files, and two fences quoting different regions of one
 * file are one entry.
 */
const wanted = new Map()
for (const [owner, file] of [
  ['ruby', 'capabilities.json'],
  ['ruby', 'examples/quickstart.rb'],
  ['ruby', 'examples/async_cancel.rb'],
  ['lua', 'examples/quickstart.lua'],
  ['lua', 'examples/native_query.lua'],
  ['lua', 'examples/snapshot.lua'],
]) wanted.set(exampleSourceKey(owner, file), { owner, file })
for (const md of markdownFiles(CONTENT)) {
  const text = readFileSync(md, 'utf8')
  for (const m of text.matchAll(/^```(\w+)([^\n]*)$/gm)) {
    const owner = LANG_TO_PORT[m[1]]
    if (!owner) continue
    const meta = parseMeta(m[2])
    if (!meta.file) continue
    wanted.set(exampleSourceKey(owner, meta.file), { owner, file: meta.file })
  }
}

/*
 * A port's landing page quotes a program of each product it ships. Those files
 * are cached under their product, because Python's products live in other
 * repositories and every product has its own revision in the API model.
 */
const landingArg = process.argv.indexOf('--landing')
const LANDING = JSON.parse(readFileSync(landingArg === -1 ? join(root, 'site/src/data/landing-examples.json') : resolve(process.argv[landingArg + 1]), 'utf8'))
for (const [owner, products] of Object.entries(LANDING)) {
  for (const [product, entry] of Object.entries(products)) {
    if (entry.file) wanted.set(landingCacheKey(owner, product, entry.file), { owner, product, file: entry.file })
  }
}

/*
 * The Core Library capability showcase quotes programs and tests of each port
 * and the files that check their results; all are cached at the library's revision.
 * A file that moved is listed under each path it has had, and only the one the
 * revision holds is cached, so `choices` holds those and `wanted` holds the rest.
 */
const CAPABILITIES = JSON.parse(readFileSync(join(root, 'site/src/data/core-capabilities.json'), 'utf8'))
const choices = []
/** Per port, the workflow job whose matrix its examples run in, and the events an entry claims it for. */
const planned = new Map()
for (const [owner, capabilities] of Object.entries(CAPABILITIES)) {
  for (const entry of Object.values(capabilities)) {
    const source = entry.revision && sourceOf(owner, undefined, join(root, `site/src/data/api/${owner}.json`))
    if (!capabilityApplies(entry, source?.revision)) continue
    if (entry.ci.matrix && !entry.revision) {
      const claimed = entry.ci.events ?? ['push', 'pull_request']
      planned.set(owner, { ci: entry.ci, events: [...new Set([...planned.get(owner)?.events ?? [], ...claimed])] })
    }
    for (const files of capabilityFiles(entry)) {
      if (files.length > 1) choices.push({ owner, files })
      else wanted.set(exampleSourceKey(owner, files[0]), { owner, file: files[0] })
    }
  }
}

const digest = (content) => createHash('sha256').update(content).digest('hex')

/** Where a product's file is read: the model records one repository and revision per product. */
function sourceOf(owner, product, modelPath) {
  if (!product) {
    const provenance = existsSync(modelPath) ? JSON.parse(readFileSync(modelPath, 'utf8'))
      : JSON.parse(readFileSync(join(root, `site/src/data/port-guides/${owner}.json`), 'utf8')).source
    return { repository: provenance.repository ?? provenance.repo, revision: provenance.revision }
  }
  const source = JSON.parse(readFileSync(modelPath, 'utf8')).sources?.find((candidate) => candidate.product === product)
  if (!source) throw new Error(`${owner}: the API model records no ${product} source for the landing page's example`)
  return { repository: source.repo, revision: source.revision }
}

/** Published data can come from a commit that a checkout has not fetched; such a checkout is no help. */
function holdsRevision(checkout, revision) {
  if (!checkout || !existsSync(join(checkout, '.git'))) return false
  try {
    execFileSync('git', ['-C', checkout, 'cat-file', '-e', `${revision}^{commit}`], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/**
 * The cells a port's CI plans for each event. A script of the port writes them, so the planning step of its workflow
 * runs here as GitHub runs it on that event: with nothing dispatched, no pull request to compare with, and none of
 * this build's variables. A plan already held for the revision is `current`. Undefined when there is neither that nor a
 * clean checkout of the revision to run the step in.
 */
export function plannedEvents({ checkout, revision, ci, events, current }) {
  if (current?.revision === revision && current.workflow === ci.workflow && events.every((event) => current.events[event])) return current.events
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', maxBuffer: 1 << 24, stdio: ['ignore', 'pipe', 'pipe'] })
  if (!holdsRevision(checkout, revision)) return undefined
  try { git('diff', '--quiet', revision) } catch { return undefined }
  const step = planStep(git('show', `${revision}:${ci.workflow}`), ci)
  if (!step) throw new Error(`${ci.workflow} at ${revision}: no step plans the matrix of ${ci.job}`)
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-plan-'))
  try {
    return Object.fromEntries(events.map((event) => {
      const fill = (text) => text.replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_, expression) => expression === 'github.event_name' ? event : '')
      const output = join(directory, event)
      writeFileSync(output, '')
      execFileSync('bash', ['-e', '-c', fill(step.run)], {
        cwd: checkout, stdio: ['ignore', 'ignore', 'inherit'], timeout: 60_000,
        env: {
          PATH: process.env.PATH, HOME: process.env.HOME, ...Object.fromEntries(Object.entries(step.env).map(([name, value]) => [name, fill(value)])),
          GITHUB_EVENT_NAME: event, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(directory, 'summary'),
        },
      })
      const written = readFileSync(output, 'utf8').split('\n').findLast((line) => line.startsWith(`${step.output}=`))
      if (!written) throw new Error(`the plan of ${ci.workflow} at ${revision} wrote no ${step.output} for ${event}`)
      const value = JSON.parse(written.slice(step.output.length + 1))
      const rows = Array.isArray(value) ? value : Object.keys(value).join() === 'include' ? value.include : undefined
      if (!Array.isArray(rows)) throw new Error(`the plan of ${ci.workflow} at ${revision} wrote ${step.output} in a form this does not read`)
      return [event, rows]
    }))
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/** Read committed bytes; a working tree can be dirty or on a different branch. */
export function cachedExample({ repository, revision, file, checkout, current }) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error(`Invalid example revision: ${revision}`)
  if (holdsRevision(checkout, revision)) {
    const content = execFileSync('git', ['-C', checkout, 'show', `${revision}:${file}`],
      { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] })
    return { repository, revision, sha256: digest(content), content }
  }
  if (current?.repository !== repository || current?.revision !== revision ||
      typeof current.content !== 'string' || current.sha256 !== digest(current.content)) {
    throw new Error(`${repository}:${file}: no verified cache for ${revision}; provide its checkout and regenerate example sources`)
  }
  return current
}

/**
 * The first of `files` the revision holds, read like `cachedExample`. A path the
 * revision lacks is skipped, not fetched; the error names every path when none
 * is there. Without a checkout that has the revision, the cache decides: the path it holds a verified
 * copy of for this revision. `current` maps each path to its cached entry.
 */
export function cachedAlternative({ repository, revision, files, checkout, current }) {
  if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error(`Invalid example revision: ${revision}`)
  const online = holdsRevision(checkout, revision)
  const holds = (file) => {
    if (!online) {
      const entry = current?.[file]
      return entry?.repository === repository && entry?.revision === revision
    }
    try {
      execFileSync('git', ['-C', checkout, 'cat-file', '-e', `${revision}:${file}`], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  }
  const file = files.find(holds)
  if (file === undefined) throw new Error(`${repository}: none of ${files.join(', ')} ${online ? 'exists at' : 'is cached for'} ${revision}`)
  return { file, cached: cachedExample({ repository, revision, file, checkout, current: current?.[file] }) }
}

/**
 * The revision to read an example at. The shared pages quote ports that may be built from an older docs commit, which
 * published none of `files`; the committed copy then stands, at the revision it was read from.
 */
export function publishedRevision(files, revision, current) {
  const cached = files.map((file) => current[file]).filter(Boolean)
  return cached.some((entry) => entry.revision === revision) ? revision : cached[0]?.revision ?? revision
}

export function run() {
  const current = existsSync(OUT) ? readFileSync(OUT, 'utf8') : ''
  const previous = JSON.parse(current || '{}')
  const found = {}
  const offline = new Set()
  const published = Boolean(process.env.LIBTMUX_DOCS_PUBLISHED)
  const locate = (owner, product) => {
    // What a port published is read as published; a checkout here may be older than it.
    const checkout = published ? undefined : checkoutFor(owner, product)
    const source = sourceOf(owner, product, join(root, `site/src/data/api/${owner}.json`))
    if (!holdsRevision(checkout, source.revision)) offline.add(product ? `${owner}/${product}` : owner)
    return { ...source, checkout }
  }
  // A renderer unpacked for one port holds no other port's model, so it quotes none of their files.
  const present = (owner) => existsSync(join(root, `site/src/data/api/${owner}.json`)) || existsSync(join(root, `site/src/data/port-guides/${owner}.json`))
  for (const [key, { owner, product, file }] of wanted) {
    if (!present(owner)) continue
    const { repository, revision, checkout } = locate(owner, product)
    const at = published ? publishedRevision([key], revision, previous) : revision
    found[key] = cachedExample({ repository, revision: at, file, checkout, current: previous[key] })
  }
  for (const { owner, files } of choices) {
    if (!present(owner)) continue
    const { repository, revision, checkout } = locate(owner)
    const current = Object.fromEntries(files.map((file) => [file, previous[exampleSourceKey(owner, file)]]))
    const at = published ? publishedRevision(files, revision, current) : revision
    const resolved = cachedAlternative({ repository, revision: at, files, checkout, current })
    found[exampleSourceKey(owner, resolved.file)] = resolved.cached
  }
  const matrices = JSON.parse(readFileSync(MATRICES, 'utf8'))
  for (const [owner, { ci, events }] of planned) {
    if (!present(owner)) continue
    const { revision, checkout } = locate(owner)
    const cells = plannedEvents({ checkout, revision, ci, events, current: check ? undefined : matrices[owner] })
    // Without a plan what came with the port's data stands, and the port's page is refused if it is another revision's.
    // Ports pinned to the docs action's first commits read every port's plan and list its `inputs`, so it is there, empty.
    if (cells) matrices[owner] = { revision, workflow: ci.workflow, inputs: {}, events: cells }
  }
  const plans = `${JSON.stringify(matrices, null, 2)}\n`
  if (check && plans !== readFileSync(MATRICES, 'utf8')) throw new Error(`${MATRICES}: stale CI plans; run node scripts/gen-example-sources.mjs`)
  if (!check) writeFileSync(MATRICES, plans)
  const cache = Object.fromEntries(Object.entries(found).sort((a, b) => a[0].localeCompare(b[0])))
  const merged = `${JSON.stringify(cache, null, 2)}\n`
  if (check && merged !== current) throw new Error(`${OUT}: stale example sources; run node scripts/gen-example-sources.mjs`)
  if (!check) writeFileSync(OUT, merged)
  console.log(`gen-example-sources: ${check ? 'cache matches' : 'wrote'} ${Object.keys(cache).length} revision-bound example sources`)
  if (offline.size) console.log(`gen-example-sources: cached sources for ${[...offline].join(', ')}; checksums and revisions checked, source checkouts unavailable`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) run()
