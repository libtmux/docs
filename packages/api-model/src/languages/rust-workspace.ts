import { existsSync, readFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { parse } from 'smol-toml'
import type { Node } from 'web-tree-sitter'
import type { ApiModel, ApiSymbol, ExtractOptions } from '../model.ts'
import { parserFor } from '../parser.ts'
import { extractProject } from '../project.ts'

export interface RustCrate {
  name: string
  namespace: string
  root: string
  inventory: string
}

const crate = (name: string): RustCrate => ({
  name, namespace: name.replaceAll('-', '_'), root: `crates/${name}/src`,
  inventory: `crates/${name}/docs/public-api.txt`,
})
const splitDrivers = ['libtmux-blocking', 'libtmux-tokio']

/** Choose package boundaries from the selected source, preserving older release identities. */
export function rustWorkspaceLayout(read: (file: string) => string | undefined): RustCrate[] | undefined {
  const split = splitDrivers.some((name) => read(`crates/${name}/Cargo.toml`) !== undefined)
  if (!split && read('crates/libtmux-core/Cargo.toml') === undefined) return undefined
  const crates = ['libtmux-core', ...(split ? splitDrivers : []), 'libtmux'].map(crate)
  for (const entry of crates) {
    const raw = read(`crates/${entry.name}/Cargo.toml`)
    const manifest = raw === undefined ? undefined : parse(raw)
    const packageInfo = manifest?.package
    if (!packageInfo || typeof packageInfo !== 'object' || Array.isArray(packageInfo) ||
      packageInfo instanceof Date || !('name' in packageInfo) || packageInfo.name !== entry.name) {
      throw new Error(`Incomplete Rust driver layout: ${entry.name}`)
    }
  }
  if (!split) for (const driver of ['blocking', 'tokio']) {
    if (read(`crates/libtmux/src/${driver}.rs`) === undefined &&
      read(`crates/libtmux/src/${driver}/mod.rs`) === undefined) throw new Error(`Missing Rust client module: ${driver}`)
  }
  if (read('crates/tmux-workspace/Cargo.toml') !== undefined) crates.push(crate('tmux-workspace'))
  return crates
}

/** Qualify declarations before combining crates so equally named owners cannot merge. */
export async function extractRustWorkspace(options: {
  root: string
  revision?: string
  options?: Partial<ExtractOptions>
}): Promise<ApiModel> {
  const read = (file: string) => existsSync(join(options.root, file))
    ? readFileSync(join(options.root, file), 'utf8') : undefined
  const layout = rustWorkspaceLayout(read)
  if (!layout) return extractProject({
    port: 'rs', root: join(options.root, 'crates/libtmux/src'),
    roots: ['libtmux', 'tmux-workspace'].map((name) => join(options.root, `crates/${name}/src`))
      .filter(existsSync), revision: options.revision, options: options.options,
  })
  const models = []
  const unified = !layout.some((entry) => splitDrivers.includes(entry.name))
  for (const entry of layout) {
    const scopes = entry.name === 'libtmux-core' ? ['driver']
      : unified && entry.name === 'libtmux' ? ['blocking', 'tokio'] : []
    const model = await extractProject({
      port: 'rs', root: join(options.root, entry.root), revision: options.revision, options: options.options,
      extensionScope: (id) => {
        const module = id.replace(/^src\./, '').split('.')[0]
        return scopes.includes(module) ? module : ''
      },
    })
    const qualify = (id: string) => `${entry.namespace}.${id.replace(/^src\./, '')}`
    for (const symbol of model.symbols) {
      const declared = symbol.id
      symbol.id = qualify(declared)
      symbol.publicId = qualify(symbol.publicId ?? declared)
      if (symbol.parent) symbol.parent = qualify(symbol.parent)
      if (symbol.inheritedFrom) symbol.inheritedFrom = qualify(symbol.inheritedFrom)
      symbol.namespace = entry.namespace
      symbol.qualifiedName = symbol.id
    }
    models.push(model)
  }
  const symbols = models.flatMap((model) => model.symbols)
  await qualifyRustPublicIds(symbols, read)
  return {
    port: 'rs', revision: options.revision, extractor: '@libtmux/api-model@0.0.1', symbols,
    ...(models.some((model) => model.pruned) ? { pruned: {
      kept: symbols.length, dropped: models.reduce((sum, model) => sum + (model.pruned?.dropped ?? 0), 0),
      rules: [...new Set(models.flatMap((model) => model.pruned?.rules ?? []))],
    } } : {}),
  }
}

type UseBinding = { name: string; path: string[] }

function useBindings(node: Node, prefix: string[] = []): UseBinding[] {
  if (node.type === 'use_list') return node.namedChildren.flatMap((child) => child ? useBindings(child, prefix) : [])
  if (node.type === 'scoped_use_list') return useBindings(node.namedChildren.at(-1)!,
    [...prefix, ...node.childForFieldName('path')!.text.split('::')])
  if (node.type === 'use_as_clause') return [{ name: node.namedChildren.at(-1)!.text,
    path: [...prefix, ...node.namedChildren[0]!.text.split('::')] }]
  if (node.type === 'use_wildcard') return [{ name: '*', path: [...prefix,
    ...(node.namedChildren[0]?.text.split('::') ?? [])] }]
  const path = [...prefix, ...node.text.split('::')]
  return [{ name: path.at(-1)!, path }]
}

type Module = { scope: string; file: string; body: Node }

const RUST_TYPE_KINDS = new Set(['struct', 'enum', 'union', 'trait', 'typealias'])

const RUST_ITEMS = new Set(['struct_item', 'enum_item', 'union_item', 'type_item', 'trait_item', 'function_item', 'const_item', 'static_item'])

/**
 * The declaration each name in a module's own scope stands for, as rustc resolves it: what the module declares, what
 * its `use` declarations bind, and what those bindings re-export, followed across the workspace's crates to the item.
 *
 * A client module writes `use crate::blocking::{ObjectError as Error}`, and its signatures say `Error`. Looked up
 * across the whole model that name is either of `libtmux_core`'s two `Error` enums, so it linked to neither; through
 * the module's own bindings it is `libtmux_core::driver::Error`, the item rustdoc links.
 */
function rustScopes(layout: RustCrate[], read: (file: string) => string | undefined, parser: Awaited<ReturnType<typeof parserFor>>,
  owners: ApiSymbol[], modulesOf: Map<string, (scope: string) => Module | undefined>): (symbol: ApiSymbol) => Map<string, ApiSymbol> {
  const crates = new Set(layout.map((entry) => entry.namespace))
  const byFile = new Map<string, Module>()
  const byScope = new Map<string, Module>()
  // The module tree as the crate root lays it out, so a `#[path]` module has the scope its `super` is relative to.
  const walk = (module: Module, dir: string) => {
    byScope.set(module.scope, module)
    let pathAttribute: string | undefined
    for (const node of module.body.namedChildren) {
      if (!node) continue
      if (node.type === 'attribute_item') {
        pathAttribute = /^path\s*=\s*"([^"]+)"$/.exec(node.namedChildren[0]?.text ?? '')?.[1] ?? pathAttribute
        continue
      }
      const attribute = pathAttribute
      pathAttribute = undefined
      const name = node.type === 'mod_item' ? node.childForFieldName('name')?.text : undefined
      if (!name) continue
      const scope = `${module.scope}.${name}`
      const inline = node.childForFieldName('body')
      if (inline) { walk({ scope, file: module.file, body: inline }, `${dir}/${name}`); continue }
      const files = attribute ? [posix.join(posix.dirname(module.file), attribute)] : [`${dir}/${name}.rs`, `${dir}/${name}/mod.rs`]
      for (const file of files) {
        const raw = read(file)
        const body = raw === undefined ? undefined : parser.parse(raw)?.rootNode
        if (!body) continue
        const child = { scope, file, body }
        byFile.set(file, child)
        walk(child, attribute || file.endsWith('/mod.rs') ? posix.dirname(file) : file.slice(0, -'.rs'.length))
        break
      }
    }
  }
  for (const entry of layout) {
    const file = `${entry.root}/lib.rs`
    const raw = read(file)
    const body = raw === undefined ? undefined : parser.parse(raw)?.rootNode
    if (!body) continue
    const root = { scope: entry.namespace, file, body }
    byFile.set(file, root)
    walk(root, entry.root)
  }
  const moduleOf = (scope: string) => byScope.get(scope) ?? modulesOf.get(scope.split('.')[0]!)?.(scope)
  // Extraction records a file under the checkout it read; the tree knows it from the workspace root.
  const workspaceFile = (file: string) => {
    for (let at = 0; at !== -1; at = file.indexOf('/', at + 1)) {
      const suffix = at ? file.slice(at + 1) : file
      if (byFile.has(suffix)) return suffix
    }
    return file
  }
  const declared = new Map(owners.map((symbol) => [`${workspaceFile(symbol.source.file)}:${symbol.source.line}`, symbol]))
  // A path as written in a module, made absolute: `crate`, `self` and `super` are the module's; a workspace crate is
  // its own root; any other crate (`std`, `serde`) has nothing here to link.
  const absolute = (scope: string, path: readonly string[]): string[] | undefined => {
    const [head, ...rest] = path
    if (head === 'crate') return [scope.split('.')[0]!, ...rest]
    if (head === 'self') return [...scope.split('.'), ...rest]
    if (head === 'super') {
      const target = scope.split('.')
      const relative = [...path]
      while (relative[0] === 'super') { target.pop(); relative.shift() }
      return target.length ? [...target, ...relative] : undefined
    }
    if (head === '') return crates.has(rest[0] ?? '') ? rest : undefined
    if (crates.has(head!)) return [...path]
    if (['std', 'core', 'alloc'].includes(head!)) return undefined
    return [...scope.split('.'), ...path]
  }
  const bindings = new Map<string, { named: Map<string, string[]>; globs: string[][] }>()
  const bindingsOf = (module: Module) => {
    let found = bindings.get(module.scope)
    if (found) return found
    found = { named: new Map(), globs: [] }
    for (const node of module.body.namedChildren) {
      if (node && RUST_ITEMS.has(node.type)) {
        const name = node.childForFieldName('name')?.text
        if (name && !found.named.has(name)) found.named.set(name, [...module.scope.split('.'), name])
      }
      if (node?.type !== 'use_declaration') continue
      for (const binding of useBindings(node.namedChildren.at(-1)!)) {
        if (binding.name === 'self' || binding.name === '_') continue
        const path = absolute(module.scope, binding.name === '*' ? binding.path.slice(0, -1) : binding.path)
        if (!path) continue
        if (binding.name === '*') found.globs.push(path)
        else if (!found.named.has(binding.name)) found.named.set(binding.name, path)
      }
    }
    bindings.set(module.scope, found)
    return found
  }
  const resolved = new Map<string, ApiSymbol | undefined>()
  const lookup = (path: readonly string[], seen = new Set<string>()): ApiSymbol | undefined => {
    const key = path.join('.')
    if (resolved.has(key)) return resolved.get(key)
    if (path.length < 2 || seen.has(key)) return undefined
    seen.add(key)
    const module = moduleOf(path.slice(0, -1).join('.'))
    const name = path.at(-1)!
    const item = module?.body.namedChildren.find((node) => node && RUST_ITEMS.has(node.type) && node.childForFieldName('name')?.text === name)
    let hit = item ? declared.get(`${module!.file}:${item.startPosition.row + 1}`) : undefined
    if (module && !item) {
      const { named, globs } = bindingsOf(module)
      const target = named.get(name)
      hit = target ? lookup(target, seen) : undefined
      for (const glob of target ? [] : globs) {
        hit = lookup([...glob, name], seen)
        if (hit) break
      }
    }
    resolved.set(key, hit)
    return hit
  }
  return (symbol) => {
    // An inline `mod` has a scope of its own: the file's `use` declarations do not reach inside it.
    let module = byFile.get(workspaceFile(symbol.source.file))
    const line = (symbol.source.line ?? 0) - 1
    while (module) {
      const node = module.body.namedChildren.find((child) => child?.type === 'mod_item' && child.childForFieldName('body') &&
        child.startPosition.row <= line && line <= child.endPosition.row)
      const inner = node ? byScope.get(`${module.scope}.${node.childForFieldName('name')!.text}`) : undefined
      if (!inner) break
      module = inner
    }
    const names = new Map<string, ApiSymbol>()
    for (const [name, path] of module ? bindingsOf(module).named : []) {
      const target = lookup(path)
      if (target) names.set(name, target)
    }
    return names
  }
}

/** Resolve native public paths through the defining module's actual re-exports. */
export async function qualifyRustPublicIds(symbols: ApiSymbol[], read: (file: string) => string | undefined): Promise<void> {
  const layout = rustWorkspaceLayout(read)
  if (!layout) return
  const parser = await parserFor('rust')
  const owners = symbols.filter((symbol) => !symbol.parent)
  const paths = new Map<ApiSymbol, string>()
  // Per crate, the items each public name is exported as, with the modules that export it.
  const aliases = new Map<string, Map<string, Map<string, string[]>>>()
  const visiblePaths = new Map<string, Set<string>>()
  const modulesOf = new Map<string, (scope: string) => Module | undefined>()
  for (const entry of layout) {
    const raw = read(entry.inventory)
    if (raw === undefined && entry.name === 'tmux-workspace') continue
    if (raw === undefined) throw new Error(`Missing Rust native inventory: ${entry.inventory}`)
    const native = [...raw.matchAll(/^(struct|enum|union|trait|type|typealias|type_alias|function|constant|assoc_const|assoc_type|struct_field|variant|module) (\w+(?:::\w+)*)(?=[<(: ]|$)/gm)]
      .map((match) => ({ kind: ['type', 'type_alias'].includes(match[1]) ? 'typealias' : match[1], path: match[2].replaceAll('::', '.') }))
      .filter((item) => item.path.startsWith(`${entry.namespace}.`))
    visiblePaths.set(entry.namespace, new Set(native.map((item) => item.path)))
    const own = owners.filter((symbol) => symbol.namespace === entry.namespace)
    const modules = new Map<string, Module | undefined>()
    const importsByModule = new Map<string, UseBinding[]>()
    const exports = (module: Module): UseBinding[] => {
      if (!importsByModule.has(module.scope)) importsByModule.set(module.scope,
        module.body.namedChildren.flatMap((node) => node?.type === 'use_declaration' &&
          node.namedChildren.some((child) => child?.type === 'visibility_modifier' && child.text === 'pub')
          ? useBindings(node.namedChildren.at(-1)!) : []))
      return importsByModule.get(module.scope)!
    }
    const relativePath = (scope: string, path: readonly string[]): string => {
      const target = scope.split('.')
      const relative = [...path]
      if (relative[0] === 'crate' || relative[0] === entry.namespace) { target.splice(1); relative.shift() }
      else if (relative[0] === 'self') relative.shift()
      while (relative[0] === 'super') { target.pop(); relative.shift() }
      return [...target, ...relative].join('.')
    }
    const moduleAt = (scope: string): Module | undefined => {
      if (modules.has(scope)) return modules.get(scope)
      modules.set(scope, undefined)
      if (scope !== entry.namespace && !scope.startsWith(`${entry.namespace}.`)) return undefined
      const suffix = scope.slice(entry.namespace.length).replaceAll('.', '/')
      for (const file of suffix ? [`${entry.root}${suffix}.rs`, `${entry.root}${suffix}/mod.rs`] : [`${entry.root}/lib.rs`]) {
        const raw = read(file)
        const body = raw === undefined ? undefined : parser.parse(raw)?.rootNode
        if (body) { const found = { scope, file, body }; modules.set(scope, found); return found }
      }
      const parts = scope.split('.')
      const name = parts.pop()!
      const parent = parts.length ? moduleAt(parts.join('.')) : undefined
      if (!parent) return undefined
      const body = parent.body.namedChildren.find((node) => node?.type === 'mod_item' &&
        node.childForFieldName('name')?.text === name)?.childForFieldName('body')
      if (body) { const found = { scope, file: parent.file, body }; modules.set(scope, found); return found }
      for (const binding of exports(parent)) {
        if (binding.name !== name && binding.name !== '*') continue
        const target = relativePath(parent.scope, [...binding.path, ...(binding.name === '*' ? [name] : [])])
        const found = moduleAt(target)
        if (found) { modules.set(scope, found); return found }
      }
      return undefined
    }
    modulesOf.set(entry.namespace, moduleAt)
    const resolve = (path: string, symbol: ApiSymbol, seen = new Set<string>()): boolean => {
      if (path === symbol.id) return true
      if (!path.startsWith(`${entry.namespace}.`) || seen.has(path)) return false
      seen.add(path)
      const parts = path.split('.')
      const name = parts.pop()!
      const module = moduleAt(parts.join('.'))
      if (!module) return false
      if ((symbol.source.file === module.file || symbol.source.file.endsWith(`/${module.file}`)) &&
        module.body.namedChildren.some((node) => node?.childForFieldName('name')?.text === symbol.name &&
          node.startPosition.row + 1 === symbol.source.line)) return true
      return exports(module).some((binding) => {
        if (binding.name !== name && binding.name !== '*') return false
        const target = relativePath(module.scope, [...binding.path, ...(binding.name === '*' ? [name] : [])])
        return resolve(target, symbol, new Set(seen))
      })
    }
    for (const symbol of own) {
      const candidates = native.filter((item) => item.kind === symbol.kind && item.path.endsWith(`.${symbol.name}`) &&
        resolve(item.path, symbol))
      const exact = candidates.find((item) => item.path === symbol.id)
      if (exact || candidates.length === 1) paths.set(symbol, (exact ?? candidates[0]).path)
    }
    const imports = new Map<string, Map<string, string[]>>()
    for (const item of native) {
      const name = item.path.split('.').at(-1)!
      const ownMatch = own.filter((symbol) => paths.get(symbol) === item.path && symbol.kind === item.kind)
      // An item another crate defines is found by its name; one of this crate's own has a path of its own, or none here.
      const candidates = ownMatch.length ? ownMatch : owners.filter((symbol) => symbol.namespace !== entry.namespace &&
        paths.has(symbol) && symbol.name === name && symbol.kind === item.kind)
      // A type the crate exports that the model cannot name still claims its name in that module: `''` stands for it.
      const id = candidates.length === 1 ? candidates[0].id : RUST_TYPE_KINDS.has(item.kind) ? '' : undefined
      if (id === undefined) continue
      const exported = imports.get(name) ?? new Map<string, string[]>()
      imports.set(name, exported.set(id, [...exported.get(id) ?? [], item.path.slice(0, -name.length - 1)]))
    }
    aliases.set(entry.namespace, imports)
  }
  const byId = new Map(symbols.map((symbol) => [symbol.id, symbol]))
  const scopeOf = rustScopes(layout, read, parser, owners, modulesOf)
  const publicId = (symbol: ApiSymbol): string => paths.get(symbol) ?? (symbol.parent && byId.has(symbol.parent)
    ? `${publicId(byId.get(symbol.parent)!)}.${symbol.name}` : symbol.id)
  // A symbol keeps the aliases of its crate that its own text, or a member's, names: a link is resolved in the
  // context of the symbol whose text holds it. The whole table on every symbol of a crate made the model many
  // times the size of its symbols.
  // A name the crate exports as two items, as both clients export `Pane`, is the one exported from the module that
  // shares the most of the symbol's own path: `libtmux::blocking::Pane` for a blocking method, and neither for an item
  // of the crate root, which is as near to one client as to the other.
  const exportedTo = (exported: Map<string, string[]>, path: string): string | undefined => {
    if (exported.size === 1) return [...exported.keys()][0] || undefined
    const segments = path.split('.')
    const shared = (module: string) => {
      const parts = module.split('.')
      const differs = parts.findIndex((segment, at) => segment !== segments[at])
      return differs === -1 ? parts.length : differs
    }
    const nearest = [...exported].map(([id, modules]) => [id, Math.max(...modules.map(shared))] as const).sort((x, y) => y[1] - x[1])
    return nearest[0]![1] !== nearest[1]![1] ? nearest[0]![0] || undefined : undefined
  }
  const isVisible = (symbol: ApiSymbol, path: string) => !symbol.namespace || !visiblePaths.has(symbol.namespace) ||
    visiblePaths.get(symbol.namespace)!.has(path)
  const members = Map.groupBy(symbols.filter((symbol) => symbol.parent), (symbol) => symbol.parent!)
  const words = new Map<ApiSymbol, Set<string>>()
  const wordsOf = (symbol: ApiSymbol): Set<string> => {
    let found = words.get(symbol)
    if (!found) {
      const { imports: _imports, ...rest } = symbol
      found = new Set(JSON.stringify(rest).match(/[A-Za-z_]\w*/g))
      words.set(symbol, found)
    }
    return found
  }
  for (const symbol of symbols) {
    if (!symbol.namespace) continue
    symbol.qualifiedName ??= symbol.id
    const path = publicId(symbol)
    symbol.publicId = path
    const named = (name: string) => wordsOf(symbol).has(name) || (members.get(symbol.id) ?? []).some((member) => wordsOf(member).has(name))
    const imports = Object.fromEntries([...aliases.get(symbol.namespace) ?? []].filter(([name]) => named(name))
      .map(([name, exported]) => [name, exportedTo(exported, path)]).filter((entry): entry is [string, string] => Boolean(entry[1]))
      .map(([name, id]) => [name, byId.has(id) ? publicId(byId.get(id)!) : id]))
    // What the symbol's own module binds a name to outranks the crate's public name for it.
    const bound = Object.fromEntries([...scopeOf(symbol)].filter(([name, target]) => named(name) && isVisible(target, publicId(target)))
      .map(([name, target]) => [name, publicId(target)]))
    const merged = { ...imports, ...bound, ...symbol.imports }
    if (Object.keys(merged).length) symbol.imports = merged
  }
  // Hidden modules remain available to syntax extraction so visible aliases and
  // signature types can be documented. The native ledger defines which of those
  // declarations and members can become reference pages or search entries.
  const visible = symbols.filter((symbol) => isVisible(symbol, symbol.publicId ?? symbol.id))
  symbols.splice(0, symbols.length, ...visible)
}
