import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { checkCurrent, clean, due, empty, expiryKey, keepOnly, resolveRequest } from '../../scripts/site-preview.mjs'

const head = 'b'.repeat(40)
const now = 1_800_000_000
const repository = 'libtmux/docs'
const pull = { number: 42, state: 'open', head: { sha: head, repo: { full_name: repository } } }
const run = { id: 7, pull_requests: [{ number: 42 }] }
const artifact = { id: 9, name: 'preview-dist', expired: false }
const asked = { pr: '42', days: '3', port: '', actor: 'someone', repository, ref: 'refs/heads/main', defaultBranch: 'main' }

/** A `gh api` that answers by path and remembers what it was asked. */
function github(answers: Record<string, unknown>) {
  const calls: string[] = []
  const gh = (path: string) => {
    calls.push(path)
    const key = Object.keys(answers).find((part) => path.includes(part))
    if (key === undefined) throw new Error(`HTTP 404: ${path}`)
    return answers[key]
  }
  return { gh, calls }
}

const answers = (changes: Record<string, unknown> = {}) => ({
  '/permission': { role_name: 'maintain' },
  '/actions/workflows/test.yml/runs': { workflow_runs: [run] },
  '/actions/runs/7/artifacts': { artifacts: [artifact] },
  '/pulls/42': pull,
  ...changes,
})

describe('a preview request', () => {
  it.each(['maintain', 'admin'])('gives a %s the tested build of the current head', (role) => {
    const { gh, calls } = github(answers({ '/permission': { role_name: role } }))
    expect(resolveRequest(asked, { gh, now })).toEqual({
      head, 'run-id': 7, 'artifact-id': 9, expires: now + 3 * 86_400,
    })
    expect(calls.find((path) => path.includes('/runs?'))).toContain(`event=pull_request&status=success&head_sha=${head}`)
  })

  it.each(['write', 'triage', 'read', 'none', 'docs-publisher', undefined])('refuses the role %s before reading anything else', (role) => {
    const { gh, calls } = github(answers({ '/permission': { role_name: role } }))
    expect(() => resolveRequest(asked, { gh, now })).toThrow('only a maintainer or an administrator')
    expect(calls).toEqual(['repos/libtmux/docs/collaborators/someone/permission'])
  })

  it('refuses a workflow started from another branch', () => {
    const { gh, calls } = github(answers())
    expect(() => resolveRequest({ ...asked, ref: 'refs/heads/other' }, { gh, now })).toThrow('start this workflow from main')
    expect(calls).toEqual([])
  })

  it.each([
    [{ pr: '' }, 'pull request number'], [{ pr: '0' }, 'pull request number'], [{ pr: '4 2' }, 'pull request number'],
    [{ pr: '42\nhead=x' }, 'pull request number'], [{ days: '0' }, '1 to 7 days'], [{ days: '8' }, '1 to 7 days'],
    [{ days: '1.5' }, '1 to 7 days'], [{ port: 'cobol' }, 'unknown port'], [{ port: '../go' }, 'unknown port'],
    [{ actor: 'a/b' }, 'account name'],
  ])('refuses %j', (change, message) => {
    const { gh } = github(answers())
    expect(() => resolveRequest({ ...asked, ...change }, { gh, now })).toThrow(message)
  })

  it.each([
    ['a closed pull request', { '/pulls/42': { ...pull, state: 'closed' } }, 'is not open'],
    ['a fork', { '/pulls/42': { ...pull, head: { sha: head, repo: { full_name: 'other/docs' } } } }, 'comes from a fork'],
    ['a deleted fork', { '/pulls/42': { ...pull, head: { sha: head, repo: null } } }, 'comes from a fork'],
    ['a head with no passing run', { '/actions/workflows/test.yml/runs': { workflow_runs: [] } }, 'no passing test run'],
    ['another pull request\'s run', { '/actions/workflows/test.yml/runs': { workflow_runs: [{ id: 7, pull_requests: [{ number: 41 }] }] } }, 'no passing test run'],
    ['an expired build', { '/actions/runs/7/artifacts': { artifacts: [{ ...artifact, expired: true }] } }, 'no longer kept'],
  ])('refuses %s', (_, change, message) => {
    const { gh } = github(answers(change))
    expect(() => resolveRequest(asked, { gh, now })).toThrow(message)
  })
})

describe('a preview of one port', () => {
  const port = 'libtmux/libtmux-java'
  const portPull = { ...pull, head: { sha: head, repo: { full_name: port } } }
  const api = (changes: Record<string, unknown> = {}) => github({
    '/permission': { role_name: 'maintain' },
    '/actions/workflows/docs.yml/runs': { workflow_runs: [run] },
    '/actions/runs/7/artifacts?name=docs-kotlin': { artifacts: [{ ...artifact, name: 'docs-kotlin' }] },
    '/pulls/42': portPull, ...changes,
  })
  const wanted = { pr: '42', actor: 'someone', repository: port, workflow: 'docs.yml', artifact: 'docs-kotlin' }

  it('takes the tree its own workflow built for the pull request', () => {
    expect(resolveRequest(wanted, { ...api(), now })).toEqual({ head, 'run-id': 7, 'artifact-id': 9 })
  })

  it('is for maintainers too, and never for a fork', () => {
    expect(() => resolveRequest(wanted, { ...api({ '/permission': { role_name: 'write' } }), now })).toThrow('only a maintainer or an administrator')
    expect(() => resolveRequest(wanted, { ...api({ '/pulls/42': { ...portPull, head: { sha: head, repo: { full_name: 'other/java' } } } }), now })).toThrow('comes from a fork')
  })
})

it('runs from the folders its workflows check out, before any port\'s documentation is laid out', () => {
  const root = new URL('../..', import.meta.url).pathname
  for (const name of ['preview.yml', 'pr-preview-cleanup.yml']) {
    const folders = [...readFileSync(join(root, '.github/workflows', name), 'utf8').matchAll(/sparse-checkout: \|\n((?: {12}.*\n)+)/g)].map(([, list]) => list!.trim().split(/\s+/))
    expect(folders).toHaveLength(2)
    for (const wanted of folders) {
      const directory = mkdtempSync(join(tmpdir(), 'libtmux-preview-checkout-'))
      try {
        const files = execFileSync('git', ['-C', root, 'ls-files', '-z', ...wanted], { encoding: 'utf8' }).split('\0').filter(Boolean)
        for (const file of files) cpSync(join(root, file), join(directory, file), { recursive: true })
        const { stderr } = spawnSync(process.execPath, [join(directory, 'scripts/site-preview.mjs'), 'no-such-command'], { encoding: 'utf8' })
        expect(stderr, name).toContain('unknown command no-such-command')
      } finally { rmSync(directory, { recursive: true, force: true }) }
    }
  }
})

describe('the check before an upload', () => {
  it('passes while the pull request is open at the tested head', () => {
    expect(() => checkCurrent({ pr: '42', head, repository }, github(answers()))).not.toThrow()
  })

  it.each([{ state: 'closed' }, { head: { ...pull.head, sha: 'c'.repeat(40) } }])('stops when the pull request changed: %j', (change) => {
    const api = github(answers({ '/pulls/42': { ...pull, ...change } }))
    expect(() => checkCurrent({ pr: '42', head, repository }, api)).toThrow('closed or changed')
  })
})

/** An `aws` over a list of keys. `failing` keys are refused, as S3 reports one. */
function bucket(keys: string[], failing: string[] = []) {
  const batches: number[] = []
  const aws = async (args: string[]) => {
    const value = (name: string) => args[args.indexOf(name) + 1]
    if (args[1] === 'delete-objects') {
      const { Objects, Quiet } = JSON.parse(readFileSync(value('--delete').slice('file://'.length), 'utf8'))
      expect(Quiet).toBe(true)
      batches.push(Objects.length)
      for (const { Key } of Objects) if (!failing.includes(Key)) keys.splice(keys.indexOf(Key), 1)
      const Errors = Objects.filter(({ Key }: { Key: string }) => failing.includes(Key)).map(({ Key }: { Key: string }) => ({ Key, Code: 'AccessDenied' }))
      return Errors.length ? { Errors } : null
    }
    const found = keys.filter((key) => key.startsWith(value('--prefix')))
    if (!args.includes('--delimiter')) return found.length ? found : null
    const folders = [...new Set(found.map((key) => key.slice(0, key.indexOf('/') + 1)))]
    return folders.length ? folders : null
  }
  return { aws, batches, keys }
}

describe('previews due for deletion', () => {
  const at = (pr: number, expires: number) => expiryKey(pr, expires)

  it('finds expired previews and those of closed pull requests', async () => {
    const { aws } = bucket([
      at(1, now), 'pr-1/index.html', at(22, now + 1), at(33, now + 1), 'pr-44/index.html', 'pr-55/index.html',
      // Renewed: the newest expiry counts.
      at(66, now - 9), at(66, now + 9),
      // A port's own preview belongs to that port's repository.
      'pr-go-7/index.html', 'index.html',
    ])
    const { gh } = github(Object.fromEntries(
      [[1, 'open'], [22, 'open'], [33, 'closed'], [44, 'open'], [55, 'closed'], [66, 'open']].map(([pr, state]) => [`/pulls/${pr}`, { state }]),
    ))
    expect(await due({ bucket: 'b', repository }, { gh, aws, now })).toEqual([1, 33, 55])
  })

  it('leaves a preview alone when GitHub does not answer, and says so', async () => {
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { aws } = bucket(['pr-1/index.html', 'pr-2/index.html'])
    const { gh } = github({ '/pulls/2': { state: 'closed' } })
    expect(await due({ bucket: 'b', repository }, { gh, aws, now })).toEqual([2])
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('::warning::pr-1'))
    warn.mockRestore()
  })
})

describe('deleting a preview', () => {
  const copy = (pr: number, files: number) => Array.from({ length: files }, (_, index) => `pr-${pr}/${index}.html`)

  it('deletes in batches of a thousand and touches no other folder', async () => {
    const { aws, batches, keys } = bucket([...copy(4, 2500), ...copy(42, 3), 'pr-go-4/index.html', 'index.html'])
    expect(await empty('4', { bucket: 'b' }, { aws })).toBe(2500)
    expect(batches.sort()).toEqual([1000, 1000, 500])
    expect(keys).toEqual([...copy(42, 3), 'pr-go-4/index.html', 'index.html'])
  })

  it('deletes nothing when there is nothing', async () => {
    const { aws, batches } = bucket(['pr-42/index.html'])
    expect(await empty('4', { bucket: 'b' }, { aws })).toBe(0)
    expect(batches).toEqual([])
  })

  it('fails when S3 refuses a file', async () => {
    const { aws } = bucket(copy(4, 3), ['pr-4/1.html'])
    await expect(empty('4', { bucket: 'b' }, { aws })).rejects.toThrow('pr-4/1.html: AccessDenied')
  })

  it.each(['', '0', '4/', '*', 'go-4', '4\n'])('refuses the number %j', async (pr) => {
    const { aws, keys } = bucket(copy(4, 1))
    await expect(empty(pr, { bucket: 'b' }, { aws })).rejects.toThrow('pull request number')
    expect(keys).toHaveLength(1)
  })

  it('checks again before a scheduled delete, and not before a requested one', async () => {
    const { gh } = github({ '/pulls/4': { state: 'open' } })
    const renewed = bucket([expiryKey(4, now + 60), ...copy(4, 2)])
    expect(await clean('4', { bucket: 'b', repository, force: false }, { gh, aws: renewed.aws, now })).toBe(0)
    expect(renewed.keys).toHaveLength(3)
    expect(await clean('4', { bucket: 'b', repository, force: true }, { gh, aws: renewed.aws, now })).toBe(3)
    expect(renewed.keys).toEqual([])
  })
})

describe('a preview of one port', () => {
  const scratch: string[] = []
  afterEach(() => { for (const path of scratch.splice(0)) rmSync(path, { recursive: true, force: true }) })

  it('keeps that port and the shared pages', () => {
    const dist = mkdtempSync(join(tmpdir(), 'libtmux-one-port-'))
    scratch.push(dist)
    for (const path of ['go', 'ts', 'csharp', 'tmux', 'guides', '_astro']) {
      mkdirSync(join(dist, path))
      writeFileSync(join(dist, path, 'index.html'), path)
    }
    writeFileSync(join(dist, 'index.html'), 'home')
    keepOnly(dist, 'go')
    const kept = (path: string) => existsSync(join(dist, path))
    expect(['go', 'guides', '_astro', 'index.html'].every(kept)).toBe(true)
    expect(['ts', 'csharp', 'tmux'].some(kept)).toBe(false)
  })

  it.each([undefined, '', 'cobol'])('drops nothing for the port %j', (port) => {
    const dist = mkdtempSync(join(tmpdir(), 'libtmux-no-port-'))
    scratch.push(dist)
    mkdirSync(join(dist, 'go'))
    expect(() => keepOnly(dist, port as string)).toThrow('unknown port')
    expect(existsSync(join(dist, 'go'))).toBe(true)
  })
})
