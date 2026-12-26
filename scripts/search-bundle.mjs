#!/usr/bin/env node
/**
 * Write the part of a finished tree that search reads, as one compressed file.
 *
 * Pagefind indexes `data-pagefind-body` plus any filter, metadata or sort
 * element elsewhere on the page. Shipping those alone lets the root site build
 * one index over every port without downloading its pages.
 *
 * Usage: node scripts/search-bundle.mjs <tree> <path-under-root> <output.ndjson.gz>
 */
import { createWriteStream, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { once } from 'node:events'
import { createGzip } from 'node:zlib'

const ATTRS = String.raw`(?:\s+[^\s=>"'/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>"']+))?)*`
const TAG = new RegExp(String.raw`<([a-z][a-z0-9-]*)(${ATTRS})\s*/?>`, 'gi')
const DROP = /<(script|style|svg|template)\b[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/gi
const attribute = (attrs, name) => new RegExp(String.raw`(?:^|\s)${name}(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?(?=\s|$)`, 'i').exec(attrs)

/** End offset of the element whose opening tag starts at `start`. */
function elementEnd(html, name, start) {
  const step = new RegExp(String.raw`<(/?)${name}(?=[\s>/])[^>]*>`, 'gi')
  step.lastIndex = start
  let depth = 0
  for (let match; (match = step.exec(html));) {
    depth += match[1] ? -1 : 1
    if (depth === 0) return step.lastIndex
  }
  throw new Error(`Unclosed <${name}>`)
}

/** Returns null for a page search does not index. */
export function searchable(html) {
  const lang = /<html\b[^>]*\blang="([^"]*)"/i.exec(html)?.[1]
  const page = html.slice(Math.max(0, html.search(/<body\b/i))).replace(DROP, '')
  const parts = []
  let body = false
  let end = 0
  TAG.lastIndex = 0
  for (let match; (match = TAG.exec(page));) {
    if (match.index < end || !match[2].includes('data-pagefind-')) continue
    if (attribute(match[2], 'data-pagefind-body')) {
      body = true
      end = elementEnd(page, match[1], match.index)
      parts.push(page.slice(match.index, end))
      TAG.lastIndex = end
    } else for (const name of ['filter', 'meta', 'sort']) {
      const value = attribute(match[2], `data-pagefind-${name}`)
      if (!value) continue
      // An inline `key:value` needs no element text; anything else would.
      if (!/^[^\[\]]+:/.test(value[1] ?? value[2] ?? '')) throw new Error(`Search ${name} outside the body reads page text: ${match[0]}`)
      parts.push(`<div data-pagefind-${name}="${value[1] ?? value[2]}" hidden></div>`)
    }
  }
  return body ? `<html lang="${lang ?? 'en'}"><body>${parts.join('')}</body></html>` : null
}

export async function writeBundle(tree, prefix, output) {
  const gzip = createGzip({ level: 6 })
  const file = createWriteStream(output)
  gzip.pipe(file)
  let pages = 0
  for (const name of readdirSync(tree, { recursive: true }).filter((name) => name.endsWith('.html')).sort()) {
    const content = searchable(readFileSync(join(tree, name), 'utf8'))
    if (content === null) continue
    pages++
    if (!gzip.write(`${JSON.stringify({ path: `${prefix}${name}`, content })}\n`)) await once(gzip, 'drain')
  }
  gzip.end()
  await once(file, 'close')
  return pages
}

if (process.argv[1]?.endsWith('search-bundle.mjs')) {
  const [tree, prefix, output] = process.argv.slice(2)
  if (!output || !prefix.endsWith('/')) throw new Error('Usage: search-bundle.mjs TREE PATH/ OUTPUT.ndjson.gz')
  console.log(JSON.stringify({ pages: await writeBundle(tree, prefix, output) }))
}
