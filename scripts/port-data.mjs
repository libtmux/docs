#!/usr/bin/env node
/**
 * The data the root site needs from a port, published beside the port's pages.
 *
 *   pack   SLUG OUT.json.gz        collect the port's files from site/src/data
 *   unpack BUNDLE.json.gz...       lay published bundles over the committed copies
 *
 * The root then describes the revision each port published, not the one last committed here.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

const data = join(import.meta.dirname, '../site/src/data')
const files = (slug) => [
  ...['json', 'nav.json', 'paths.json', 'behavior.json'].map((suffix) => `api/${slug}.${suffix}`),
  ...['api-sources', 'tmux-usage', 'mcp-transcripts', 'mcp-protocol', 'core-recordings'].map((dir) => `${dir}/${slug}.json`),
]
// Rows of files the ports share. A model, the examples quoted beside it and its dependencies describe one revision, so
// they are published and replaced together.
const EXAMPLES = join(data, 'example-sources.json')
const owns = (slug, key) => key.startsWith(`${slug}:`) || key.startsWith(`${slug}/`)
const dependencies = (slug) => existsSync(join(data, 'api-dependencies')) ? readdirSync(join(data, 'api-dependencies')).filter((name) => name.startsWith(`${slug}.`)).map((name) => `api-dependencies/${name}`) : []
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
const [mode, ...args] = process.argv.slice(2)
if (mode === 'pack') {
  const [slug, out] = args
  const found = [...files(slug), ...dependencies(slug)].filter((file) => existsSync(join(data, file)))
  const bundle = { schema: 1, port: slug, files: Object.fromEntries(found.map((file) => [file, read(join(data, file))])),
    examples: Object.fromEntries(Object.entries(read(EXAMPLES)).filter(([key]) => owns(slug, key))) }
  writeFileSync(out, gzipSync(JSON.stringify(bundle), { level: 9 }))
  console.log(`${slug}: ${found.length} files`)
} else if (mode === 'unpack') {
  for (const path of args) {
    const { schema, port, files: contents, examples } = JSON.parse(gunzipSync(readFileSync(path)))
    if (schema !== 1) throw new Error(`${path}: unknown schema ${schema}`)
    const allowed = new Set(files(port))
    for (const [file, value] of Object.entries(contents)) {
      if (!allowed.has(file) && !/^api-dependencies\/[a-z]+\.[a-z]+\.json$/.test(file)) throw new Error(`${path}: ${port} may not write ${file}`)
      writeFileSync(join(data, file), `${JSON.stringify(value, null, 2)}\n`)
    }
    const kept = Object.entries(read(EXAMPLES)).filter(([key]) => !owns(port, key))
    writeFileSync(EXAMPLES, `${JSON.stringify(Object.fromEntries([...kept, ...Object.entries(examples)].sort((a, b) => a[0].localeCompare(b[0]))), null, 2)}\n`)
    console.log(`${port}: ${Object.keys(contents).length} files, ${Object.keys(examples).length} examples`)
  }
} else throw new Error('pack SLUG OUT | unpack BUNDLE...')
