import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { LEAN_EXPORTER } from '../src/lib/lean-revisions'
import { recordedCommands, recordingAws, writeSized } from './aws-uploads'

const root = new URL('../..', import.meta.url).pathname
const action = readFileSync(join(root, 'action.yml'), 'utf8')
const COMMIT = 'c'.repeat(40)
const directories: string[] = []
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }) })
function temporary(): string {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-docs-action-'))
  directories.push(directory)
  return directory
}

function checkout(repository: string): { directory: string; sha: string } {
  const directory = temporary()
  const git = (...args: string[]) => execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  git('init')
  git('remote', 'add', 'origin', `https://github.com/${repository}`)
  writeFileSync(join(directory, 'README.md'), 'a port')
  mkdirSync(join(directory, 'docs'))
  writeFileSync(join(directory, 'docs/libtmux-docs.toml'), `schema = 1\n[ports.any]\nrepo = "${repository}"\n`)
  git('add', '.')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-m', 'fixture')
  return { directory, sha: git('rev-parse', 'HEAD') }
}

function plan(source: string, env: Record<string, string> = {}) {
  const output = join(temporary(), 'output')
  writeFileSync(output, '')
  const result = spawnSync(process.execPath, [join(root, 'scripts/docs-action.mjs'), 'plan'], {
    encoding: 'utf8', timeout: 20_000, env: {
      PATH: process.env.PATH, GITHUB_OUTPUT: output, GITHUB_REPOSITORY: 'libtmux/libtmux-go', GITHUB_EVENT_NAME: 'push',
      ACTION_REF: COMMIT, INPUT_PORT: 'go', INPUT_PATH: source, INPUT_PUBLISH: 'false', INPUT_SITE: 'https://libtmux.org',
      INPUT_ROLE_ARN: '', INPUT_BUCKET: '', INPUT_CLOUDFLARE_WORKER: '', INPUT_PULL_REQUEST: '', ...env,
    },
  })
  const outputs = Object.fromEntries(readFileSync(output, 'utf8').split('\n').filter(Boolean).map((line) => line.split(/=(.*)/s).slice(0, 2)))
  return { status: result.status, stderr: result.stderr, outputs }
}
const publishing = { INPUT_PUBLISH: 'true', INPUT_ROLE_ARN: 'arn:aws:iam::123456789012:role/go', INPUT_BUCKET: 'docs-test' }

describe('docs action: what a run builds and where it goes', { timeout: 30_000 }, () => {
  it('puts a port in its own folder and names the commits it was built from', () => {
    const { directory, sha } = checkout('libtmux/libtmux-go')
    expect(plan(directory, publishing)).toMatchObject({ status: 0, outputs: {
      port: 'go', prefix: 'go', version: 'latest', kind: 'trunk', url: 'https://libtmux.org/go/', publish: 'true', 'source-sha': sha, 'docs-sha': COMMIT, source: directory,
    } })
  })

  it('builds a language that lives in another port\'s repository', () => {
    const { directory } = checkout('libtmux/libtmux-java')
    expect(plan(directory, { INPUT_PORT: 'kotlin', GITHUB_REPOSITORY: 'libtmux/libtmux-java' }).outputs.prefix).toBe('kotlin')
  })

  it.each([
    ['a port it does not know', { INPUT_PORT: 'cobol' }, /unknown port 'cobol'/],
    ['a moving tag, which could change what is published', { ACTION_REF: 'v1' }, /full commit/],
    ['a value for publish that is neither true nor false', { INPUT_PUBLISH: 'yes' }, /publish must be true or false/],
    ['a site address with a path', { INPUT_SITE: 'https://libtmux.org/go' }, /site must be an https origin/],
  ])('refuses %s', (_, env, message) => {
    const { directory } = checkout('libtmux/libtmux-go')
    const result = plan(directory, env)
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(message)
    expect(result.outputs).toEqual({})
  })

  it('publishes to AWS, to a Cloudflare Worker, or to both', () => {
    const { directory } = checkout('libtmux/libtmux-go')
    const worker = { INPUT_PUBLISH: 'true', INPUT_CLOUDFLARE_WORKER: 'docs-go' }
    expect(plan(directory, worker).status).toBe(0)
    expect(plan(directory, { ...publishing, ...worker }).status).toBe(0)
    expect(plan(directory, { INPUT_PUBLISH: 'true' }).stderr).toMatch(/publishing needs role-arn and bucket, or cloudflare-worker/)
    expect(plan(directory, { ...worker, INPUT_BUCKET: 'docs-test' }).stderr).toMatch(/role-arn and bucket/)
    expect(plan(directory, { ...worker, INPUT_CLOUDFLARE_WORKER: '../root' }).stderr).toMatch(/not a Worker's name/)
  })

  it('builds a pull request at the address of its preview, and publishes nothing', () => {
    const { directory } = checkout('libtmux/libtmux-go')
    expect(plan(directory, { GITHUB_EVENT_NAME: 'pull_request', INPUT_PULL_REQUEST: '12' })).toMatchObject({ status: 0, outputs: {
      port: 'go', prefix: 'pr-go-12', version: 'pr-12', kind: 'pr', url: 'https://libtmux.org/pr-go-12/', publish: 'false',
    } })
    expect(plan(directory, { INPUT_PULL_REQUEST: '12/../go' }).stderr).toMatch(/pull request's number/)
    expect(plan(directory, { ...publishing, INPUT_PULL_REQUEST: '12' }).stderr).toMatch(/a pull request builds the site; it does not publish it/)
  })

  it('refuses to build one port from another port\'s checkout', () => {
    expect(plan(checkout('libtmux/libtmux-rs').directory).stderr).toMatch(/go is built from libtmux\/libtmux-go, not libtmux\/libtmux-rs/)
  })

  it.each([
    ['from a pull request', { ...publishing, GITHUB_EVENT_NAME: 'pull_request' }, /pull request/],
    ['from another repository', { ...publishing, GITHUB_REPOSITORY: 'someone/libtmux-go' }, /only libtmux\/libtmux-go publishes go/],
    ['without a role', { ...publishing, INPUT_ROLE_ARN: '' }, /needs role-arn and bucket/],
    ['without a bucket', { ...publishing, INPUT_BUCKET: '' }, /needs role-arn and bucket/],
  ])('refuses to publish %s', (_, env, message) => {
    const result = plan(checkout('libtmux/libtmux-go').directory, env)
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(message)
  })

  it('refuses to publish files that no commit holds', () => {
    const { directory } = checkout('libtmux/libtmux-go')
    writeFileSync(join(directory, 'README.md'), 'edited')
    expect(plan(directory, publishing).stderr).toMatch(/uncommitted changes/)
    expect(plan(directory).status, 'a build that is not published may').toBe(0)
  })
})

/** Runs `prepare` for a port's checkout, with GitHub standing in as `github` where a test gives one. */
function prepare(port: string, source: { directory: string; sha: string }, commands: string, env: Record<string, string> = {}) {
  const directory = temporary()
  const result = spawnSync('bash', [join(root, 'scripts/docs-action.sh'), 'prepare'], {
    encoding: 'utf8', timeout: 20_000, env: {
      PATH: process.env.PATH, HOME: directory, RUNNER_TEMP: directory, OUT: join(directory, 'out'), PORT: port, PREFIX: port, SOURCE: source.directory,
      SOURCE_SHA: source.sha, DOCS_SHA: COMMIT, SITE: 'https://libtmux.org', DOCS_VERSION: 'latest', DOCS_KIND: 'trunk', PREPARE: commands, ...env,
    },
  })
  const read = () => JSON.parse(readFileSync(join(directory, 'build-inputs.json'), 'utf8'))
  return { ...result, directory, read }
}

describe('docs action: preparing what a port exports', { timeout: 30_000 }, () => {
  it('runs the port\'s own commands in its checkout, once the commit they start from is recorded', () => {
    const source = checkout('libtmux/libtmux-swift')
    const { status, stderr, read } = prepare('swift', source, 'mkdir symbolgraph\npwd -P > symbolgraph/where')
    expect(status, stderr).toBe(0)
    expect(readFileSync(join(source.directory, 'symbolgraph/where'), 'utf8').trim()).toBe(realpathSync(source.directory))
    expect(read().sources, 'files an export writes are not edits to the source').toEqual([
      { product: 'core', repository: 'libtmux/libtmux-swift', sha: source.sha, dirty: false },
    ])
  })

  it('tells those commands where this repository\'s exporters are, and which commit they export', () => {
    const source = checkout('libtmux/libtmux-erlang')
    const { stdout, status, stderr } = prepare('erlang', source, 'ls "$LIBTMUX_DOCS/packages/api-model/scripts/export-erlang.escript"\necho "commit $LIBTMUX_DOCS_SOURCE_SHA"')
    expect(status, stderr).toBe(0)
    expect(stdout).toContain('export-erlang.escript')
    expect(stdout).toContain(`commit ${source.sha}`)
  })

  it('stops at the first command that fails', () => {
    const { status, stdout } = prepare('swift', checkout('libtmux/libtmux-swift'), 'false\necho "went on"')
    expect(status).not.toBe(0)
    expect(stdout).not.toContain('went on')
  })

  it('needs no commands for a port whose reference comes straight from its source', () => {
    const { status, stderr } = prepare('go', checkout('libtmux/libtmux-go'), '')
    expect(status, stderr).toBe(0)
  })
})

describe('docs action: other repositories a port is built with', { timeout: 30_000 }, () => {
  /** The companions of a port whose docs/libtmux-docs.toml names these. */
  function list(port: string, repo: string, companions = '') {
    const source = temporary()
    mkdirSync(join(source, 'docs'))
    writeFileSync(join(source, 'docs/libtmux-docs.toml'), `schema = 1\n[companions]\n${companions}\n[ports.${port}]\nrepo = "${repo}"\n`)
    return spawnSync(process.execPath, [join(root, 'scripts/docs-action.mjs'), 'companions'], {
      encoding: 'utf8', env: { PATH: process.env.PATH, PORT: port, SOURCE: source },
    })
  }

  it('names the repositories the port\'s settings list, and the exporter Lean is read with', () => {
    expect(list('py', 'tmux-python/libtmux', `"tmux-python/tmuxp" = "${'a'.repeat(40)}"\n"tmux-python/libtmux-mcp" = "${'b'.repeat(40)}"`).stdout.trim().split('\n')).toEqual([
      `LIBTMUX_DOCS_WORKSPACE_PY tmux-python/tmuxp ${'a'.repeat(40)}`,
      `LIBTMUX_DOCS_MCP_PY tmux-python/libtmux-mcp ${'b'.repeat(40)}`,
    ])
    expect(list('lean', 'libtmux/libtmux-lean').stdout.trim()).toBe(`LIBTMUX_DOCS_CHECKOUT_LEAN_EXPORTER libtmux/libtmux-lean ${LEAN_EXPORTER}`)
    expect(list('go', 'libtmux/libtmux-go').stdout).toBe('')
  })

  it.each([
    ['a repository no generator reads', `"someone/else" = "${'a'.repeat(40)}"`, /nothing in this build reads someone\/else/],
    ['a branch, whose commit could change', '"tmux-python/tmuxp" = "master"', /full commit, not 'master'/],
  ])('refuses %s', (_, companions, message) => {
    const { status, stderr } = list('py', 'tmux-python/libtmux', companions)
    expect(status).toBe(1)
    expect(stderr).toMatch(message)
  })

  it('checks one out at the commit asked for, named after the repository it came from', () => {
    const mirror = temporary()
    const source = checkout('libtmux/libtmux-lean')
    mkdirSync(join(mirror, 'libtmux'))
    execFileSync('git', ['clone', '-q', '--bare', source.directory, join(mirror, 'libtmux/libtmux-lean')])
    const target = join(temporary(), 'exporter')
    const result = spawnSync('bash', [join(root, 'scripts/docs-action.sh'), 'fetch', 'libtmux/libtmux-lean', source.sha, target], {
      encoding: 'utf8', timeout: 20_000, env: { PATH: process.env.PATH, HOME: mirror, GITHUB_SERVER_URL: `file://${mirror}` },
    })
    expect(result.status, result.stderr).toBe(0)
    const git = (...args: string[]) => execFileSync('git', ['-C', target, ...args], { encoding: 'utf8' }).trim()
    expect([git('rev-parse', 'HEAD'), git('remote', 'get-url', 'origin'), git('status', '--porcelain')])
      .toEqual([source.sha, 'https://github.com/libtmux/libtmux-lean', ''])
  })

  it('fetches them before anything runs, and says which one it could not read', () => {
    const { status, stderr, stdout } = prepare('lean', checkout('libtmux/libtmux-lean'), 'echo "went on"', { GITHUB_SERVER_URL: `file://${temporary()}` })
    expect(status).not.toBe(0)
    expect(stderr).toContain(`libtmux/libtmux-lean at ${LEAN_EXPORTER}`)
    expect(stdout).not.toContain('went on')
  })
})

describe('docs action: the steps', () => {
  const steps = action.slice(action.indexOf('\n  steps:')).split(/\n    - /).slice(1)

  it('pins every action it uses to a commit', () => {
    const uses = [...action.matchAll(/^\s+(?:- )?uses: (.+)$/gm)].map((match) => match[1])
    expect(uses.length).toBeGreaterThan(0)
    for (const use of uses) expect(use).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d/)
  })

  it('names its own lockfile by its full path, since an action is downloaded outside the job\'s workspace', () => {
    // pnpm/setup hashes the lockfile even without a cache, and refuses a path that climbs out of the workspace.
    const setup = steps.find((step) => step.includes('pnpm/setup'))!
    expect(setup).toContain('cache-dependency-path: ${{ steps.action.outputs.path }}/pnpm-lock.yaml')
  })

  it('hands inputs to scripts as data, never as part of a command', () => {
    const runs = [...action.matchAll(/^\s+run: (?:\|\n((?: {8,}[^\n]*\n|\n)*)|(.+)$)/gm)].map((match) => match[1] ?? match[2])
    expect(runs.length).toBeGreaterThan(0)
    for (const run of runs) expect(run).not.toContain('${{')
  })

  it('hands a port\'s build tools no variable they would take for a setting of theirs', () => {
    // MSBuild reads every variable as a property, so VERSION would become the version of the package it builds.
    const names = [...action.matchAll(/^ {8}([A-Z_]+):/gm)].map((match) => match[1])
    expect(names).toContain('DOCS_VERSION')
    for (const name of ['VERSION', 'CONFIGURATION', 'PLATFORM', 'TARGET', 'KIND']) expect(names).not.toContain(name)
  })

  it('signs in to AWS only to publish, and only once the built tree has been checked', () => {
    const at = (text: string) => steps.findIndex((step) => step.includes(text))
    expect(at('docs-action.sh" lay')).toBeGreaterThan(at('docs-action.mjs" plan'))
    expect(at('docs-action.sh" prepare')).toBeGreaterThan(at('docs-action.sh" lay'))
    expect(at('docs-action.sh" build')).toBeGreaterThan(at('docs-action.sh" prepare'))
    expect(at('docs-action.sh" check')).toBeGreaterThan(at('docs-action.sh" build'))
    expect(at('docs-action.sh" pages')).toBeGreaterThan(at('docs-action.sh" check'))
    expect(at('configure-aws-credentials')).toBeGreaterThan(at('docs-action.sh" pages'))
    expect(at('docs-action.sh" publish')).toBeGreaterThan(at('configure-aws-credentials'))
    for (const step of steps.slice(at('configure-aws-credentials'))) expect(step).toContain("if: steps.plan.outputs.publish == 'true' && inputs.")
    expect(at('docs-action.sh" cloudflare')).toBeGreaterThan(at('docs-action.sh" build'))
    expect(steps.filter((step) => step.includes('inputs.cloudflare-api-token'))).toHaveLength(1)
    expect(readFileSync(join(root, 'scripts/docs-action.sh'), 'utf8')).toMatch(/build-site\.sh[\s\S]*docs-action\.mjs" verify/)
  })
})

describe('docs action: the checks kept here for one port\'s pages', { timeout: 60_000 }, () => {
  /** `pages` over a tree that holds a front page and nothing else. */
  function pages(port: string) {
    const directory = temporary(), out = join(directory, 'site'), tree = join(out, `pr-${port}-12`)
    mkdirSync(tree, { recursive: true })
    writeFileSync(join(tree, 'index.html'), '<h1>Guide</h1>')
    const source = checkout(`libtmux/libtmux-${port}`)
    const result = spawnSync('bash', [join(root, 'scripts/docs-action.sh'), 'pages'], { encoding: 'utf8', timeout: 50_000, env: {
      PATH: `${dirname(process.execPath)}:${process.env.PATH}`, HOME: directory, RUNNER_TEMP: directory, OUT: out, PORT: port, PREFIX: `pr-${port}-12`, TREE: tree,
      SOURCE: source.directory, SOURCE_SHA: source.sha, DOCS_SHA: COMMIT, SITE: 'https://libtmux.org', DOCS_VERSION: 'pr-12', DOCS_KIND: 'pr',
    } })
    return { status: result.status, output: result.stdout + result.stderr }
  }

  it('refuses a Rust tree without the pages its guides and reference need', () => {
    const { status, output } = pages('rs')
    expect(status, output).not.toBe(0)
    expect(output).toContain('Missing Rust pages')
  })

  it('refuses a Lean tree without its programs, and never passes by skipping the check', () => {
    const { status, output } = pages('lean')
    expect(status, output).not.toBe(0)
    expect(output).toContain('Lean publication')
  })

  it('has nothing more to check for the other ports', () => {
    const { status, output } = pages('go')
    expect(status, output).toBe(0)
    expect(output).toBe('')
  })
})

describe('docs action: the releases a build names', { timeout: 30_000 }, () => {
  /** A copy of the script beside what the ports last published, with a package registry that answers or does not. */
  function releases(port: string, publish: boolean, answers = true) {
    const copy = temporary()
    mkdirSync(join(copy, 'scripts'))
    mkdirSync(join(copy, 'site/src/data'), { recursive: true })
    cpSync(join(root, 'scripts/docs-action.sh'), join(copy, 'scripts/docs-action.sh'))
    writeFileSync(join(copy, 'scripts/resolve-registry.sh'), answers ? 'echo "asked for $4"\n' : 'exit 1\n')
    writeFileSync(join(copy, 'site/src/data/registry.json'), JSON.stringify({ schema: 2, ports: { go: {} } }))
    const result = spawnSync('bash', [join(copy, 'scripts/docs-action.sh'), 'releases'], {
      encoding: 'utf8', env: { PATH: process.env.PATH, PORT: port, PUBLISH: String(publish), RUNNER_TEMP: copy },
    })
    return { ...result, registry: join(copy, 'registry.json') }
  }

  it('asks the package registry before it publishes, and otherwise keeps what the port last published', () => {
    const published = releases('go', true)
    expect(published.stdout).toBe(`${published.registry}\n`)
    expect(published.stderr).toContain('asked for go')
    expect(releases('go', false)).toMatchObject({ status: 0, stdout: '', stderr: '' })
  })

  it('asks for a port that has published nothing, whatever the build is for', () => {
    const first = releases('php', false)
    expect(first.stdout).toBe(`${first.registry}\n`)
  })

  it('goes on without an answer only where an earlier publication says what to name', () => {
    expect(releases('go', true, false)).toMatchObject({ status: 0, stdout: '' })
    const first = releases('php', false, false)
    expect(first.status).not.toBe(0)
    expect(first.stderr).toContain('::error::could not read php\'s package registry')
  })
})

describe('docs action: checking the built tree', { timeout: 30_000 }, () => {
  /** `check` over a tree of the given pages, with another port published as `served` says. */
  async function check(pages: Record<string, string>, port = 'go') {
    const directory = temporary(), out = join(directory, 'site')
    for (const [path, html] of Object.entries(pages)) {
      mkdirSync(join(out, path, '..'), { recursive: true })
      writeFileSync(join(out, path), html)
    }
    const server = createServer((request, response) => {
      const known = request.url === '/rs/build-provenance.json'
      response.writeHead(known ? 200 : 404)
      response.end(known ? JSON.stringify({ files: [{ path: 'index.html' }] }) : '')
    })
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready))
    try {
      return await new Promise<{ status: number | null, output: string }>((done) => {
        const child = spawn('bash', [join(root, 'scripts/docs-action.sh'), 'check'], { env: {
          PATH: `${dirname(process.execPath)}:${process.env.PATH}`, RUNNER_TEMP: directory, OUT: out, PORT: port, PREFIX: `pr-${port}-12`, TREE: join(out, `pr-${port}-12`),
          SITE: `http://127.0.0.1:${(server.address() as { port: number }).port}`, DOCS_SHA: COMMIT,
          // A runner unpacks an action without its history, so nothing here may ask git which commit this is.
          GIT_DIR: join(directory, 'no-repository'),
        } })
        let output = ''
        for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => { output += data })
        child.on('close', (status) => done({ status, output }))
      })
    } finally { server.close() }
  }

  it('stops at a link to a page or heading the port does not have', async () => {
    const good = await check({ 'pr-go-12/index.html': '<a href="/pr-go-12/guides/#start">Start</a>', 'pr-go-12/guides/index.html': '<h2 id="start">Start</h2>' })
    expect(good.status, good.output).toBe(0)
    const bad = await check({ 'pr-go-12/index.html': '<a href="/pr-go-12/guides/#begin">Start</a>', 'pr-go-12/guides/index.html': '<h2 id="start">Start</h2>' })
    expect(bad.status).not.toBe(0)
    expect(bad.output).toContain('/pr-go-12/guides/#begin')
  })

  it('warns about a page another port no longer has, which this port cannot repair', async () => {
    const { status, output } = await check({ 'pr-go-12/index.html': '<a href="/rs/">Rust</a><a href="/rs/gone/">Gone</a>' })
    expect(status, output).toBe(0)
    expect(output).toContain('::warning::/rs/gone/ has no page on the site')
    expect(output).not.toContain('/rs/ has no page')
  })

  it('reports what Sphinx wrote for Python without stopping, since no page here holds it', async () => {
    const { status, output } = await check({ 'pr-py-12/index.html': 'x', 'pr-py-12/api/genindex/index.html': '<a href="/pr-py-12/api/gone/">Gone</a>' }, 'py')
    expect(status, output).toBe(0)
    expect(output).toContain('/pr-py-12/api/gone/')
  })
})

describe('docs action: a preview', { timeout: 30_000 }, () => {
  const preview = readFileSync(join(root, 'preview/action.yml'), 'utf8')

  /** `preview` with a stand-in for AWS that keeps no expiry unless told one. */
  function publishPreview(expiry: string, prefix = 'pr-go-12') {
    const directory = temporary(), tree = join(directory, 'tree')
    for (const path of ['index.html', 'guides/index.html', 'build-provenance.json']) writeSized(join(tree, path), 1000)
    const env = recordingAws(directory, {
      TREE: tree, PREFIX: prefix, BUCKET: 'docs-test', URL: `https://dev.libtmux.org/${prefix}/`, PR: '12', RUNNER_TEMP: directory, GITHUB_STEP_SUMMARY: join(directory, 'summary.md'),
    })
    writeFileSync(join(directory, 'bin/real-aws'), readFileSync(join(directory, 'bin/aws')), { mode: 0o755 })
    writeFileSync(join(directory, 'bin/aws'), `#!/bin/bash\n"$(dirname "$0")/real-aws" "$@"\n[[ "$2" != head-object ]] || printf '%s\\n' ${JSON.stringify(expiry)}\n[[ "$2" != list-objects-v2 ]] || echo '["${prefix}/old.html"]'\n`)
    const result = spawnSync('bash', [join(root, 'scripts/docs-action.sh'), 'preview'], { cwd: directory, encoding: 'utf8', timeout: 20_000, env })
    const commands = recordedCommands(directory)
    return { ...result, commands, summary: () => readFileSync(join(directory, 'summary.md'), 'utf8') }
  }

  it('replaces the folder, writes only there, and says when S3 deletes it', () => {
    const { status, stderr, commands, summary } = publishPreview('expiry-date="Thu, 31 Dec 2026 00:00:00 GMT", rule-id="expire-previews"')
    expect(status, stderr).toBe(0)
    expect(commands.map((args) => args[1])).toEqual(['list-objects-v2', 'delete-objects', 'cp', 'head-object', 'sync', 'cp'])
    for (const args of commands.filter(([service]) => service === 's3')) expect(args.find((arg) => arg.startsWith('s3://'))).toMatch(/^s3:\/\/docs-test\/pr-go-12\//)
    expect(summary()).toContain('pull request 12: <https://dev.libtmux.org/pr-go-12/>')
    expect(summary()).toContain('Thu, 31 Dec 2026 00:00:00 GMT')
  })

  it('stops before the pages go up when nothing would delete them', () => {
    const { status, stderr, commands } = publishPreview('None')
    expect(status).not.toBe(0)
    expect(stderr).toContain('::error::nothing deletes pr-go-12/')
    expect(commands.some((args) => args[1] === 'sync')).toBe(false)
    expect(commands.at(-1)!.slice(0, 2)).toEqual(['s3api', 'delete-objects'])
  })

  it('refuses a folder that is not a preview', () => {
    const { status, commands } = publishPreview('None', 'go')
    expect(status).not.toBe(0)
    expect(commands).toEqual([])
  })

  it('checks who asked, and that the pull request is still the one that was built, before it can reach AWS', () => {
    const steps = preview.slice(preview.indexOf('\n  steps:')).split(/\n    - /).slice(1)
    const at = (text: string) => { const index = steps.findIndex((step) => step.includes(text)); expect(index, text).toBeGreaterThan(-1); return index }
    expect(at('site-preview.mjs" request-port')).toBeLessThan(at('actions/download-artifact@'))
    expect(at('actions/download-artifact@')).toBeLessThan(at('site-preview.mjs" current'))
    expect(at('site-preview.mjs" current')).toBeLessThan(at('configure-aws-credentials@'))
    expect(at('configure-aws-credentials@')).toBeLessThan(at('docs-action.sh" preview'))
    expect(preview).toContain('digest-mismatch: error')
    for (const use of [...preview.matchAll(/^\s+(?:- )?uses: (.+)$/gm)].map((match) => match[1])) expect(use).toMatch(/^[\w-]+\/[\w-]+@[0-9a-f]{40} # v\d/)
    for (const [, block, line] of preview.matchAll(/^\s+run: (?:\|\n((?: {8,}[^\n]*\n|\n)*)|(.+)$)/gm)) expect(block ?? line).not.toContain('${{')
  })

  it('keeps each pull request\'s tree under the name a preview asks for, for a week', () => {
    const keep = action.slice(action.indexOf('uses: actions/upload-artifact@'))
    expect(action.slice(0, action.indexOf(keep)).split(/\n    - /).at(-1)).toContain("if: steps.plan.outputs.kind == 'pr'")
    expect(keep).toContain('name: docs-${{ steps.plan.outputs.port }}')
    expect(keep).toContain('retention-days: 7')
    expect(readFileSync(join(root, 'scripts/site-preview.mjs'), 'utf8')).toContain('artifact: `docs-${env.PORT}`')
  })
})

describe('docs action: publishing', { timeout: 30_000 }, () => {
  it('writes only below the port\'s own folder, the record of the tree last', () => {
    const directory = temporary()
    const tree = join(directory, 'site/go')
    for (const path of ['index.html', '_astro/app.js', 'build-provenance.json']) writeSized(join(tree, path), 1000)
    mkdirSync(join(directory, 'summary'), { recursive: true })
    const result = spawnSync('bash', [join(root, 'scripts/docs-action.sh'), 'publish'], {
      cwd: directory, encoding: 'utf8', timeout: 20_000, env: recordingAws(directory, {
        TREE: tree, PREFIX: 'go', BUCKET: 'docs-test', URL: 'https://libtmux.org/go/', RUNNER_TEMP: directory,
        GITHUB_STEP_SUMMARY: join(directory, 'summary/page.md'), AWS_CONFIG_FILE: join(directory, 'aws-config'),
      }),
    })
    expect(result.status, result.stderr).toBe(0)
    const written = recordedCommands(directory).filter((args) => args[0] === 's3' && ['sync', 'cp'].includes(args[1])).map((args) => args.find((arg) => arg.startsWith('s3://'))!)
    expect(written.length).toBeGreaterThan(1)
    for (const key of written) expect(key).toMatch(/^s3:\/\/docs-test\/go\//)
    expect(written.at(-1)).toBe('s3://docs-test/go/build-provenance.json')
    expect(readFileSync(join(directory, 'summary/page.md'), 'utf8')).toContain('https://libtmux.org/go/')
  })
})

it('leaves npm nothing to build, so npx can run the documentation command straight from GitHub', () => {
  const { bin, scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  expect(bin).toEqual({ 'libtmux-docs': 'scripts/libtmux-docs.mjs' })
  // Any of these makes npm install the development packages, whose `catalog:` versions only pnpm can read.
  for (const name of ['preinstall', 'install', 'postinstall', 'prepack', 'prepare', 'build']) expect(scripts).not.toHaveProperty(name)
})
