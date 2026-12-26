#!/usr/bin/env node
/**
 * Build one search index from the root site and every published tree's search bundle.
 *
 * Usage: node scripts/index-search.mjs --out DIR [--site DIR] --trees DIR     (DIR/<tree>/search.ndjson.gz)
 */
import { createReadStream, existsSync, readdirSync } from 'node:fs'
import { join, posix } from 'node:path'
import { createInterface } from 'node:readline'
import { parseArgs } from 'node:util'
import { createGunzip } from 'node:zlib'

const { out, site, trees } = parseArgs({ options: { out: { type: 'string' }, site: { type: 'string' }, trees: { type: 'string' } } }).values
if (!out || !trees) throw new Error('--out and --trees are required')
const bundle = 'search.ndjson.gz'
// Pagefind is the site package's dependency.
const { createIndex, close } = await import(new URL('../site/node_modules/pagefind/lib/index.js', import.meta.url).href)
const fail = ({ errors }) => { if (errors?.length) throw new Error(errors.join('\n')) }
const created = await createIndex({})
fail(created)
const { index } = created
const counts = {}
if (site) { const added = await index.addDirectory({ path: site }); fail(added); counts.site = added.page_count }
for (const tree of readdirSync(trees, { recursive: true }).filter((name) => existsSync(join(trees, name, bundle))).sort()) {
  let pages = 0, batch = []
  const flush = async () => { for (const added of await Promise.all(batch)) fail(added); batch = [] }
  for await (const line of createInterface({ input: createReadStream(join(trees, tree, bundle)).pipe(createGunzip()), crlfDelay: Infinity })) {
    const { path, content } = JSON.parse(line)
    if (!posix.normalize(path).startsWith(`${tree}/`)) throw new Error(`${tree} may not index ${path}`)
    batch.push(index.addHTMLFile({ sourcePath: path, content }))
    pages++
    if (batch.length === 64) await flush()
  }
  await flush()
  counts[tree] = pages
}
fail(await index.writeFiles({ outputPath: out }))
await close()
console.log(JSON.stringify(counts))
