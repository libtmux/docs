#!/usr/bin/env node
/**
 * Add each port's own page list to the root's docs.json, so it still names every page of the site.
 *
 *   --root DIR/docs.json --trees DIR     (DIR/<port>/docs.json, from fetch-published.mjs)
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

const { root, trees } = parseArgs({ options: { root: { type: 'string' }, trees: { type: 'string' } } }).values
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const manifest = read(root)
const ports = readdirSync(trees).filter((port) => existsSync(join(trees, port, 'docs.json')))
const origin = new URL(manifest.pages[0].url).origin
const within = (port, url) => new URL(url).href.startsWith(`${origin}/${port}/`)
const own = manifest.pages.filter(({ url }) => !ports.some((port) => within(port, url)))
const pages = [...own, ...ports.flatMap((port) => read(join(trees, port, 'docs.json')).pages.filter(({ url }) => within(port, url)))]
writeFileSync(root, `${JSON.stringify({ ...manifest, pages }, null, 2)}\n`)
console.log(JSON.stringify({ ports: ports.length, own: own.length, pages: pages.length }))
