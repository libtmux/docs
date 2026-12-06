import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const repo = 'libtmux/docs'
const root = fileURLToPath(new URL('../../', import.meta.url))
const workflow = readFileSync(new URL('../../.github/workflows/reusable-deploy.yml', import.meta.url), 'utf8')
const steps = workflow.split('\n      - ')
const check = steps.find(block => block.startsWith('name: Require current tested root pull request\n'))
const checkBody = check?.match(/^ {8}run: \|\n((?: {10}[^\n]*\n|\n)*)/m)?.[1].replace(/^ {10}/gm, '')
const head = 'a'.repeat(40)
const merge = 'b'.repeat(40)
const base = 'c'.repeat(40)
const owned = { full_name: repo }
const openPr = {
  number: 42,
  state: 'open',
  draft: false,
  labels: [] as { name: string }[],
  head: { repo: owned, sha: head },
  base: { repo: owned, sha: base },
  mergeable: true,
  merge_commit_sha: merge,
}
const testedMerge = { sha: merge, parents: [{ sha: base }, { sha: head }] }

async function rootUpload(pr: unknown, object: unknown = testedMerge, prefix = 'pr-42', status = 200) {
  // On the original workflow the current-PR check was absent and the publisher continued.
  if (!checkBody) return { status: 0, output: '', requests: [] }
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-root-preview-'))
  const output = join(directory, 'output')
  writeFileSync(output, '')
  symlinkSync(root, join(directory, 'publisher'), 'dir')
  const requests: string[] = []
  const pullPath = `/repos/${repo}/pulls/42`
  const mergePath = `/repos/${repo}/git/commits/${merge}`
  const server = createServer((request, response) => {
    const path = request.url ?? ''
    requests.push(path)
    if (request.method !== 'GET' || request.headers.authorization || ![pullPath, mergePath].includes(path)) {
      response.writeHead(403).end()
      return
    }
    response.writeHead(path === pullPath ? status : 200, { 'Content-Type': 'application/json' })
      .end(JSON.stringify(path === pullPath ? pr : object))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Fixture server has no port')
    const status = await new Promise<number>(resolve => {
      execFile('bash', ['-e', '-o', 'pipefail', '-c', checkBody], {
        cwd: directory, timeout: 3000, env: {
          PATH: process.env.PATH,
          GITHUB_API_URL: `http://127.0.0.1:${address.port}`,
          GITHUB_REPOSITORY: repo, GITHUB_OUTPUT: output, EVENT: 'pull_request',
          PR: '42', PREFIX: prefix, EXPECTED_HEAD: head, TESTED_MERGE: merge,
        },
      }, error => resolve(error ? Number(error.code) || 99 : 0))
    })
    return { status, output: readFileSync(output, 'utf8'), requests }
  } finally {
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
    rmSync(directory, { recursive: true, force: true })
  }
}

describe('website preview upload after the audit', () => {
  it.each([false, true])('allows the matching open website PR with draft=%s', async draft => {
    const result = await rootUpload({ ...openPr, draft, labels: [{ name: 'documentation' }] })
    expect(result).toEqual({
      status: 0, output: 'publish=true\n',
      requests: [`/repos/${repo}/pulls/42`, `/repos/${repo}/git/commits/${merge}`],
    })
  })

  it.each(['no-preview', 'No-Preview'])('successfully holds upload for live %s', async name => {
    const result = await rootUpload({ ...openPr, labels: [{ name }] })
    expect(result.status).toBe(0)
    expect(result.output).toBe('publish=false\n')
  })

  it('requires the live root decision before either credentials or storage writes', () => {
    const permitted = "inputs.port != '' || inputs.version-kind != 'pr' || steps.root-preview.outputs.publish == 'true'"
    const credentials = steps.find(block => block.startsWith('uses: aws-actions/configure-aws-credentials@'))
    const sync = steps.find(block => block.startsWith("name: Sync to this call's own prefix\n"))
    expect(check).toContain("        if: inputs.port == '' && inputs.version-kind == 'pr'\n")
    expect(check).toContain('        id: root-preview\n')
    expect(credentials).toContain(`        if: ${permitted}\n`)
    expect(sync).toContain(`        if: env.SKIP_SYNC != 'true' && (${permitted})\n`)
  })

  it.each([
    ['closed PR', { ...openPr, state: 'closed' }],
    ['fork', { ...openPr, head: { ...openPr.head, repo: { full_name: 'fork/docs' } } }],
    ['new head with an opt-out', { ...openPr, head: { ...openPr.head, sha: base }, labels: [{ name: 'no-preview' }] }],
    ['new merge', { ...openPr, merge_commit_sha: base }],
    ['still computing mergeability', { ...openPr, mergeable: null }],
    ['malformed labels', { ...openPr, labels: null }],
  ])('fails closed for %s', async (_name, response) => {
    expect(await rootUpload(response)).toMatchObject({ status: 1, output: '' })
  })

  it('rejects the old merge after the base moves', async () => {
    const result = await rootUpload({ ...openPr, base: { ...openPr.base, sha: head } })
    expect(result).toMatchObject({ status: 1, output: '' })
    expect(result.requests).toHaveLength(2)
  })

  it('rejects an invalid prefix and a failed lookup', async () => {
    expect(await rootUpload(openPr, testedMerge, 'pr-420')).toMatchObject({ status: 1, requests: [] })
    expect(await rootUpload(openPr, testedMerge, 'pr-42', 503)).toMatchObject({ status: 1, output: '' })
  })
})
