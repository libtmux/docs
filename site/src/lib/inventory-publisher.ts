import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { compatibilityEntries, targetEntries, targetKey, writeInventoryEntries, writeTargetCatalog } from '@libtmux/api-model/reference'
import { installFragmentAlias, mergeTargets, renderedTargets, type InventoryAlias, type RenderedTarget } from './inventory-targets.ts'
import { PORTS, portTree } from './ports.ts'

export function collectInventoryTargets(out: string, base: string): RenderedTarget[] {
  const targets: RenderedTarget[] = []
  for (const file of readdirSync(out, { recursive: true }).filter((file): file is string => typeof file === 'string' && file.endsWith('.html'))) {
    const path = file.replaceAll('\\', '/').replace(/(^|\/)index\.html$/, '$1')
    targets.push(...renderedTargets(readFileSync(join(out, file), 'utf8'), `${base}${path}`))
  }
  return mergeTargets(targets)
}

function stripKey(target: RenderedTarget & { key?: string }): RenderedTarget {
  const { key: _key, ...rest } = target
  return rest
}

/**
 * Reuse `targets.partial.json` and per-port `<port>/targets.json` written during
 * individual Astro builds instead of re-parsing 48,000+ HTML files from scratch. Any post-build
 * native `api/` trees copied after `build_shell` are still scanned directly. Falls back to `null`
 * if any expected precomputed catalog is absent or mismatched.
 */
function loadPrecomputedTargets(out: string, base: string, ports: readonly string[]): RenderedTarget[] | null {
  const partialPath = join(out, 'targets.partial.json')
  const combined: RenderedTarget[] = []
  if (existsSync(partialPath)) {
    const partial = JSON.parse(readFileSync(partialPath, 'utf8')) as { schema?: number; base?: string; targets?: RenderedTarget[] }
    if (partial.schema !== 1 || partial.base !== base || !Array.isArray(partial.targets)) return null
    for (const target of partial.targets) combined.push(stripKey(target))
  } else if (existsSync(join(out, 'index.html'))) {
    return null
  }
  let loadedPort = 0
  for (const port of ports) {
    const catalogPath = join(out, portTree(port, 'latest'), 'targets.json')
    if (!existsSync(catalogPath)) return null
    const catalog = JSON.parse(readFileSync(catalogPath, 'utf8')) as {
      schema?: number
      base?: string
      targets?: (RenderedTarget & { key?: string })[]
    }
    const expectedBase = `${base}${portTree(port, 'latest')}`
    if (catalog.schema !== 1 || catalog.base !== expectedBase || !Array.isArray(catalog.targets)) return null
    for (const target of catalog.targets) combined.push(stripKey(target))
    const nativeApiDir = join(out, portTree(port, 'latest'), 'api')
    if (existsSync(nativeApiDir)) {
      combined.push(...collectInventoryTargets(nativeApiDir, `${expectedBase}api/`))
    }
    loadedPort++
  }
  return existsSync(partialPath) || loadedPort > 0 ? combined : null
}

const write = (out: string, path: string, bytes: string | Buffer) => {
  const file = join(out, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
}

function catalog(out: string, path: string, targets: RenderedTarget[], coverage: Record<string, unknown>) {
  const file = join(out, path)
  mkdirSync(dirname(file), { recursive: true })
  writeTargetCatalog(file, { schema: 1, ...coverage }, targets.map((target) => ({ key: targetKey(target), ...target })))
}

/** A port export names only the version just rendered, with auto-discovery at its root. */
export function publishPortInventory(out: string, base: string, targets: RenderedTarget[], port: string, version: string) {
  const selected = targets.filter((target) => target.scope === port && target.version === version)
  if (!selected.length) throw new Error(`No rendered inventory targets for ${port}/${version}`)
  const options = { project: `libtmux ${port}`, version }
  write(out, 'objects.inv', writeInventoryEntries(targetEntries(selected, base, true), options))
  catalog(out, 'targets.json', selected, { base, scope: port, version })
  // Existing mappings use the reference directory as their base.
  const compatibility = compatibilityEntries(selected, base).map((entry) => ({ ...entry, uri: `../${entry.uri}` }))
  write(out, 'reference/objects.inv', writeInventoryEntries(compatibility, { ...options, legacyCaseSensitiveLabels: true }))
  return { scope: port, version, targets: selected.length, base }
}

/** A tmux mapping resolves the manual, catalog and C declarations from one release. */
export function publishTmuxInventories(out: string, base: string, targets: RenderedTarget[]) {
  const versions = [...new Set(targets.filter((target) => target.scope.startsWith('tmux@')).map((target) => target.scope.slice('tmux@'.length)))].sort()
  const exports = []
  for (const version of versions) {
    const scope = `tmux@${version}`
    const selected = targets.filter((target) => target.scope === scope)
    const prefix = `tmux/${version}/`
    const versionBase = `${base}${prefix}`
    const options = { project: 'tmux', version }
    write(out, `${prefix}objects.inv`, writeInventoryEntries(targetEntries(selected, versionBase, true), options))
    catalog(out, `${prefix}targets.json`, selected, { base: versionBase, scope, version })
    const referenceBase = `${versionBase}reference/`
    const compatibility = compatibilityEntries(selected.filter((target) => target.href.startsWith(referenceBase)), referenceBase)
    write(out, `${prefix}reference/objects.inv`, writeInventoryEntries(compatibility, {
      project: 'tmux C source', version, legacyCaseSensitiveLabels: true,
    }))
    exports.push({ scope, version, targets: selected.length, base: versionBase })
  }
  publishTmuxMapping(out, base, targets)
  return exports
}

/** The mapping at `/tmux/`: the shared tmux pages, and the latest release's own. */
export function publishTmuxMapping(out: string, base: string, targets: RenderedTarget[]) {
  const tmuxBase = `${base}tmux/`
  const selected = targets.filter((target) => target.scope === 'tmux@latest' || target.scope === 'site' && target.href.startsWith(tmuxBase))
  if (selected.length) {
    write(out, 'tmux/objects.inv', writeInventoryEntries(targetEntries(selected, tmuxBase, true), { project: 'tmux', version: 'latest' }))
    catalog(out, 'tmux/targets.json', selected, { base: tmuxBase, defaults: { tmux: 'latest' } })
  }
}

/** The full export is assembled only after every port tree this build made exists. */
export function publishAssembledInventories(out: string, base: string, aliases: InventoryAlias[] = []) {
  const built = PORTS.map((port) => port.slug).filter((port) => existsSync(join(out, portTree(port, 'latest'))))
  const precomputed = loadPrecomputedTargets(out, base, built)
  const all = precomputed ? mergeTargets(precomputed) : collectInventoryTargets(out, base)
  const scopes = new Set(all.filter((target) => target.scope === 'site' || target.scope.startsWith('tmux@') || built.includes(target.scope)).map((target) => target.scope))
  const targets = mergeTargets(all, aliases.filter((alias) => scopes.has(alias.scope)))
  for (const alias of aliases.filter((alias) => alias.fragment)) {
    for (const target of targets.filter((target) => target.scope === alias.scope && targetKey(target) === alias.to && target.aliases?.includes(alias.from))) {
      if (!target.href.startsWith(base)) throw new Error(`Inventory alias escapes ${base}: ${target.href}`)
      const path = new URL(target.href, 'https://inventory.invalid').pathname
      const file = join(out, decodeURIComponent(path.slice(base.length)), ...(path.endsWith('/') ? ['index.html'] : []))
      const html = readFileSync(file, 'utf8')
      const updated = installFragmentAlias(html, target, alias)
      if (html !== updated) writeFileSync(file, updated)
    }
  }
  const ports = []
  const excluded = PORTS.map((port) => port.slug).filter((port) => !built.includes(port))
  for (const port of built) {
    const tree = portTree(port, 'latest')
    ports.push(publishPortInventory(join(out, tree), `${base}${tree}`, targets, port, 'latest'))
    const selected = targets.filter((target) => target.scope === port)
    const compatibility = compatibilityEntries(selected, base).map((entry) => ({ ...entry, uri: `../../${entry.uri}` }))
    write(out, `reference/${port}/objects.inv`, writeInventoryEntries(compatibility, {
      project: `libtmux ${port}`, version: 'latest', legacyCaseSensitiveLabels: true,
    }))
  }
  const full = targets.filter((target) => target.scope === 'site' || target.scope.startsWith('tmux@') ||
    built.includes(target.scope))
  write(out, 'objects-full.inv', writeInventoryEntries(targetEntries(full, base), { project: 'libtmux', version: 'all' }))
  catalog(out, 'targets.json', full, { base, coverage: { ports, excluded } })
  write(out, 'objects.inv', writeInventoryEntries(compatibilityEntries(full, base, true), {
    project: 'libtmux', version: 'all', legacyCaseSensitiveLabels: true,
  }))
  const tmux = publishTmuxInventories(out, base, full)
  return { targets: full.length, ports, tmux, excluded }
}
