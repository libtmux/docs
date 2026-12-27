import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { plan, summary } from '../../scripts/publish-plan.mjs'
import { PORTS } from '../src/lib/ports'

const workflow = readFileSync(new URL('../../.github/workflows/publish.yml', import.meta.url), 'utf8')

const catalog = [
  { slug: 'py', repo: 'tmux-python/libtmux', docsDispatch: { workflow: 'docs.yml', ref: 'docs-site-deploy' } },
  { slug: 'rs', repo: 'libtmux/libtmux-rs', docsDispatch: { workflow: 'docs.yml' } },
  { slug: 'go', repo: 'libtmux/libtmux-go', docsDispatch: { workflow: 'docs.yml' } },
  { slug: 'swift', repo: 'libtmux/libtmux-swift', docsDispatch: { workflow: 'docs.yml' } },
]
const lookup = () => 'master'
const run = (inputs: Partial<{ ports: string, ref: string }>) => plan({ ports: 'all', ref: 'latest', ...inputs }, catalog, lookup)

describe('publish plan', () => {
  it('publishes every dispatchable default branch, one entry per port', () => {
    expect(run({}).map((entry) => [entry.port, entry.sourceRef])).toEqual([['py', 'master'], ['rs', 'master'], ['go', 'master'], ['swift', 'master']])
  })

  it('publishes one port at an exact ref', () => {
    expect(run({ ports: 'go', ref: 'v1.9.0' }).map((entry) => [entry.port, entry.sourceRef])).toEqual([['go', 'v1.9.0']])
  })

  it('selects each parent and wrapper once through its owning repository', () => {
    const family = [
      { slug: 'java', repo: 'libtmux/libtmux-java', docsDispatch: { workflow: 'docs.yml', language: 'java' } },
      { slug: 'clojure', repo: 'libtmux/libtmux-java', parentLibrary: { slug: 'java' }, docsDispatch: { workflow: 'docs.yml', language: 'clojure' } },
      { slug: 'kotlin', repo: 'libtmux/libtmux-java', parentLibrary: { slug: 'java' }, docsDispatch: { workflow: 'docs.yml', language: 'kotlin' } },
      { slug: 'scala', repo: 'libtmux/libtmux-java', parentLibrary: { slug: 'java' }, docsDispatch: { workflow: 'docs.yml', language: 'scala' } },
      { slug: 'csharp', repo: 'libtmux/libtmux-dotnet', docsDispatch: { workflow: 'docs.yml', language: 'csharp' } },
      { slug: 'fsharp', repo: 'libtmux/libtmux-dotnet', parentLibrary: { slug: 'csharp' }, docsDispatch: { workflow: 'docs.yml', language: 'fsharp' } },
    ]
    const lookups: string[] = []
    const entries = plan({ ports: 'all', ref: 'latest' }, [...catalog, ...family], (repo) => {
      lookups.push(repo)
      return lookup()
    })
    expect(lookups).toHaveLength(6)
    expect(new Set(lookups).size).toBe(6)
    expect(entries.map((entry) => [entry.port, entry.language])).toEqual([
      ['py', ''], ['rs', ''], ['go', ''], ['swift', ''],
      ['java', 'java'], ['clojure', 'clojure'], ['kotlin', 'kotlin'], ['scala', 'scala'], ['csharp', 'csharp'], ['fsharp', 'fsharp'],
    ])
    expect(plan({ ports: 'kotlin,fsharp', ref: 'latest' }, family, lookup)).toMatchObject([
      { port: 'kotlin', repo: 'libtmux/libtmux-java', language: 'kotlin' },
      { port: 'fsharp', repo: 'libtmux/libtmux-dotnet', language: 'fsharp' },
    ])
    expect(plan({ ports: 'scala', ref: 'v0.1.0' }, family, lookup))
      .toMatchObject([{ language: 'scala', sourceRef: 'v0.1.0' }])
  })

  it.each(['master', 'feature/docs', 'abc1234567890123456789012345678901234567'])('keeps Python source %s separate from its reviewed caller', (ref) => {
    expect(run({ ports: 'py', ref })).toMatchObject([{
      port: 'py', repo: 'tmux-python/libtmux', repoOwner: 'tmux-python', repoName: 'libtmux',
      workflow: 'docs.yml', dispatchRef: 'docs-site-deploy', sourceRef: ref, language: '',
    }])
    expect(run({ ports: 'py' })).toMatchObject([{ dispatchRef: 'docs-site-deploy', sourceRef: 'master' }])
  })

  it('shows the reviewed caller independently from the source in its dry-run summary', () => {
    const text = summary(run({ ports: 'py', ref: 'feature/docs' }), true)
    expect(text).toContain('tmux-python/libtmux/docs.yml@docs-site-deploy')
    expect(text).toContain('`feature/docs`')
    expect(text).toContain('Dry run: would publish')
  })

  it('plans every supported port through its explicitly catalogued caller', () => {
    const entries = plan({ ports: 'all', ref: 'latest' }, PORTS, lookup)
    expect(entries.map((entry) => entry.port)).toEqual(PORTS.map((port) => port.slug))
    for (const entry of entries) {
      const port = PORTS.find((candidate) => candidate.slug === entry.port)!
      expect(entry).toMatchObject({
        workflow: port.docsDispatch!.workflow,
        dispatchRef: port.docsDispatch!.ref ?? 'master',
        repoOwner: port.repo.split('/')[0], repoName: port.repo.split('/')[1], sourceRef: 'master',
      })
    }
  })

  it('requires explicit dispatch metadata even for a repository in the libtmux organization', () => {
    const unsupported = [{ slug: 'unconfigured', repo: 'libtmux/new-port' }]
    expect(() => plan({ ports: 'unconfigured', ref: 'latest' }, unsupported, lookup))
      .toThrow('unconfigured has no dispatchable docs workflow')
  })

  it.each(['powershell', 'julia', 'elixir', 'haskell', 'lean', 'erlang'])('dispatches %s through its owning repository while keeping source selection separate', (slug) => {
    expect(plan({ ports: slug, ref: 'reviewed-native-source' }, PORTS, lookup))
      .toMatchObject([{
        port: slug, repo: `libtmux/libtmux-${slug}`, workflow: 'docs.yml',
        dispatchRef: 'master', sourceRef: 'reviewed-native-source', language: '',
      }])
  })

  it.each([
    { repo: 'libtmux/libtmux-go/other' },
    { docsDispatch: { workflow: '../docs.yml' } },
    { docsDispatch: { workflow: 'docs.yml', ref: '' } },
    { docsDispatch: { workflow: 'docs.yml', ref: 'master\nother' } },
    { docsDispatch: { workflow: 'docs.yml', language: 'java' } },
  ])('rejects malformed or cross-language dispatch metadata %j', (change) => {
    expect(() => plan({ ports: 'go', ref: 'latest' }, [{ ...catalog[2], ...change }], lookup))
      .toThrow(/invalid repository|invalid docs workflow|must select itself/)
  })

  it('refuses what it cannot dispatch or publish', () => {
    const refusals: [Partial<{ ports: string, ref: string }>, string][] = [
      [{ ref: '' }, 'source ref is required'],
      [{ ports: 'nope' }, 'unknown port nope'],
      [{ ports: 'rs,go', ref: 'v1.9.0' }, 'select one port'],
    ]
    for (const [inputs, message] of refusals) expect(() => run(inputs), JSON.stringify(inputs)).toThrow(message)
  })
})

describe('publish workflow', () => {
  it('plans without credentials and dispatches only on a real run', () => {
    const planJob = workflow.slice(workflow.indexOf('  plan:\n'), workflow.indexOf('  dispatch:\n'))
    expect(planJob).not.toMatch(/secrets\.|vars\./)
    expect(workflow).toContain("if: ${{ !inputs.dry-run && needs.plan.outputs.count != '0' }}")
    expect(workflow).toMatch(/dry-run:[\s\S]*?default: true/)
  })

  it('scopes each App token to its repository owner and Actions permission', () => {
    const app = workflow.slice(workflow.indexOf('      - id: app'), workflow.indexOf('      - name: Publish'))
    expect(app).toContain('owner: ${{ matrix.repoOwner }}')
    expect(app).toContain('repositories: ${{ matrix.repoName }}')
    expect(app).toContain('permission-actions: write')
    expect(app).not.toMatch(/owner: libtmux|permission-contents: write/)
    expect(workflow).not.toContain('id-token: write')
  })

  it.each([
    { repo: 'tmux-python/libtmux', dispatchRef: 'docs-site-deploy', language: '' },
    ...['', 'java', 'kotlin', 'scala', 'csharp', 'fsharp'].map((language) => ({
      repo: 'libtmux/libtmux-java', dispatchRef: 'master', language,
    })),
  ])('dispatches only the catalogued caller and selected language %j', ({ repo, dispatchRef, language }) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-publish-dispatch-'))
    try {
      const calls = join(directory, 'calls')
      writeFileSync(join(directory, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "$@" >> "$CALLS"
if [[ "$1" == workflow ]]; then printf 'https://github.com/example/actions/runs/123\\n'; fi
`, { mode: 0o755 })
      const body = /- name: Publish[^\n]*\n[\s\S]*?        run: \|\n([\s\S]*?)(?=\n  # The shared pages)/.exec(workflow)![1]
        .replace(/^ {10}/gm, '')
      execFileSync('bash', ['-c', body], { env: {
        ...process.env, PATH: `${directory}:${process.env.PATH}`, CALLS: calls, GH_TOKEN: 'test',
        GITHUB_STEP_SUMMARY: join(directory, 'summary'), REPO: repo, WORKFLOW: 'reviewed-docs.yml',
        DISPATCH_REF: dispatchRef, SOURCE_REF: 'reviewed-ref', LANGUAGE: language,
      } })
      const args = readFileSync(calls, 'utf8').trim().split('\n')
      expect(args.slice(0, 7)).toEqual(['workflow', 'run', 'reviewed-docs.yml', '--repo', repo, '--ref', dispatchRef])
      expect(args.filter((arg) => arg.startsWith('language='))).toEqual(language ? [`language=${language}`] : [])
      expect(args).toContain('source-ref=reviewed-ref')
      expect(args).toContain('publish=true')
      expect(args.slice(-8)).toEqual(['run', 'watch', '123', '--repo', repo, '--exit-status', '--interval', '30'])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it.each(['dispatch', 'shell'])('propagates %s dispatch and child-run failures with visible diagnostics', (job) => {
    const body = (job === 'dispatch'
      ? /- name: Publish[^\n]*\n[\s\S]*?        run: \|\n([\s\S]*?)(?=\n  # The shared pages)/.exec(workflow)![1]
      : /  shell:\n[\s\S]*?        run: \|\n([\s\S]*)$/.exec(workflow)![1])
      .replace(/^ {10}/gm, '')
    const cases = [['success', 0], ['dispatch-failure', 17], ['invalid-id', 1], ['child-failure', 23]] as const
    for (const [mode, expected] of cases) {
      const directory = mkdtempSync(join(tmpdir(), 'libtmux-publish-failure-'))
      try {
        writeFileSync(join(directory, 'gh'), `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$CALLS"
if [[ "$1" == workflow ]]; then
  if [[ "$MODE" == dispatch-failure ]]; then echo 'dispatch refused' >&2; exit 17; fi
  if [[ "$MODE" == invalid-id ]]; then echo 'missing run URL'; exit 0; fi
  echo 'https://github.com/libtmux/docs/actions/runs/123'
elif [[ "$2" == watch ]]; then
  echo 'child run status'
  if [[ "$MODE" == child-failure ]]; then exit 23; fi
elif [[ "$2" == view ]]; then
  echo 'failed child step details'
fi
`, { mode: 0o755 })
        const result = spawnSync('bash', ['-c', body], { encoding: 'utf8', env: {
          ...process.env, PATH: `${directory}:${process.env.PATH}`, CALLS: join(directory, 'calls'),
          MODE: mode, GH_TOKEN: 'test', GITHUB_STEP_SUMMARY: join(directory, 'summary'),
          REPO: 'libtmux/docs', WORKFLOW: 'docs.yml', REF: 'main', DISPATCH_REF: 'main', SOURCE_REF: 'reviewed-ref',
          LANGUAGE: '',
        } })
        expect(result.status, `${job}: ${mode}: ${result.stderr}`).toBe(expected)
        const calls = readFileSync(join(directory, 'calls'), 'utf8')
        if (mode === 'dispatch-failure' || mode === 'invalid-id') {
          expect(calls).not.toContain('run watch')
          expect(result.stderr).toContain(mode === 'dispatch-failure' ? 'dispatch refused' : 'no run id')
        } else {
          expect(calls).toContain('run watch 123 --repo libtmux/docs --exit-status --interval 30')
          expect(result.stdout).toContain('child run status')
          const summary = readFileSync(join(directory, 'summary'), 'utf8')
          expect(summary).toContain('https://github.com/libtmux/docs/actions/runs/123')
          expect(summary).toContain(mode === 'success' ? 'Completed:' : 'Failed:')
          if (mode === 'child-failure') {
            expect(result.stdout).toContain('failed child step details')
            expect(result.stderr).toContain('::error::')
          }
        }
      } finally {
        rmSync(directory, { recursive: true, force: true })
      }
    }
  })
})
