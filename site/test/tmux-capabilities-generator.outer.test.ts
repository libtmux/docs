import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../..')
const scratch = mkdtempSync(join(tmpdir(), 'tmux-capabilities-'))

function git(dir: string, ...args: string[]) {
  return execFileSync('git', ['-C', dir, '-c', 'user.name=test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim()
}

const manifest = (apis: string[]) => ({
  schema: 'libtmux-capabilities/1', port: 'go', floor: { minimum: '3.3a' },
  capabilities: [{ id: 'control-mode', name: 'Control mode', summary: 'Attach.', since: '3.4', handling: 'refuse', error: 'tmux.VersionTooLowError', apis, commands: [{ command: 'attach-session' }] }],
  workarounds: [],
})

/** A port checkout whose pinned commit holds one manifest and whose HEAD holds another. */
function checkout(pinned: object, head: object) {
  const dir = join(scratch, `port-${readdirCount++}`)
  mkdirSync(dir)
  git(dir, 'init', '-q')
  writeFileSync(join(dir, 'capabilities.json'), JSON.stringify(pinned))
  git(dir, 'add', '.')
  git(dir, 'commit', '-q', '-m', 'pinned')
  const pin = git(dir, 'rev-parse', 'HEAD')
  writeFileSync(join(dir, 'capabilities.json'), JSON.stringify(head))
  git(dir, 'commit', '-q', '-am', 'later')
  return { dir, pin }
}
let readdirCount = 0

let tmuxSource: string
beforeAll(() => {
  tmuxSource = join(scratch, 'tmux')
  mkdirSync(tmuxSource)
  git(tmuxSource, 'init', '-q')
  git(tmuxSource, 'commit', '-q', '--allow-empty', '-m', 'release')
  for (const tag of ['3.2a', '3.3a', '3.4']) git(tmuxSource, 'tag', tag)
})

/** The API model of a port whose revision is the pinned commit. */
function models(revision: string) {
  const dir = join(scratch, `models-${readdirCount++}`)
  mkdirSync(dir)
  const symbol = (id: string, kind: string) => ({ id, publicId: id, name: id.split('.').at(-1), kind })
  writeFileSync(join(dir, 'go.json'), JSON.stringify({ port: 'go', revision, symbols: [symbol('tmux.Server.Attach', 'method'), symbol('tmux.VersionTooLowError', 'exception')] }))
  return dir
}

function run(args: string[], env: Record<string, string> = {}) {
  return spawnSync('node', ['scripts/gen-tmux-capabilities.mjs', '--port', 'go', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, ...env, LIBTMUX_TMUX_SOURCE: '' } })
}

describe('gen-tmux-capabilities', () => {
  it('writes the page of a port whose source has a manifest, whether or not an earlier build did', () => {
    const { dir } = checkout(manifest([]), manifest(['tmux.Server.Attach']))
    const revision = git(dir, 'rev-parse', 'HEAD')
    const out = join(scratch, 'first-page.json')
    writeFileSync(out, JSON.stringify({ schema: 1, tmux: { releases: ['3.3a', '3.4'] }, ports: {} }))
    const result = run(['--source-bound', '--out', out, '--models', models(revision)], { LIBTMUX_DOCS_CHECKOUT_GO: dir, LIBTMUX_DOCS_SOURCE_SHA: revision })
    expect(result.status, result.stderr).toBe(0)
    expect(JSON.parse(readFileSync(out, 'utf8')).ports.go).toMatchObject({ revision, capabilities: [{ apis: ['tmux.Server.Attach'] }] })
  })

  it('writes no page for a port whose source has no manifest, or for a wrapper of another port', () => {
    const { dir } = checkout(manifest([]), manifest(['tmux.Server.Attach']))
    git(dir, 'rm', '-q', 'capabilities.json')
    git(dir, 'commit', '-q', '-m', 'no manifest')
    const revision = git(dir, 'rev-parse', 'HEAD')
    const out = join(scratch, 'without-page.json')
    for (const port of ['go', 'kotlin']) {
      writeFileSync(out, JSON.stringify({ schema: 1, tmux: { releases: ['3.3a', '3.4'] }, ports: {} }))
      const result = run(['--port', port, '--source-bound', '--out', out, '--models', models(revision)], { LIBTMUX_DOCS_CHECKOUT_GO: dir, LIBTMUX_DOCS_SOURCE_SHA: revision })
      expect(result.status, result.stderr).toBe(0)
      const written = JSON.parse(readFileSync(out, 'utf8'))
      expect(written.ports).toEqual({})
      expect(written.tmux.releases).toEqual(['3.3a', '3.4'])
    }
  })

  it('updates an existing port with the source build without a tmux checkout', () => {
    const { dir, pin } = checkout(manifest([]), manifest(['tmux.Server.Attach']))
    const revision = git(dir, 'rev-parse', 'HEAD')
    const out = join(scratch, 'source-bound.json')
    const env = { LIBTMUX_DOCS_CHECKOUT_GO: dir, LIBTMUX_DOCS_SOURCE_SHA: revision }
    const initial = run(['--models', models(pin), '--out', out, '--source', tmuxSource], env)
    expect(initial.status, initial.stderr).toBe(0)
    const before = JSON.parse(readFileSync(out, 'utf8'))
    const args = ['--source-bound', '--out', out, '--source', join(scratch, 'missing')]
    const stale = run([...args, '--models', models(pin)], env)
    expect(stale.status).toBe(1)
    expect(stale.stderr).toContain('source revision')
    expect(JSON.parse(readFileSync(out, 'utf8'))).toEqual(before)
    const written = run([...args, '--models', models(revision)], env)
    expect(written.status, written.stderr).toBe(0)
    const after = JSON.parse(readFileSync(out, 'utf8'))
    expect(after.tmux).toEqual(before.tmux)
    expect(after.ports.go).toMatchObject({ revision, capabilities: [{ apis: ['tmux.Server.Attach'] }] })
  })

  it('reads the manifest at the revision the API model pins, not the checkout HEAD', () => {
    const { dir, pin } = checkout(manifest(['tmux.Server.Attach']), manifest(['tmux.Server.NoSuchMethod']))
    const out = join(scratch, 'pinned.json')
    const written = run(['--models', models(pin), '--out', out, '--source', tmuxSource], { LIBTMUX_DOCS_CHECKOUT_GO: dir })
    expect(written.status, written.stderr).toBe(0)
    const data = JSON.parse(readFileSync(out, 'utf8'))
    expect(data.ports.go).toMatchObject({ repo: 'libtmux/libtmux-go', revision: pin, capabilities: [{ apis: ['tmux.Server.Attach'], error: 'tmux.VersionTooLowError' }] })
    expect(data.tmux.releases).toEqual(['3.3a', '3.4'])
    const checked = run(['--check', '--models', models(pin), '--out', out, '--source', tmuxSource], { LIBTMUX_DOCS_CHECKOUT_GO: dir })
    expect(checked.status, checked.stderr).toBe(0)
  })

  it('fails on a name the API model lacks and writes nothing', () => {
    const { dir, pin } = checkout(manifest(['tmux.Server.NoSuchMethod']), manifest([]))
    const out = join(scratch, 'unresolved.json')
    const run1 = run(['--models', models(pin), '--out', out, '--source', tmuxSource], { LIBTMUX_DOCS_CHECKOUT_GO: dir })
    expect(run1.status).toBe(1)
    expect(run1.stderr).toContain('go: capability control-mode names "tmux.Server.NoSuchMethod", which is not in the API model')
    expect(existsSync(out)).toBe(false)
  })

  // Hosted CI clones this repository alone, so a port checkout is absent there.
  it('checks the committed entry against the committed model when no checkout is there', () => {
    const { dir, pin } = checkout(manifest(['tmux.Server.Attach']), manifest([]))
    const out = join(scratch, 'committed.json')
    const modelDir = models(pin)
    expect(run(['--models', modelDir, '--out', out, '--source', tmuxSource], { LIBTMUX_DOCS_CHECKOUT_GO: dir }).status).toBe(0)
    const absent = { LIBTMUX_DOCS_CHECKOUT_GO: join(scratch, 'no-such-checkout') }
    const current = run(['--check', '--models', modelDir, '--out', out], absent)
    expect(current.status, current.stderr).toBe(0)
    expect(current.stdout).toContain('not compared, pinned revision not in the checkout: go')
    const moved = run(['--check', '--models', models('f'.repeat(40)), '--out', out], absent)
    expect(moved.status).toBe(1)
    expect(moved.stderr).toContain(`go: committed entry was read at ${pin}, but its API model is pinned to ${'f'.repeat(40)}`)
    const refused = run(['--models', modelDir, '--out', out, '--source', tmuxSource], absent)
    expect(refused.status).toBe(1)
    expect(refused.stderr).toContain('refusing to write a file that drops a committed entry')
  })
})
