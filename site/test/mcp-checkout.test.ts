import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Where the five MCP scripts read a port's server: `LIBTMUX_DOCS_MCP_<PORT>`
 * when it is set (`mcpCheckoutCandidates` in scripts/lib/port-checkout.mjs),
 * and what they say when that checkout cannot serve.
 */
const root = fileURLToPath(new URL('../../', import.meta.url))
const inDirectory = (check: (directory: string) => void) => {
  const directory = mkdtempSync(join(tmpdir(), 'mcp-checkout-'))
  try { check(directory) } finally { rmSync(directory, { recursive: true, force: true }) }
}
// HOME is empty, so no standard checkout can stand in for the named one.
// Only the checkouts a case names reach the script: an exported one, such
// as a stale LIBTMUX_DOCS_MCP_PY, would change what the script reads.
const inherited = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^LIBTMUX_DOCS_(MCP|CHECKOUT)_/.test(name)))
const script = (directory: string, path: string, args: string[], env: Record<string, string>, cwd = root) => spawnSync(process.execPath, [path, ...args], {
  cwd, encoding: 'utf8', timeout: 30000, env: { ...inherited, HOME: directory, ...env },
})
const commit = (checkout: string, message: string) => execFileSync('git', ['-C', checkout, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-am', message])
const head = (checkout: string) => execFileSync('git', ['-C', checkout, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()

describe('an MCP server checkout named by LIBTMUX_DOCS_MCP_<PORT>', () => {
  it.each([
    ['gen-mcp-tools', ['--check', '--port', 'csharp']],
    ['gen-mcp-protocol', ['--check', '--port', 'csharp']],
    ['gen-mcp-transcript', ['--check', '--port', 'csharp']],
    ['check-mcp-source-links', ['--port', 'csharp']],
    ['check-mcp-wraps', ['--port', 'csharp']],
  ])('fails %s when the named checkout does not exist', (name, args) => inDirectory((directory) => {
    const missing = join(directory, 'absent')
    const result = script(directory, `scripts/${name}.mjs`, args, { LIBTMUX_DOCS_MCP_CSHARP: missing, LIBTMUX_DOCS_CHECKOUT_CSHARP: directory })
    expect(result.status, result.stdout).not.toBe(0)
    expect(result.stderr).toContain(`LIBTMUX_DOCS_MCP_CSHARP names ${missing}, which does not exist`)
  }))

  // A publication job names Python's server for every port, and clones it
  // only when it builds Python.
  it.each([
    ['gen-mcp-tools', ['--check', '--port', 'csharp']],
    ['gen-mcp-protocol', ['--check', '--port', 'csharp']],
    ['check-mcp-source-links', ['--port', 'csharp', '--allow-missing', 'csharp']],
    ['check-mcp-wraps', ['--port', 'csharp', '--allow-missing', 'csharp']],
  ])('runs %s for one port when another port names a checkout that does not exist', (name, args) => inDirectory((directory) => {
    const result = script(directory, `scripts/${name}.mjs`, args, { LIBTMUX_DOCS_MCP_PY: join(directory, 'absent') })
    expect(result.status, result.stderr).toBe(0)
    expect(`${result.stdout}${result.stderr}`).toMatch(/csharp/)
    expect(result.stderr).not.toContain('LIBTMUX_DOCS_MCP_PY')
  }))

  it('names the revision to check out before gen-mcp-protocol builds a server at another one', () => inDirectory((directory) => {
    const checkout = join(directory, 'server')
    execFileSync('git', ['init', '-q', checkout])
    commit(checkout, 'server')
    const recorded = (JSON.parse(readFileSync(new URL('../src/data/mcp-protocol/csharp.json', import.meta.url), 'utf8')) as { revision: string }).revision
    // PATH keeps node and the system directories only. If the script built
    // the server before checking the revision, the build would fail here,
    // on a missing dotnet or on the empty checkout, with another error.
    const result = script(directory, 'scripts/gen-mcp-protocol.mjs', ['--check', '--port', 'csharp'], {
      LIBTMUX_DOCS_MCP_CSHARP: checkout, PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
    })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain(`csharp: MCP protocol snapshot describes another source revision or repository than ${checkout} at ${head(checkout)}; set LIBTMUX_DOCS_MCP_CSHARP to a checkout at ${recorded}, or regenerate the snapshot with gen-mcp-protocol without --check`)
  }))

  it('records Python\'s server from LIBTMUX_DOCS_MCP_PY, never from the library checkout LIBTMUX_DOCS_CHECKOUT_PY names', () => inDirectory((directory) => {
    const library = join(directory, 'libtmux')
    const server = join(directory, 'libtmux-mcp')
    for (const checkout of [library, server]) {
      execFileSync('git', ['init', '-q', checkout])
      commit(checkout, checkout)
    }
    const recorded = (JSON.parse(readFileSync(new URL('../src/data/mcp-protocol/py.json', import.meta.url), 'utf8')) as { revision: string }).revision
    const named = script(directory, 'scripts/gen-mcp-transcript.mjs', ['--check', '--port', 'py'], { LIBTMUX_DOCS_MCP_PY: server, LIBTMUX_DOCS_CHECKOUT_PY: library })
    expect(named.status).not.toBe(0)
    expect(named.stderr).toContain(`py: checkout is at ${head(server)}, the protocol snapshot at ${recorded}`)
    // Without the variable the script reads the standard clone, which the empty HOME lacks.
    const unnamed = script(directory, 'scripts/gen-mcp-transcript.mjs', ['--check', '--port', 'py'], { LIBTMUX_DOCS_CHECKOUT_PY: library })
    expect(unnamed.status).not.toBe(0)
    expect(unnamed.stderr).toContain(`py: no checkout at ${join(directory, 'work/python/libtmux-mcp')}`)
  }))
})

describe('a release checkout without the API model\'s revision', () => {
  // gen-mcp-tools runs from a copy of the directories it imports from, so the
  // fixture writes the API model and protocol snapshot it reads.
  const directories = ['scripts', 'site/src/lib', 'packages/api-model/src']

  it('fails gen-mcp-tools with the revision to fetch, where a full clone maps each line back to it', () => inDirectory((directory) => {
    const write = (path: string, text: string) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, text) }
    for (const path of directories) cpSync(join(root, path), join(directory, path), { recursive: true })
    write(join(directory, 'package.json'), '{"type":"module"}')
    // The model is at one commit and the release at the next, which moves the registration down a line.
    const release = join(directory, 'release')
    write(join(release, 'mcp/manifest_catalog.go'), 'var catalog = []tool{{name: "list_sessions"}}\n')
    execFileSync('git', ['init', '-q', release])
    execFileSync('git', ['-C', release, 'add', '.'])
    commit(release, 'model')
    const model = head(release)
    write(join(release, 'mcp/manifest_catalog.go'), '// Release\nvar catalog = []tool{{name: "list_sessions"}}\n')
    commit(release, 'release')
    const shallow = join(directory, 'shallow')
    execFileSync('git', ['clone', '-q', '--depth', '1', `file://${release}`, shallow])
    write(join(directory, 'site/src/data/api/go.json'), JSON.stringify({ port: 'go', revision: model, sources: [{ product: 'mcp', repo: 'libtmux/libtmux-go', revision: model }] }))
    write(join(directory, 'site/src/data/mcp-protocol/go.json'), JSON.stringify({ repo: 'libtmux/libtmux-go', revision: head(release), selection: {}, protocol: { tools: [] } }))
    const run = (checkout: string) => script(directory, join(directory, 'scripts/gen-mcp-tools.mjs'), ['--port', 'go', '--out', join(directory, 'mcp-tools.json')], { LIBTMUX_DOCS_MCP_GO: checkout }, directory)

    const lacking = run(shallow)
    expect(lacking.status).not.toBe(0)
    expect(lacking.stderr).toContain(`go: ${shallow} lacks ${model}, the API model's MCP revision, which each registration line is mapped back to; fetch it into that checkout, or use a worktree of a full clone`)

    const full = run(release)
    expect(full.status, full.stderr).toBe(0)
    const written = JSON.parse(readFileSync(join(directory, 'mcp-tools.json'), 'utf8')) as { ports: { go: { registrations: { source: { revision: string; line?: number } }[] } } }
    expect(written.ports.go.registrations.map((registration) => registration.source)).toMatchObject([{ revision: model, line: 1 }])
  }))
})
