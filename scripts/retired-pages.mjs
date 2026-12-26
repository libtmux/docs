#!/usr/bin/env node
/**
 * Keep the addresses a port has already published.
 *
 *   --previous build-provenance.json   the tree being replaced
 *   --tree DIR                         the tree about to be published
 *   --base /<port>/
 *
 * A page the new tree lacks becomes a redirect to its nearest remaining parent, so links in other ports and in search
 * engines keep working until those pages are rebuilt. Redirects are carried forward like any other page.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseArgs } from 'node:util'

const { previous, tree, base } = parseArgs({ options: { previous: { type: 'string' }, tree: { type: 'string' }, base: { type: 'string' } } }).values
const origin = process.env.LIBTMUX_DOCS_SITE || 'https://libtmux.org'
const page = (path) => /(^|\/)index\.html$/.test(path)
const gone = JSON.parse(readFileSync(previous, 'utf8')).files.map(({ path }) => path).filter((path) => page(path) && !existsSync(join(tree, path)))
for (const path of gone) {
  let parent = dirname(dirname(path))
  while (parent !== '.' && !existsSync(join(tree, parent, 'index.html'))) parent = dirname(parent)
  const target = `${base}${parent === '.' ? '' : `${parent}/`}`
  mkdirSync(join(tree, dirname(path)), { recursive: true })
  writeFileSync(join(tree, path), `<!doctype html><html lang="en"><meta charset="utf-8"><title>This page has moved</title>` +
    `<meta name="robots" content="noindex"><link rel="canonical" href="${origin}${target}">` +
    `<meta http-equiv="refresh" content="0;url=${target}"><a href="${target}">Continue to the reference</a></html>\n`)
}
console.log(`${gone.length} retired page(s) redirected`)
