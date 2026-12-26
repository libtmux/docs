#!/usr/bin/env node
/**
 * Build one search index from the root site and every port's search bundle.
 *
 * Usage: node scripts/index-search.mjs --out DIR [--site DIR] BUNDLE...
 */
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { createGunzip } from 'node:zlib'

const args = process.argv.slice(2)
const take = (name) => { const at = args.indexOf(name); return at < 0 ? undefined : args.splice(at, 2)[1] }
const out = take('--out'), site = take('--site')
if (!out) throw new Error('--out is required')
// Pagefind is the site package's dependency.
const { createIndex, close } = await import(new URL('../site/node_modules/pagefind/lib/index.js', import.meta.url).href)
const fail = ({ errors }) => { if (errors?.length) throw new Error(errors.join('\n')) }
const created = await createIndex({})
fail(created)
const { index } = created
const counts = {}
if (site) { const added = await index.addDirectory({ path: site }); fail(added); counts.site = added.page_count }
for (const bundle of args) {
  let pages = 0, batch = []
  const flush = async () => { for (const added of await Promise.all(batch)) fail(added); batch = [] }
  for await (const line of createInterface({ input: createReadStream(bundle).pipe(createGunzip()), crlfDelay: Infinity })) {
    const { path, content } = JSON.parse(line)
    batch.push(index.addHTMLFile({ sourcePath: path, content }))
    pages++
    if (batch.length === 64) await flush()
  }
  await flush()
  counts[bundle.split('/').slice(-3, -1).join('/')] = pages
}
fail(await index.writeFiles({ outputPath: out }))
await close()
console.log(JSON.stringify(counts))
