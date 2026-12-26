#!/usr/bin/env node
/**
 * Every link from the root site into a published tree lands on a page.
 *
 * Each port, and each tmux version, publishes `build-provenance.json`, which lists every file in its
 * tree, and `targets.json`, which lists every documented anchor. Those two
 * files answer for the tree, so the check needs none of its pages.
 *
 * Usage: node scripts/check-published-links.mjs --site DIR --trees DIR [--report]
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { decodeHTMLAttribute } from 'entities'
import { gunzipSync } from 'node:zlib'

const { values } = parseArgs({ options: { site: { type: 'string' }, trees: { type: 'string' }, report: { type: 'boolean' } } })
if (!values.site || !values.trees) throw new Error('--site and --trees are required')
const read = (file) => { const bytes = readFileSync(file); return JSON.parse(bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes) }
const files = new Map()
for (const tree of Object.keys(read(join(values.trees, 'trees.json')))) {
  files.set(tree, new Set(read(join(values.trees, tree, 'build-provenance.json')).files.map((file) => file.path)))
}
/** The published tree an address is in, and the rest of the address: `['go', 'guides/']`, or `['tmux/latest', 'manual/']`. */
const split = (path) => {
  const parts = path.split('/').slice(1)
  const depth = parts[0] === 'tmux' ? 2 : 1
  return [parts.slice(0, depth).join('/'), parts.slice(depth).join('/')]
}
const seen = new Map()
let pages = 0
for (const name of readdirSync(values.site, { recursive: true })) {
  if (!name.endsWith('.html')) continue
  pages++
  for (const [, raw] of readFileSync(join(values.site, name), 'utf8').matchAll(/\shref="(\/[^"#?]*)/g)) {
    if (files.has(split(raw)[0]) && !seen.has(raw)) seen.set(raw, name)
  }
}
const missing = []
for (const [raw, page] of seen) {
  const [name, path] = split(decodeURIComponent(decodeHTMLAttribute(raw)))
  const tree = files.get(name)
  if (!(tree.has(path) || tree.has(`${path}${path && !path.endsWith('/') ? '/' : ''}index.html`))) missing.push({ link: raw, page })
}
console.log(JSON.stringify({ trees: files.size, pages, links: seen.size, missing: missing.length }))
for (const { link, page } of missing.slice(0, 20)) console.log(`  ${link}  from ${page}`)
if (missing.length && !values.report) process.exit(1)
