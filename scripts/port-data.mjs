#!/usr/bin/env node
/**
 * The data the root site needs from a port, published beside the port's pages.
 *
 *   pack   SLUG OUT.json.gz        collect the port's files from site/src/data
 *   unpack DIR/SLUG/BUNDLE.json.gz...   lay published bundles over the committed copies
 *
 * The root then describes the revision each port published, not the one last committed here. A bundle may write only
 * the data of the port whose folder it came from.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'
import { locateExcerpt } from '../site/src/lib/example-excerpt.ts'
import { exampleSourceKey } from '../site/src/lib/example-source.ts'
import { isGap, landingCacheKey, landingRanges } from '../site/src/lib/port-landing.ts'
import { LANG_TO_PORT, parseMeta } from '../site/src/plugins/remark-port-code.mjs'

const data = join(import.meta.dirname, '../site/src/data')
const files = (slug) => [
  ...['json', 'nav.json', 'paths.json', 'behavior.json'].map((suffix) => `api/${slug}.${suffix}`),
  ...['port-guides', 'api-sources', 'tmux-usage', 'mcp-transcripts', 'mcp-protocol', 'core-recordings'].map((dir) => `${dir}/${slug}.json`),
]
// Rows of files the ports share. A model, its guides, the examples quoted beside it and its dependencies describe one
// revision, so they are published and replaced together.
const EXAMPLES = join(data, 'example-sources.json')
const owns = (slug, key) => key.startsWith(`${slug}:`) || key.startsWith(`${slug}/`)
const dependencies = (slug) => existsSync(join(data, 'api-dependencies')) ? readdirSync(join(data, 'api-dependencies')).filter((name) => name.startsWith(`${slug}.`)).map((name) => `api-dependencies/${name}`) : []
const read = (file) => JSON.parse(readFileSync(file, 'utf8'))
/** Each part of a port's file this docs commit quotes, by the file's key: on the landing pages, and in a page's fence. */
const quotes = () => {
  const landing = Object.entries(read(join(data, 'landing-examples.json'))).flatMap(([port, products]) => Object.entries(products)
    .filter(([, entry]) => !isGap(entry)).map(([product, entry]) => [landingCacheKey(port, product, entry.file), landingRanges(entry)]))
  const pages = join(data, '../content/docs')
  const fences = (existsSync(pages) ? readdirSync(pages, { recursive: true }) : []).filter((name) => /\.mdx?$/.test(name))
    .flatMap((name) => [...readFileSync(join(pages, name), 'utf8').matchAll(/^ {0,3}```(\w+) (.*)$/gm)])
    .map(([, lang, meta]) => ({ owner: LANG_TO_PORT[lang.toLowerCase()], ...parseMeta(meta) })).filter(({ owner, file, from }) => owner && file && from)
    .map(({ owner, file, from, to }) => [exampleSourceKey(owner, file), [{ from, to }]])
  return [...landing, ...fences]
}
const [mode, ...args] = process.argv.slice(2)
if (mode === 'pack') {
  const [slug, out] = args
  const found = [...files(slug), ...dependencies(slug)].filter((file) => existsSync(join(data, file)))
  const bundle = { schema: 1, port: slug, files: Object.fromEntries(found.map((file) => [file, read(join(data, file))])),
    examples: Object.fromEntries(Object.entries(read(EXAMPLES)).filter(([key]) => owns(slug, key))) }
  writeFileSync(out, gzipSync(JSON.stringify(bundle), { level: 9 }))
  console.log(`${slug}: ${found.length} files`)
} else if (mode === 'unpack') {
  const quoted = quotes()
  for (const path of args) {
    const { schema, port, files: contents, examples } = JSON.parse(gunzipSync(readFileSync(path)))
    if (schema !== 1) throw new Error(`${path}: unknown schema ${schema}`)
    if (port !== basename(dirname(resolve(path)))) throw new Error(`${path} holds the data of ${port}`)
    const allowed = new Set(files(port))
    const dependency = new RegExp(`^api-dependencies/${port}\\.[a-z]+\\.json$`)
    for (const file of Object.keys(contents)) if (!allowed.has(file) && !dependency.test(file)) throw new Error(`${path}: ${port} may not write ${file}`)
    for (const key of Object.keys(examples)) if (!owns(port, key)) throw new Error(`${path}: ${port} may not write the example ${key}`)
    for (const [file, value] of Object.entries(contents)) writeFileSync(join(data, file), `${JSON.stringify(value, null, 2)}\n`)
    // The port may be built from an older docs commit than this one, which quoted fewer files. Those keep their copy.
    // So does an example the port has since changed so that a line quoted here is gone.
    const committed = read(EXAMPLES)
    for (const [key, ranges] of quoted) {
      if (!examples[key] || !committed[key]) continue
      try { for (const range of ranges) locateExcerpt(examples[key].content, range, key) } catch (error) {
        console.log(`::warning::${error.message}; the copy committed here stands`)
        examples[key] = committed[key]
      }
    }
    writeFileSync(EXAMPLES, `${JSON.stringify(Object.fromEntries(Object.entries({ ...committed, ...examples }).sort((a, b) => a[0].localeCompare(b[0]))), null, 2)}\n`)
    console.log(`${port}: ${Object.keys(contents).length} files, ${Object.keys(examples).length} examples`)
  }
} else throw new Error('pack SLUG OUT | unpack BUNDLE...')
