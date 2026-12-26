#!/usr/bin/env node
/**
 * SPIKE. Move one port's documentation between a renderer and a port repository.
 *
 *   extract  RENDERER SLUG DOCS   take every file and row of SLUG out of the renderer
 *   apply    RENDERER DOCS        lay a port's docs directory over a renderer without it
 *
 * DOCS holds libtmux-docs.toml (the port's record), pages/, brand/, data/ and overrides/.
 */
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

const [, , mode, renderer, ...rest] = process.argv
// split RENDERER DOCS_ROOT | join RENDERER DOCS_ROOT FULL_PORTS(comma list or 'all')
const { parse, stringify } = createRequire(join(renderer, 'package.json'))('smol-toml')
const at = (...parts) => join(renderer, ...parts)
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const save = (file, value) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`) }

// Whole files or directories a port owns, renderer path -> path in DOCS.
const owned = (slug) => [
  [`site/src/content/docs/ports/${slug}`, 'pages'],
  [`site/public/brand/${slug}`, 'brand/site'],
  [`site/public/brand/languages/${slug}`, 'brand/language'],
  ...['json', 'nav.json', 'paths.json', 'behavior.json'].map((x) => [`site/src/data/api/${slug}.${x}`, `data/api.${x}`]),
  ...['api-sources', 'port-guides', 'tmux-usage', 'mcp-transcripts', 'mcp-protocol', 'core-recordings'].map((x) => [`site/src/data/${x}/${slug}.json`, `data/${x}.json`]),
]
const dependencies = (slug) => existsSync(at('site/src/data/api-dependencies')) ? readdirSync(at('site/src/data/api-dependencies')).filter((name) => name.startsWith(`${slug}.`)) : []
// Files every port shares, and where in each one a port's rows sit.
const SHARED = {
  'site/src/data': ['core-apis', 'core-capabilities', 'core-home', 'home-examples', 'landing-examples', 'manifest-packages', 'mcp-tools', 'mcp-wraps', 'mentions', 'product-copy', 'registry', 'tmux-capabilities', 'workspace-showcase', 'example-sources', 'parity', 'workspace-entities', 'core-example-matrices', 'api-behavior-curated'],
  'scripts/tmux-usage': ['claims', 'conditions', 'dispatchers', 'exclusions', 'forwarders', 'guards', 'not-senders', 'preflights'],
  scripts: ['xref-floor', 'type-links-ceiling'],
}
const sharedFile = (dir, name) => [at(dir, `${name}.json`), at('scripts', `${name}.json`)].find(existsSync)

/** Remove SLUG's entries, recording the path and position of each so apply can restore the order. */
function split(value, slug, path = [], out = []) {
  if (Array.isArray(value)) {
    const kept = []
    value.forEach((entry, index) => {
      if (entry === slug || entry?.port === slug) out.push({ path, index, value: entry })
      else kept.push(entry)
    })
    value.length = 0; value.push(...kept)
    // Rows about several ports, such as an entity and the ports that have it, name this one inside.
    kept.forEach((entry, index) => { if (entry && typeof entry === 'object') split(entry, slug, [...path, index], out) })
  } else if (value && typeof value === 'object') {
    const keys = Object.keys(value)
    keys.forEach((key, index) => {
      if (key === slug || key.startsWith(`${slug}:`) || key.startsWith(`${slug}/`)) { out.push({ path, index, key, value: value[key] }); delete value[key] }
      else if (path.length < 5) split(value[key], slug, [...path, key], out)
    })
  }
  return out
}
function join_(value, rows) {
  // A nested row was recorded after its list had shrunk, so the deepest go back first.
  for (const { path, index, key, value: row } of [...rows].sort((a, b) => b.path.length - a.path.length)) {
    const target = path.reduce((node, step) => node[step], value)
    if (Array.isArray(target)) target.splice(index, 0, row)
    else {
      const entries = Object.entries(target); entries.splice(index, 0, [key, row])
      for (const k of Object.keys(target)) delete target[k]
      Object.assign(target, Object.fromEntries(entries))
    }
  }
}


const portsFile = at('site/src/lib/ports.ts')
const [docsRoot, full] = rest
if (mode === 'split') {
  const { PORTS } = await import(pathToFileURL(portsFile).href)
  const order = PORTS.map((port) => port.slug)
  const files = Object.entries(SHARED).flatMap(([dir, names]) => names.map((name) => sharedFile(dir, name)).filter(Boolean))
  const values = new Map(files.map((file) => [file, json(file)]))
  for (const record of PORTS) {
    const docs = join(docsRoot, record.slug)
    mkdirSync(join(docs, 'overrides'), { recursive: true })
    writeFileSync(join(docs, 'libtmux-docs.toml'), stringify({ schema: 1, port: JSON.parse(JSON.stringify(record)) }))
    for (const [from, to] of owned(record.slug)) if (existsSync(at(from))) { cpSync(at(from), join(docs, to), { recursive: true }); rmSync(at(from), { recursive: true }) }
    for (const name of dependencies(record.slug)) { cpSync(at('site/src/data/api-dependencies', name), join(docs, 'data/api-dependencies', name)); rmSync(at('site/src/data/api-dependencies', name)) }
    const rows = {}
    for (const file of files) { const taken = split(values.get(file), record.slug); if (taken.length) rows[file.slice(renderer.length + 1)] = taken }
    save(join(docs, 'data/shared-rows.json'), rows)
  }
  for (const [file, value] of values) writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)
  save(join(docsRoot, 'order.json'), order)
  // ports.ts keeps the types and helpers; the records come from the ports. A renderer split before already reads them.
  if (readFileSync(portsFile, 'utf8').includes('const CORE_PORTS: readonly Port[] = [')) {
    const source = readFileSync(portsFile, 'utf8')
    const start = source.indexOf('const CORE_PORTS: readonly Port[] = ['), end = source.indexOf('\nexport const PORTS: readonly Port[]')
    const after = source.indexOf('\n])\n', end) + 4
    writeFileSync(portsFile, `${source.slice(0, start).replace("import { withPortRoot }", "import { REGISTERED } from './registered-ports.ts'\nimport { withPortRoot }")}export const PORTS = REGISTERED as readonly Port[]\n${source.slice(after)}`)
  }
} else if (mode === 'join') {
  const order = json(join(docsRoot, 'order.json'))
  const wanted = full === 'all' ? order : full.split(',')
  const records = order.map((slug) => parse(readFileSync(join(docsRoot, slug, 'libtmux-docs.toml'), 'utf8')).port)
  writeFileSync(at('site/src/lib/registered-ports.ts'), `/** Every port's docs/libtmux-docs.toml. */\nexport const REGISTERED: readonly unknown[] = ${JSON.stringify(records, null, 2)}\n`)
  const values = new Map()
  // Rows went out port by port, so the last one out goes back first.
  for (const slug of [...order].reverse()) if (wanted.includes(slug)) {
    const docs = join(docsRoot, slug)
    for (const [to, from] of owned(slug)) if (existsSync(join(docs, from))) cpSync(join(docs, from), at(to), { recursive: true })
    if (existsSync(join(docs, 'data/api-dependencies'))) cpSync(join(docs, 'data/api-dependencies'), at('site/src/data/api-dependencies'), { recursive: true })
    for (const [file, rows] of Object.entries(json(join(docs, 'data/shared-rows.json')))) {
      if (!values.has(file)) values.set(file, json(at(file)))
      join_(values.get(file), rows)
    }
  }
  for (const [file, value] of values) writeFileSync(at(file), `${JSON.stringify(value, null, 2)}\n`)
  console.log(`${records.length} records, ${wanted.length} with pages and data`)
}
