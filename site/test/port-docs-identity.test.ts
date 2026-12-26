import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { publicationMatrix } from '../../scripts/port-docs-matrix.mjs'

const script = fileURLToPath(new URL('../../scripts/port-docs-identity.sh', import.meta.url))
const workflow = readFileSync(new URL('../../.github/workflows/port-docs.yml', import.meta.url), 'utf8')

interface Entry { version: string; kind: string; publish: boolean }

function identity(env: Record<string, string>) {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-port-docs-identity-'))
  const output = join(directory, 'output')
  try {
    const result = spawnSync('bash', [script], {
      encoding: 'utf8', timeout: 10000,
      env: {
        PATH: process.env.PATH ?? '', GITHUB_OUTPUT: output, SHA: 'abc123', DEFAULT_BRANCH: 'master',
        REF_NAME: '', REF_TYPE: 'branch', INPUT_SOURCE_REF: '', INPUT_VERSION: '', INPUT_PUBLISH: 'false', ...env,
      },
    })
    const outputs = result.status === 0
      ? Object.fromEntries(readFileSync(output, 'utf8').trim().split('\n').map((line) => {
        const at = line.indexOf('=')
        return [line.slice(0, at), line.slice(at + 1)]
      }))
      : {}
    const entries: Entry[] = outputs.matrix ? JSON.parse(outputs.matrix).include : []
    return { status: result.status, stderr: result.stderr, outputs, entries }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

const versions = (entries: Entry[]) => entries.map(({ version, kind }) => [version, kind])

describe('port docs identity', () => {
  it('builds a pull request at the merge commit and publishes nothing', () => {
    const result = identity({ EVENT: 'pull_request', REF_NAME: '37/merge' })
    expect(result.outputs.source_ref).toBe('abc123')
    expect(versions(result.entries)).toEqual([['latest', 'trunk']])
    expect(result.outputs.should_publish).toBe('false')
  })

  it('pins Lake and source links to the installable Lean PR head', () => {
    const head = 'c'.repeat(40)
    const result = identity({ EVENT: 'pull_request', PORT: 'lean', PR_HEAD_SHA: head, SHA: 'b'.repeat(40) })
    expect(result.status).toBe(0)
    expect(result.outputs.source_ref).toBe(head)
    expect(result.outputs.should_publish).toBe('false')
    expect(identity({ EVENT: 'workflow_dispatch', PORT: 'lean', PR_HEAD_SHA: head, INPUT_SOURCE_REF: 'master' }).outputs.source_ref).toBe('master')
  })

  it.each(['', 'main', 'c'.repeat(39)])('refuses Lean PRs without an exact dependency commit: %s', (head) => {
    const result = identity({ EVENT: 'pull_request', PORT: 'lean', PR_HEAD_SHA: head })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('Lean pull request requires its exact head SHA')
  })

  it('uses the Rust PR head for its native-archive join and preserves other event identities', () => {
    const head = 'a'.repeat(40)
    const result = identity({ EVENT: 'pull_request', PORT: 'rs', PR_HEAD_SHA: head, SHA: 'b'.repeat(40) })
    expect(result.status).toBe(0)
    expect(result.outputs.source_ref).toBe(head)
    expect(result.outputs.should_publish).toBe('false')
    expect(identity({ EVENT: 'pull_request', PORT: 'go', PR_HEAD_SHA: head }).outputs.source_ref).toBe('abc123')
    expect(identity({ EVENT: 'push', PORT: 'rs', REF_NAME: 'master', PR_HEAD_SHA: head }).outputs.source_ref).toBe('abc123')
    expect(identity({ EVENT: 'workflow_dispatch', PORT: 'rs', PR_HEAD_SHA: head, INPUT_SOURCE_REF: 'libtmux@v0.1.2' }).outputs.source_ref).toBe('libtmux@v0.1.2')
  })

  it.each(['', 'abc123', '../head'])('refuses Rust PRs without an exact head SHA: %s', (head) => {
    const result = identity({ EVENT: 'pull_request', PORT: 'rs', PR_HEAD_SHA: head })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('Rust pull request requires its exact head SHA')
  })

  it('publishes an opted-in same-repository preview from the tested merge commit', () => {
    const result = identity({ EVENT: 'pull_request', PUBLISH_PREVIEWS: 'true',
      PR_NUMBER: '37', SAME_REPOSITORY_PR: 'true' })
    expect(result.status).toBe(0)
    expect(result.outputs.source_ref).toBe('abc123')
    expect(versions(result.entries)).toEqual([['pr-37', 'pr']])
    expect(result.outputs.should_publish).toBe('true')
    for (const port of ['powershell', 'julia', 'elixir']) {
      const matrix = publicationMatrix({ include: result.entries }, port, `libtmux/libtmux-${port}`)
      expect(matrix.include).toEqual([{ ...result.entries[0], port, tree: `pr-${port}-37` }])
    }
  })

  it.each(['false', ''])('keeps fork or missing-identity previews unpublishable (%s)', (sameRepository) => {
    const result = identity({ EVENT: 'pull_request', PUBLISH_PREVIEWS: 'true',
      PR_NUMBER: '37', SAME_REPOSITORY_PR: sameRepository })
    expect(result.status).toBe(0)
    expect(versions(result.entries)).toEqual([['pr-37', 'pr']])
    expect(result.outputs.should_publish).toBe('false')
  })

  it.each(['', '../latest', '37/../../latest'])('rejects an invalid opted-in preview number: %s', (number) => {
    const result = identity({ EVENT: 'pull_request', PUBLISH_PREVIEWS: 'true',
      PR_NUMBER: number, SAME_REPOSITORY_PR: 'true' })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('preview requires a numeric pull request number')
  })

  it('publishes from the default branch only', () => {
    const trunk = identity({ EVENT: 'push', REF_NAME: 'master' })
    expect([trunk.outputs.source_ref, versions(trunk.entries), trunk.outputs.should_publish]).toEqual(['abc123', [['latest', 'trunk']], 'true'])
    const other = identity({ EVENT: 'push', REF_NAME: 'v0.x' })
    expect(other.status).toBe(1)
    expect(other.stderr).toContain('unsupported documentation branch')
  })

  it.each(['v1.0.0', 'libtmux@v0.1.0-alpha.14', '0.1.0-alpha.6', 'tmux-mcp@v0.1.0'])('rebuilds the one tree from the default branch when %s is tagged', (name) => {
    const result = identity({ EVENT: 'push', REF_TYPE: 'tag', REF_NAME: name })
    expect(result.outputs.source_ref).toBe('refs/heads/master')
    expect(result.entries).toEqual([{ version: 'latest', kind: 'trunk', publish: true }])
    expect(result.outputs.should_publish).toBe('true')
  })

  it('builds what a dispatch names, or the default branch, and publishes only when asked', () => {
    const dispatch = (inputs: Record<string, string>) => identity({ EVENT: 'workflow_dispatch', ...inputs })
    const named = dispatch({ INPUT_SOURCE_REF: 'libtmux@v0.1.0-alpha.14', INPUT_PUBLISH: 'true' })
    expect([named.outputs.source_ref, versions(named.entries), named.outputs.should_publish]).toEqual(['libtmux@v0.1.0-alpha.14', [['latest', 'trunk']], 'true'])
    const plain = dispatch({})
    expect([plain.outputs.source_ref, plain.outputs.should_publish]).toEqual(['refs/heads/master', 'false'])
    for (const version of ['v0.1.0', 'next', '../latest']) expect(dispatch({ INPUT_VERSION: version }).stderr).toContain('a port is built as latest or pr-N')
    expect(dispatch({ PORT: 'go', INPUT_VERSION: 'pr-12', PUBLISH_PREVIEWS: 'true' }).stderr).toContain('only a Lua dispatch may build pr-12')
  })
})

describe('a scheduled port-head build', () => {
  const scheduled = (inputs: Record<string, string>) => identity({
    EVENT: 'schedule', INPUT_SOURCE_REF: 'a'.repeat(40), INPUT_VERSION: 'latest', ...inputs,
  })

  it('builds the head it names and publishes nothing', () => {
    const result = scheduled({})
    expect(result.outputs.source_ref).toBe('a'.repeat(40))
    expect(versions(result.entries)).toEqual([['latest', 'trunk']])
    expect(result.outputs.should_publish).toBe('false')
  })

  it('refuses to publish, and still refuses an event it does not know (negative control)', () => {
    expect(scheduled({ INPUT_PUBLISH: 'true' }).stderr).toContain('a scheduled build cannot publish')
    expect(identity({ EVENT: 'issues' }).stderr).toContain('unsupported event')
  })

  it('is what port-heads.yml calls, with no deploy job', () => {
    const heads = readFileSync(new URL('../../.github/workflows/port-heads.yml', import.meta.url), 'utf8')
    expect(heads).toContain('uses: ./.github/workflows/port-docs.yml')
    expect(heads).toMatch(/publish: false/)
    expect(heads).not.toMatch(/uses: .*reusable-deploy/)
  })

  it('adds one optional input and keeps the checkout default (contract)', () => {
    const input = workflow.match(/source-repository:\n(?:\s+.*\n)+?\s+default: ''/)
    expect(input?.[0]).toContain('required: false')
    expect(input?.[0]).toContain('type: string')
    expect(workflow.match(/repository: \$\{\{ inputs\.source-repository \|\| github\.repository \}\}/g)).toHaveLength(2)
  })
})

describe('port docs workflow', () => {
  it('builds each library of a family into its own tree, under their parent repository', () => {
    const { entries } = identity({ EVENT: 'push', REF_NAME: 'master' })
    const matrix = publicationMatrix({ include: entries }, 'java', 'libtmux/libtmux-java', true)
    expect(matrix.include.map(({ port, tree }) => [port, tree])).toEqual([['java', 'java'], ['clojure', 'clojure'], ['kotlin', 'kotlin'], ['scala', 'scala']])
    expect(publicationMatrix({ include: entries }, 'java', 'libtmux/libtmux-java').include).toHaveLength(1)
    expect(publicationMatrix({ include: entries }, 'fsharp', 'libtmux/libtmux-dotnet').include.map((entry) => entry.port)).toEqual(['fsharp'])
    expect(() => publicationMatrix({ include: entries }, 'java', 'libtmux/libtmux-dotnet', true)).toThrow('cannot build java')
    expect(() => publicationMatrix({ include: entries }, 'scala', 'libtmux/libtmux-ts')).toThrow('cannot build scala')
    expect(() => publicationMatrix({ include: entries }, 'unknown', 'libtmux/docs')).toThrow('unknown documentation port')
  })

  it('builds with the scripts of its own commit, not a second pin', () => {
    const docsCheckouts = workflow.match(/repository: \$\{\{ job\.workflow_repository \}\}\n\s+ref: \$\{\{ job\.workflow_sha \}\}/g)
    expect(docsCheckouts).toHaveLength(2)
    expect(workflow).not.toMatch(/ref: [0-9a-f]{40}/)
  })

  it('passes the head identity for native builds without restoring a cross-run cache', () => {
    expect(workflow).toContain('PR_HEAD_SHA: ${{ github.event.pull_request.head.sha }}')
    expect(workflow).toContain('PORT: ${{ inputs.port }}')
    expect(workflow).toContain('SHA: ${{ github.sha }}')
    expect(workflow).toContain("timeout-minutes: ${{ matrix.port == 'rs' && 90 || 30 }}")
    expect(workflow).not.toMatch(/uses: (?:actions\/cache|Swatinem\/rust-cache)@/)
    for (const [, key, value] of workflow.matchAll(/^\s+((?:enable-|bundler-|no-)?cache(?:-disabled)?):\s+(\S+)/gm)) {
      expect(value, key).toBe(['cache-disabled', 'no-cache'].includes(key) ? 'true' : 'false')
    }
  })
})
