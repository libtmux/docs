import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../', import.meta.url))
const workflow = readFileSync(join(root, '.github/workflows/reusable-deploy.yml'), 'utf8')
const guard = /- name: Require current tested pull request[\s\S]*?        run: \|\n((?: {10}[^\n]*\n|\n)*)/.exec(workflow)![1].replace(/^ {10}/gm, '')
const repository = 'libtmux/libtmux-lua'
const mergeRef = 'refs/pull/42/merge'
const merge = 'a'.repeat(40)
const head = 'b'.repeat(40)
const base = 'c'.repeat(40)
const other = 'd'.repeat(40)
const pr = {
  number: 42, state: 'open', mergeable: true, merge_commit_sha: merge,
  head: { repo: { full_name: repository }, sha: head },
  base: { repo: { full_name: repository }, sha: base },
}
const fork = { ...pr, head: { ...pr.head, repo: { full_name: 'someone/libtmux-lua' } } }
const commit = { sha: merge, parents: [{ sha: base }, { sha: head }] }

interface Dispatch {
  env?: Record<string, string>
  pull?: unknown
  mergeCommit?: unknown
  artifactSource?: string
  publishJob?: boolean
}

function runDispatch({ env, pull = pr, mergeCommit = commit, artifactSource = merge, publishJob = false }: Dispatch = {}) {
  const cwd = mkdtempSync(join(tmpdir(), 'libtmux-lua-dispatch-'))
  try {
    const output = join(cwd, 'output')
    const calls = join(cwd, 'calls')
    writeFileSync(output, '')
    writeFileSync(calls, '')
    mkdirSync(join(cwd, 'publication'))
    writeFileSync(join(cwd, 'publication/publication.json'), JSON.stringify({ sourceSha: artifactSource }))
    symlinkSync(root, join(cwd, 'publisher'), 'dir')
    writeFileSync(join(cwd, 'curl'), `#!${process.execPath}
const fs = require('node:fs')
const url = process.argv.at(-1)
fs.appendFileSync(${JSON.stringify(calls)}, url + '\\n')
const responses = ${JSON.stringify({
      [`https://api.github.com/repos/${repository}/pulls/42`]: pull,
      [`https://api.github.com/repos/${repository}/git/commits/${merge}`]: mergeCommit,
    })}
if (responses[url] == null) process.exit(22)
process.stdout.write(JSON.stringify(responses[url]))
`, { mode: 0o755 })
    const result = spawnSync('bash', publishJob ? ['-c', guard] : [join(root, 'scripts/port-docs-identity.sh')], {
      cwd, encoding: 'utf8', timeout: 10000,
      env: {
        PATH: `${cwd}:${process.env.PATH}`, GITHUB_OUTPUT: output,
        EVENT: 'workflow_dispatch', PORT: 'lua', GITHUB_REPOSITORY: repository,
        SOURCE_REPOSITORY: repository, REPOSITORY: repository, PUBLISH_PREVIEWS: 'true',
        INPUT_SOURCE_REF: mergeRef, INPUT_VERSION: 'pr-42', INPUT_KIND: 'pr',
        INPUT_DEFAULT: 'false', INPUT_RESOLVES_TO: '', INPUT_PUBLISH: 'true',
        REQUIRE_CURRENT_PR: 'true', PREVIEW_ENVIRONMENT: 'docs-preview', VERSION: 'pr-42',
        // A dispatch's own commit is deliberately different from the selected PR's merge.
        SHA: other, TESTED_MERGE: other, PR: '', EXPECTED_HEAD: '', ...env,
      },
    })
    expect(result.error).toBeUndefined()
    return {
      ...result,
      outputs: readFileSync(output, 'utf8'),
      calls: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean),
    }
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
}

describe('manual Lua preview dispatch', () => {
  it.each([mergeRef, merge])('builds the tested merge for %s', (source) => {
    const result = runDispatch({ env: { INPUT_SOURCE_REF: source } })
    expect(result.status, result.stderr).toBe(0)
    expect(result.outputs).toContain(`source_ref=${merge}\n`)
    expect(result.outputs).toContain('"version":"pr-42","kind":"pr","isDefault":false,"resolvesTo":"","publish":true')
    expect(result.outputs).toContain('should_publish=true\n')
  })

  it.each<Dispatch>([{ env: { INPUT_PUBLISH: 'false' } }, { pull: fork }])('keeps a nonpublishing request or fork build-only', (options) => {
    const result = runDispatch(options)
    expect(result.status, result.stderr).toBe(0)
    expect(result.outputs).toContain(`source_ref=${merge}\n`)
    expect(result.outputs).toContain('should_publish=false\n')
  })

  it.each<Record<string, string>>([
    { EVENT: 'schedule', INPUT_PUBLISH: 'false' }, { PORT: 'rs' }, { PUBLISH_PREVIEWS: 'false' },
    { GITHUB_REPOSITORY: 'someone/libtmux-lua' }, { SOURCE_REPOSITORY: 'someone/libtmux-lua' },
    { INPUT_VERSION: 'pr-042' }, { INPUT_VERSION: 'latest' }, { INPUT_DEFAULT: 'true' },
    { INPUT_RESOLVES_TO: 'latest' }, { INPUT_SOURCE_REF: 'refs/pull/42/head' }, { INPUT_SOURCE_REF: 'refs/pull/43/merge' },
  ])('rejects an ineligible dispatch before contacting GitHub: %j', (env) => {
    const result = runDispatch({ env })
    expect(result.status).toBe(1)
    expect(result.outputs).toBe('')
    expect(result.calls).toEqual([])
  })

  it('validates the artifact merge instead of the dispatcher commit', () => {
    const result = runDispatch({ publishJob: true })
    expect(result.status, result.stderr).toBe(0)
    expect(result.calls).toEqual([
      `https://api.github.com/repos/${repository}/pulls/42`,
      `https://api.github.com/repos/${repository}/git/commits/${merge}`,
    ])
  })

  it.each<Dispatch>([
    { artifactSource: other }, { artifactSource: mergeRef }, { pull: fork },
    { pull: { ...pr, state: 'closed' } }, { pull: { ...pr, mergeable: null } },
    { pull: { ...pr, number: 43 } }, { pull: { ...pr, merge_commit_sha: other } },
    { pull: { ...pr, head: { ...pr.head, sha: other } } }, { pull: { ...pr, base: { ...pr.base, sha: other } } },
    { pull: null }, { mergeCommit: null }, { mergeCommit: { ...commit, parents: [{ sha: head }] } },
  ])('refuses publication when live metadata cannot prove the artifact source: %j', (options) => {
    expect(runDispatch({ ...options, publishJob: true }).status).not.toBe(0)
  })

  it.each<Record<string, string>>([
    { REQUIRE_CURRENT_PR: 'false' }, { PREVIEW_ENVIRONMENT: 'docs' },
    { REPOSITORY: 'someone/libtmux-lua' }, { VERSION: 'pr-042' },
  ])('rejects a publisher call without the preview identity and environment: %j', (env) => {
    const result = runDispatch({ env, publishJob: true })
    expect(result.status).toBe(1)
    expect(result.calls).toEqual([])
  })
})
