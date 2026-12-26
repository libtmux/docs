#!/usr/bin/env node
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { compatibilityEntries, targetEntries, targetKey } from '../packages/api-model/src/targets.ts'
import { parseTargetCatalog, writeInventoryEntries, writeTargetCatalog } from '../packages/api-model/src/inventory.ts'
import { publishTmuxMapping } from '../site/src/lib/inventory-publisher.ts'
import { PORTS, portTree } from '../site/src/lib/ports.ts'
import { TMUX_TREES } from './fetch-published.mjs'

/** Join the shared pages' own addresses with the catalog each port, and each tmux version, published beside its pages. */
export function compose({ directory, trees, ports = PORTS.map(({ slug }) => slug) }) {
  const out = resolve(directory)
  const base = '/'
  // The shell's own catalog holds every port's committed targets, past the longest string V8 can build; only its
  // site targets are kept.
  const shared = parseTargetCatalog(readFileSync(resolve(out, 'targets.json')), (target) => target.scope === 'site')
  if (shared.base !== base) throw new Error(`Published inventory base differs from ${base}`)
  const { targets } = shared
  const inputs = []
  const compatibility = []
  const missing = []
  /** A tree's catalog and the hash of its decoded bytes, or null when the tree has none. */
  const published = (tree, scope) => {
    const file = resolve(trees, tree, 'targets.json')
    if (!existsSync(file)) return null
    const stored = readFileSync(file)
    const bytes = stored[0] === 0x1f && stored[1] === 0x8b ? gunzipSync(stored) : stored
    let catalog
    try {
      catalog = parseTargetCatalog(bytes)
    } catch (error) {
      throw new Error(`Published target catalog is unreadable: ${tree}: ${error.message}`, { cause: error })
    }
    if (catalog.schema !== 1 || catalog.scope !== scope || catalog.base !== `${base}${tree}/` || !catalog.targets?.length) {
      throw new Error(`Published target catalog has the wrong identity: ${tree}`)
    }
    for (const target of catalog.targets) {
      if (!new URL(target.href, 'https://inventory.invalid').pathname.startsWith(catalog.base) || target.key !== targetKey(target)) {
        throw new Error(`Published target is outside ${tree}: ${target.key}`)
      }
    }
    return { catalog, sha256: createHash('sha256').update(bytes).digest('hex') }
  }
  for (const tree of TMUX_TREES) {
    const own = published(tree, tree.replace('/', '@'))
    if (!own) { missing.push(tree); continue }
    // A spread argument list overflows the stack past about 125,000 elements.
    for (const target of own.catalog.targets) targets.push(target)
  }
  for (const port of ports) {
    const tree = portTree(port, 'latest').slice(0, -1)
    const file = resolve(out, 'reference', port, 'objects.inv')
    const own = published(tree, port)
    if (!own) {
      missing.push(port)
      rmSync(file, { force: true })
      continue
    }
    const { catalog, sha256 } = own
    if (catalog.version !== 'latest' || catalog.targets.some((target) => target.scope !== port || target.version !== 'latest')) {
      throw new Error(`Published target catalog has the wrong identity: ${tree}`)
    }
    for (const target of catalog.targets) targets.push(target)
    inputs.push({ port, version: 'latest', catalog: `${base}${tree}/targets.json`, sha256 })
    const entries = compatibilityEntries(catalog.targets, base).map((entry) => ({ ...entry, uri: `../../${entry.uri}` }))
    compatibility.push({ file, bytes: writeInventoryEntries(entries, { project: `libtmux ${port}`, version: 'latest', legacyCaseSensitiveLabels: true }) })
  }
  targets.sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
  const options = { project: 'libtmux', version: 'all' }
  // Validate all exports before replacing any artifact file.
  const full = writeInventoryEntries(targetEntries(targets, base), options)
  const legacy = writeInventoryEntries(compatibilityEntries(targets, base, true), { ...options, legacyCaseSensitiveLabels: true })
  for (const { file, bytes } of compatibility) {
    mkdirSync(resolve(file, '..'), { recursive: true })
    writeFileSync(file, bytes)
  }
  writeFileSync(resolve(out, 'objects-full.inv'), full)
  writeFileSync(resolve(out, 'objects.inv'), legacy)
  writeTargetCatalog(resolve(out, 'targets.json'), { schema: 1, base, coverage: { inputs, missing } }, targets)
  publishTmuxMapping(out, base, targets)
  for (const tree of missing) console.log(`Left out of the full inventory: ${tree} has not published its catalog`)
  return { targets: targets.length, inputs, missing }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [directory, trees] = process.argv.slice(2)
  if (!trees) throw new Error('Usage: compose-published-inventory.mjs DIST PUBLISHED')
  const { targets, inputs, missing } = compose({ directory, trees })
  console.log(JSON.stringify({ targets, ports: inputs.length, missing }))
}
