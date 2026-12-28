#!/usr/bin/env node
/**
 * Every link from the root site, or from one port, into a published tree lands on a page.
 *
 * Each port, and each tmux version, publishes `build-provenance.json`, which lists every file in its
 * tree, and `targets.json`, which lists every documented anchor. Those two
 * files answer for the tree, so the check needs none of its pages.
 *
 * A port built from the same docs commit must have every page linked. One built from another commit may lack a page
 * this one added, and gains it when its own repository next publishes, so that link is a warning. So is every link into
 * tmux, whose record names no docs commit: a pull request's preview checks those over the whole site.
 *
 * One port cannot repair what another tree lacks, so `--port` only warns. The port's links into its own tree are for
 * check-links.mjs, which has the pages.
 *
 * Usage: node scripts/check-published-links.mjs --site DIR --trees DIR (--docs SHA | --port NAME)
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { decodeHTMLAttribute } from 'entities'
import { gunzipSync } from 'node:zlib'

const { values } = parseArgs({ options: { site: { type: 'string' }, trees: { type: 'string' }, docs: { type: 'string' }, port: { type: 'string' } } })
if (!values.site || !values.trees || !values.docs === !values.port) throw new Error('--site, --trees and either --docs or --port are required')
const read = (file) => { const bytes = readFileSync(file); return JSON.parse(bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes) }
const files = new Map()
const sameDocs = new Set()
for (const tree of Object.keys(read(join(values.trees, 'trees.json')).trees)) {
  if (tree === values.port) continue
  const record = read(join(values.trees, tree, 'build-provenance.json'))
  files.set(tree, new Set(record.files.map((file) => file.path)))
  if (values.docs && record.docs?.sha === values.docs) sameDocs.add(tree)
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
  if (!(tree.has(path) || tree.has(`${path}${path && !path.endsWith('/') ? '/' : ''}index.html`))) missing.push({ link: raw, page, broken: sameDocs.has(name) })
}
console.log(JSON.stringify({ trees: files.size, pages, links: seen.size, missing: missing.length }))
for (const { link, page, broken } of missing) {
  console.log(`::${broken ? 'error' : 'warning'}::${link} has no page${values.port ? ' on the site' : broken ? '' : ' until its tree is published from this docs commit'}; linked from ${page}`)
}
if (missing.some(({ broken }) => broken)) process.exit(1)
