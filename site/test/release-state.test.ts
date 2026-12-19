import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createViteServer } from 'vitest/node'
import { releaseState, releaseStatePlugin } from '../src/integrations/release-state'

const root = new URL('../../', import.meta.url).pathname
const committed = readFileSync(join(root, 'site/src/data/registry.json'), 'utf8')
const workflow = (name: string) => readFileSync(join(root, `.github/workflows/${name}`), 'utf8')
const directories: string[] = []
const temporary = () => {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-release-state-'))
  directories.push(directory)
  return directory
}
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }) })

/** Run resolve-registry.sh offline, with `curl` replaced by a stand-in that serves `published` or fails. */
function resolve(published?: string) {
  const directory = temporary()
  mkdirSync(join(directory, 'bin'))
  const curl = join(directory, 'bin', 'curl')
  writeFileSync(curl, published === undefined ? '#!/bin/sh\nexit 22\n'
    : `#!/bin/sh\nwhile [ "$#" -gt 1 ]; do [ "$1" = -o ] && cp "$PUBLISHED" "$2"; shift; done\n`)
  chmodSync(curl, 0o755)
  if (published !== undefined) writeFileSync(join(directory, 'served.json'), published)
  const result = spawnSync('bash', [join(root, 'scripts/resolve-registry.sh'), 'published.json', 'resolved.json', '--offline'], {
    cwd: directory, encoding: 'utf8',
    env: { ...process.env, PATH: `${join(directory, 'bin')}:${process.env.PATH}`, PUBLISHED: join(directory, 'served.json') },
  })
  const read = (name: string) => readFileSync(join(directory, name), 'utf8')
  return { ...result, published: () => read('published.json'), resolved: () => read('resolved.json') }
}

describe('package registry state a deploy builds from', () => {
  it('falls back to the committed file when no copy is published', () => {
    const result = resolve()
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('::notice::No published registry')
    expect(result.published()).toBe(committed)
    expect(result.resolved()).toBe(committed)
  })

  it('keeps the published state, not the committed one, for a probe it cannot make', () => {
    const live = JSON.parse(committed)
    live.ports.ts = { ...live.ports.ts, status: 'release', version: '9.9.9', release: '9.9.9', tag: 'v9.9.9' }
    const published = `${JSON.stringify(live, null, 2)}\n`
    const result = resolve(published)
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(result.resolved()).ports.ts.release).toBe('9.9.9')
  })

  it('serves the resolved file wherever a module imports the committed one', async () => {
    const directory = temporary()
    mkdirSync(join(directory, 'data'))
    writeFileSync(join(directory, 'data', 'registry.json'), '{"ports":{"ts":{"release":"0.1.2"}}}')
    writeFileSync(join(directory, 'resolved.json'), '{"ports":{"ts":{"release":"0.1.9"}}}')
    writeFileSync(join(directory, 'consumer.js'), "import data from './data/registry.json'\nexport const release = data.ports.ts.release\n")
    writeFileSync(join(directory, 'other.json'), '{"release":"untouched"}')
    writeFileSync(join(directory, 'neighbour.js'), "import data from './other.json'\nexport const release = data.release\n")
    const server = await createViteServer({
      root: directory, configFile: false, logLevel: 'silent', server: { middlewareMode: true, ws: false },
      json: { stringify: true }, plugins: [releaseStatePlugin(join(directory, 'data', 'registry.json'), join(directory, 'resolved.json'))],
    })
    try {
      expect((await server.ssrLoadModule('/consumer.js')).release).toBe('0.1.9')
      expect((await server.ssrLoadModule('/neighbour.js')).release).toBe('untouched')
    } finally {
      await server.close()
    }
  })

  it('adds the plugin only when a build names resolved state', () => {
    const plugins = (resolved: string | undefined) => {
      const added: unknown[] = []
      const setup = releaseState(resolved).hooks['astro:config:setup'] as (options: unknown) => void
      setup({ config: { srcDir: new URL('../src/', import.meta.url) }, logger: { info: () => {} },
        updateConfig: (config: { vite: { plugins: unknown[] } }) => added.push(...config.vite.plugins) })
      return added
    }
    expect(plugins(undefined)).toEqual([])
    expect(plugins('/resolved/registry.json')).toMatchObject([{ name: 'libtmux:release-state', enforce: 'pre' }])
  })

  it('stages badges from the resolved file', () => {
    const resolved = join(temporary(), 'registry.json')
    writeFileSync(resolved, '{"schema":2,"ports":{"ts":{"version":"0.1.9"}}}')
    const read = (env: Record<string, string>) => spawnSync(process.execPath, ['--input-type=module', '-e',
      "const { readRegistry } = await import(process.argv[1]); console.log(readRegistry().ports.ts.version)", join(root, 'scripts/lib/badges.mjs')],
    { encoding: 'utf8', env: { ...process.env, ...env } })
    expect(read({ LIBTMUX_DOCS_REGISTRY: resolved }).stdout.trim()).toBe('0.1.9')
    expect(read({ LIBTMUX_DOCS_REGISTRY: '' }).stdout.trim()).toBe(JSON.parse(committed).ports.ts.version)
  })

  it('resolves a port\'s mutable trees like the shell deploy, before the snapshot records the inputs', () => {
    const ports = workflow('port-docs.yml')
    const step = ports.slice(ports.indexOf('      - name: Resolve the live package registry\n'))
    expect(step.indexOf('Resolve the live package registry')).toBeGreaterThan(-1)
    const body = step.slice(0, step.indexOf('\n      - ', 1))
    expect(body).toContain("if: github.event_name != 'pull_request' && (matrix.kind == 'trunk' || matrix.kind == 'branch' || matrix.kind == 'alias')")
    expect(body).toContain('bash scripts/resolve-registry.sh "$RUNNER_TEMP/registry.published.json" "$RUNNER_TEMP/registry.json"')
    expect(body).toContain('echo "LIBTMUX_DOCS_REGISTRY=$RUNNER_TEMP/registry.json" >> "$GITHUB_ENV"')
    expect(ports.indexOf('Resolve the live package registry')).toBeLessThan(ports.indexOf('Snapshot source inputs before native generation'))
    const snapshot = ports.slice(ports.indexOf('      - name: Snapshot source inputs before native generation'))
    expect(snapshot.slice(0, snapshot.indexOf('\n      - ', 1))).toContain('LIBTMUX_DOCS_VERSION_KIND: ${{ matrix.kind }}')
    expect(workflow('deploy-shell.yml')).toContain('bash scripts/resolve-registry.sh published.json resolved/registry.json')
  })
})
