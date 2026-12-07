import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repoRoot = fileURLToPath(new URL('../../', import.meta.url))
const workflow = readFileSync(new URL('../../.github/workflows/pr-preview-cleanup.yml', import.meta.url), 'utf8')
const publisher = readFileSync(new URL('../../.github/workflows/test.yml', import.meta.url), 'utf8')
const reusable = readFileSync(new URL('../../.github/workflows/reusable-deploy.yml', import.meta.url), 'utf8')
const prefix = '/repos/libtmux/docs'
const pulls = `${prefix}/pulls`
const owned = { full_name: 'libtmux/docs' }
const foreign = { full_name: 'fork/docs' }

function pr(number: number, state = 'closed', updated = '2026-12-06T07:43:32Z', head: typeof owned | null = owned) {
  return { number, state, updated_at: updated, head: { repo: head }, base: { repo: owned } }
}

function step(name: string, source = workflow) {
  const index = source.indexOf(`      - name: ${name}\n`)
  if (index < 0) return undefined
  const block = source.slice(index).split('\n      - ', 1)[0]
  const body = /^ {8}run: \|\n((?: {10}[^\n]*(?:\n|$)|\n)*)/m.exec(block)?.[1]
  return body?.replace(/^ {10}/gm, '')
}

interface Reply {
  body: unknown
  status?: number
  links?: string
}

const remaining = ['en/index.html', 'en/lua/pr-383/en/index.html', 'en/lua/v0.1.1/index.html', 'pr-3830/en/index.html', 'pr-384/en/index.html']
const before = [...remaining, 'pr-383/en/index.html', 'pr-383/_astro/late.css']
const historyLinks = '<https://api.github.com/repos/libtmux/docs/pulls?page=2>; rel="next", <https://api.github.com/repos/libtmux/docs/pulls?page=4>; rel="last"'

interface Fixture {
  run: (body: string, extra?: Record<string, string>) => Promise<{ status: number, stderr: string }>
  output: () => string
  objects: () => string[]
  addObject: (key: string) => void
  storageCalls: () => string[][]
  requests: URL[]
}

async function withApi(route: (request: URL) => Reply, exercise: (fixture: Fixture) => Promise<void>) {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-preview-cleanup-'))
  const output = join(directory, 'output')
  const state = join(directory, 'objects.json')
  const calls = join(directory, 'storage-calls.jsonl')
  writeFileSync(output, '')
  writeFileSync(state, JSON.stringify(before))
  writeFileSync(calls, '')
  symlinkSync(join(repoRoot, 'scripts'), join(directory, 'scripts'), 'dir')
  symlinkSync(repoRoot, join(directory, 'publisher'), 'dir')
  writeFileSync(join(directory, 'aws'), `#!${process.execPath}
const { appendFileSync, readFileSync, writeFileSync } = require('node:fs')
const assert = require('node:assert/strict')
const args = process.argv.slice(2)
appendFileSync(process.env.TEST_STORAGE_CALLS, JSON.stringify(args) + '\\n')
const path = process.env.TEST_OBJECTS
const objects = JSON.parse(readFileSync(path, 'utf8'))
if (args[0] === 's3api') {
  const prefix = args[5]
  assert(prefix.endsWith('/') && /^pr-[1-9][0-9]*$/.test(prefix.slice(0, -1)))
  assert.deepEqual(args, ['s3api', 'list-objects-v2', '--bucket', 'fixture-only', '--prefix', prefix, '--max-keys', '1', '--no-paginate', '--output', 'json'])
  if (process.env.FAIL_LIST?.split(',').includes(prefix)) process.exit(42)
  const matches = objects.filter(key => key.startsWith(prefix))
  console.log(JSON.stringify({ Name: 'fixture-only', Prefix: prefix, KeyCount: Math.min(matches.length, 1),
    IsTruncated: matches.length > 1, Contents: matches.slice(0, 1).map(Key => ({ Key })) }))
} else {
  assert.deepEqual(args, ['s3', 'rm', 's3://fixture-only/pr-383/', '--recursive'])
  writeFileSync(path, JSON.stringify(objects.filter(p => !p.startsWith('pr-383/'))))
}
`, { mode: 0o700 })

  const requests: URL[] = []
  const server = createServer((incoming, response) => {
    const isFixtureToken = incoming.headers.authorization === 'Bearer fixture-only'
    const isAnonymousLookup = incoming.headers.authorization === undefined &&
      (incoming.url === `${pulls}/383` || incoming.url === `${prefix}/git/commits/${'b'.repeat(40)}`)
    if (incoming.method !== 'GET' || (!isFixtureToken && !isAnonymousLookup)) {
      response.writeHead(401).end()
      return
    }
    const url = new URL(incoming.url!, 'http://127.0.0.1')
    requests.push(url)
    const result = route(url)
    if (result.links) response.setHeader('Link', result.links)
    response.writeHead(result.status ?? 200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result.body))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Fixture server has no port')
  const objects = () => JSON.parse(readFileSync(state, 'utf8')) as string[]
  try {
    await exercise({
      run: (body, extra = {}) => new Promise(resolve => {
        execFile('bash', ['-e', '-c', body], {
          cwd: directory, timeout: 3000, env: {
            PATH: `${directory}:${process.env.PATH}`, GITHUB_API_URL: `http://127.0.0.1:${address.port}`,
            GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'libtmux/docs', GITHUB_RUN_NUMBER: '1',
            GH_TOKEN: 'fixture-only', TEST_OBJECTS: state, TEST_STORAGE_CALLS: calls,
            BUCKET: 'fixture-only', PR: '383', ...extra,
          },
        }, (error, _stdout, stderr) => resolve({ status: error ? Number(error.code) || 99 : 0, stderr }))
      }),
      output: () => readFileSync(output, 'utf8'),
      objects,
      addObject: key => writeFileSync(state, JSON.stringify([...objects(), key])),
      storageCalls: () => readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)),
      requests,
    })
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    rmSync(directory, { recursive: true, force: true })
  }
}

function planStep() {
  const body = step('Find closed pull requests')
  expect(body, 'the scheduled workflow runs a real closed-PR inventory step').toBeDefined()
  return body!
}

async function planner(fixture: Fixture, env: Record<string, string> = {}) {
  const result = await fixture.run(planStep(), env)
  if (result.status !== 0) return result
  const candidates = fixture.output().trim().split('\n').at(-1)?.replace(/^candidates=/, '')
  const probe = step('Find existing preview prefixes')
  expect(probe, 'the workflow probes existing exact preview leaves').toBeDefined()
  return fixture.run(probe!, { ...env, CANDIDATES: candidates! })
}

async function cleanup(fixture: Fixture, afterEligibility?: () => void) {
  const eligibility = step('Recheck the closed pull request')
  if (eligibility) {
    const result = await fixture.run(eligibility)
    if (result.status !== 0 || fixture.output().trim().split('\n').at(-1) !== 'delete=true') return result
  }
  afterEligibility?.()
  return fixture.run(step('Delete pr-<n>/')!)
}

describe('scheduled root preview cleanup', () => {
  it('uses the existing per-PR lock and retains a newer pending publisher', () => {
    expect(workflow).toMatch(/^on:\n  schedule:\n/m)
    const lock = /^  cleanup:\n[\s\S]*?    concurrency:\n((?: {6}[^\n]+\n)+)/m.exec(workflow)?.[1]
    expect(lock).toContain('group: deploy-shell-pr-${{ matrix.pr }}')
    expect(lock).toContain('queue: max')
    expect(publisher).toContain("format('deploy-shell-pr-{0}', github.event.pull_request.number)")
  })

  it('queues slow sweeps without replacing the pending historical page', () => {
    const sweepLock = /^concurrency:\n((?: {2}[^\n]+\n)+)/m.exec(workflow)?.[1]
    expect(sweepLock).toContain('queue: max')
  })

  it('reconciles recent and historical PRs and schedules only a nonempty closed leaf', async () => {
    await withApi(url => url.searchParams.get('state') === 'all' ?
      { body: [pr(383), pr(384, 'open'), pr(3830, 'closed', undefined, foreign)] } :
      { body: [pr(383), pr(379)] }, async (fixture) => {
      fixture.addObject('pr-3790/en/index.html')
      expect(await planner(fixture)).toEqual({ status: 0, stderr: '' })
      expect(fixture.output()).toBe('candidates=[379,383]\nprs=[383]\n')
      expect(fixture.storageCalls().map(call => call[5])).toEqual(['pr-379/', 'pr-383/'])
      expect(fixture.objects()).toEqual([...before, 'pr-3790/en/index.html'])
      expect(fixture.requests.map(x => x.searchParams.get('sort'))).toEqual(['created', 'updated'])
    })
  })

  it('rotates to a page beyond a 64-PR backlog, including pre-fix reruns with old PR dates', async () => {
    await withApi(url => {
      if (url.searchParams.get('state') === 'closed') return { body: [] }
      if (url.searchParams.get('page') === '4') return { body: [pr(383, 'closed', '2025-12-01T23:59:59Z')] }
      return { body: Array.from({ length: 20 }, (_, index) => pr(index + 1)), links: historyLinks }
    }, async (fixture) => {
      expect(await planner(fixture, { GITHUB_RUN_NUMBER: '4' })).toEqual({ status: 0, stderr: '' })
      expect(fixture.output()).toBe('candidates=[383]\nprs=[383]\n')
      expect(fixture.requests.filter(x => x.searchParams.get('state') === 'all').map(x => x.searchParams.get('page'))).toEqual(['1', '4'])
      expect(fixture.storageCalls()).toHaveLength(1)
    })
  })

  it.each([
    { status: 429, body: { message: 'API rate limit exceeded' } },
    { status: 200, body: { message: 'incomplete page' } },
    { status: 200, body: [], links: historyLinks },
  ])('does not emit any cleanup jobs after a rate limit or incomplete page: %j', async (failed) => {
    const body = planStep()
    await withApi(url => url.searchParams.get('page') === '1' ?
      { body: Array.from({ length: 20 }, (_, index) => pr(index + 1)), links: historyLinks } : failed, async ({ run, output, objects }) => {
      expect((await run(body, { GITHUB_RUN_NUMBER: '4' })).status).not.toBe(0)
      expect(output()).toBe('')
      expect(objects()).toEqual(before)
    })
  })

  it('does not probe historical candidates if GitHub returns a truncated recent page', async () => {
    await withApi(url => url.searchParams.get('state') === 'all' ? { body: [pr(383)] } :
      { body: [], links: historyLinks }, async (fixture) => {
      expect((await planner(fixture)).status).not.toBe(0)
      expect(fixture.output()).toBe('')
      expect(fixture.storageCalls()).toEqual([])
    })
  })

  it('retains a denied leaf and queues an independently verified prefix', async () => {
    await withApi(() => ({ body: [pr(383), pr(384)] }), async (fixture) => {
      expect(await planner(fixture, { FAIL_LIST: 'pr-384/' })).toMatchObject({ status: 0, stderr: expect.stringContaining('pr-384/') })
      expect(fixture.output()).toBe('candidates=[383,384]\nprs=[383]\n')
      expect(fixture.storageCalls()).toHaveLength(2)
      expect(fixture.objects()).toEqual(before)
    })
  })

  it('fails the sweep and emits no cleanup target if all exact-prefix probes fail', async () => {
    await withApi(() => ({ body: [pr(383), pr(384)] }), async (fixture) => {
      expect((await planner(fixture, { FAIL_LIST: 'pr-383/,pr-384/' })).status).not.toBe(0)
      expect(fixture.output()).toBe('candidates=[383,384]\n')
      expect(fixture.storageCalls()).toHaveLength(2)
    })
  })

  it('leaves an open preview alone even when cleanup was queued while closed', async () => {
    await withApi(() => ({ body: pr(383, 'open') }), async (fixture) => {
      expect((await cleanup(fixture)).status).toBe(0)
      expect(fixture.objects()).toEqual(before)
      expect(fixture.requests.map(x => x.pathname)).toEqual([`${pulls}/383`])
    })
  })

  it('leaves a preview alone when its PR reopens during credential exchange', async () => {
    let state = 'closed'
    await withApi(() => ({ body: pr(383, state) }), async (fixture) => {
      expect((await cleanup(fixture, () => { state = 'open' })).status).toBe(0)
      expect(fixture.objects()).toEqual(before)
      expect(fixture.requests.map(x => x.pathname)).toEqual([`${pulls}/383`, `${pulls}/383`])
    })
  })

  it.each([pr(384), pr(383, 'closed', undefined, foreign), pr(383, 'closed', undefined, null)])('contains a mismatched live identity: %j', async (live) => {
    await withApi(() => ({ body: live }), async (fixture) => {
      await cleanup(fixture)
      expect(fixture.objects()).toEqual(before)
    })
  })

  it('does not delete when live eligibility cannot be verified', async () => {
    await withApi(() => ({ status: 429, body: { message: 'rate limited' } }), async (fixture) => {
      expect((await cleanup(fixture)).status).not.toBe(0)
      expect(fixture.objects()).toEqual(before)
    })
  })

  it('removes a finished upload and any partial files at just its exact leaf, including on retry', async () => {
    await withApi(() => ({ body: pr(383) }), async (fixture) => {
      expect((await cleanup(fixture)).status).toBe(0)
      expect((await cleanup(fixture)).status).toBe(0)
      expect(fixture.objects()).toEqual(remaining)
      expect(fixture.requests.map(x => x.pathname)).toEqual(Array.from({ length: 4 }, () => `${pulls}/383`))
    })
  })
})

describe('root preview publication after the audit', () => {
  const head = 'a'.repeat(40)
  const merge = 'b'.repeat(40)
  const base = 'c'.repeat(40)
  const mergePath = `${prefix}/git/commits/${merge}`
  const open = {
    ...pr(383, 'open'), head: { repo: owned, sha: head }, base: { repo: owned, sha: base },
    mergeable: true, merge_commit_sha: merge,
  }
  const tested = { sha: merge, parents: [{ sha: base }, { sha: head }] }

  async function publish(fixture: Fixture, attempt: string, pathPrefix = 'pr-383') {
    const caller = publisher.split('\n  publish-preview:', 2)[1]
    const configured = caller?.includes('version-kind: pr') && !/^      port:/m.test(caller)
    const body = step('Require current tested root pull request', reusable)
    if (!configured || !body) return { status: 0 }
    return fixture.run(body, {
      GITHUB_RUN_ATTEMPT: attempt, EVENT: 'pull_request', REPOSITORY: 'libtmux/docs',
      PORT: '', VERSION: '', PREFIX: pathPrefix, EXPECTED_HEAD: head, TESTED_MERGE: merge,
    })
  }

  it('refuses a late uploader or a retried publisher after its PR closed', async () => {
    await withApi(() => ({ body: { ...open, state: 'closed' } }), async (fixture) => {
      expect((await publish(fixture, '1')).status).not.toBe(0)
      expect((await publish(fixture, '2')).status).not.toBe(0)
      expect(fixture.requests.map(x => x.pathname)).toEqual([`${pulls}/383`, `${pulls}/383`])
    })
  })

  it('allows the reopened PR at the tested source and refuses a newer merge and an invalid destination', async () => {
    let result = open
    await withApi(url => ({ body: url.pathname === mergePath ? tested : result }), async (fixture) => {
      expect((await publish(fixture, '1')).status).toBe(0)
      result = { ...open, merge_commit_sha: 'c'.repeat(40) }
      expect((await publish(fixture, '2')).status).not.toBe(0)
      expect((await publish(fixture, '2', 'pr-3830')).status).not.toBe(0)
      expect(fixture.requests.map(x => x.pathname)).toEqual([`${pulls}/383`, mergePath, `${pulls}/383`])
    })
  })

  it('refuses cached merge metadata while GitHub recomputes the merge or has advanced the base', async () => {
    const newerBase = { repo: owned, sha: 'd'.repeat(40) }
    let ready: boolean | null = null
    await withApi(url => ({ body: url.pathname === mergePath ? tested : { ...open, base: newerBase, mergeable: ready } }), async (fixture) => {
      expect((await publish(fixture, '2')).status).not.toBe(0)
      ready = true
      expect((await publish(fixture, '2')).status).not.toBe(0)
      expect(fixture.requests.map(x => x.pathname)).toEqual([`${pulls}/383`, `${pulls}/383`, mergePath])
    })
  })

  it('removes the finished post-close write and retains the preview published after reopening', async () => {
    let state = 'open'
    await withApi(url => ({ body: url.pathname === mergePath ? tested : { ...open, state } }), async (fixture) => {
      expect((await publish(fixture, '1')).status).toBe(0)
      state = 'closed'
      fixture.addObject('pr-383/en/finished-after-close.html')
      expect((await cleanup(fixture)).status).toBe(0)
      expect(fixture.objects()).toEqual(remaining)

      state = 'open'
      expect((await publish(fixture, '1')).status).toBe(0)
      const reopened = 'pr-383/en/reopened.html'
      fixture.addObject(reopened)
      expect((await cleanup(fixture)).status).toBe(0)
      expect(fixture.objects()).toEqual([...remaining, reopened])
    })
  })
})
