#!/usr/bin/env node
/**
 * Download what each published tree says about itself, for the build of the shared pages.
 *
 *   fetch-published.mjs OUT [--records | --data]
 *
 * Every port, and every tmux version, publishes its own tree. The shared pages quote the ports, link into them, and hold the search
 * index and address catalogs over all of them. The files here answer for a tree without its pages. OUT/trees.json names
 * the build of each one and this docs commit, so a scheduled run can tell whether the site shows both; `--records`
 * fetches only what that takes. `--data` fetches only the ports' own data, which is what the build of one port needs of
 * the others.
 *
 * A tree uploads its record last, so during an upload the record can name other bytes than the site holds. Each file is
 * checked against the record, and a tree in that state is read again until the two agree.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BUNDLE, readable, registry } from './port-docs.mjs'

const ORIGIN = process.env.LIBTMUX_DOCS_SITE || 'https://libtmux.org'
/**
 * Where to read the data of a port that still publishes it in the format before this one. The trial of the docs action
 * put every port there. Remove this, and `present`, once all of them publish with the action.
 */
const TRIAL = process.env.LIBTMUX_DOCS_TRIAL_SITE || 'https://dev.libtmux.org'
const RECORD = 'build-provenance.json'
const FILES = [BUNDLE, 'docs.json', 'targets.json', 'search.ndjson.gz']
/** An upload takes minutes, and the edge keeps a file for five. */
const WAITS = Array(6).fill(Number(process.env.LIBTMUX_DOCS_RETRY_MS ?? 60_000))
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
/** The tmux versions this repository publishes, each as a tree of its own. */
export const TMUX_TREES = ['latest', ...JSON.parse(readFileSync(new URL('../site/src/data/tmux/versions.json', import.meta.url), 'utf8'))
  .versions.map(({ version }) => version)].map((version) => `tmux/${version}`)

/** The file's bytes, or null where the site has no such file. Anything else is an error, not an absence. */
async function fetchFile(path, origin = ORIGIN) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${origin}/${path}`, { signal: AbortSignal.timeout(120_000) })
      // A missing file answers 404. A 403 is a block of this client, and reading it as an absence would publish a
      // site without its ports.
      if (response.status === 404) return null
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return Buffer.from(await response.arrayBuffer())
    } catch (error) {
      if (attempt === 3) throw new Error(`${path}: ${error.message}`, { cause: error })
    }
  }
}

/** A port's data in the present format. Without it the port would drop out of every other port's pages. */
async function present(slug, bytes) {
  if (!bytes || readable(bytes)) return bytes
  const path = `${slug}/${BUNDLE}`
  const moved = await fetchFile(path, TRIAL)
  if (!moved || !readable(moved)) throw new Error(`${path} is in a format this version does not read, and ${TRIAL} has no other`)
  console.log(`::notice::${slug} has not moved to the docs action; its data is from ${TRIAL}`)
  return moved
}

/** One tree's files by name, or null where it has not published. */
async function fetchTree(tree, recordsOnly) {
  for (const wait of [...WAITS, null]) {
    const record = await fetchFile(`${tree}/${RECORD}`)
    if (!record || recordsOnly) return record && new Map([[RECORD, record]])
    const recorded = new Map(JSON.parse(record).files.map((file) => [file.path, file.sha256]))
    const files = new Map([[RECORD, record]])
    await Promise.all(FILES.filter((name) => recorded.has(name)).map(async (name) => files.set(name, await fetchFile(`${tree}/${name}`))))
    const wrong = FILES.find((name) => files.has(name) && (!files.get(name) || sha256(files.get(name)) !== recorded.get(name)))
    if (!wrong) {
      if (files.has(BUNDLE)) files.set(BUNDLE, await present(tree, files.get(BUNDLE)))
      return files
    }
    if (wait === null) throw new Error(`${tree}/${wrong} does not match ${tree}/${RECORD}`)
    await new Promise((done) => setTimeout(done, wait))
  }
}

async function main([out, flag]) {
  if (!out || (flag && !['--records', '--data'].includes(flag))) throw new Error('Usage: fetch-published.mjs OUT [--records | --data]')
  if (flag === '--data') {
    // One file, so it always agrees with itself. Waiting for a tree's record would hold up a port's build while the
    // other ports publish.
    const found = await Promise.all(Object.keys(registry()).map(async (slug) => {
      const bytes = await present(slug, await fetchFile(`${slug}/${BUNDLE}`))
      if (!bytes) return 0
      mkdirSync(join(out, slug), { recursive: true })
      writeFileSync(join(out, slug, BUNDLE), bytes)
      return bytes.length
    }))
    console.log(`data of ${found.filter(Boolean).length} ports, ${(found.reduce((sum, size) => sum + size, 0) / 1e6).toFixed(1)} MB`)
    return
  }
  const trees = {}
  const absent = []
  await Promise.all([...Object.keys(registry()), ...TMUX_TREES].map(async (tree) => {
    const files = await fetchTree(tree, flag === '--records')
    if (!files) return absent.push(tree)
    trees[tree] = sha256(files.get(RECORD))
    mkdirSync(join(out, tree), { recursive: true })
    for (const [name, bytes] of files) writeFileSync(join(out, tree, name), bytes)
  }))
  mkdirSync(out, { recursive: true })
  // An action is downloaded without its history, so it says which commit it is.
  const docs = process.env.LIBTMUX_DOCS_ACTION_SHA || execFileSync('git', ['-C', import.meta.dirname, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
  writeFileSync(join(out, 'trees.json'), `${JSON.stringify({ docs, trees: Object.fromEntries(Object.entries(trees).sort()) }, null, 2)}\n`)
  console.log(`${Object.keys(trees).length} published trees${absent.length ? `; not published: ${absent.sort().join(', ')}` : ''}`)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2))
