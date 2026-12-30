import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'
import { API_MODEL_PORTS } from '../src/lib/ports'
import { CLOUDFRONT_LIMIT, excluded, expectLargeJsonGzipped, recordedCommands, recordingAws, removed, writeSized } from './aws-uploads'

const shell = readFileSync(new URL('../../.github/workflows/deploy-shell.yml', import.meta.url), 'utf8')
const testWorkflow = readFileSync(new URL('../../.github/workflows/test.yml', import.meta.url), 'utf8')
const publicationAudit = readFileSync(new URL('../../scripts/test-all.sh', import.meta.url), 'utf8')
const publishRoot = readFileSync(new URL('../../scripts/publish-root.sh', import.meta.url), 'utf8')
const publishTree = readFileSync(new URL('../../scripts/publish-tree.sh', import.meta.url), 'utf8')
const docsAction = readFileSync(new URL('../../scripts/docs-action.sh', import.meta.url), 'utf8')
const sourceGuidePorts = ['ruby', 'lua', 'powershell', 'julia', 'elixir', 'ocaml', 'haskell', 'perl', 'lisp', 'erlang', 'raku', 'php']

function sourceCheckoutContract(workflow: string): void {
  for (const port of sourceGuidePorts) {
    expect(workflow).toContain(`repository: libtmux/libtmux-${port}`)
    expect(workflow).toContain('ref: ${{ steps.integrated-sources.outputs.' + port + ' }}')
    expect(workflow).toContain(`path: .port-sources/${port}`)
  }
  expect(workflow).toContain('persist-credentials: false')

  const body = /^ {8}id: integrated-sources\n {8}run: \|\n((?: {10}[^\n]*\n|\n)*)/m.exec(workflow)?.[1]
  expect(body, 'the integrated-sources step has an executable run block').toBeDefined()
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-source-outputs-'))
  try {
    const models = join(directory, 'site/src/data/api')
    mkdirSync(models, { recursive: true })
    const revisions = Object.fromEntries(sourceGuidePorts.map((port, index) => [port, String(index + 1).repeat(40)]))
    for (const [port, revision] of Object.entries(revisions)) writeFileSync(join(models, `${port}.json`), JSON.stringify({ revision }))
    const output = join(directory, 'github-output')
    writeFileSync(output, '')
    const result = spawnSync('bash', ['-e', '-c', body!.replace(/^ {10}/gm, '')], {
      cwd: directory, encoding: 'utf8', timeout: 1000, env: { PATH: process.env.PATH, GITHUB_OUTPUT: output },
    })
    expect(result.error, result.stderr).toBeUndefined()
    expect(result.status, result.stderr).toBe(0)
    const emitted = Object.fromEntries(readFileSync(output, 'utf8').split('\n').filter(Boolean).map((line) => {
      const separator = line.indexOf('=')
      return [line.slice(0, separator), line.slice(separator + 1)]
    }))
    expect(emitted, 'source revisions emitted to GITHUB_OUTPUT').toEqual(revisions)
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

describe('building the shared pages and auditing the site', () => {
  it('rebuilds the shared pages when a port published, and reads what it published', () => {
    const registry = job(shell, 'registry')
    expect(registry).toContain("changed: ${{ steps.resolve.outputs.changed == 'true' || steps.ports.outputs.changed == 'true' }}")
    expect(registry).toContain('node scripts/fetch-published.mjs published --records')
    const build = job(shell, 'build')
    expect(build).toContain("(github.event_name != 'schedule' || needs.registry.outputs.changed == 'true')")
    expect(build.indexOf('node scripts/fetch-published.mjs published')).toBeLessThan(build.indexOf('pnpm build:site --part root'))
    expect(build).toContain('LIBTMUX_DOCS_PUBLISHED: ${{ github.workspace }}/published')
    expect(build).not.toMatch(/\|\| true/)
  })

  it.each([
    ['nothing published before', undefined, '- go'],
    ['the same builds', { docs: 'c', trees: { go: 'a', 'tmux/latest': 'b' } }, undefined],
    ['an earlier build of one', { docs: 'c', trees: { go: 'old', 'tmux/latest': 'b' } }, '- go'],
    ['the same builds, shown by an earlier docs commit', { docs: 'old', trees: { go: 'a', 'tmux/latest': 'b' } }, '- docs'],
  ])('compares the published trees with %s', (_, deployed, changed) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-published-trees-'))
    try {
      const trees = (value: object) => `${JSON.stringify(value, null, 2)}\n`
      writeFileSync(join(directory, 'node'), `#!/bin/sh\nmkdir -p published && printf '%s' "$TREES" > published/trees.json\n`, { mode: 0o755 })
      writeFileSync(join(directory, 'curl'), deployed ? `#!/bin/sh\nprintf '%s' "$DEPLOYED" > deployed.json\n` : '#!/bin/sh\nexit 22\n', { mode: 0o755 })
      const result = spawnSync('bash', ['-c', /- id: ports\n[\s\S]*? {8}run: \|\n((?: {10}[^\n]*\n|\n)*)/.exec(shell)![1].replace(/^ {10}/gm, '')], {
        cwd: directory, encoding: 'utf8', env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, GITHUB_OUTPUT: join(directory, 'output'),
          GITHUB_STEP_SUMMARY: join(directory, 'summary'), LIBTMUX_DOCS_SITE: 'https://libtmux.org', TREES: trees({ docs: 'c', trees: { go: 'a', 'tmux/latest': 'b' } }), DEPLOYED: trees(deployed ?? {}) },
      })
      expect(result.status, result.stderr).toBe(0)
      expect(readFileSync(join(directory, 'output'), 'utf8')).toBe(`changed=${Boolean(changed)}\n`)
      if (changed) expect(readFileSync(join(directory, 'summary'), 'utf8').split('\n')).toContain(changed)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('publishes the tmux versions from their own build, never on a schedule', () => {
    const build = job(shell, 'build-tmux')
    expect(build).toContain("github.event_name != 'schedule'")
    expect(build).toContain('pnpm build:site --part tmux')
    expect(build).toContain('bash publish-root.sh tmux')
    expect(build).not.toMatch(/id-token|secrets\./)
    expect(job(shell, 'publish-tmux')).toContain('needs: [build-tmux]')
  })

  it.each([
    ['missing output', testWorkflow.replace('} >> "$GITHUB_OUTPUT"', '}')],
    ['the wrong revision field', testWorkflow.replace('jq -r .revision', 'jq -r .missing')],
    ['an extra equals sign in the revision', testWorkflow.replace('ruby.json)"', 'ruby.json)=unexpected"')],
    ['trailing whitespace in the revision', testWorkflow.replace('ocaml.json)"', 'ocaml.json) "')],
  ])('rejects source revisions with %s', (_name, workflow) => {
    expect(() => sourceCheckoutContract(workflow)).toThrow(/source revisions emitted to GITHUB_OUTPUT/)
  })

  it('reproduces the public Lean API before the audit reads it', () => {
    expect(testWorkflow).toContain('libtmux/libtmux-lean')
    expect(testWorkflow).toMatch(/leanprover\/lean-action@[a-f0-9]{40}/)
    expect(testWorkflow).toContain('LIBTMUX_DOCS_LEAN_EXPORTER_SHA')
    expect(testWorkflow).toContain('LIBTMUX_DOCS_CHECKOUT_LEAN_EXPORTER')
    expect(testWorkflow).toContain('ref: ${{ steps.lean-revisions.outputs.library }}')
    expect(testWorkflow).toContain('ref: ${{ steps.lean-revisions.outputs.exporter }}')
    expect(testWorkflow.indexOf('lean --run scripts/Reference.lean')).toBeGreaterThan(-1)
    expect(testWorkflow.indexOf('lean --run scripts/Reference.lean')).toBeLessThan(testWorkflow.indexOf('node scripts/stage-port-docs.mjs --from-source'))
    expect(testWorkflow).not.toMatch(/LIBTMUX_DOCS_SKIP_NATIVE_MODEL_PORTS:.*\blean\b/)
  })

  it('starts Lean only on the compiler the exporter is built with', () => {
    const reviewed = 'leanprover/lean4:v4.37.0'
    const accepts = (selected: string, exported: string) => {
      const directory = mkdtempSync(join(tmpdir(), 'libtmux-lean-toolchain-'))
      try {
        for (const [checkout, toolchain] of [['lean', selected], ['lean-exporter', exported]] as const) {
          mkdirSync(join(directory, '.port-sources', checkout), { recursive: true })
          writeFileSync(join(directory, '.port-sources', checkout, 'lean-toolchain'), `${toolchain}\n`)
        }
        const result = spawnSync('bash', ['-e', '-c', stepBody(testWorkflow, 'Check Lean inputs before installing the toolchain')], {
          cwd: directory, encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH },
        })
        expect(result.error, result.stderr).toBeUndefined()
        return result.status === 0
      } finally { rmSync(directory, { recursive: true, force: true }) }
    }
    expect(accepts(reviewed, reviewed)).toBe(true)
    // The compiler of the previous pin, a candidate of the reviewed one and a nightly are all unreviewed.
    for (const other of ['leanprover/lean4:v4.36.0', `${reviewed}-rc1`, 'leanprover/lean4:nightly-2026-12-20']) {
      expect(accepts(other, other), other).toBe(false)
      expect(accepts(reviewed, other), `exporter on ${other}`).toBe(false)
    }
  })

  it('stages every source-bound native guide before the publication audit checks backlinks', () => {
    sourceCheckoutContract(testWorkflow)
    expect(testWorkflow).toContain('node scripts/stage-port-docs.mjs --from-source')
    const stage = testWorkflow.slice(testWorkflow.indexOf('- name: Stage integrated source guides'), testWorkflow.indexOf('- name: test-all'))
    const audit = testWorkflow.slice(testWorkflow.indexOf('- name: test-all'))
    for (const port of [...sourceGuidePorts, 'lean']) {
      expect(stage).toContain(`LIBTMUX_DOCS_CHECKOUT_${port.toUpperCase()}: ` + '${{ github.workspace }}/.port-sources/' + port)
    }
    expect(stage).toContain('node scripts/stage-port-docs.mjs --cached --check')
    expect(stage.indexOf('--cached --check')).toBeGreaterThan(stage.indexOf('--from-source'))
    for (const port of ['ruby', 'lua', 'ocaml', 'lisp', 'lean']) {
      expect(audit).toContain(`LIBTMUX_DOCS_CHECKOUT_${port.toUpperCase()}: ` + '${{ github.workspace }}/.port-sources/' + port)
    }
    expect(audit).not.toMatch(/LIBTMUX_DOCS_CHECKOUT_(POWERSHELL|JULIA|ELIXIR|HASKELL|PERL|ERLANG):/)
    expect(testWorkflow).toContain('LIBTMUX_DOCS_SKIP_NATIVE_MODEL_PORTS: ' + sourceGuidePorts.join(','))
    expect(publicationAudit).toContain('LIBTMUX_DOCS_SKIP_NATIVE_MODEL_PORTS')
    expect(publicationAudit).toContain('--skip-native-model-ports')
  })

  it.each(sourceGuidePorts)('can explicitly exclude a raw %s guide checkout from native-model freshness', (port) => {
    const checkout = mkdtempSync(join(tmpdir(), 'libtmux-docs-native-model-'))
    const env = { ...process.env, [`LIBTMUX_DOCS_CHECKOUT_${port.toUpperCase()}`]: checkout }
    try {
      const unskipped = spawnSync(process.execPath, ['scripts/gen-api-model.mjs', '--port', port, '--check'], {
        cwd: new URL('../..', import.meta.url), env, encoding: 'utf8',
      })
      expect(unskipped.status).toBe(1)
      expect(unskipped.stderr).toContain(`${port} has no native artifact`)

      const skipped = spawnSync(process.execPath, [
        'scripts/gen-api-model.mjs', '--port', port, '--check', '--skip-native-model-ports', port,
      ], { cwd: new URL('../..', import.meta.url), env, encoding: 'utf8' })
      expect(skipped.status).toBe(0)
      expect(skipped.stdout).toContain(`${port} native model freshness skipped`)
    } finally {
      rmSync(checkout, { recursive: true, force: true })
    }
  })

  it('audits a pull request\'s site as it would be published, and uploads it nowhere', () => {
    sourceCheckoutContract(testWorkflow)
    expect(job(testWorkflow, 'test')).toMatch(/^ {8}run: pnpm test:publication$/m)
    expect(publicationAudit.indexOf("step 'unit tests'")).toBeLessThan(publicationAudit.indexOf("step 'build'"))
    // No job of this workflow may reach AWS or keep the site, so a pull request cannot put pages anywhere.
    const code = testWorkflow.replace(/^\s*#.*$/gm, '')
    expect(code).not.toMatch(/id-token:|secrets\.|environment:|configure-aws-credentials|upload-artifact@/)
    expect(job(testWorkflow, 'test') + job(testWorkflow, 'browser-matrix')).not.toMatch(/continue-on-error|always\(\)/)
    expect(testWorkflow + shell).not.toMatch(/pull_request_target:|workflow_run:/)
  })
})

describe('publication URL audits', () => {
  it.each([
    ['', '', false, true],
    ['/pr-49', '/pr-49', false, true],
    ['/pr-49', '', false, false],
    ['/pr-49', '/pr-50', false, false],
    ['/pr-49', '/pr-49', true, false],
  ] as const)('checks Core Library targets within %j with href prefix %j and missing target %j', (prefix, hrefPrefix, missing, valid) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-sidebar-prefix-'))
    try {
      for (const { slug } of API_MODEL_PORTS) {
        const page = join(directory, slug, 'concepts')
        const reference = join(directory, slug, 'reference')
        mkdirSync(page, { recursive: true })
        mkdirSync(reference, { recursive: true })
        if (!missing || slug !== 'rs') writeFileSync(join(reference, 'index.html'), 'reference')
        const host = ({ rs: 'docs.rs', go: 'pkg.go.dev', java: 'javadoc.io' } as Record<string, string>)[slug]
        const links = `<div class="surface-options"><a href="${hrefPrefix}/${slug}/">Home</a><a href="${hrefPrefix}/${slug}/reference/">API reference</a></div>`
          + '<div class="surface-alternatives">'
          + (host ? `<a href="https://${host}/" target="_blank" rel="noopener noreferrer">${host}</a>` : '')
          + (slug === 'py' ? `<a href="${hrefPrefix}/py/api/">Upstream reference</a>` : '') + '</div>'
        writeFileSync(join(page, 'index.html'), `<details data-surface-picker><details data-surface-group><summary><strong>Core Library</strong></summary>${links}</details></details>`
          + '<nav class="sidebar-nav"><a href="#concept">Concepts</a></nav>'.repeat(2))
      }
      const result = spawnSync(process.execPath, ['scripts/check-sidebar-refs.mjs', directory], {
        cwd: new URL('../..', import.meta.url), encoding: 'utf8',
        env: { ...process.env, LIBTMUX_DOCS_ROOT: `${prefix}/` },
      })
      expect(result.status, result.stderr).toBe(valid ? 0 : 1)
      if (!valid) expect(result.stderr).toContain('is linked but not built')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it.each([
    ['', '/py/reference/server/', true],
    ['/pr-49', '/pr-49/py/reference/server/', true],
    ['/pr-49', '/py/reference/server/', false],
    ['/pr-49', '/pr-50/py/reference/server/', false],
  ] as const)('checks the declared canonical within %j', (prefix, canonical, valid) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-canonical-prefix-'))
    try {
      const page = join(directory, 'py/reference/server')
      mkdirSync(page, { recursive: true })
      writeFileSync(join(page, 'index.html'), `<link rel="canonical" href="https://libtmux.org${canonical}">`)
      const result = spawnSync(process.execPath, ['scripts/check-canonicals.mjs', directory], {
        cwd: new URL('../..', import.meta.url), encoding: 'utf8',
        env: { ...process.env, LIBTMUX_DOCS_ROOT: `${prefix}/` },
      })
      expect(result.status, result.stderr).toBe(valid ? 0 : 1)
      if (!valid) expect(result.stderr).toContain('canonicalise somewhere other than themselves')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('where the shared pages are published', () => {
  it.each(['publish-root', 'publish-tmux'])('signs %s in from the docs environment, as this repository\'s role alone', (name) => {
    const body = job(shell, name)
    expect(body).toMatch(/^ {4}environment: docs$/m)
    expect(body.match(/role-to-assume: .*/g)).toEqual(['role-to-assume: ${{ secrets.LIBTMUX_DOCS_ROLE_ARN }}'])
    expect(new Set(body.match(/^ {10}BUCKET: .*/gm))).toEqual(new Set(['          BUCKET: ${{ secrets.LIBTMUX_DOCS_BUCKET }}']))
  })

  it('publishes from main and its tags, one run at a time', () => {
    expect(shell).toMatch(/^ {4}branches: \[main\]\n {4}tags: \['v\*'\]$/m)
    expect(shell).toMatch(/^concurrency:\n {2}group: deploy-shell\n/m)
  })
})

describe('shell publish', () => {
  // The headers publish-root.sh sets, and the date they last changed. A file
  // skip-unchanged proves unchanged is not uploaded, so a new header reaches
  // it only because an object older than that date is always re-uploaded.
  // Change a header and this fails until the date moves with it.
  const policy = { since: '2026-10-12', cacheControl: [
    'public, max-age=31536000, immutable', 'public, max-age=0, s-maxage=300',
  ] }

  it('re-uploads every object written before the current header policy', () => {
    const headers = [...new Set([...publishRoot.matchAll(/--cache-control "([^"]+)"/g)].map((match) => match[1]))]
    expect(headers, 'publish-root.sh changed a header: move policy.since and PUBLISH_POLICY_SINCE to today').toEqual(policy.cacheControl)
    expect(shell).toContain(`PUBLISH_POLICY_SINCE: '${policy.since}'`)
  })

  it('skips unchanged files before the syncs that would upload them', () => {
    const skip = shell.indexOf('node skip-unchanged.mjs --dir dist')
    expect(skip).toBeGreaterThan(-1)
    expect(skip).toBeLessThan(shell.indexOf('run: bash publish-root.sh'))
    expect(shell).toContain('cp scripts/{publish-root.sh,expire-assets.sh,large-json.sh,skip-unchanged.mjs,aws-config} .')
  })
})

// A job's text, from its key to the next job's.
function job(workflow: string, name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`)
  expect(start, `${name} job`).toBeGreaterThan(-1)
  const end = workflow.slice(start + 1).search(/\n {2}[a-z][a-z-]*:\n/)
  return end === -1 ? workflow.slice(start) : workflow.slice(start, start + 1 + end)
}

// The body of a workflow step's `run: |` block, as bash would receive it.
function stepBody(workflow: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const step = new RegExp(`- name: ${escaped}\\n[\\s\\S]*?        run: (?:\\|\\n((?: {10}[^\\n]*\\n|\\n)*)|(.+)\\n)`).exec(workflow)!
  return (step[1] ?? step[2]).replace(/^ {10}/gm, '')
}

// A JSON file above 10,000,000 bytes leaves CloudFront whole unless the
// object is stored gzip-encoded. A port's tree holds to the same rule as the
// shared pages: such a file never goes through the sync, and goes up once, encoded.
describe('large JSON in a port\'s tree', { timeout: 30_000 }, () => {
  const MUTABLE = 'public, max-age=0, s-maxage=300'
  const IMMUTABLE = 'public, max-age=31536000, immutable'
  const scratch: string[] = []
  afterEach(() => { for (const path of scratch.splice(0)) rmSync(path, { recursive: true, force: true }) })

  function workspace(large: string[], small: string[] = []): string {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-tree-large-json-'))
    scratch.push(directory)
    mkdirSync(join(directory, 'publisher/scripts'), { recursive: true })
    for (const script of ['expire-assets.sh', 'large-json.sh', 'publish-tree.sh']) copyFileSync(new URL(`../../scripts/${script}`, import.meta.url), join(directory, 'publisher/scripts', script))
    for (const path of large) writeSized(join(directory, 'dist', path), CLOUDFRONT_LIMIT + 1)
    for (const path of small) writeSized(join(directory, 'dist', path), 1_000_000)
    writeSized(join(directory, 'dist/at-the-limit.json'), CLOUDFRONT_LIMIT)
    writeSized(join(directory, 'dist/objects-full.inv'), CLOUDFRONT_LIMIT + 355_982)
    writeSized(join(directory, 'dist/index.html'), 1_000)
    writeSized(join(directory, 'dist/_astro/app.js'), 1_000)
    return directory
  }

  function sync(directory: string, prefix: string, cacheControl: string) {
    const result = spawnSync('bash', ['publisher/scripts/publish-tree.sh', 'dist'], {
      cwd: directory, encoding: 'utf8', timeout: 20000,
      env: recordingAws(directory, { BUCKET: 'docs-test', PREFIX: prefix, CACHE_CONTROL: cacheControl, RUNNER_TEMP: directory }),
    })
    expect(result.error, result.stderr).toBeUndefined()
    expect(result.status, result.stderr).toBe(0)
  }

  it('publishes a port\'s catalogs gzip-encoded and keeps them out of the sync', () => {
    const large = ['targets.json', 'reference/data/index.json', '_astro/catalog.json']
    const directory = workspace(large, ['docs.json', 'guides/_astro/more.json'])
    sync(directory, 'py', MUTABLE)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/py', MUTABLE)).toEqual([...large].sort())
    const deleting = recordedCommands(directory).find((args) => args[1] === 'sync' && args.includes('--delete'))!
    expect(deleting).toContain('--delete')
    expect(deleting.filter((arg, index) => deleting[index - 1] === '--exclude' && arg.endsWith('.json')).sort())
      .toEqual(['_astro/catalog.json', 'build-provenance.json', 'reference/data/index.json', 'targets.json'])
    const assetSyncs = recordedCommands(directory).filter((args) => args[1] === 'sync' && args[3].includes('/_astro/'))
    expect(assetSyncs.length).toBeGreaterThan(0)
    expect(assetSyncs.every((args) => !args.includes('--delete') && args.includes(IMMUTABLE))).toBe(true)
  })

  it('uploads the record of a tree after everything it lists', () => {
    const directory = workspace(['targets.json'], ['build-provenance.json'])
    sync(directory, 'go', MUTABLE)
    expect(recordedCommands(directory).at(-1)!.slice(1, 4)).toEqual(['cp', 'dist/build-provenance.json', 's3://docs-test/go/build-provenance.json'])
  })

  it('removes an asset no publish has sent for 30 days, unless this build has it', () => {
    const directory = workspace([], ['api/_astro/view.json'])
    writeFileSync(join(directory, 'aws.old'), 'go/_astro/app.js\ngo/_astro/gone.js\ngo/api/_astro/view.json\n')
    sync(directory, 'go', MUTABLE)
    const commands = recordedCommands(directory)
    expect(removed(commands)).toEqual([['s3://docs-test/go/_astro/', ['gone.js']]])
    // A page that names the file is live until the sync that replaces it ends.
    expect(commands.findIndex((args) => args[1] === 'rm')).toBeGreaterThan(commands.findIndex((args) => args.includes('--delete')))
    const queries = commands.filter((args) => args[0] === 's3api').map((args) => args[args.indexOf('--query') + 1]!)
    const month = Date.now() - 30 * 24 * 60 * 60 * 1000
    for (const query of queries) expect(Math.abs(Date.parse(/LastModified<'([^']+)'/.exec(query)![1]!) - month)).toBeLessThan(2 * 60 * 60 * 1000)
    expect(queries).toHaveLength(2)
  })

  it.each(['', 'None\n'])('removes nothing when the bucket holds no old asset, printed as %j', (listing) => {
    const directory = workspace([])
    writeFileSync(join(directory, 'aws.old'), listing)
    sync(directory, 'go', MUTABLE)
    expect(removed(recordedCommands(directory))).toEqual([])
  })

  it('excludes a catalog whose name holds wildcards or a newline, and nothing else', () => {
    // Unescaped, `[symbol]x.json` would also match `sx.json`, and `a*b?.json` would match `aXXbY.json`.
    const large = ['reference/[symbol]x.json', 'reference/a*b?.json', 'reference/two\nlines.json']
    const directory = workspace(large, ['reference/sx.json', 'reference/aXXbY.json', 'reference/two'])
    sync(directory, 'py', MUTABLE)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/py', MUTABLE)).toEqual([...large].sort())
  })

  it('reads an exclude pattern the way the CLI does', () => {
    expect(excluded('reference/[symbol]x.json', 'reference/sx.json')).toBe(true)
    expect(excluded('reference/[[]symbol[]]x.json', 'reference/sx.json')).toBe(false)
    expect(excluded('reference/[[]symbol[]]x.json', 'reference/[symbol]x.json')).toBe(true)
    expect(excluded('a[*]b[?].json', 'aXXbY.json')).toBe(false)
    expect(excluded('*/_astro/*', 'guides/_astro/more.json')).toBe(true)
  })

  it('publishes nested catalogs, not just those at the top of the tree', () => {
    const large = ['targets.json', 'guides/data/targets.json']
    const directory = workspace(large)
    sync(directory, 'go', MUTABLE)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/go', MUTABLE)).toEqual([...large].sort())
  })

  it('sends a build with none exactly as before', () => {
    const directory = workspace([])
    sync(directory, 'py', MUTABLE)
    expect(recordedCommands(directory).some((args) => args.includes('--content-encoding'))).toBe(false)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/py', MUTABLE)).toEqual([])
  })
})

describe('large JSON publication wiring', () => {
  // publish-root.sh sources two scripts from beside itself. The production
  // job and its dry run use a copy of it with no checkout, so each one has to
  // carry them along.
  it('ships what publish-root.sh sources wherever it is copied', () => {
    expect(publishRoot.match(/^\. .+\/([a-z-]+\.sh)"$/gm)).toHaveLength(2)
    expect(shell.match(/cp scripts\/\{publish-root\.sh,expire-assets\.sh,large-json\.sh,skip-unchanged\.mjs,aws-config\} \./g)).toHaveLength(2)
    expect(shell.match(/^\s+expire-assets\.sh$/gm)).toHaveLength(2)
    const artifact = shell.slice(shell.lastIndexOf('name: publication-tools', shell.indexOf('  check-publish:')), shell.indexOf('  check-publish:'))
    expect(artifact).toMatch(/^\s+publish-root\.sh$/m)
    expect(artifact).toMatch(/^\s+large-json\.sh$/m)
  })

  it('has the docs action and the shell write catalogs through the same library', () => {
    expect(docsAction).toContain('bash "$scripts/publish-tree.sh" "$TREE"')
    expect(publishTree).toContain('large_json_upload "$tree" "s3://$BUCKET/$PREFIX" "$CACHE_CONTROL"')
    expect(publishRoot).toContain('large_json_upload dist "s3://$BUCKET"')
  })
})
