#!/usr/bin/env node
/**
 * Bring the ports' documentation into this repository's build, and send it out again.
 *
 * A port keeps its own documentation: `docs/libtmux-docs.toml` describes the port, and beside it are `pages/`, `data/`
 * and `overrides/`. This repository keeps none of it, only `site/src/data/ports.json`, which says which repository owns
 * each address. A build lays one port's folder, and what every other port last published, into the places the site reads.
 *
 *   port-docs.mjs lay [--own PORT DOCS] [--bundles DIR] [--dev]
 *       DOCS is the port's docs folder; DIR holds PORT/port-data.json.gz. --dev also takes what a build would generate
 *       from the port's source from its own last publication, so pages can be written without the port's toolchain.
 *   port-docs.mjs pack PORT OUT.json.gz
 *       What the other ports and the shared pages need of PORT, published beside its pages.
 *   port-docs.mjs eject PORT DOCS
 *       Write PORT's docs folder from a tree it has been laid over.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gunzipSync, gzipSync } from 'node:zlib'
import { parse, stringify } from 'smol-toml'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const CONFIG = 'libtmux-docs.toml'
export const BUNDLE = 'port-data.json.gz'
const SCHEMA = 2
const REGISTRY = 'site/src/data/ports.json'
const RECORDS = 'site/src/lib/registered-ports.ts'
const PAGES = (slug) => `site/src/content/docs/ports/${slug}`
const fail = (message) => { throw new Error(message) }
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const text = (value) => `${JSON.stringify(value, null, 2)}\n`
/** Write a file unless it already says this, so a running dev server reloads only what changed. */
function save(file, content) {
  if (existsSync(file) && readFileSync(file).equals(Buffer.from(content))) return
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}

/** Ports whose tmux usage a build derives from their source; the others keep the record they were reviewed at. */
const DERIVES_USAGE = new Set(['haskell', 'lean', 'perl', 'clojure'])

/** The files that hold one port each: where the site reads them, and their place in the port's folder if it keeps them. */
export const portFiles = (slug) => ({
  ...Object.fromEntries(['json', 'nav.json', 'paths.json', 'behavior.json'].map((kind) => [`site/src/data/api/${slug}.${kind}`, null])),
  [`site/src/data/api-sources/${slug}.json`]: null,
  [`site/src/data/port-guides/${slug}.json`]: null,
  [`site/src/data/mcp-protocol/${slug}.json`]: null,
  [`site/src/data/tmux-usage/${slug}.json`]: DERIVES_USAGE.has(slug) ? null : 'data/tmux-usage.json',
  [`site/src/data/api-history/${slug}.json`]: 'data/api-history.json',
  [`site/src/data/core-recordings/${slug}.json`]: 'data/core-recordings.json',
  [`site/src/data/mcp-transcripts/${slug}.json`]: 'data/mcp-transcripts.json',
  ...(slug === 'powershell' ? { 'site/src/data/api-dependencies/powershell.csharp.json': 'data/api-dependencies/csharp.json' } : {}),
  ...(slug === 'perl' ? { 'site/src/data/perl-pod.json': 'data/perl-pod.json' } : {}),
  ...(slug === 'haskell' ? { 'scripts/tmux-usage/haskell-native.json': 'data/tmux-usage-rules/haskell-native.json' } : {}),
})

const byPort = (base = {}, at) => ({ base, at })
const rows = (at) => ({ base: { schemaVersion: 1, [at]: [] }, rows: at })
/**
 * The files that hold a share of every port. `base` is the file without any port. `at` names the object keyed by port,
 * or several; without it the file itself is keyed by port. `rows` names a list whose entries carry `port`. `prefix`
 * marks keys that begin with the port. `shared` names files whose content is about no port. `built` shares come from the port's source and are not kept in its folder.
 */
export const TABLES = {
  'site/src/data/core-apis.json': byPort(),
  'site/src/data/core-capabilities.json': byPort(),
  'site/src/data/core-home.json': byPort(),
  'site/src/data/home-examples.json': byPort(),
  'site/src/data/landing-examples.json': byPort(),
  'site/src/data/core-example-matrices.json': { ...byPort(), built: true },
  'site/src/data/api-behavior-curated.json': byPort(),
  'site/src/data/mcp-wraps.json': byPort(),
  'site/src/data/manifest-packages.json': byPort({ schema: 1, ports: {} }, 'ports'),
  'site/src/data/product-copy.json': byPort({ schema: 1, workspace: {}, mcp: {} }, ['workspace', 'mcp']),
  'site/src/data/workspace-showcase.json': { ...byPort({ ports: {} }, 'ports'), shared: { tmuxp: 'site/src/data/tmuxp-examples.json' } },
  'site/src/data/registry.json': { ...byPort({ schema: 2, ports: {} }, 'ports'), built: true },
  'site/src/data/tmux-capabilities.json': { ...byPort({ schema: 1, generated: 'scripts/gen-tmux-capabilities.mjs', ports: {} }, 'ports'),
    shared: { tmux: 'site/src/data/tmux/releases.json' }, built: true },
  'site/src/data/mcp-tools.json': { ...byPort({ generated: 'scripts/gen-mcp-tools.mjs', ports: {} }, 'ports'), built: true },
  'site/src/data/example-sources.json': { base: {}, prefix: true, built: true },
  'scripts/tmux-usage/claims.json': rows('claims'),
  'scripts/tmux-usage/conditions.json': rows('conditions'),
  'scripts/tmux-usage/dispatchers.json': rows('dispatchers'),
  'scripts/tmux-usage/exclusions.json': rows('exclusions'),
  'scripts/tmux-usage/guards.json': rows('guards'),
  'scripts/tmux-usage/not-senders.json': rows('reviews'),
  'scripts/tmux-usage/preflights.json': rows('preflights'),
  'scripts/tmux-usage/forwarders.json': byPort({ schemaVersion: 1, forwarders: {} }, 'forwarders'),
  'scripts/xref-floor.json': byPort(),
  'scripts/type-links-ceiling.json': byPort(),
}
const NAMES = Object.fromEntries(Object.keys(TABLES).map((file) =>
  [file, `data/${file.startsWith('scripts/tmux-usage/') ? 'tmux-usage-rules/' : ''}${file.split('/').at(-1)}`]))
const owns = (slug, key) => key.startsWith(`${slug}:`) || key.startsWith(`${slug}/`)

/** One port's share of a table, or undefined when the table has nothing about it. */
export function takeShare(table, value, slug) {
  if (table.prefix) {
    const held = Object.entries(value).filter(([key]) => owns(slug, key))
    return held.length ? Object.fromEntries(held) : undefined
  }
  if (table.rows) {
    const held = value[table.rows].filter((row) => row.port === slug)
    return held.length ? held : undefined
  }
  if (Array.isArray(table.at)) {
    const held = table.at.filter((name) => value[name][slug] !== undefined).map((name) => [name, value[name][slug]])
    return held.length ? Object.fromEntries(held) : undefined
  }
  return (table.at ? value[table.at] : value)[slug]
}

/** The table that SHARES make: each one is `[slug, share]`, in the order the ports are registered. */
export function makeTable(table, shares) {
  const value = structuredClone(table.base)
  for (const [slug, share] of shares) {
    if (table.prefix) {
      const stray = Object.keys(share).find((key) => !owns(slug, key))
      if (stray) fail(`${slug} may not describe ${stray}`)
      Object.assign(value, share)
    } else if (table.rows) {
      const stray = share.find((row) => row.port !== slug)
      if (stray) fail(`${slug} may not describe ${stray.port}`)
      value[table.rows].push(...share)
    } else if (Array.isArray(table.at)) for (const name of table.at) { if (share[name] !== undefined) value[name][slug] = share[name] }
    else (table.at ? value[table.at] : value)[slug] = share
  }
  return table.prefix ? Object.fromEntries(Object.entries(value).sort((a, b) => a[0].localeCompare(b[0]))) : value
}

/** A tool's coverage is the ports that register it, so it follows from their shares. */
function toolCoverage(value) {
  const slugs = Object.keys(value.ports)
  const universe = [...new Set(slugs.flatMap((slug) => value.ports[slug].tools))].sort()
  return { ...value, universe, coverage: Object.fromEntries(universe.map((tool) => [tool, slugs.filter((slug) => value.ports[slug].tools.includes(tool))])),
    // Python's extraction must match the tools libtmux-mcp documents, so its count is the documented one.
    referenceDocumented: value.ports.py?.tools.length ?? null }
}

export const registry = (root = ROOT) => json(join(root, REGISTRY))

function files(directory, prefix = '') {
  if (!existsSync(join(directory, prefix))) return []
  return readdirSync(join(directory, prefix), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1).flatMap((entry) => {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name
    return entry.isDirectory() ? files(directory, path) : entry.isFile() ? [path] : fail(`${path} is not a regular file`)
  })
}

/** What `libtmux-docs.toml` says: each port's record, the other repositories it is built with, and its folders. */
export function readConfig(docs) {
  const file = join(docs, CONFIG)
  if (!existsSync(file)) fail(`no ${CONFIG} in ${docs}`)
  const { schema, companions = {}, ports } = parse(readFileSync(file, 'utf8'))
  if (schema !== 1) fail(`${file}: unknown schema ${schema}`)
  const slugs = Object.keys(ports ?? {})
  if (!slugs.length) fail(`${file} describes no port`)
  // A repository with several ports gives each its own folder in pages/, data/ and overrides/.
  const place = (slug, path) => { const [top, ...rest] = path.split('/'); return join(docs, ...(slugs.length > 1 ? [top, slug, ...rest] : [top, ...rest])) }
  return { slugs, companions, place, record: (slug) => ({ slug, ...(ports[slug] ?? fail(`${file} describes ${slugs.join(', ')}, not ${slug}`)) }) }
}

function checkRecord(slug, record, owners) {
  if (record?.slug !== slug || record.repo !== owners[slug]) fail(`${slug} belongs to ${owners[slug]}, not to ${record?.repo}`)
  return record
}

/** What a port keeps in its own repository. */
export function readFolder(slug, docs, owners) {
  const config = readConfig(docs)
  const record = checkRecord(slug, config.record(slug), owners)
  const held = { record, files: {}, shares: {} }
  const pages = config.place(slug, 'pages')
  for (const path of files(pages)) held.files[`${PAGES(slug)}/${path}`] = readFileSync(join(pages, path), 'utf8')
  for (const [file, name] of Object.entries(portFiles(slug))) if (name && existsSync(config.place(slug, name))) held.files[file] = json(config.place(slug, name))
  for (const [file, name] of Object.entries(NAMES)) if (!TABLES[file].built && existsSync(config.place(slug, name))) held.shares[file] = json(config.place(slug, name))
  const known = new Set([...Object.values(portFiles(slug)), ...Object.entries(NAMES).filter(([file]) => !TABLES[file].built).map(([, name]) => name)])
  const stray = files(config.place(slug, 'data')).find((path) => !known.has(`data/${path}`))
  if (stray) fail(`${slug}: nothing reads data/${stray}`)
  return held
}

/** Whether this version of the renderer reads the format a bundle is in. */
export const readable = (bytes) => JSON.parse(gunzipSync(bytes)).schema === SCHEMA

/** What a port published, or undefined when it has published nothing this renderer can read. */
export function readBundle(slug, directory, owners) {
  const file = join(directory, slug, BUNDLE)
  if (!existsSync(file)) return undefined
  const { schema, port, record, files: contents, shares } = JSON.parse(gunzipSync(readFileSync(file)))
  if (schema !== SCHEMA) return undefined
  if (port !== slug) fail(`${file} describes ${port}`)
  checkRecord(slug, record, owners)
  const allowed = new Set(Object.keys(portFiles(slug)))
  for (const path of Object.keys(contents)) {
    const page = path.startsWith(`${PAGES(slug)}/`) && /\.mdx?$/.test(path) && !path.split('/').includes('..')
    if (!page && !allowed.has(path)) fail(`${file}: ${slug} may not write ${path}`)
  }
  const stray = Object.keys(shares).find((path) => !TABLES[path])
  if (stray) fail(`${file}: ${slug} may not write ${stray}`)
  return { record, files: contents, shares }
}

/** The part of a publication that a build makes from the port's source. */
function builtPart(slug, held) {
  const kept = portFiles(slug)
  return {
    files: Object.fromEntries(Object.entries(held.files).filter(([file]) => kept[file] === null)),
    shares: Object.fromEntries(Object.entries(held.shares).filter(([file]) => TABLES[file].built)),
  }
}

/** What each override replaced, so the next `lay` starts from the site's own files. */
const REPLACED = '.port-overrides.json'

function override(root, directory) {
  const record = join(root, REPLACED)
  const before = existsSync(record) ? json(record) : {}
  const wanted = Object.fromEntries((directory ? files(directory) : []).filter((path) => path !== 'README.md').map((path) => [path, readFileSync(join(directory, path))]))
  const replaced = {}
  for (const [path, content] of Object.entries(wanted)) {
    const file = join(root, 'site/src', path)
    // null marks a file that the override adds.
    replaced[path] = path in before ? before[path] : existsSync(file) ? readFileSync(file).toString('base64') : null
    save(file, content)
  }
  for (const [path, original] of Object.entries(before)) if (!(path in wanted)) {
    if (original === null) rmSync(join(root, 'site/src', path), { force: true })
    else save(join(root, 'site/src', path), Buffer.from(original, 'base64'))
  }
  if (Object.keys(replaced).length) save(record, text(replaced))
  else rmSync(record, { force: true })
}

/**
 * Put the ports' documentation where the site reads it: the bundles that the ports published and, for the port being
 * built, its own docs folder. Laying again leaves nothing of the last time behind.
 *
 * @param {object} options
 * @param {string} [options.root] The renderer to lay them in.
 * @param {string} [options.own] The port being built. Without it, every port comes from its bundle.
 * @param {string} [options.docs] That port's docs folder.
 * @param {string} [options.bundles] A folder with each port's bundle at `<port>/port-data.json.gz`.
 * @param {boolean} [options.dev] Also take from the port's own bundle what a build would make from its source.
 * @returns {{ present: string[], absent: string[] }} The ports that were laid, and those without a usable bundle.
 */
export function lay({ root = ROOT, own, docs, bundles, dev = false }) {
  const owners = registry(root)
  if (own && !owners[own]) fail(`unknown port '${own}'`)
  const held = new Map()
  const absent = []
  for (const slug of Object.keys(owners)) {
    const published = bundles ? readBundle(slug, bundles, owners) : undefined
    if (slug === own) {
      const folder = readFolder(slug, docs, owners)
      const built = published ? builtPart(slug, published) : { files: {}, shares: {} }
      // A build makes everything but the newest release, which it looks up only when it is going to publish.
      const from = dev ? built : { files: {}, shares: Object.fromEntries(Object.entries(built.shares).filter(([file]) => file.endsWith('/registry.json'))) }
      held.set(slug, { record: folder.record, files: { ...from.files, ...folder.files }, shares: { ...from.shares, ...folder.shares } })
    } else if (published) held.set(slug, published)
    else absent.push(slug)
  }
  save(join(root, RECORDS), `/** Written by scripts/port-docs.mjs from each port's docs/${CONFIG}. */\nexport const REGISTERED: readonly unknown[] = ${JSON.stringify([...held.values()].map(({ record }) => record), null, 2)}\n`)
  const laid = new Map([...held.values()].flatMap(({ files: contents }) => Object.entries(contents)))
  for (const [path, content] of laid) save(join(root, path), typeof content === 'string' ? content : text(content))
  // A port that has gone, or a page it dropped, must not linger from an earlier run.
  const pages = dirname(PAGES('-'))
  for (const path of [...files(join(root, pages)).map((name) => `${pages}/${name}`), ...Object.keys(owners).flatMap((slug) => Object.keys(portFiles(slug)))]) {
    if (!laid.has(path)) rmSync(join(root, path), { force: true })
  }
  for (const [file, table] of Object.entries(TABLES)) {
    const value = makeTable(table, [...held].filter(([, { shares }]) => shares[file] !== undefined).map(([slug, { shares }]) => [slug, shares[file]]))
    for (const [key, source] of Object.entries(table.shared ?? {})) value[key] = json(join(root, source))
    save(join(root, file), text(file.endsWith('/mcp-tools.json') ? toolCoverage(value) : value))
  }
  override(root, own && readConfig(docs).place(own, 'overrides'))
  return { present: [...held.keys()], absent }
}

/** Made from the laid files by gen-mentions.mjs and gen-workspace-entities.mjs. */
const INDEXES = ['site/src/data/mentions.json', 'site/src/data/workspace-entities.json']

/** Every file of the ports' documentation that is in the tree now. */
export function laidFiles(root = ROOT) {
  const pages = dirname(PAGES('-'))
  return [RECORDS, ...files(join(root, pages)).map((name) => `${pages}/${name}`),
    ...new Set([...Object.keys(registry(root)).flatMap((slug) => Object.keys(portFiles(slug))), ...Object.keys(TABLES), ...INDEXES])]
    .filter((path) => existsSync(join(root, path)))
}

/** Everything a laid tree holds about one port. */
export function collect(slug, root = ROOT) {
  const held = { files: {}, shares: {} }
  for (const path of files(join(root, PAGES(slug)))) held.files[`${PAGES(slug)}/${path}`] = readFileSync(join(root, PAGES(slug), path), 'utf8')
  for (const file of Object.keys(portFiles(slug))) if (existsSync(join(root, file))) held.files[file] = json(join(root, file))
  for (const [file, table] of Object.entries(TABLES)) {
    const share = takeShare(table, json(join(root, file)), slug)
    if (share !== undefined) held.shares[file] = share
  }
  return held
}

const recordOf = async (slug, root) => (await import(pathToFileURL(join(root, RECORDS)).href)).REGISTERED.find((record) => record.slug === slug)

export async function pack(slug, root = ROOT) {
  const record = checkRecord(slug, await recordOf(slug, root), registry(root))
  return gzipSync(JSON.stringify({ schema: SCHEMA, port: slug, record, ...collect(slug, root) }), { level: 9 })
}

/** TOML with a multi-line value on lines of its own, as a person would write it. */
export function toToml(value) {
  const written = stringify(value).replace(/^([^=\n]+ = )("(?:[^"\\]|\\.)*\\n(?:[^"\\]|\\.)*")$/gm, (line, key, quoted) => {
    const content = JSON.parse(quoted)
    return content.includes("'''") || /[^\n\t\x20-\x7e\u00a0-\uffff]/.test(content) ? line : `${key}'''\n${content}'''`
  })
  if (JSON.stringify(parse(written)) !== JSON.stringify(parse(stringify(value)))) fail('the written TOML does not read back')
  return written
}

/** Write the docs folder of one repository's ports. */
export async function eject(slugs, docs, { root = ROOT, companions } = {}) {
  const ports = {}
  for (const slug of slugs) { const { slug: _, ...record } = await recordOf(slug, root); ports[slug] = record }
  save(join(docs, CONFIG), toToml({ schema: 1, ...(companions ? { companions } : {}), ports }))
  const { place } = readConfig(docs)
  for (const slug of slugs) {
    const held = collect(slug, root)
    const kept = portFiles(slug)
    for (const [path, content] of Object.entries(held.files)) {
      if (path.startsWith(`${PAGES(slug)}/`)) save(join(place(slug, 'pages'), path.slice(PAGES(slug).length + 1)), content)
      else if (kept[path]) save(place(slug, kept[path]), text(content))
    }
    for (const [file, share] of Object.entries(held.shares)) if (!TABLES[file].built) save(place(slug, NAMES[file]), text(share))
  }
}

async function main([command, ...args]) {
  const value = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
  if (command === 'lay') {
    const own = value('--own')
    const { present, absent } = lay({ own, docs: own && args[args.indexOf('--own') + 2], bundles: value('--bundles'), dev: args.includes('--dev') })
    console.log(`${present.length} ports laid out${own ? `, ${own} from its own folder` : ''}`)
    if (absent.length) console.log(`::notice::left out, because they have published nothing this build can read: ${absent.join(', ')}`)
  } else if (command === 'pack') writeFileSync(args[1], await pack(args[0]))
  else if (command === 'eject') await eject(args[0].split(','), args[1])
  else fail('Usage: port-docs.mjs lay [--own PORT DOCS] [--bundles DIR] [--dev] | pack PORT OUT | eject PORT[,PORT] DOCS')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2))
