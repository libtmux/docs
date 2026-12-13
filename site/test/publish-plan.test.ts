import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { plan, summary } from '../../scripts/publish-plan.mjs'
import * as versions from '../src/lib/versions'
import { PORTS } from '../src/lib/ports'

const workflow = readFileSync(new URL('../../.github/workflows/publish.yml', import.meta.url), 'utf8')

const catalog = [
  { slug: 'py', repo: 'tmux-python/libtmux', tagGrammar: 'pep440', docsDispatch: { workflow: 'docs.yml', ref: 'docs-site-deploy' } },
  { slug: 'rs', repo: 'libtmux/libtmux-rs', tagPrefix: 'libtmux@', tagGrammar: 'semver', docsDispatch: { workflow: 'docs.yml' } },
  { slug: 'go', repo: 'libtmux/libtmux-go', tagGrammar: 'semver', docsDispatch: { workflow: 'docs.yml' } },
  { slug: 'swift', repo: 'libtmux/libtmux-swift', tagGrammar: 'semver', docsDispatch: { workflow: 'docs.yml' } },
]
const tags: Record<string, string[]> = {
  'tmux-python/libtmux': ['v0.61.0', 'v0.62.0a1', 'v0.62.0', 'v0.62.0post1'],
  'libtmux/libtmux-rs': ['libtmux@v0.1.0-alpha.13', 'libtmux@v0.1.0-alpha.14', 'tmux-mcp@v9.0.0'],
  'libtmux/libtmux-go': ['v1.2.0', 'v1.10.0-alpha.1', 'v1.9.0', 'mcp/v2.0.0'],
  'libtmux/libtmux-swift': [],
}
const lookup = (repo: string) => ({ defaultBranch: 'master', tags: tags[repo] ?? [] })
const run = (inputs: Record<string, unknown>) =>
  plan({ ports: 'all', ref: 'latest', ...inputs } as never, catalog, lookup, versions)
const rows = (entries: ReturnType<typeof plan>) =>
  entries.map((e: Record<string, unknown>) => [e.port, e.sourceRef, e.version, e.kind, e.isDefault, e.resolvesTo])

describe('publish plan', () => {
  it('publishes every dispatchable default branch as latest, the default until a final release', () => {
    expect(rows(run({}))).toEqual([
      ['py', 'master', 'latest', 'trunk', false, ''],
      ['rs', 'master', 'latest', 'trunk', true, ''],
      ['go', 'master', 'latest', 'trunk', false, ''],
      ['swift', 'master', 'latest', 'trunk', true, ''],
    ])
  })

  it('republishes the newest final release as the default, and a newer prerelease with `next`', () => {
    expect(rows(run({ ref: 'release' }))).toEqual([
      ['py', 'v0.62.0post1', 'v0.62.0post1', 'tag', true, ''],
      ['rs', 'libtmux@v0.1.0-alpha.14', 'v0.1.0-alpha.14', 'tag', false, ''],
      ['rs', 'libtmux@v0.1.0-alpha.14', 'next', 'alias', false, 'v0.1.0-alpha.14'],
      ['go', 'v1.9.0', 'v1.9.0', 'tag', true, ''],
      ['go', 'v1.10.0-alpha.1', 'v1.10.0-alpha.1', 'tag', false, ''],
      ['go', 'v1.10.0-alpha.1', 'next', 'alias', false, 'v1.10.0-alpha.1'],
    ])
  })

  describe('with ref release', () => {
    const ports = [
      { slug: 'julia', repo: 'libtmux/libtmux-julia', tagGrammar: 'semver', docsDispatch: { workflow: 'docs.yml' } },
      { slug: 'cxx', repo: 'libtmux/libtmux-cxx', tagGrammar: 'semver', docsDispatch: { workflow: 'docs.yml' } },
      { slug: 'ts', repo: 'libtmux/libtmux-ts', tagGrammar: 'semver', docsDispatch: { workflow: 'docs.yml' } },
      { slug: 'backport', repo: 'libtmux/libtmux-backport', tagGrammar: 'semver', docsDispatch: { workflow: 'docs.yml' } },
      { slug: 'rs', repo: 'libtmux/libtmux-rs', tagPrefix: 'libtmux@', tagGrammar: 'semver', docsDispatch: { workflow: 'docs.yml' } },
      { slug: 'py', repo: 'tmux-python/libtmux', tagGrammar: 'pep440', docsDispatch: { workflow: 'docs.yml' } },
    ]
    const releaseTags: Record<string, string[]> = {
      'libtmux/libtmux-julia': ['v0.1.1-alpha.2', 'v0.1.1-alpha.1', 'v0.1.0', 'v0.1.0-alpha.2'],
      'libtmux/libtmux-cxx': Array.from({ length: 14 }, (_, i) => `v0.1.0-alpha.${i + 1}`),
      'libtmux/libtmux-ts': ['v0.1.0-alpha.2', 'v0.1.0', 'v0.1.0-alpha.1'],
      // Listed oldest last, as a backport tag pushed after a newer release.
      'libtmux/libtmux-backport': ['v1.10.0', 'v1.11.0-alpha.1', 'v1.9.1', 'v1.9.0'],
      'libtmux/libtmux-rs': ['libtmux@v0.2.0-alpha.1', 'libtmux@v0.1.0', 'tmux-mcp@v9.0.0'],
      'tmux-python/libtmux': ['v0.62.0post1', 'v0.62.0', 'v0.63.0a1'],
    }
    const planned = (slug: string, tagsFor = releaseTags) => rows(plan(
      { ports: slug, ref: 'release' }, ports, (repo) => ({ defaultBranch: 'master', tags: tagsFor[repo] ?? [] }), versions))

    it('plans the newest final release as the default ahead of a newer prerelease', () => {
      expect(planned('julia')).toEqual([
        ['julia', 'v0.1.0', 'v0.1.0', 'tag', true, ''],
        ['julia', 'v0.1.1-alpha.2', 'v0.1.1-alpha.2', 'tag', false, ''],
        ['julia', 'v0.1.1-alpha.2', 'next', 'alias', false, 'v0.1.1-alpha.2'],
      ])
    })

    it('plans only the prerelease and next while a port has no final release', () => {
      expect(planned('cxx')).toEqual([
        ['cxx', 'v0.1.0-alpha.14', 'v0.1.0-alpha.14', 'tag', false, ''],
        ['cxx', 'v0.1.0-alpha.14', 'next', 'alias', false, 'v0.1.0-alpha.14'],
      ])
    })

    it('plans only the final release when it is the newest tag', () => {
      expect(planned('ts')).toEqual([['ts', 'v0.1.0', 'v0.1.0', 'tag', true, '']])
    })

    it('keeps an older final tag from taking the default, whatever order the tags are listed in', () => {
      expect(planned('backport')).toEqual([
        ['backport', 'v1.10.0', 'v1.10.0', 'tag', true, ''],
        ['backport', 'v1.11.0-alpha.1', 'v1.11.0-alpha.1', 'tag', false, ''],
        ['backport', 'v1.11.0-alpha.1', 'next', 'alias', false, 'v1.11.0-alpha.1'],
      ])
      const reversed = { 'libtmux/libtmux-backport': [...releaseTags['libtmux/libtmux-backport']].reverse() }
      expect(planned('backport', reversed)).toEqual(planned('backport'))
      expect(planned('backport', { 'libtmux/libtmux-backport': ['v1.9.0', 'v1.10.0'] }))
        .toEqual([['backport', 'v1.10.0', 'v1.10.0', 'tag', true, '']])
    })

    it('reads a prefixed or PEP 440 tag, counting a post-release as final', () => {
      expect(planned('rs')).toEqual([
        ['rs', 'libtmux@v0.1.0', 'v0.1.0', 'tag', true, ''],
        ['rs', 'libtmux@v0.2.0-alpha.1', 'v0.2.0-alpha.1', 'tag', false, ''],
        ['rs', 'libtmux@v0.2.0-alpha.1', 'next', 'alias', false, 'v0.2.0-alpha.1'],
      ])
      expect(planned('py')).toEqual([
        ['py', 'v0.62.0post1', 'v0.62.0post1', 'tag', true, ''],
        ['py', 'v0.63.0a1', 'v0.63.0a1', 'tag', false, ''],
        ['py', 'v0.63.0a1', 'next', 'alias', false, 'v0.63.0a1'],
      ])
    })

    it('makes at most one version per port the default', () => {
      const entries = plan({ ports: 'all', ref: 'release' }, ports, (repo) => ({ defaultBranch: 'master', tags: releaseTags[repo] ?? [] }), versions)
      for (const { slug } of ports) {
        expect(entries.filter((entry) => entry.port === slug && entry.isDefault), slug).toHaveLength(slug === 'cxx' ? 0 : 1)
      }
    })
  })

  it('publishes one port at an exact ref as the inputs name it', () => {
    expect(rows(run({ ports: 'go', ref: 'v1.9.0', version: 'v1.9.0', versionKind: 'tag' }))).toEqual([
      ['go', 'v1.9.0', 'v1.9.0', 'tag', false, ''],
    ])
    expect(rows(run({ ports: 'go', ref: 'v1.9.0', version: 'next', versionKind: 'alias', resolvesTo: 'v1.9.0' })))
      .toEqual([['go', 'v1.9.0', 'next', 'alias', false, 'v1.9.0']])
  })

  it('plans only latest, a release tag or next, for any ref', () => {
    for (const ref of ['latest', 'release']) {
      for (const { version } of run({ ref }) as { version: string }[]) expect(version).toMatch(/^(?:latest|next|(?:[A-Za-z][\w.-]*[@/])?v?\d[\w.-]*)$/)
    }
  })

  it('selects each parent and wrapper once through its owning repository', () => {
    const family = [
      { slug: 'java', repo: 'libtmux/libtmux-java', tagGrammar: 'semver', docsDispatch: { workflow: 'docs.yml', language: 'java' } },
      { slug: 'clojure', repo: 'libtmux/libtmux-java', tagGrammar: 'semver', parentLibrary: { slug: 'java' }, docsDispatch: { workflow: 'docs.yml', language: 'clojure' } },
      { slug: 'kotlin', repo: 'libtmux/libtmux-java', tagGrammar: 'semver', parentLibrary: { slug: 'java' }, docsDispatch: { workflow: 'docs.yml', language: 'kotlin' } },
      { slug: 'scala', repo: 'libtmux/libtmux-java', tagGrammar: 'semver', parentLibrary: { slug: 'java' }, docsDispatch: { workflow: 'docs.yml', language: 'scala' } },
      { slug: 'csharp', repo: 'libtmux/libtmux-dotnet', tagGrammar: 'semver', docsDispatch: { workflow: 'docs.yml', language: 'csharp' } },
      { slug: 'fsharp', repo: 'libtmux/libtmux-dotnet', tagGrammar: 'semver', parentLibrary: { slug: 'csharp' }, docsDispatch: { workflow: 'docs.yml', language: 'fsharp' } },
    ]
    const lookups: string[] = []
    const entries = plan({ ports: 'all', ref: 'latest' }, [...catalog, ...family], (repo) => {
      lookups.push(repo)
      return lookup(repo)
    }, versions)
    expect(lookups).toHaveLength(6)
    expect(new Set(lookups).size).toBe(6)
    expect(entries.map((entry) => [entry.port, entry.language])).toEqual([
      ['py', ''], ['rs', ''], ['go', ''], ['swift', ''],
      ['java', 'java'], ['clojure', 'clojure'], ['kotlin', 'kotlin'], ['scala', 'scala'], ['csharp', 'csharp'], ['fsharp', 'fsharp'],
    ])
    expect(plan({ ports: 'kotlin,fsharp', ref: 'latest' }, family, lookup, versions)).toMatchObject([
      { port: 'kotlin', repo: 'libtmux/libtmux-java', language: 'kotlin' },
      { port: 'fsharp', repo: 'libtmux/libtmux-dotnet', language: 'fsharp' },
    ])
    expect(plan({ ports: 'scala', ref: 'v0.1.0', version: 'v0.1.0', versionKind: 'tag' }, family, lookup, versions))
      .toMatchObject([{ language: 'scala', sourceRef: 'v0.1.0' }])
  })

  it.each(['master', 'feature/docs', 'abc1234567890123456789012345678901234567'])('keeps Python source %s separate from its reviewed caller', (ref) => {
    expect(run({ ports: 'py', ref, version: 'review', versionKind: 'trunk' })).toMatchObject([{
      port: 'py', repo: 'tmux-python/libtmux', repoOwner: 'tmux-python', repoName: 'libtmux',
      workflow: 'docs.yml', dispatchRef: 'docs-site-deploy', sourceRef: ref, language: '',
    }])
    expect(run({ ports: 'py' })).toMatchObject([{ dispatchRef: 'docs-site-deploy', sourceRef: 'master' }])
  })

  it('shows the reviewed caller independently from the source in its dry-run summary', () => {
    const text = summary(run({ ports: 'py', ref: 'feature/docs', version: 'review', versionKind: 'trunk' }), true)
    expect(text).toContain('tmux-python/libtmux/docs.yml@docs-site-deploy')
    expect(text).toContain('`feature/docs`')
    expect(text).toContain('Dry run: would publish')
  })

  it('plans every supported port through its explicitly catalogued caller', () => {
    const entries = plan({ ports: 'all', ref: 'latest' }, PORTS, lookup, versions)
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
    const unsupported = [{ slug: 'unconfigured', repo: 'libtmux/new-port', tagGrammar: 'semver' }]
    expect(() => plan({ ports: 'unconfigured', ref: 'latest' }, unsupported, lookup, versions))
      .toThrow('unconfigured has no dispatchable docs workflow')
  })

  it.each(['powershell', 'julia', 'elixir', 'haskell', 'lean', 'erlang'])('dispatches %s through its owning repository while keeping source selection separate', (slug) => {
    expect(plan({ ports: slug, ref: 'reviewed-native-source', version: 'latest', versionKind: 'trunk' }, PORTS, lookup, versions))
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
    expect(() => plan({ ports: 'go', ref: 'latest' }, [{ ...catalog[2], ...change }], lookup, versions))
      .toThrow(/invalid repository|invalid docs workflow|must select itself/)
  })

  it('refuses what it cannot dispatch or publish', () => {
    const refusals: [Record<string, unknown>, string][] = [
      [{ ref: '' }, 'source ref is required'],
      [{ ports: 'nope' }, 'unknown port nope'],
      [{ ports: 'rs,go', ref: 'v1.9.0' }, 'select one port'],
      [{ ports: 'go', ref: 'v1.9.0', version: 'v1.9.0' }, 'needs version-kind'],
      [{ ports: 'go', ref: 'v1.9.0', version: '../x', versionKind: 'tag' }, 'invalid version slug'],
      [{ ports: 'go', ref: 'v1.9.0', version: 'next', versionKind: 'alias' }, 'an alias requires resolves-to'],
      [{ ports: 'go', ref: 'v1.9.0', version: 'v1.9.0', versionKind: 'tag', resolvesTo: 'x' }, 'only to aliases'],
      [{ ref: 'latest', version: 'v1' }, 'apply only to an exact ref'],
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
      const body = /- name: Publish[^\n]*\n[\s\S]*?        run: \|\n([\s\S]*?)(?=\n  # The shell)/.exec(workflow)![1]
        .replace(/^ {10}/gm, '')
      execFileSync('bash', ['-c', body], { env: {
        ...process.env, PATH: `${directory}:${process.env.PATH}`, CALLS: calls, GH_TOKEN: 'test',
        GITHUB_STEP_SUMMARY: join(directory, 'summary'), REPO: repo, WORKFLOW: 'reviewed-docs.yml',
        DISPATCH_REF: dispatchRef, SOURCE_REF: 'reviewed-ref', VERSION: 'latest', KIND: 'trunk',
        IS_DEFAULT: 'true', RESOLVES_TO: '', LANGUAGE: language,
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
      ? /- name: Publish[^\n]*\n[\s\S]*?        run: \|\n([\s\S]*?)(?=\n  # The shell)/.exec(workflow)![1]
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
          VERSION: 'latest', KIND: 'trunk', IS_DEFAULT: 'true', RESOLVES_TO: '', LANGUAGE: '',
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
