import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const root = new URL('../../', import.meta.url).pathname
const text = (path: string) => readFileSync(join(root, path), 'utf8')
const committed = text('site/src/data/registry.json')
const directories: string[] = []
const temporary = () => {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-release-state-'))
  directories.push(directory)
  return directory
}
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }) })

/** Run a script with `name` on PATH replaced by `body`. */
function run(args: string[], cwd: string, name: string, body: string, env: Record<string, string> = {}) {
  mkdirSync(join(cwd, 'bin'), { recursive: true })
  writeFileSync(join(cwd, 'bin', name), `#!/bin/sh\n${body}\n`)
  chmodSync(join(cwd, 'bin', name), 0o755)
  return spawnSync('bash', args, { cwd, encoding: 'utf8', env: { ...process.env, ...env, PATH: `${join(cwd, 'bin')}:${process.env.PATH}` } })
}

describe('resolve-registry.sh', () => {
  const resolve = (curl: string) => {
    const cwd = temporary()
    const result = run([join(root, 'scripts/resolve-registry.sh'), 'published.json', 'resolved.json', '--offline'], cwd, 'curl', curl)
    expect(result.status, result.stderr).toBe(0)
    return readFileSync(join(cwd, 'resolved.json'), 'utf8')
  }

  it('falls back to the committed file when the published copy cannot be fetched', () => {
    // Without --fail, curl writes the error page and succeeds.
    expect(resolve('case "$1" in -f*) exit 22 ;; esac\necho "<html>" > published.json')).toBe(committed)
  })

  it.each(['<html>', 'null'])('falls back to the committed file when the published copy is %s', (body) => {
    expect(resolve(`echo '${body}' > published.json`)).toBe(committed)
  })

  it('keeps the published state, not the committed one, for a probe it cannot make', () => {
    const published = JSON.parse(committed)
    published.ports.ts = { status: 'release', version: '9.9.9', release: '9.9.9', tag: 'v9.9.9' }
    expect(JSON.parse(resolve(`cat > published.json <<'EOF'\n${JSON.stringify(published)}\nEOF`)).ports.ts.release).toBe('9.9.9')
  })
})

describe('a port publish', () => {
  const workflow = text('.github/workflows/port-docs.yml')
  const step = workflow.slice(workflow.indexOf("      - name: Resolve the port's package registry\n")).split(/\n\n(?= {6}\S)/)[0]!
  const script = step.split('        run: |\n')[1]!.replace(/^ {10}/gm, '')
  const publish = (resolver: string) => {
    const cwd = temporary()
    const env = { RUNNER_TEMP: cwd, GITHUB_ENV: join(cwd, 'env'), PORT: 'ts' }
    writeFileSync(env.GITHUB_ENV, '')
    // Only `bash scripts/resolve-registry.sh` runs through the stand-in; the step itself runs in the real shell.
    const result = run(['-e', '-c', `bash() { "${cwd}/bin/resolver" "$@"; }\n${script}`], cwd, 'resolver', resolver, env)
    return { ...result, environment: readFileSync(env.GITHUB_ENV, 'utf8'), cwd }
  }

  it('builds from the state it resolved for its own port', () => {
    const result = publish('echo "$@"')
    expect(result.stdout.trim()).toBe(`scripts/resolve-registry.sh ${result.cwd}/published.json ${result.cwd}/registry.json --port ts`)
    expect(result.environment).toBe(`LIBTMUX_DOCS_REGISTRY=${result.cwd}/registry.json\n`)
  })

  it('still builds, with a warning, when the state cannot be resolved', () => {
    const result = publish('exit 1')
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout).toContain('::warning::Could not resolve the package registry for ts')
    expect(result.environment).toBe('')
  })

  it('resolves the port of its own leg, and keeps the committed state for a tag and a pull request', () => {
    expect(step).toContain("if: github.event_name != 'pull_request' && (matrix.kind == 'trunk' || matrix.kind == 'alias')\n")
    expect(step).toContain('          GITHUB_TOKEN: ${{ github.token }}\n          PORT: ${{ matrix.port }}\n')
  })

  // The overlay and the published copy as build-site.sh runs them, on directories that hold only the file they replace.
  const build = text('scripts/build-site.sh')
  const overlay = /\nif \[ -n "\$\{LIBTMUX_DOCS_REGISTRY:-\}" \]; then\n[\s\S]*?\nfi\n/.exec(build)![0]
  const copy = /\n {2}# Resolved state is in no commit[^\n]*\n([\s\S]*?)(?= {2}node )/.exec(build)![1]!
  const assemble = (kind: string, registry: string) => {
    const cwd = temporary()
    for (const directory of ['src/data', 'out/ts/latest']) mkdirSync(join(cwd, directory), { recursive: true })
    copyFileSync(join(root, 'site/src/data/registry.json'), join(cwd, 'src/data/registry.json'))
    writeFileSync(join(cwd, 'resolved.json'), 'resolved')
    const result = spawnSync('bash', ['-euo', 'pipefail', '-c', `die() { echo "$1" >&2; exit 1; }\nkind_for_version() { echo ${kind}; }\nversions_arg=x site_dir=. site_out=out\n${overlay}${copy}`],
      { cwd, encoding: 'utf8', env: { ...process.env, LIBTMUX_DOCS_REGISTRY: registry, LIBTMUX_DOCS_PORT: 'ts', LIBTMUX_DOCS_VERSION: 'latest' } })
    const published = join(cwd, 'out/ts/latest/registry.json')
    return { ...result, registry: readFileSync(join(cwd, 'src/data/registry.json'), 'utf8'), published: existsSync(published) ? readFileSync(published, 'utf8') : undefined }
  }

  it('puts the resolved state where every reader looks and in the published tree, and refuses it for a tag', () => {
    expect(assemble('trunk', 'resolved.json')).toMatchObject({ status: 0, registry: 'resolved', published: 'resolved' })
    expect(assemble('trunk', '')).toMatchObject({ status: 0, registry: committed, published: undefined })
    const tag = assemble('tag', 'resolved.json')
    expect([tag.status, tag.registry]).toEqual([1, committed])
  })

  it('replaces the file after the snapshot and before anything reads it, and records the copy it publishes', () => {
    const order = [
      'publication-provenance.mjs" snapshot', overlay.trim(), 'stage-port-docs.mjs" --cached',
      'cp "$LIBTMUX_DOCS_REGISTRY" "$site_out/$LIBTMUX_DOCS_PORT/$LIBTMUX_DOCS_VERSION/registry.json"', 'publication-provenance.mjs" record',
    ].map((part) => build.indexOf(part))
    expect(order[0]).toBeGreaterThan(-1)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })
})
