import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, it } from 'vitest'

const root = new URL('../../', import.meta.url).pathname
const files = [
  'scripts/gen-mcp-protocol.mjs', 'scripts/gen-mcp-tools.mjs', 'scripts/lib/mcp-protocol.mjs', 'scripts/lib/port-checkout.mjs',
  'scripts/lib/tmux-test-sandbox.mjs', 'scripts/example_tmux_sandbox.py',
  'packages/api-model/src/source-lines.ts', 'site/src/lib/ports.ts', 'site/src/lib/registered-ports.ts', 'site/src/lib/lean-revisions.ts',
  'site/src/lib/site-root.ts', 'site/src/lib/cooldown.ts', 'site/src/lib/versions.ts',
]
const tool = { name: 'list_sessions', description: 'Selected source contract', inputSchema: {
  type: 'object', properties: { label: { type: 'string', description: 'Selected source argument' } },
} }

function fixture(slug: 'go' | 'py' | 'ruby' | 'java' | 'swift' | 'julia' | 'rs', run: (fixture: {
  directory: string; checkout: string; sha: string; model: string; snapshot: string; catalog: string;
  discovery: string; env: NodeJS.ProcessEnv;
  invoke: (script: 'protocol' | 'tools', args?: string[], env?: NodeJS.ProcessEnv) => SpawnSyncReturns<string>;
}) => void, { javaLayout = 'catalog', toolPages = ['list-sessions.md'] }: {
  javaLayout?: 'catalog' | 'toolsets'; toolPages?: readonly string[];
} = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-mcp-source-'))
  const checkout = join(directory, 'source')
  const git = (...args: string[]) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const write = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }
  try {
    for (const file of files) {
      const target = join(directory, file)
      mkdirSync(dirname(target), { recursive: true })
      copyFileSync(join(root, file), target)
    }
    write(join(directory, 'package.json'), '{"type":"module"}')
    if (slug === 'java') {
      const directory = join(checkout, 'libtmux-mcp/src/main/java/io/github/libtmux/mcp')
      write(join(directory, javaLayout === 'catalog' ? 'Catalog.java' : 'InspectTools.java'),
        `Catalog.tool("helper_only");\ntools.add(${javaLayout === 'catalog' ? 'inspect(' : 'Catalog.literalized(Catalog.tool('}"list_sessions")${javaLayout === 'catalog' ? ')' : '))'};\n`)
      write(join(directory, 'CatalogTest.java'), 'tools.add(tool("test_only"));\n')
    } else if (slug === 'swift') {
      write(join(checkout, 'Sources/LibTmuxMCP/ToolOperation.swift'),
        'enum ToolOperation: String {\n\n    case listSessions = "list_sessions"\n}\n')
    } else if (slug === 'julia') {
      write(join(checkout, 'packages/LibTmuxMCP/src/tools.jl'),
        'const _TOOL_NAMES = (\n    "list_sessions",\n)\nconst _ROUTINE_TOOLS = ("list_sessions",)\nconst unrelated = "not_a_tool"\n')
    } else {
      write(join(checkout, slug === 'go' ? 'mcp/manifest_catalog.go' : 'src/libtmux_mcp/tools/sessions.py'),
        slug === 'go' ? 'var catalog = []tool{{name: "list_sessions"}}\n' : 'mcp.tool()(list_sessions)\n')
    }
    if (slug === 'py') {
      for (const page of toolPages) write(join(checkout, 'docs/tools', page), '# Tool documentation\n')
    }
    git('init', '-q')
    git('add', '.')
    git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Source fixture')
    const sha = git('rev-parse', 'HEAD')
    const coreSha = slug === 'py' ? 'c'.repeat(40) : sha
    const model = join(directory, `site/src/data/api/${slug}.json`)
    const snapshot = join(directory, `site/src/data/mcp-protocol/${slug}.json`)
    const catalog = join(directory, 'site/src/data/mcp-tools.json')
    const repo = slug === 'py' ? 'tmux-python/libtmux-mcp' : `libtmux/libtmux-${slug}`
    write(model, JSON.stringify({ port: slug, revision: coreSha, sources: [{ product: 'mcp', repo, revision: sha, extractedRevision: sha }] }))
    write(catalog, JSON.stringify({ generated: 'fixture', referenceDocumented: 54,
      ports: Object.fromEntries(['py', 'ruby', 'ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift', 'julia'].map((port) => [port, {
        tools: ['old_tool'], registrations: [{ wireName: 'old_tool' }], revision: 'a'.repeat(40),
      }])),
    }))
    const discovery = join(directory, 'discovery.json')
    const fallback = join(directory, 'fallback-tools/tmux')
    write(fallback, `#!${process.execPath}\n`)
    chmodSync(fallback, 0o700)
    const server = join(directory, 'server.mjs')
    write(server, `
import { statSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
if (process.env.DROP_TMUX_MARKER === '1') delete process.env.LIBTMUX_TEST_SANDBOX
const probe = process.env.PROBE_TMUX === '1' ? JSON.parse(execFileSync('tmux',
  JSON.parse(process.env.PROBE_TMUX_ARGS ?? '["-V"]'), { encoding: 'utf8' })) : undefined
writeFileSync(process.env.DISCOVERY, JSON.stringify({ tmp: process.env.TMUX_TMPDIR, tmux: process.env.TMUX,
  pane: process.env.TMUX_PANE, toolsets: process.env.LIBTMUX_TOOLSETS, socket: process.env.LIBTMUX_SOCKET,
  legacyName: process.env.LIBTMUX_SOCKET_NAME, legacyPath: process.env.LIBTMUX_SOCKET_PATH,
  legacySocket: process.env.TMUX_SOCKET, marker: process.env.LIBTMUX_TEST_SANDBOX,
  directoryMode: statSync(process.env.TMUX_TMPDIR).mode & 0o777, commandArgs: process.argv.slice(2), probe,
  live: process.env.LIBTMUX_MCP_LIVE }))
createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line)
  if (!message.id) return
  if (process.env.CHANGE_SOURCE === '1' && message.method === 'tools/list')
    execFileSync('git', ['-C', process.env.SOURCE, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '--allow-empty', '-qm', 'Changed during discovery'])
  const result = message.method === 'initialize'
    ? { protocolVersion: '2025-11-25', serverInfo: { name: 'fixture', version: '1' }, capabilities: { tools: {} } }
    : { tools: process.env.EMPTY_TOOLS === '1' ? [] : [${JSON.stringify(tool)}] }
  console.log(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }))
})
`)
    const temporary = join(directory, 'tmp')
    mkdirSync(temporary)
    const env: NodeJS.ProcessEnv = { ...process.env, HOME: join(directory, 'empty-home'), TMPDIR: temporary,
      PATH: `${dirname(fallback)}:${process.env.PATH}`,
      LIBTMUX_DOCS_PORT: slug, LIBTMUX_DOCS_SOURCE_SHA: coreSha,
      // Clear the port's own MCP checkout, so the library checkout serves its server.
      [`LIBTMUX_DOCS_MCP_${slug.toUpperCase()}`]: undefined,
      [`LIBTMUX_DOCS_CHECKOUT_${slug.toUpperCase()}`]: checkout, LIBTMUX_DOCS_MCP_PY: checkout,
      [`LIBTMUX_DOCS_MCP_COMMAND_${slug.toUpperCase()}`]: JSON.stringify([process.execPath, server]),
      TMUX: 'inherited-session', TMUX_PANE: '%123', LIBTMUX_TOOLSETS: 'teardown', LIBTMUX_SOCKET_PATH: '/must-not-use',
      LIBTMUX_MCP_LIVE: '0',
      DISCOVERY: discovery, SOURCE: checkout,
    }
    const invoke = (script: 'protocol' | 'tools', args: string[] = [], overrides: NodeJS.ProcessEnv = {}) => spawnSync(process.execPath,
      [join(directory, `scripts/gen-mcp-${script}.mjs`), '--port', slug, '--source-bound', ...args],
      { encoding: 'utf8', timeout: 10000, env: { ...env, ...overrides } })
    run({ directory, checkout, sha, model, snapshot, catalog, discovery, env, invoke })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

it('extracts only the Julia declared catalog and retains its native default selection', () => {
  fixture('julia', ({ catalog, invoke }) => {
    const protocol = invoke('protocol')
    expect(protocol.status, protocol.stderr).toBe(0)
    const result = invoke('tools')
    expect(result.status, result.stderr).toBe(0)
    const registrations = JSON.parse(readFileSync(catalog, 'utf8')).ports.julia.registrations
    expect(registrations).toHaveLength(1)
    expect(registrations[0]).toMatchObject({ wireName: 'list_sessions', enabledByDefault: true,
      enableOption: '--tool', schemaStatus: 'runtime', source: { line: 2 } })
  })
})

it.each(['selected', '', ' \t\n'])('quarantines Rust MCP discovery and selects the native executable: %j', (override) => {
  fixture('rs', ({ directory, discovery, env, invoke }) => {
    const bin = join(directory, 'native-tools')
    const selectors = ['TMUX', 'TMUX_PANE', 'LIBTMUX_SOCKET', 'LIBTMUX_SOCKET_PATH', 'LIBTMUX_SOCKET_NAME', 'TMUX_SOCKET']
    mkdirSync(bin)
    for (const name of ['tmux', 'selected']) {
      const path = join(bin, name)
      writeFileSync(path, `#!${process.execPath}
console.log(JSON.stringify({ binary: ${JSON.stringify(name)}, selectors: Object.fromEntries(
  ${JSON.stringify(selectors)}.filter((key) => process.env[key] !== undefined).map((key) => [key, process.env[key]])) }))
`)
      chmodSync(path, 0o700)
    }
    const result = invoke('protocol', [], {
      PATH: `${bin}:${env.PATH}`, LIBTMUX_TEST_TMUX: override === 'selected' ? join(bin, override) : override,
      LIBTMUX_SOCKET: 'inherited', LIBTMUX_SOCKET_NAME: 'inherited', TMUX_SOCKET: '/must-not-use', PROBE_TMUX: '1',
    })
    expect(result.status, result.stderr).toBe(0)
    const observed = JSON.parse(readFileSync(discovery, 'utf8'))
    expect(observed.probe).toEqual({ binary: override === 'selected' ? 'selected' : 'tmux', selectors: {} })
    expect(observed.marker).toBe(observed.tmp)
    expect(observed.directoryMode).toBe(0o700)
    for (const key of ['tmux', 'pane', 'socket', 'legacyName', 'legacyPath', 'legacySocket']) expect(observed[key], key).toBeUndefined()
    expect(existsSync(observed.tmp)).toBe(false)
  })
})

it('refuses a directory-routed MCP child after it loses its sandbox marker', () => {
  fixture('rs', ({ directory, snapshot, env, invoke }) => {
    const bin = join(directory, 'native-tools')
    const called = join(directory, 'native-called')
    mkdirSync(bin)
    const binary = join(bin, 'tmux')
    writeFileSync(binary, `#!${process.execPath}\nimport { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(called)}, 'called')\nconsole.log('{}')\n`)
    chmodSync(binary, 0o700)
    const result = invoke('protocol', [], { PATH: `${bin}:${env.PATH}`, PROBE_TMUX: '1',
      PROBE_TMUX_ARGS: JSON.stringify(['-L', 'libtmux-docs-protocol', 'new-session', '-d']), DROP_TMUX_MARKER: '1' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('LIBTMUX_TEST_SANDBOX')
    expect(existsSync(called)).toBe(false)
    expect(existsSync(snapshot)).toBe(false)
  })
})

it('names the Rust discovery socket through the public CLI and refuses an unqualified override', () => {
  fixture('rs', ({ directory, checkout, discovery, snapshot, env, invoke }) => {
    const bin = join(directory, 'build-tools')
    mkdirSync(bin)
    const cargo = join(bin, 'cargo')
    writeFileSync(cargo, `#!${process.execPath}\n`)
    chmodSync(cargo, 0o700)
    const executable = join(checkout, 'target/debug/tmux-mcp')
    mkdirSync(dirname(executable), { recursive: true })
    writeFileSync(executable, `#!${process.execPath}
if (JSON.stringify(process.argv.slice(2)) !== '["--socket-name","libtmux-docs-protocol"]') throw new Error('explicit private socket is required')
await import(${JSON.stringify(pathToFileURL(join(directory, 'server.mjs')).href)})
`)
    chmodSync(executable, 0o700)
    const path = `${bin}:${env.PATH}`
    const result = invoke('protocol', [], { PATH: path, LIBTMUX_DOCS_MCP_COMMAND_RS: undefined })
    expect(result.status, result.stderr).toBe(0)
    const observed = JSON.parse(readFileSync(discovery, 'utf8'))
    expect(observed.commandArgs).toEqual(['--socket-name', 'libtmux-docs-protocol'])
    expect(observed.socket).toBeUndefined()
    const before = readFileSync(snapshot, 'utf8')
    const unqualified = invoke('protocol', [], { PATH: path,
      LIBTMUX_DOCS_MCP_COMMAND_RS: JSON.stringify([executable]) })
    expect(unqualified.status).not.toBe(0)
    expect(unqualified.stderr).toContain('explicit private socket is required')
    expect(readFileSync(snapshot, 'utf8')).toBe(before)
  })
})

it('cites the Swift enum case after a blank line', () => {
  fixture('swift', ({ catalog, invoke }) => {
    const protocol = invoke('protocol')
    expect(protocol.status, protocol.stderr).toBe(0)
    const result = invoke('tools')
    expect(result.status, result.stderr).toBe(0)
    const registrations = JSON.parse(readFileSync(catalog, 'utf8')).ports.swift.registrations
    expect(registrations).toHaveLength(1)
    expect(registrations[0]).toMatchObject({ wireName: 'list_sessions', source: {
      file: 'Sources/LibTmuxMCP/ToolOperation.swift', line: 3,
    } })
  })
})

it.each(['go', 'py'] as const)('binds the %s catalog to its actual MCP source and preserves unrelated catalogs', (slug) => {
  fixture(slug, ({ sha, catalog, snapshot, discovery, invoke }) => {
    const previous = JSON.parse(readFileSync(catalog, 'utf8'))
    const captured = invoke('protocol')
    expect(captured.status, captured.stderr).toBe(0)
    const generated = invoke('tools')
    expect(generated.status, generated.stderr).toBe(0)
    const result = JSON.parse(readFileSync(catalog, 'utf8'))
    expect(result.ports[slug].revision).toBe(sha)
    expect(result.ports[slug].extractedRevision).toBe(sha)
    expect(result.ports[slug].registrations[0]).toMatchObject({ ...tool, schemaStatus: 'runtime', source: { revision: sha, extractedRevision: sha } })
    expect(JSON.parse(readFileSync(snapshot, 'utf8')).revision).toBe(sha)
    for (const port of Object.keys(previous.ports).filter((port) => port !== slug)) expect(result.ports[port]).toEqual(previous.ports[port])
    if (slug === 'go') expect(result.referenceDocumented).toBe(54)
    else expect(result.referenceDocumented).toBe(1)
    const environment = JSON.parse(readFileSync(discovery, 'utf8'))
    expect(environment).toMatchObject({ toolsets: 'inspect,manage,execute,teardown', socket: 'libtmux-docs-protocol' })
    expect(environment.tmux).toBeUndefined()
    expect(environment.pane).toBeUndefined()
    expect(environment.live).toBeUndefined()
    expect(environment.tmp).toContain('libtmux-docs-mcp-')
    expect(existsSync(environment.tmp)).toBe(false)
  })
})

it.each([
  ['complete', ['server/list-sessions.md', 'server/index.md'], null],
  ['extra', ['server/list-sessions.md', 'server/unknown-tool.md'], 'documented, not extracted: unknown_tool'],
  ['missing', ['server/index.md'], 'extracted, not documented: list_sessions'],
] as const)('checks nested Python tool pages: %s', (_scenario, toolPages, error) => {
  fixture('py', ({ catalog, invoke }) => {
    const captured = invoke('protocol')
    expect(captured.status, captured.stderr).toBe(0)
    const before = readFileSync(catalog, 'utf8')
    const generated = invoke('tools')
    if (error) {
      expect(generated.status).not.toBe(0)
      expect(generated.stderr).toContain(error)
      expect(readFileSync(catalog, 'utf8')).toBe(before)
    } else {
      expect(generated.status, generated.stderr).toBe(0)
      expect(JSON.parse(readFileSync(catalog, 'utf8')).referenceDocumented).toBe(1)
    }
  }, { toolPages })
})

it.each(['catalog', 'toolsets'] as const)('binds Java %s registrations to runtime schemas and their source lines', (layout) => {
  fixture('java', ({ sha, catalog, invoke }) => {
    const captured = invoke('protocol')
    expect(captured.status, captured.stderr).toBe(0)
    const generated = invoke('tools')
    expect(generated.status, generated.stderr).toBe(0)
    const result = JSON.parse(readFileSync(catalog, 'utf8')).ports.java
    expect(result.tools).toEqual(['list_sessions'])
    expect(result.registrations).toEqual([expect.objectContaining({
      ...tool, schemaStatus: 'runtime', source: {
        repo: 'libtmux/libtmux-java', revision: sha, extractedRevision: sha,
        file: `libtmux-mcp/src/main/java/io/github/libtmux/mcp/${layout === 'catalog' ? 'Catalog' : 'InspectTools'}.java`,
        line: 2,
      },
    })])
  }, { javaLayout: layout })
})

it.each(['core revision', 'MCP revision', 'MCP repository'])('rejects an API model with the wrong %s before starting the server', (field) => {
  fixture('go', ({ model, discovery, invoke }) => {
    const value = JSON.parse(readFileSync(model, 'utf8'))
    if (field === 'core revision') value.revision = 'b'.repeat(40)
    else if (field === 'MCP revision') value.sources[0].extractedRevision = 'b'.repeat(40)
    else value.sources[0].repo = 'other/repository'
    writeFileSync(model, JSON.stringify(value))
    for (const script of ['protocol', 'tools'] as const) {
      const result = invoke(script)
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('API model must describe the selected source and actual MCP checkout')
    }
    expect(existsSync(discovery)).toBe(false)
  })
})

it.each(['revision', 'repo', 'missing', 'schema'])('rejects a %s protocol mismatch without replacing the catalog', (field) => {
  fixture('go', ({ snapshot, catalog, invoke }) => {
    expect(invoke('protocol').status).toBe(0)
    const before = readFileSync(catalog, 'utf8')
    const value = JSON.parse(readFileSync(snapshot, 'utf8'))
    if (field === 'revision') value.revision = 'b'.repeat(40)
    else if (field === 'repo') value.repo = 'other/repository'
    else if (field === 'schema') delete value.protocol.tools[0].inputSchema
    if (field === 'missing') rmSync(snapshot)
    else writeFileSync(snapshot, JSON.stringify(value))
    const result = invoke('tools')
    expect(result.status).not.toBe(0)
    expect(result.stderr).toMatch(/another source revision or repository|requires a runtime protocol snapshot|runtime schemas missing/)
    expect(readFileSync(catalog, 'utf8')).toBe(before)
  })
})

it('reports a missing runtime instead of retaining a stale snapshot', () => {
  fixture('go', ({ snapshot, invoke }) => {
    const result = invoke('protocol', [], { LIBTMUX_DOCS_MCP_COMMAND_GO: JSON.stringify(['/does-not-exist/libtmux-mcp']) })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('ENOENT')
    expect(existsSync(snapshot)).toBe(false)
  })
})

it.each(['success', 'build failure', 'capture failure', 'override'])('prebuilds Go outside the protocol deadline: %s', (scenario) => {
  fixture('go', ({ directory, checkout, snapshot, discovery, env, invoke }) => {
    const bin = join(directory, 'bin')
    const buildLog = join(directory, 'build.json')
    const server = join(directory, 'server.mjs')
    const executable = join(bin, 'go')
    mkdirSync(bin)
    writeFileSync(executable, `#!${process.execPath}
import { writeFileSync } from 'node:fs'
const args = process.argv.slice(2)
writeFileSync(${JSON.stringify(buildLog)}, JSON.stringify({ args, cwd: process.cwd() }))
if (args[0] !== 'build') throw new Error('Go must compile before protocol discovery')
await new Promise((resolve) => setTimeout(resolve, 400))
if (${JSON.stringify(scenario)} === 'build failure') {
  process.stderr.write('fixture Go compile failed\\n')
  process.exit(42)
}
writeFileSync(args[args.indexOf('-o') + 1], ${JSON.stringify(`#!${process.execPath}\n${scenario === 'capture failure'
      ? "process.stderr.write('fixture compiled server failed\\n'); process.exit(37)"
      : `await import(${JSON.stringify(pathToFileURL(server).href)})`}`)}, { mode: 0o700 })
`)
    chmodSync(executable, 0o700)
    // Shorten only the copied fixture's deadline: compilation exceeds it,
    // while the already compiled server still answers in time.
    const helper = join(directory, 'scripts/lib/mcp-protocol.mjs')
    writeFileSync(helper, readFileSync(helper, 'utf8').replace('timeoutMs = 30000', 'timeoutMs = 200'))
    const result = invoke('protocol', [], {
      LIBTMUX_DOCS_MCP_COMMAND_GO: scenario === 'override' ? env.LIBTMUX_DOCS_MCP_COMMAND_GO : undefined,
      PATH: `${bin}:${env.PATH}`,
    })
    if (scenario === 'override') {
      expect(result.status, result.stderr).toBe(0)
      expect(existsSync(buildLog)).toBe(false)
      return
    }
    const build = JSON.parse(readFileSync(buildLog, 'utf8'))
    expect(build.cwd).toBe(join(checkout, 'mcp'))
    expect(build.args).toEqual(['build', '-mod=readonly', '-o', expect.stringContaining('libtmux-docs-mcp-go-'), './cmd/libtmux-mcp'])
    const binary = build.args[3]
    expect(binary.startsWith(checkout)).toBe(false)
    expect(existsSync(dirname(binary))).toBe(false)
    if (scenario === 'success') {
      expect(result.status, result.stderr).toBe(0)
      expect(JSON.parse(readFileSync(snapshot, 'utf8')).protocol.tools).toEqual([tool])
      expect(JSON.parse(readFileSync(discovery, 'utf8')).tmp).toBe(dirname(binary))
    } else {
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain(scenario === 'build failure' ? 'fixture Go compile failed' : 'fixture compiled server failed')
      expect(existsSync(snapshot)).toBe(false)
      expect(existsSync(discovery)).toBe(false)
    }
  })
})

it.each(['success', 'startup failure', 'capture failure', 'cleanup failure', 'capture and cleanup failure'])('owns Ruby discovery daemon setup and cleanup: %s', (scenario) => {
  fixture('ruby', ({ directory, checkout, snapshot, env, invoke }) => {
    const bin = join(directory, 'bin')
    const daemonLog = join(directory, 'daemon.jsonl')
    const executable = join(bin, 'tmux')
    mkdirSync(bin)
    writeFileSync(executable, `#!${process.execPath}
import { appendFileSync, mkdirSync, statSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
const args = process.argv.slice(2)
appendFileSync(${JSON.stringify(daemonLog)}, JSON.stringify({ args, tmp: process.env.TMUX_TMPDIR, tmux: process.env.TMUX, pane: process.env.TMUX_PANE,
  marker: process.env.LIBTMUX_TEST_SANDBOX, mode: statSync(process.env.TMUX_TMPDIR).mode & 0o777,
  socket: process.env.LIBTMUX_SOCKET, legacyName: process.env.LIBTMUX_SOCKET_NAME, legacyPath: process.env.LIBTMUX_SOCKET_PATH }) + '\\n')
if (args[0] === '-L') {
  const socket = join(process.env.TMUX_TMPDIR, 'tmux-' + process.getuid(), args[1])
  mkdirSync(dirname(socket), { recursive: true })
  writeFileSync(socket, 'owned daemon')
  if (${JSON.stringify(scenario)} === 'startup failure') { process.stderr.write('fixture tmux startup failed\\n'); process.exit(42) }
} else if (${JSON.stringify(scenario)}.includes('cleanup')) { process.stderr.write('fixture tmux cleanup failed\\n'); process.exit(43) }
`)
    chmodSync(executable, 0o700)
    const server = join(directory, 'borrow-daemon.mjs')
    writeFileSync(server, `
import { existsSync } from 'node:fs'
import { join } from 'node:path'
if (!existsSync(join(process.env.TMUX_TMPDIR, 'tmux-' + process.getuid(), 'libtmux-docs-protocol'))) throw new Error('discovery requires an existing daemon')
if (${JSON.stringify(scenario)}.includes('capture')) throw new Error('fixture Ruby capture failed')
await import(${JSON.stringify(pathToFileURL(join(directory, 'server.mjs')).href)})
`)
    const result = invoke('protocol', [], {
      LIBTMUX_DOCS_MCP_COMMAND_RUBY: JSON.stringify([process.execPath, server]), PATH: `${bin}:${env.PATH}`,
    })
    const calls = JSON.parse(`[${readFileSync(daemonLog, 'utf8').trim().split('\n').join(',')}]`)
    expect(calls).toHaveLength(2)
    expect(calls[0].args).toEqual(['-L', 'libtmux-docs-protocol', '-f', '/dev/null', 'new-session', '-d', '-s', 'docs', '/bin/cat'])
    expect(calls[0].tmp).toContain('libtmux-docs-mcp-ruby-')
    expect(calls[0].tmp.startsWith(checkout)).toBe(false)
    expect(calls[0].tmux).toBeUndefined()
    expect(calls[0].pane).toBeUndefined()
    expect(calls[1].args).toEqual(['-S', join(calls[0].tmp, `tmux-${process.getuid!()}`, 'libtmux-docs-protocol'), 'kill-server'])
    for (const call of calls) {
      expect(call.marker).toBe(call.tmp)
      expect(call.mode).toBe(0o700)
      for (const name of ['tmux', 'pane', 'socket', 'legacyName', 'legacyPath']) expect(call[name], name).toBeUndefined()
    }
    expect(existsSync(calls[0].tmp)).toBe(scenario.includes('cleanup'))
    if (scenario.includes('cleanup')) {
      expect(existsSync(join(calls[0].tmp, `tmux-${process.getuid!()}`, 'libtmux-docs-protocol'))).toBe(true)
      expect(result.stderr).toContain(calls[0].tmp)
    }
    if (scenario === 'success') {
      expect(result.status, result.stderr).toBe(0)
      expect(JSON.parse(readFileSync(snapshot, 'utf8')).protocol.tools).toEqual([tool])
    } else {
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain(scenario.includes('capture') ? 'fixture Ruby capture failed' : `fixture tmux ${scenario.split(' ')[0]} failed`)
      if (scenario.includes('cleanup')) expect(result.stderr).toContain('fixture tmux cleanup failed')
      expect(existsSync(snapshot)).toBe(false)
    }
  })
})

it('fails a source-bound check with a missing checkout', () => {
  fixture('go', ({ invoke }) => {
    for (const script of ['protocol', 'tools'] as const) {
      const result = invoke(script, ['--check'], { LIBTMUX_DOCS_CHECKOUT_GO: '/does-not-exist/libtmux-go' })
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('no checkout for go')
      expect(result.stdout).not.toContain('skipping')
    }
  })
})

it('rejects a checkout that changes revision during discovery', () => {
  fixture('go', ({ snapshot, invoke }) => {
    const result = invoke('protocol', [], { CHANGE_SOURCE: '1' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('source revision changed during discovery')
    expect(existsSync(snapshot)).toBe(false)
  })
})

it('rejects a runtime selection missing a registered tool', () => {
  fixture('go', ({ invoke }) => {
    expect(invoke('protocol', [], { EMPTY_TOOLS: '1' }).status).toBe(0)
    const result = invoke('tools')
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('runtime schemas missing for list_sessions')
  })
})

it('rejects tracked source edits before discovery or catalog generation', () => {
  fixture('go', ({ checkout, discovery, invoke }) => {
    writeFileSync(join(checkout, 'mcp/manifest_catalog.go'), 'changed source\n')
    for (const script of ['protocol', 'tools'] as const) {
      const result = invoke(script)
      expect(result.status).not.toBe(0)
      expect(result.stderr).toMatch(/uncommitted changes|tracked source changes/)
    }
    expect(existsSync(discovery)).toBe(false)
  })
})

it('does not inherit another language\'s MCP product for a selected library', () => {
  fixture('go', ({ directory, catalog, discovery, env }) => {
    const before = readFileSync(catalog, 'utf8')
    for (const port of ['lua', 'kotlin', 'scala', 'fsharp']) {
      for (const script of ['protocol', 'tools']) {
        const result = spawnSync(process.execPath, [join(directory, `scripts/gen-mcp-${script}.mjs`), '--port', port, '--source-bound'], {
          encoding: 'utf8', env: { ...env, LIBTMUX_DOCS_PORT: port },
        })
        expect(result.status, result.stderr).toBe(0)
        expect(result.stdout).toBe('')
      }
    }
    expect(readFileSync(catalog, 'utf8')).toBe(before)
    expect(existsSync(discovery)).toBe(false)
  })
})
