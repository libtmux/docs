#!/usr/bin/env node
/**
 * Extract every port's MCP tool names from that port's own registration site.
 *
 * `/mcp/` used to assert that "tool names and arguments are kept in step
 * across ports" with nothing behind it. They are not, and no single port's
 * documentation can show that — which is exactly why the claim survived.
 *
 * There is no shared manifest to read, so this encodes each published
 * server's registration
 * idioms. That is the whole difficulty and the reason this is a script rather
 * than a hand-maintained table: each port declares tools in the way its
 * framework wants, and a grep for a plausible-looking string literal picks up
 * argument names, tmux command names and prose. Every pattern below anchors on
 * the registration call itself.
 *
 * Validation that the extraction is right rather than merely plausible: the
 * Python rule yields exactly 54 tools, and `libtmux-mcp/docs/tools/` contains
 * exactly 54 tool pages. An extractor that agrees with the reference
 * implementation's own documentation, name for name, is not guessing.
 *
 * Usage: node scripts/gen-mcp-tools.mjs [--port <slug>] [--source-bound] [--out <path>] [--check]
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync, globSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, dirname, relative, resolve } from 'node:path'
import { mapLine, parseHunks } from '../packages/api-model/src/source-lines.ts'
import { fileURLToPath } from 'node:url'

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const checking = process.argv.includes('--check')
const sourceBound = process.argv.includes('--source-bound')
const only = process.argv.includes('--port') ? process.argv[process.argv.indexOf('--port') + 1] : undefined
const outFlag = process.argv.indexOf('--out')
const out = outFlag === -1 ? join(repoRoot, 'site/src/data/mcp-tools.json') : process.argv[outFlag + 1]
const expand = (p) => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : p)

/**
 * How each port names a tool, and where it says so.
 *
 * `wirePrefix`, when declared, is stripped for capability comparisons and
 * retained separately for callers using the wire name.
 */
const PORTS = [
  {
    slug: 'py',
    dir: '~/work/python/libtmux-mcp/src/libtmux_mcp/tools',
    // Registration is under `tools/`; the toolset middleware is a level up.
    serverDir: '~/work/python/libtmux-mcp/src/libtmux_mcp',
    glob: '**/*.py',
    // FastMCP: mcp.tool(<annotations>)(function) — the function name is the
    // wire name. The decorator form is not used here. An argument can nest
    // two calls deep: meta=app_config_to_meta_dict(AppConfig(...)).
    pattern: /mcp\.tool\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\(\s*(\w+)\s*\)/gs,
  },
  {
    slug: 'ruby',
    dir: '~/work/libtmux/libtmux-ruby/gems/libtmux-mcp/lib/libtmux/mcp',
    glob: 'catalog.rb',
    // Catalog's three frozen lists are the registration authority. The same
    // names recur in schema branches later in the file; Map keeps the first
    // declaration and therefore the source link on the catalog itself.
    pattern: /\b(tmux_(?:capabilities|snapshot|capture|wait|create|send|close|run))\b/g,
    wirePrefix: 'tmux_',
    prefixProbe: /\b(tmux_[a-z_]+)\b/g,
  },
  {
    slug: 'ts',
    dir: '~/work/libtmux/libtmux-ts/packages/mcp/src',
    glob: '**/*.ts',
    pattern: /registerTool\(\s*"([a-z_]+)"/gs,
  },
  {
    slug: 'julia',
    dir: '~/work/libtmux/libtmux-julia/packages/LibTmuxMCP/src',
    glob: 'tools.jl',
    // tools(app) builds the SDK catalog from this declared tuple.
    section: /^const _TOOL_NAMES = \([\s\S]*?^\)/m,
    pattern: /"([a-z][a-z0-9_]*)"/g,
    defaults: /^const _ROUTINE_TOOLS = \(([\s\S]*?)\)/m,
    enableOption: '--tool',
  },
  {
    slug: 'rs',
    dir: '~/work/libtmux/libtmux-rs/crates/tmux-mcp/src/tools',
    glob: '*.rs',
    // An explicit rmcp name overrides the annotated function's name.
    pattern: /#\[tool\(((?:[^()]|\([^()]*\))*)\)\]\s*(?:#\[[^\]]*\]\s*)*pub async fn (\w+)/gs,
    capture: (m) => /\bname\s*=\s*"([a-z_]+)"/.exec(m[1])?.[1] ?? m[2],
  },
  {
    slug: 'go',
    dir: '~/work/libtmux/libtmux-go/mcp',
    glob: 'manifest_catalog.go',
    pattern: /(?:\bname:|(?:manage|teardown)\()\s*"([a-z_]+)"/g,
  },
  {
    slug: 'java',
    dir: '~/work/libtmux/libtmux-java/libtmux-mcp/src/main/java/io/github/libtmux/mcp',
    glob: '{Catalog,*Tools}.java',
    // Older revisions register in Catalog; newer ones split by toolset and
    // qualify factories and decorators with Catalog. Anchor on registration
    // so schema arguments and helper calls cannot become tool names.
    pattern: /tools\.add\(\s*(?:(?:\w+\.)*\w+\(\s*)+"([a-z][a-z0-9_]*)"/gs,
  },
  {
    slug: 'csharp',
    dir: '~/work/libtmux/libtmux-dotnet/src/LibTmux.Mcp/Policy',
    glob: 'CapabilityModel.cs',
    pattern: /(?:Inspect|ManageTool|Execute|TeardownTool)\(\s*"([a-z][a-z0-9_]*)"/g,
  },
  {
    slug: 'cxx',
    dir: '~/work/libtmux/libtmux-cxx/apps/mcp/src',
    glob: 'tool_catalog.cpp',
    pattern: /(?:make_tool|inspect_metadata|inspect_terminal|manage|teardown)\(\s*"([a-z_]+)"/g,
  },
  {
    slug: 'swift',
    dir: '~/work/libtmux/libtmux-swift/Sources/LibTmuxMCP',
    glob: 'ToolOperation.swift',
    // ToolCatalog does `self.name = operation.rawValue`, and Swift derives an
    // absent rawValue from the case name — so `case snapshot` is the tool
    // "snapshot". Matching only the explicit form silently dropped three
    // tools, two of which (`rename`, `select`) Java also registers, which is
    // how it was found: a name cannot be unique to one port and shared.
    // The file holds exactly one enum, which is what makes a bare `case` safe.
    pattern: /^[\t ]*case (\w+?)(?:[\t ]*=[\t ]*"([a-z_]+)")?[\t ]*$/gm,
    capture: (m) => m[2] ?? m[1],
  },
]

/*
 * This table is MCP server locations and extraction patterns, not port
 * identity, so it does not belong in ports.ts. What does belong there is the
 * set of ports, and the two silently diverging is how a ninth port gets an
 * empty comparison instead of an error.
 */
const portsModule = resolve(dirname(dirname(fileURLToPath(import.meta.url))), 'site/src/lib/ports.ts')
const { PORTS: PORT_DEFS, productAvailable } = await import(`file://${portsModule}`)
const { mcpCheckoutCandidates } = await import('./lib/port-checkout.mjs')
const portBySlug = Object.fromEntries(PORT_DEFS.map((port) => [port.slug, port]))
if (only && !portBySlug[only]) throw new Error(`Unknown MCP port: ${only}`)
if (sourceBound && (!only || process.env.LIBTMUX_DOCS_PORT !== only || !/^[0-9a-f]{40}$/.test(process.env.LIBTMUX_DOCS_SOURCE_SHA ?? ''))) {
  throw new Error('source-bound MCP catalog requires --port, matching LIBTMUX_DOCS_PORT and LIBTMUX_DOCS_SOURCE_SHA')
}
if (only && !productAvailable(portBySlug[only], 'mcp')) process.exit(0)
// Resolve only the ports this run reads: a publication job names Python's
// server for every port, and clones it only when it builds Python.
const relevant = PORTS.filter((port) => !only || port.slug === only)
for (const port of relevant) {
  const definition = portBySlug[port.slug]
  // Registrations are read from the working tree, so only the docs worktree serves.
  const [configured] = mcpCheckoutCandidates(port.slug, { ports: PORT_DEFS, order: ['worktree'] })
  const oldRoot = port.slug === 'py' ? '~/work/python/libtmux-mcp' : definition.checkout
  port.dir = port.dir.replace(oldRoot, configured)
  port.checkout = expand(configured)
  port.repo = port.slug === 'py' ? 'tmux-python/libtmux-mcp' : definition.repo
  if (port.serverDir) port.serverDir = join(port.checkout, 'src/libtmux_mcp')
}
const declaredSlugs = new Set(PORT_DEFS
  .filter((port) => productAvailable(port, 'mcp'))
  .map((port) => port.slug))
const coveredSlugs = new Set(PORTS.map((port) => port.slug))
const absentHere = [...declaredSlugs].filter((slug) => !coveredSlugs.has(slug))
const absentThere = [...coveredSlugs].filter((slug) => !declaredSlugs.has(slug))
if (absentHere.length || absentThere.length) {
  console.error('gen-mcp-tools: this table and ports.ts disagree about which ports exist.')
  if (absentHere.length) console.error(`  declared in ports.ts, absent here: ${absentHere.join(', ')}`)
  if (absentThere.length) console.error(`  present here, absent from ports.ts: ${absentThere.join(', ')}`)
  process.exit(1)
}


function filesIn(dir, glob, exclude = []) {
  if (!existsSync(dir)) return []
  return globSync(glob, { cwd: dir, exclude }).map((file) => join(dir, file))
    .filter((file) => !file.includes('__pycache__') && statSync(file).isFile()).sort()
}

/**
 * Whether a port's server lets a caller choose which tools it serves.
 *
 * The capability model these ports are converging on reads `LIBTMUX_TOOLSETS`
 * to pick unordered groups, and `LIBTMUX_TOOLS` / `LIBTMUX_EXCLUDE_TOOLS` to
 * name individual ones. Without it a client gets whatever the port
 * registers — 59 tools on one port and 12 on another — and cannot narrow it.
 *
 * That is the difference between a usable MCP server and a firehose, and it
 * is not visible from the tool list, which is why it is recorded here beside
 * the names rather than described in prose that would go stale.
 *
 * Detected by reading the port's own source, on the same terms as the names:
 * a port that reads the variable supports it, and one that only mentions it
 * in a changelog or a test fixture does not.
 */
function selectsToolsets(dir) {
  if (!existsSync(dir)) return false
  for (const file of filesIn(dir, '**/*')) {
    if (/(^|\/)(tests?|__tests__|fixtures?)\//.test(file)) continue
    if (readFileSync(file, 'utf8').includes('LIBTMUX_TOOLSETS')) return true
  }
  return false
}

const git = (checkout, ...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8' }).trim()
const hasCommit = (checkout, revision) => {
  try {
    execFileSync('git', ['-C', checkout, 'cat-file', '-e', `${revision}^{commit}`], { stdio: 'ignore' })
    return true
  } catch { return false }
}
const previous = only && existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : undefined
const results = previous ? { ...previous.ports } : {}
const missing = []
for (const port of relevant) {
  const dir = expand(port.dir)
  if (!existsSync(dir)) {
    missing.push(port.slug)
    continue
  }
  const head = git(port.checkout, 'rev-parse', 'HEAD')
  const apiModel = JSON.parse(readFileSync(join(repoRoot, 'site/src/data/api', `${port.slug}.json`), 'utf8'))
  const source = apiModel.sources?.find((entry) => entry.repo === port.repo && entry.product === 'mcp')
  if (sourceBound && (apiModel.port !== port.slug || apiModel.revision !== process.env.LIBTMUX_DOCS_SOURCE_SHA ||
      (source?.extractedRevision ?? source?.revision) !== head)) {
    throw new Error(`${port.slug}: API model must describe the selected source and actual MCP checkout ${head}`)
  }
  if (sourceBound && git(port.checkout, 'status', '--porcelain', '--untracked-files=no')) {
    throw new Error(`${port.slug}: MCP checkout has tracked source changes`)
  }
  const snapshotFile = join(repoRoot, 'site/src/data/mcp-protocol', `${port.slug}.json`)
  const snapshot = existsSync(snapshotFile) ? JSON.parse(readFileSync(snapshotFile, 'utf8')) : undefined
  if (snapshot && (snapshot.revision !== head || snapshot.repo !== port.repo)) throw new Error(`${port.slug}: MCP protocol snapshot describes another source revision or repository than ${port.checkout} at ${head}; set LIBTMUX_DOCS_MCP_${port.slug.toUpperCase()} to a checkout at ${snapshot.revision}, or regenerate the snapshot with gen-mcp-protocol`)
  if (sourceBound && !snapshot) throw new Error(`${port.slug}: source-bound MCP catalog requires a runtime protocol snapshot`)
  const revision = sourceBound ? head : source?.revision ?? head
  // Each registration's line is mapped back to the model's revision through
  // a diff, which a shallow clone of the server's release cannot produce.
  if (revision !== head && !hasCommit(port.checkout, revision)) {
    throw new Error(`${port.slug}: ${port.checkout} lacks ${revision}, the API model's MCP revision, which each registration line is mapped back to; fetch it into that checkout, or use a worktree of a full clone`)
  }
  const names = new Map()
  let defaultNames
  for (const file of filesIn(dir, port.glob, port.exclude)) {
    const text = readFileSync(file, 'utf8')
    const section = port.section?.exec(text)
    if (port.section && !section) throw new Error(`${port.slug}: declared tool catalog not found in ${file}`)
    if (port.defaults) {
      const defaults = port.defaults.exec(text)
      if (!defaults) throw new Error(`${port.slug}: default tool catalog not found in ${file}`)
      defaultNames = new Set([...defaults[1].matchAll(/"([a-z][a-z0-9_]*)"/g)].map((match) => match[1]))
    }
    const path = relative(port.checkout, file)
    const hunks = head === revision ? [] : parseHunks(git(port.checkout, 'diff', '-U0', `${revision}..${head}`, '--', path))
    for (const match of (section?.[0] ?? text).matchAll(port.pattern)) {
      const wireName = port.capture ? port.capture(match) : match[1]
      const name = port.wirePrefix ? wireName.replace(new RegExp(`^${port.wirePrefix}`), '') : wireName
      const line = mapLine(hunks, text.slice(0, (section?.index ?? 0) + match.index).split('\n').length)
      names.set(name, { wireName, source: { repo: port.repo, revision, extractedRevision: head, file: path, ...(line ? { line } : {}) } })
    }
  }
  const protocols = new Map((snapshot?.protocol.tools ?? []).map((tool) => [tool.name, tool]))
  const registrations = [...names.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, registration]) => {
    const tool = protocols.get(registration.wireName)
    return {
      name, ...registration, description: tool?.description ?? '',
      schemaStatus: tool ? 'runtime' : 'unavailable',
      ...(port.slug === 'ruby' ? { enabledByDefault: ['capabilities', 'snapshot'].includes(name) } : {}),
      ...(defaultNames ? { enabledByDefault: defaultNames.has(name), enableOption: port.enableOption } : {}),
      ...(tool ? { inputSchema: tool.inputSchema, outputSchema: tool.outputSchema, annotations: tool.annotations, meta: tool._meta } : {}),
    }
  })
  const unregistered = [...protocols.keys()].filter((name) => !registrations.some((registration) => registration.wireName === name))
  if (unregistered.length) throw new Error(`${port.slug}: runtime tools absent from source registrations: ${unregistered.join(', ')}`)
  const unavailable = registrations.filter((entry) => entry.schemaStatus !== 'runtime' || !entry.inputSchema)
  if (sourceBound && unavailable.length) throw new Error(`${port.slug}: runtime schemas missing for ${unavailable.map((entry) => entry.wireName).join(', ')}`)
  results[port.slug] = {
    tools: [...names.keys()].sort(), registrations,
    wirePrefix: port.wirePrefix ?? '',
    selectable: selectsToolsets(expand(port.serverDir ?? port.dir)),
    source: relative(port.checkout, dir), repo: port.repo, revision, extractedRevision: head,
    ...(snapshot ? { selection: snapshot.selection, protocol: { ...snapshot.protocol, tools: undefined } } : {}),
  }
}

if (missing.length) {
  // A partial matrix says "this port registers no tools", which is worse than
  // no matrix, so neither mode proceeds. Only --check tolerates it: CI clones
  // this repository alone and the comparison happens where the ports are.
  const note = `gen-mcp-tools: no checkout for ${missing.join(', ')}`
  if (checking && !sourceBound) {
    console.log(`${note} — skipping the comparison`)
    process.exit(0)
  }
  console.error(`${note} — refusing to write a partial matrix`)
  process.exit(1)
}

// A port that declares a wire prefix must use it for *every* tool. Without
// this the prefix-stripping pattern is self-confirming: an unprefixed tool
// would simply not be found, and the claim that a port prefixes every tool
// would be true only of the tools the instrument can see.
for (const port of relevant) {
  if (!port.prefixProbe) continue
  const violations = new Set()
  for (const file of filesIn(expand(port.dir), port.glob, port.exclude)) {
    for (const m of readFileSync(file, 'utf8').matchAll(port.prefixProbe)) {
      if (!m[1].startsWith(port.wirePrefix)) violations.add(m[1])
    }
  }
  if (violations.size) {
    console.error(
      `gen-mcp-tools: ${port.slug} declares wirePrefix "${port.wirePrefix}" but ` +
        `${violations.size} tool(s) do not carry it: ${[...violations].sort().join(', ')}`,
    )
    process.exit(1)
  }
}

// Cross-check against the reference implementation's own documentation.
const reference = relevant.find((port) => port.slug === 'py')
const docsDir = reference && join(reference.checkout, 'docs/tools')
let referenceDocumented = previous?.referenceDocumented ?? null
if (reference && existsSync(docsDir)) {
  const documented = filesIn(docsDir, '**/*.md')
    .map((f) => f.split('/').pop().replace(/\.md$/, '').replaceAll('-', '_'))
    .filter((n) => n !== 'index')
    .sort()
  const extracted = results.py.tools
  const onlyDocs = documented.filter((n) => !extracted.includes(n))
  const onlyCode = extracted.filter((n) => !documented.includes(n))
  if (onlyDocs.length || onlyCode.length) {
    console.error('gen-mcp-tools: Python extraction disagrees with libtmux-mcp/docs/tools/')
    if (onlyDocs.length) console.error(`  documented, not extracted: ${onlyDocs.join(', ')}`)
    if (onlyCode.length) console.error(`  extracted, not documented: ${onlyCode.join(', ')}`)
    process.exit(1)
  }
  referenceDocumented = documented.length
}

const slugs = PORTS.map((p) => p.slug).filter((slug) => results[slug])

/*
 * A port whose server is on disk always registers something. Zero means the
 * pattern stopped matching, not that the tools went away: .NET moved from an
 * `McpServerTool` attribute per method to one capability list, and this scan
 * kept exiting 0 while reporting `csharp:0` until the staleness check noticed
 * the file had emptied.
 */
const silent = relevant.filter((p) => results[p.slug].tools.length === 0 && existsSync(expand(p.dir)))
if (silent.length) {
  console.error('gen-mcp-tools: a port with a server on disk matched no tools')
  for (const p of silent) console.error(`  ${p.slug}: ${p.dir} (${p.glob})`)
  process.exit(1)
}

const universe = [...new Set(slugs.flatMap((s) => results[s].tools))].sort()
const coverage = Object.fromEntries(
  universe.map((t) => [t, slugs.filter((s) => results[s].tools.includes(t))]),
)

const payload = {
  generated: 'scripts/gen-mcp-tools.mjs',
  ports: results,
  universe,
  coverage,
  referenceDocumented,
}

const text = JSON.stringify(payload, null, 2) + '\n'

if (checking) {
  const current = existsSync(out) ? readFileSync(out, 'utf8') : ''
  if (current !== text) {
    console.error(`gen-mcp-tools: ${out} is stale — re-run without --check`)
    process.exit(1)
  }
  console.log(`gen-mcp-tools: ${out} is current (${universe.length} tools across ${slugs.length} ports)`)
} else {
  writeFileSync(out, text)
  console.log(
    `gen-mcp-tools: ${universe.length} distinct tools across ${slugs.length} ports ` +
      `(${slugs.map((s) => `${s}:${results[s].tools.length}`).join(' ')}) -> ${out}`,
  )
}
