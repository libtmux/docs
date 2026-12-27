#!/usr/bin/env node
/**
 * Download what each published tree says about itself, for the build of the shared pages.
 *
 *   fetch-published.mjs OUT [--records | --data]
 *
 * Every port, and every tmux version, publishes its own tree. The shared pages quote the ports, link into them, and hold the search
 * index and address catalogs over all of them. The files here answer for a tree without its pages. OUT/trees.json names
 * the build of each one, so a scheduled run can tell whether any moved;
 * `--records` fetches only what that takes. `--data` fetches only the ports' own data, which is what the build of one
 * port needs of the others.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { BUNDLE, registry } from './port-docs.mjs'

const ORIGIN = process.env.LIBTMUX_DOCS_SITE || 'https://libtmux.org'
const RECORD = 'build-provenance.json'
const FILES = [BUNDLE, 'docs.json', 'targets.json', 'search.ndjson.gz']
/** The tmux versions this repository publishes, each as a tree of its own. */
export const TMUX_TREES = ['latest', ...JSON.parse(readFileSync(new URL('../site/src/data/tmux/versions.json', import.meta.url), 'utf8'))
  .versions.map(({ version }) => version)].map((version) => `tmux/${version}`)

/** The file's bytes, or null where the site has no such file. Anything else is an error, not an absence. */
async function fetchFile(path) {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${ORIGIN}/${path}`, { signal: AbortSignal.timeout(120_000) })
      // A private bucket answers 403 for a missing object.
      if (response.status === 404 || response.status === 403) return null
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      return Buffer.from(await response.arrayBuffer())
    } catch (error) {
      if (attempt === 3) throw new Error(`${path}: ${error.message}`, { cause: error })
    }
  }
}

async function main([out, flag]) {
  if (!out || (flag && !['--records', '--data'].includes(flag))) throw new Error('Usage: fetch-published.mjs OUT [--records | --data]')
  const save = (tree, name, bytes) => { const file = join(out, tree, name); mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, bytes) }
  if (flag === '--data') {
    const found = await Promise.all(Object.keys(registry()).map(async (slug) => {
      const bytes = await fetchFile(`${slug}/${BUNDLE}`)
      if (bytes) save(slug, BUNDLE, bytes)
      return bytes?.length ?? 0
    }))
    console.log(`data of ${found.filter(Boolean).length} ports, ${(found.reduce((sum, size) => sum + size, 0) / 1e6).toFixed(1)} MB`)
    return
  }
  const trees = {}
  const absent = []
  await Promise.all([...Object.keys(registry()), ...TMUX_TREES].map(async (tree) => {
    const record = await fetchFile(`${tree}/${RECORD}`)
    if (!record) return absent.push(tree)
    trees[tree] = createHash('sha256').update(record).digest('hex')
    save(tree, RECORD, record)
    if (flag !== '--records') await Promise.all(FILES.map(async (name) => {
      const bytes = await fetchFile(`${tree}/${name}`)
      if (bytes) save(tree, name, bytes)
    }))
  }))
  mkdirSync(out, { recursive: true })
  writeFileSync(join(out, 'trees.json'), `${JSON.stringify(Object.fromEntries(Object.entries(trees).sort()), null, 2)}\n`)
  console.log(`${Object.keys(trees).length} published trees${absent.length ? `; not published: ${absent.sort().join(', ')}` : ''}`)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2))
