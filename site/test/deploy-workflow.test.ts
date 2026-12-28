import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { afterEach, describe, expect, it } from 'vitest'
import { reviewedCompilers } from '../../packages/api-model/src/languages/lean'
import { LEAN_EXPORTER, LEAN_REVISION } from '../src/lib/lean-revisions'
import { API_MODEL_PORTS, PORTS } from '../src/lib/ports'
import { CLOUDFRONT_LIMIT, excluded, expectLargeJsonGzipped, recordedCommands, recordingAws, writeSized } from './aws-uploads'

const reusable = readFileSync(new URL('../../.github/workflows/reusable-deploy.yml', import.meta.url), 'utf8')
const shell = readFileSync(new URL('../../.github/workflows/deploy-shell.yml', import.meta.url), 'utf8')
const testWorkflow = readFileSync(new URL('../../.github/workflows/test.yml', import.meta.url), 'utf8')
const preview = readFileSync(new URL('../../.github/workflows/preview.yml', import.meta.url), 'utf8')
const previewCleanup = readFileSync(new URL('../../.github/workflows/pr-preview-cleanup.yml', import.meta.url), 'utf8')
const publicationAudit = readFileSync(new URL('../../scripts/test-all.sh', import.meta.url), 'utf8')
const publishRoot = readFileSync(new URL('../../scripts/publish-root.sh', import.meta.url), 'utf8')
const publishTree = readFileSync(new URL('../../scripts/publish-tree.sh', import.meta.url), 'utf8')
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

describe('port publisher contract', () => {
  function validatePrefix(repository: string, port = '', prefix = 'pr-42', env: Record<string, string> = {}) {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-publish-prefix-'))
    try {
      const environment = join(directory, 'env')
      writeFileSync(environment, '')
      const body = /- name: Validate path-prefix[\s\S]*?        run: \|\n((?: {10}[^\n]*\n|\n)*)/.exec(reusable)![1].replace(/^ {10}/gm, '')
      const result = spawnSync('bash', ['-c', body], { encoding: 'utf8', env: {
        ...process.env, GITHUB_REPOSITORY: repository, GITHUB_ENV: environment,
        PREFIX_IN: prefix, PORT_IN: port, VERSION_IN: 'pr-42', KIND_IN: 'pr', ...env,
      } })
      return { ...result, environment: readFileSync(environment, 'utf8') }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }

  it.each([...new Set(PORTS.map((port) => port.repo)), 'libtmux/docs', 'unknown/docs', ''])('rejects an empty port from %s before selecting an artifact or AWS credentials', (repository) => {
    const result = validatePrefix(repository)
    expect(result.status, result.stderr).toBe(1)
    expect(result.stderr).toContain('must supply a port and its publication provenance')
    expect(result.environment).toBe('')
    expect(reusable.indexOf('Validate path-prefix')).toBeLessThan(reusable.indexOf('uses: actions/download-artifact'))
    expect(reusable.indexOf('Validate path-prefix')).toBeLessThan(reusable.indexOf('uses: aws-actions/configure-aws-credentials'))
  })

  it.each(PORTS)('passes $slug through to its required provenance validation', ({ repo, slug }) => {
    const result = validatePrefix(repo, slug, `pr-${slug}-42`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.environment).toBe(`PREFIX=pr-${slug}-42\n`)
  })

  it.each(['powershell', 'julia', 'elixir', 'haskell', 'lean'])('accepts %s latest while rejecting bare and cross-port prefixes', (slug) => {
    const repo = `libtmux/libtmux-${slug}`
    const latest = validatePrefix(repo, slug, `${slug}`, { VERSION_IN: 'latest', KIND_IN: 'trunk' })
    expect(latest.status, latest.stderr).toBe(0)
    expect(latest.environment).toBe(`PREFIX=${slug}\n`)
    for (const prefix of [slug, `pr-${slug}-42/child`, `${slug}/pr-42`, 'pr-go-42', 'pr-42']) {
      const result = validatePrefix(repo, slug, prefix)
      expect(result.status, prefix).toBe(1)
      expect(result.environment).toBe('')
    }
  })

  it('accepts a port root only for that port\'s trunk', () => {
    const at = (prefix: string, version: string, kind: string) => validatePrefix('libtmux/libtmux-go', 'go', prefix, { VERSION_IN: version, KIND_IN: kind })
    expect(at('go', 'latest', 'trunk')).toMatchObject({ status: 0, environment: 'PREFIX=go\n' })
    for (const [prefix, version, kind] of [['go', 'v0.2.0', 'tag'], ['go', 'pr-42', 'pr'], ['go/v0.2.0', 'v0.2.0', 'trunk'], ['ts', 'latest', 'trunk'], ['go/', 'latest', 'trunk'], ['en/' + 'go', 'latest', 'trunk']]) {
      expect(at(prefix, version, kind), `${prefix} ${version}`).toMatchObject({ status: 1, environment: '' })
    }
  })

  it.each(['pr-1\nPROVENANCE_REVIEW_MARKER=1', 'pr-1\rMARKER=1', 'pr-1\n', 'pr-1/other', 'pr-1..2', 'pr-01', 'pr-0', 'pr-1x'])('rejects malformed preview %j without writing environment bytes', (version) => {
    const result = validatePrefix('libtmux/libtmux-go', 'go', `pr-go-${version.slice(3)}`, { VERSION_IN: version })
    expect(result.status, result.stderr).toBe(1)
    expect(result.environment).toBe('')
  })

  it('knows every port', () => {
    expect(reusable.match(/case "\$PORT_IN" in\n\s+([a-z|]+)\) ;;/)?.[1].split('|').sort()).toEqual(PORTS.map((port) => port.slug).sort())
  })

  it('validates a specific artifact before credentials and records the publication only after a successful sync', () => {
    const verify = reusable.indexOf('Verify artifact and build provenance')
    const credentials = reusable.indexOf('uses: aws-actions/configure-aws-credentials')
    const sync = reusable.indexOf("Sync to this call's own prefix")
    const record = reusable.indexOf('Record the publication')
    expect(verify).toBeGreaterThan(0)
    expect(verify).toBeLessThan(credentials)
    expect(credentials).toBeLessThan(sync)
    expect(sync).toBeLessThan(record)
    expect(reusable.slice(sync)).not.toMatch(/continue-on-error|if:.*always\(\)/)
    expect(reusable).toContain('artifact-ids: ${{ steps.descriptor.outputs.artifact-id }}')
    expect(reusable).toContain('skip-decompress: true')
    expect(reusable).toContain('digest-mismatch: error')
    expect(reusable).not.toContain('actions: read')
    expect(reusable).toContain('ref: ${{ job.workflow_sha }}')
    expect(reusable).toContain('"$WORKFLOW_SHA" =~ ^[0-9a-f]{40}$')
  })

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

  it('reproduces the public Lean API before either build reads it', () => {
    const builder = readFileSync(new URL('../../.github/workflows/port-docs.yml', import.meta.url), 'utf8')
    for (const workflow of [builder, testWorkflow]) {
      expect(workflow).toContain('libtmux/libtmux-lean')
      expect(workflow).toMatch(/leanprover\/lean-action@[a-f0-9]{40}/)
      expect(workflow).toContain('LIBTMUX_DOCS_LEAN_EXPORTER_SHA')
      expect(workflow).toContain('LIBTMUX_DOCS_CHECKOUT_LEAN_EXPORTER')
      expect(workflow).toContain('lean --run scripts/Reference.lean')
    }
    expect(builder.indexOf('snapshot "$RUNNER_TEMP/build-inputs.json"')).toBeGreaterThan(-1)
    expect(builder.indexOf('lean --run scripts/Reference.lean')).toBeGreaterThan(builder.indexOf('snapshot "$RUNNER_TEMP/build-inputs.json"'))
    expect(builder.indexOf('lean --run scripts/Reference.lean')).toBeLessThan(builder.lastIndexOf('scripts/build-site.sh'))
    expect(testWorkflow).toContain('ref: ${{ steps.lean-revisions.outputs.library }}')
    expect(testWorkflow).toContain('ref: ${{ steps.lean-revisions.outputs.exporter }}')
    expect(testWorkflow.indexOf('lean --run scripts/Reference.lean')).toBeLessThan(testWorkflow.indexOf('node scripts/stage-port-docs.mjs --from-source'))
    expect(testWorkflow).not.toMatch(/LIBTMUX_DOCS_SKIP_NATIVE_MODEL_PORTS:.*\blean\b/)
  })

  // The compiler LEAN_EXPORTER is built with. The port's own may be newer, and its published reference names that one.
  const reviewedLean = 'leanprover/lean4:v4.37.0'
  const leanPortStep = ['port-docs.yml', 'Check the selected Lean toolchain and exporter', 'port', 'docs-generator'] as const
  const leanIntegratedStep = ['test.yml', 'Check Lean inputs before installing the toolchain', '.port-sources/lean', '.port-sources/lean-exporter'] as const

  /** Run the step itself on two checkouts. `git` answers only for the exporter's commit, `checkedOut`. */
  const acceptsLean = ([file, step, library, exporter]: typeof leanPortStep | typeof leanIntegratedStep, selected: string, exported: string, checkedOut = LEAN_EXPORTER) => {
    const workflow = readFileSync(new URL(`../../.github/workflows/${file}`, import.meta.url), 'utf8')
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-lean-toolchain-'))
    try {
      for (const [checkout, toolchain] of [[library, selected], [exporter, exported]] as const) {
        mkdirSync(join(directory, checkout), { recursive: true })
        writeFileSync(join(directory, checkout, 'lean-toolchain'), `${toolchain}\n`)
      }
      const git = `git() { test "$*" = "-C ${exporter} rev-parse HEAD" && echo "$CHECKED_OUT"; }`
      const result = spawnSync('bash', ['-e', '-c', `${git}\n${stepBody(workflow, step)}`], {
        cwd: directory, encoding: 'utf8', timeout: 5000,
        env: { PATH: process.env.PATH, EXPORTER: LEAN_EXPORTER, CHECKED_OUT: checkedOut, GITHUB_WORKSPACE: directory, GITHUB_ENV: join(directory, 'env') },
      })
      expect(result.error, result.stderr).toBeUndefined()
      return result.status === 0
    } finally { rmSync(directory, { recursive: true, force: true }) }
  }

  it.each([['port build', leanPortStep], ['integrated build', leanIntegratedStep]])('starts the Lean %s only on the exporter\'s compiler', (_name, step) => {
    expect(acceptsLean(step, reviewedLean, reviewedLean)).toBe(true)
    // The compiler of the previous pin, a candidate of the reviewed one and a nightly are all unreviewed.
    for (const other of ['leanprover/lean4:v4.36.0', `${reviewedLean}-rc1`, 'leanprover/lean4:nightly-2026-12-20']) {
      expect(acceptsLean(step, other, other), other).toBe(false)
      expect(acceptsLean(step, reviewedLean, other), `exporter on ${other}`).toBe(false)
    }
  })

  it('starts the Lean port build on every reviewed compiler, though the exporter names an older one', () => {
    for (const version of reviewedCompilers.keys()) {
      expect(acceptsLean(leanPortStep, `leanprover/lean4:v${version}`, reviewedLean), version).toBe(true)
    }
  })

  it('exports the Lean API with the library\'s compiler, not the exporter\'s', () => {
    const builder = readFileSync(new URL('../../.github/workflows/port-docs.yml', import.meta.url), 'utf8')
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-lean-export-'))
    try {
      mkdirSync(join(directory, 'port'))
      writeFileSync(join(directory, 'port/lean-toolchain'), 'leanprover/lean4:v4.99.0\n')
      const result = spawnSync('bash', ['-e', '-c', `lean() { printf '%s\\n' "$ELAN_TOOLCHAIN" "$@"; }\n${stepBody(builder, 'Extract public Lean declarations and check the guides')}`], {
        cwd: directory, encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH, GITHUB_WORKSPACE: directory },
      })
      expect(result.stdout.trim().split('\n'), result.stderr).toEqual([
        'leanprover/lean4:v4.99.0', '--run', 'scripts/Reference.lean', join(directory, 'port'),
      ])
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('starts the Lean port build only with the reviewed exporter, whatever its toolchain', () => {
    // The library's own commit has the same toolchain, so only the revision tells the two checkouts apart.
    for (const other of [LEAN_REVISION, '']) expect(acceptsLean(leanPortStep, reviewedLean, reviewedLean, other), other).toBe(false)
  })

  it('stages every source-bound native guide before the publication audit checks backlinks', () => {
    sourceCheckoutContract(testWorkflow)
    expect(testWorkflow).toContain('node scripts/stage-port-docs.mjs --from-source')
    const stage = testWorkflow.slice(testWorkflow.indexOf('- name: Stage integrated source guides'), testWorkflow.indexOf('- name: test-all'))
    const audit = testWorkflow.slice(testWorkflow.indexOf('- name: test-all'), testWorkflow.indexOf('- name: Upload audited preview'))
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

  it('assembles previews from the integrated source guide inputs', () => {
    sourceCheckoutContract(testWorkflow)
    expect(testWorkflow).toContain('pnpm test:publication --preview "$PREVIEW_PREFIX"')
    expect(publicationAudit).toContain('LIBTMUX_DOCS_VERSION_KIND=pr ./scripts/build-site.sh')
    expect(publicationAudit.indexOf("step 'unit tests'")).toBeLessThan(publicationAudit.indexOf("step 'build'"))
    expect(shell).not.toMatch(/^  (pull_request|build-preview|publish-preview|check-publish-preview):/m)
  })

  it('deletes a preview when its pull request closes, when its time is up, or on request', () => {
    const code = previewCleanup.replace(/^\s*#.*$/gm, '')
    expect(code).toMatch(/^on:\n  pull_request:\n    types: \[closed\]\n  schedule:\n    - cron: '[^']+'\n  workflow_dispatch:\n/m)
    expect(code).not.toMatch(/pull_request_target|workflow_run/)
    // The scripts come from the default branch, never from the pull request that closed.
    expect(code.match(/uses: actions\/checkout@/g)).toHaveLength(2)
    expect(code.match(/ref: \$\{\{ github\.event\.repository\.default_branch \}\}/g)).toHaveLength(2)
    // A fork never gets a preview, and its run gets no credentials.
    const remove = job(previewCleanup, 'delete')
    expect(remove).toContain('github.event.pull_request.head.repo.full_name == github.repository')
    expect(job(previewCleanup, 'find')).toContain("if: github.event_name == 'schedule'")
    expect(code.match(/environment: docs-preview-cleanup$/gm)).toHaveLength(2)
    expect(remove).toContain('group: site-preview-${{ matrix.pr }}')
    expect(remove).toContain("FORCE: ${{ github.event_name == 'workflow_dispatch' }}")
    expect(remove).toContain('node scripts/site-preview.mjs clean')
  })

  it('audits and dry-runs a pull request\'s preview without publishing it', () => {
    const audit = job(testWorkflow, 'test')
    const check = job(testWorkflow, 'check-publish-preview')
    expect(audit.indexOf('name: test-all')).toBeLessThan(audit.indexOf('name: Upload audited preview'))
    expect(audit).toContain('preview-artifact-id: ${{ steps.preview-artifact.outputs.artifact-id }}')
    expect(check).toContain('needs: test')
    expect(check).toContain('artifact-ids: ${{ needs.test.outputs.preview-artifact-id }}')
    expect(check).toContain('digest-mismatch: error')
    expect(testWorkflow).toContain("format('deploy-shell-pr-{0}', github.event.pull_request.number)")
    // No job of this workflow may reach AWS, so a pull request cannot upload anything.
    const code = testWorkflow.replace(/^\s*#.*$/gm, '')
    expect(code).not.toMatch(/id-token:|secrets\.|environment:|configure-aws-credentials|reusable-deploy\.yml|run-id:|github-token:/)
    expect(audit + check + job(testWorkflow, 'browser-matrix')).not.toMatch(/continue-on-error|always\(\)/)
    expect(testWorkflow + shell).not.toMatch(/pull_request_target:|workflow_run:/)
  })

  it('publishes a preview only when a maintainer starts it, from the audited build', () => {
    const code = preview.replace(/^\s*#.*$/gm, '')
    expect(/^on:\n((?: .*\n|\n)+)/m.exec(code)![1].match(/^ {2}\w+/gm)).toEqual(['  workflow_dispatch'])
    // The role check runs in a job that cannot reach AWS, and the upload waits for it.
    const request = job(preview, 'request')
    expect(request).toContain('node scripts/site-preview.mjs request')
    expect(request).not.toMatch(/id-token|secrets\.|environment:/)
    const publish = job(preview, 'publish')
    expect(publish).toMatch(/^ {4}needs: request$/m)
    expect(publish).toContain('name: docs-preview')
    expect(publish).toContain('group: site-preview-${{ inputs.pr }}')
    expect(publish).toContain('artifact-ids: ${{ needs.request.outputs.artifact-id }}')
    expect(publish).toContain('run-id: ${{ needs.request.outputs.run-id }}')
    expect(publish).toContain('digest-mismatch: error')
    expect(publish.indexOf('site-preview.mjs current')).toBeGreaterThan(publish.indexOf('download-artifact@'))
    expect(publish.indexOf('site-preview.mjs current')).toBeLessThan(publish.indexOf('configure-aws-credentials@'))
    expect(code).not.toMatch(/continue-on-error|always\(\)/)
    // Inputs reach a script through its environment, never as its text.
    for (const [, body] of code.matchAll(/run: \|\n((?: {10}[^\n]*\n|\n)*)/g)) expect(body).not.toContain('${{')
    // The build must outlive the longest wait for someone to ask for it.
    expect(job(testWorkflow, 'test')).toMatch(/name: preview-dist\n[\s\S]*?retention-days: 7\n/)
  })

  it('uploads a preview\'s expiry before its pages, inside its own folder', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-preview-upload-'))
    try {
      cpSync(new URL('../../scripts/large-json.sh', import.meta.url), join(directory, 'scripts/large-json.sh'), { recursive: true })
      writeFileSync(join(directory, 'scripts/site-preview.mjs'), `console.log('emptied', process.argv[2], process.env.PR)`)
      writeSized(join(directory, 'dist/index.html'), 1_000)
      writeSized(join(directory, 'dist/targets.json'), CLOUDFRONT_LIMIT + 1)
      const result = spawnSync('bash', ['-c', stepBody(preview, 'Upload the preview')], {
        cwd: directory, encoding: 'utf8', timeout: 20_000, env: recordingAws(directory, {
          BUCKET: 'docs-test', PR: '42', HEAD: 'b'.repeat(40), RUN_ID: '7', EXPIRES: '1800000000', RUNNER_TEMP: directory,
        }),
      })
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain('emptied empty 42')
      const calls = recordedCommands(directory).filter((args) => args[0] === 's3')
      const written = calls.map((args) => args.find((value) => value.startsWith('s3://'))!)
      expect(written[0]).toBe('s3://docs-test/pr-42/_preview/expires-1800000000.json')
      expect(written.length).toBeGreaterThan(2)
      expect(written.every((key) => key.startsWith('s3://docs-test/pr-42/'))).toBe(true)
      expect(calls.every((args) => args.includes('public, max-age=0, s-maxage=300'))).toBe(true)
      expect(JSON.parse(readFileSync(join(directory, 'expires.json'), 'utf8'))).toEqual({
        pullRequest: 42, head: 'b'.repeat(40), run: 7, expires: '2027-01-15T08:00:00Z',
      })
      expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/pr-42', 'public, max-age=0, s-maxage=300')).toEqual(['targets.json'])
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('retains fresh production root renders before output checks on preview audits', () => {
    expect(publicationAudit).toContain("step 'production root renders'")
    expect(publicationAudit).toMatch(/LIBTMUX_DOCS_OUT_DIR="\$LIBTMUX_DOCS_TEST_PRODUCTION_SITE" LIBTMUX_DOCS_ROOT=\/ \\\n\s+\.\/scripts\/build-site\.sh --part root --ports ruby /)
    expect(publicationAudit.indexOf("step 'production root renders'")).toBeLessThan(publicationAudit.indexOf("step 'output tests'"))
    expect(publicationAudit).toContain("echo 'missing production root render'")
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

describe('preview publisher check', () => {
  // The job has a partial checkout, so a script that starts to read another folder fails only there.
  it('exercises the shared publisher with the files its checkout holds', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-check-publish-preview-'))
    try {
      const check = job(testWorkflow, 'check-publish-preview')
      const folders = /sparse-checkout: \|\n((?: {12}\S+\n)+)/.exec(check)![1].trim().split(/\s+/)
      for (const folder of folders) cpSync(new URL(`../../${folder}`, import.meta.url), join(directory, folder), { recursive: true })
      for (const path of ['', 'guides', 'go', 'ts/guides', 'tmux', 'tmux/latest', 'tmux/3.7c']) {
        mkdirSync(join(directory, '_site', path), { recursive: true })
        writeFileSync(join(directory, '_site', path, 'index.html'), path)
      }
      const result = spawnSync('bash', ['-c', stepBody(testWorkflow, 'Exercise the publisher against the preview assembly')], {
        cwd: directory, encoding: 'utf8', timeout: 20_000, env: { PATH: process.env.PATH, BUCKET: 'reproduction' },
      })
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain('aws s3 sync dist/guides/ s3://reproduction/guides/')
      expect(result.stdout).toContain('aws s3 cp dist/index.html s3://reproduction/index.html')
      expect(result.stdout).not.toMatch(/s3:\/\/reproduction\/(?:go|ts|tmux\/latest|tmux\/3\.7c)\//)
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })
})

describe('where the shared pages are published', () => {
  const production = 'arn:aws:iam::123456789012:role/libtmux-org-root-publisher'

  it.each([
    ['main', 'publish-root', production, 'live-bucket'],
    ['main', 'publish-tmux', production, 'live-bucket'],
    ['docs-action', 'publish-root', 'arn:aws:iam::123456789012:role/libtmux-org-dev-root-publisher', 's3.dev.libtmux.org'],
    ['docs-action', 'publish-tmux', 'arn:aws:iam::123456789012:role/libtmux-org-dev-root-publisher', 's3.dev.libtmux.org'],
  ])('sends %s\'s %s to its own bucket, with that bucket\'s role', (branch, name, role, bucket) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-shell-target-'))
    try {
      const result = spawnSync('bash', ['-euo', 'pipefail', '-c', stepBody(job(shell, name), 'Choose the bucket and its role')], {
        encoding: 'utf8', timeout: 5000, env: { PATH: process.env.PATH, GITHUB_REF: `refs/heads/${branch}`, GITHUB_OUTPUT: join(directory, 'output'), ROLE: production, BUCKET: 'live-bucket' },
      })
      expect(result.status, result.stderr).toBe(0)
      expect(readFileSync(join(directory, 'output'), 'utf8')).toBe(`role=${role}\nbucket=${bucket}\n`)
      expect(result.stdout.replaceAll('::add-mask::123456789012', '')).not.toContain('123456789012')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('reads and writes no address of the live site on the test branch', () => {
    expect(shell).toContain("LIBTMUX_DOCS_SITE: https://${{ github.ref == 'refs/heads/docs-action' && 'dev.libtmux.org' || 'libtmux.org' }}")
    expect(shell.replaceAll(/^ *#.*$/gm, '')).not.toContain('https://libtmux.org')
    expect(shell.match(/secrets\.LIBTMUX_DOCS_(?:ROLE_ARN|BUCKET)/g), 'only the steps that choose read them').toHaveLength(4)
    expect(stepText(shell, 'Invalidate the entry points')).toContain("if: github.ref != 'refs/heads/docs-action'")
  })

  it('needs approval for the live site alone, and never makes one site wait for the other', () => {
    for (const name of ['publish-root', 'publish-tmux']) {
      expect(job(shell, name)).toContain("environment: ${{ github.ref != 'refs/heads/docs-action' && 'docs' || '' }}")
    }
    expect(shell).toContain("group: deploy-shell${{ github.ref == 'refs/heads/docs-action' && '-test' || '' }}")
  })

  it.each([['publish-root', 'dist'], ['publish-tmux', 'dist']])('gives Cloudflare\'s test site the files of %s, after Amazon\'s', (name) => {
    const body = job(shell, name), step = stepText(body, 'Publish them to the Cloudflare test site')
    expect(step).toContain("if: github.ref == 'refs/heads/docs-action'")
    expect(step).toContain('publisher/scripts/publish-cloudflare.mjs --shared libtmux-org-cf-dev dist')
    expect(body.indexOf('bash publish-root.sh')).toBeLessThan(body.indexOf(step))
    expect(shell.match(/secrets\.CLOUDFLARE_API_TOKEN/g)).toHaveLength(2)
  })

  it('gives Cloudflare the same tmux folders as Amazon, and no other page of that build', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-shell-cloudflare-'))
    try {
      writeFileSync(join(directory, 'shell-paths.json'), JSON.stringify({ schema: 1, ports: ['go'], tmux: ['_astro', 'latest', '3.7c'] }))
      for (const [name, body] of [['curl', ':'], ['node', 'printf "%s\\n" "$@"']]) writeFileSync(join(directory, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
      const result = spawnSync('bash', ['-c', stepBody(job(shell, 'publish-tmux'), 'Publish them to the Cloudflare test site')], {
        cwd: directory, encoding: 'utf8', timeout: 5000, env: { PATH: `${directory}:${process.env.PATH}`, LIBTMUX_DOCS_SITE: 'https://dev.libtmux.org' },
      })
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout.split('\n').filter((line) => line.startsWith('--only'))).toEqual(['--only=tmux/_astro', '--only=tmux/latest', '--only=tmux/3.7c'])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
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
    expect(shell).toContain('cp scripts/{publish-root.sh,large-json.sh,skip-unchanged.mjs,aws-config} .')
  })
})

// A job's text, from its key to the next job's.
function job(workflow: string, name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`)
  expect(start, `${name} job`).toBeGreaterThan(-1)
  const end = workflow.slice(start + 1).search(/\n {2}[a-z][a-z-]*:\n/)
  return end === -1 ? workflow.slice(start) : workflow.slice(start, start + 1 + end)
}

// A step's text, from its name to the next step or job.
function stepText(workflow: string, name: string): string {
  const start = workflow.indexOf(`- name: ${name}\n`)
  expect(start, `the step '${name}'`).toBeGreaterThan(-1)
  const end = workflow.slice(start + 1).search(/\n {6}- |\n {2}[a-z#]/)
  return end === -1 ? workflow.slice(start) : workflow.slice(start, start + 1 + end)
}

// The body of a workflow step's `run: |` block, as bash would receive it.
function stepBody(workflow: string, name: string): string {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const step = new RegExp(`- name: ${escaped}\\n[\\s\\S]*?        run: (?:\\|\\n((?: {10}[^\\n]*\\n|\\n)*)|(.+)\\n)`).exec(workflow)!
  return (step[1] ?? step[2]).replace(/^ {10}/gm, '')
}

// A JSON file above 10,000,000 bytes leaves CloudFront whole unless the
// object is stored gzip-encoded. The reusable publisher writes every port's
// tree and every pull request preview, so it holds to the same rule as the
// shell: such a file never goes through the sync, and goes up once, encoded.
describe('large JSON in the reusable publisher', { timeout: 30_000 }, () => {
  const MUTABLE = 'public, max-age=0, s-maxage=300'
  const IMMUTABLE = 'public, max-age=31536000, immutable'
  const scratch: string[] = []
  afterEach(() => { for (const path of scratch.splice(0)) rmSync(path, { recursive: true, force: true }) })

  function workspace(large: string[], small: string[] = []): string {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-reusable-large-json-'))
    scratch.push(directory)
    mkdirSync(join(directory, 'publisher/scripts'), { recursive: true })
    for (const script of ['large-json.sh', 'publish-tree.sh']) copyFileSync(new URL(`../../scripts/${script}`, import.meta.url), join(directory, 'publisher/scripts', script))
    for (const path of large) writeSized(join(directory, 'dist', path), CLOUDFRONT_LIMIT + 1)
    for (const path of small) writeSized(join(directory, 'dist', path), 1_000_000)
    writeSized(join(directory, 'dist/at-the-limit.json'), CLOUDFRONT_LIMIT)
    writeSized(join(directory, 'dist/objects-full.inv'), CLOUDFRONT_LIMIT + 355_982)
    writeSized(join(directory, 'dist/index.html'), 1_000)
    writeSized(join(directory, 'dist/_astro/app.js'), 1_000)
    return directory
  }

  function sync(directory: string, prefix: string, cacheControl: string) {
    const result = spawnSync('bash', ['-c', stepBody(reusable, "Sync to this call's own prefix")], {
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

  it('publishes a preview\'s nested catalogs, not just those at its top', () => {
    const large = ['targets.json', 'tmux/3.7c/targets.json']
    const directory = workspace(large)
    sync(directory, 'pr-42', MUTABLE)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/pr-42', MUTABLE)).toEqual([...large].sort())
  })

  it('sends a build with none exactly as before', () => {
    const directory = workspace([])
    sync(directory, 'py', MUTABLE)
    expect(recordedCommands(directory).some((args) => args.includes('--content-encoding'))).toBe(false)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/py', MUTABLE)).toEqual([])
  })

  it('fetches the scripts for every call, a preview included', () => {
    // The step that checks out the publisher is not conditional on a port.
    const path = reusable.indexOf('path: publisher')
    const checkout = reusable.slice(reusable.lastIndexOf('\n      - ', path), path)
    expect(checkout).toContain('actions/checkout')
    expect(checkout).not.toMatch(/\bif:/)
  })
})

describe('large JSON publication wiring', () => {
  // publish-root.sh sources large-json.sh from beside itself. The production
  // job and both dry runs run a copy of it with no checkout, so each one has
  // to carry the library along.
  it('ships large-json.sh wherever publish-root.sh is copied', () => {
    expect(publishRoot).toContain('large-json.sh')
    expect(shell.match(/cp scripts\/\{publish-root\.sh,large-json\.sh,skip-unchanged\.mjs,aws-config\} \./g)).toHaveLength(2)
    expect(testWorkflow).toContain('cp scripts/large-json.sh large-json.sh')
    const artifact = shell.slice(shell.lastIndexOf('name: publication-tools', shell.indexOf('  check-publish:')), shell.indexOf('  check-publish:'))
    expect(artifact).toMatch(/^\s+publish-root\.sh$/m)
    expect(artifact).toMatch(/^\s+large-json\.sh$/m)
  })

  it('has the reusable publisher and the shell write catalogs through the same library', () => {
    expect(reusable).toContain('bash publisher/scripts/publish-tree.sh dist')
    expect(publishTree).toContain('large_json_upload "$tree" "s3://$BUCKET/$PREFIX" "$CACHE_CONTROL"')
    expect(publishRoot).toContain('large_json_upload dist "s3://$BUCKET"')
  })
})

const testedHead = 'b'.repeat(40)
const testedMerge = 'a'.repeat(40)
const currentPullRequest = {
  number: 42, state: 'open',
  head: { repo: { full_name: 'libtmux/libtmux-powershell' }, sha: testedHead },
  merge_commit_sha: testedMerge,
}

function requireCurrentPullRequest(response: unknown, env: Record<string, string> = {}, apiStatus = 0) {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-current-pr-'))
  try {
    const calls = join(directory, 'calls')
    writeFileSync(calls, '')
    mkdirSync(join(directory, 'publication'))
    writeFileSync(join(directory, 'publication/publication.json'), JSON.stringify({ sourceSha: env.ARTIFACT_SOURCE_SHA ?? testedMerge }))
    writeFileSync(join(directory, 'response'), typeof response === 'string' ? response : JSON.stringify(response))
    writeFileSync(join(directory, 'gh'), `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.CALLS, JSON.stringify(args) + '\\n')
if (JSON.stringify(args) !== JSON.stringify(['api', '--method', 'GET', 'repos/' + process.env.REPOSITORY + '/pulls/' + process.env.PR])) process.exit(99)
if (Number(process.env.API_STATUS)) process.exit(Number(process.env.API_STATUS))
process.stdout.write(fs.readFileSync(process.env.RESPONSE))
`, { mode: 0o755 })
    const body = /- name: Require current tested pull request[\s\S]*?        run: \|\n((?: {10}[^\n]*\n|\n)*)/.exec(reusable)![1].replace(/^ {10}/gm, '')
    const result = spawnSync('bash', ['-c', body], {
      encoding: 'utf8', timeout: 10000, cwd: directory, env: {
        ...process.env, PATH: `${directory}:${process.env.PATH}`, CALLS: calls,
        RESPONSE: join(directory, 'response'), API_STATUS: String(apiStatus),
        EVENT: 'pull_request', REPOSITORY: 'libtmux/libtmux-powershell', PR: '42',
        PORT: 'powershell', VERSION: 'pr-42', EXPECTED_HEAD: testedHead, TESTED_MERGE: testedMerge, ...env,
      },
    })
    expect(result.error, result.stderr).toBeUndefined()
    return { ...result, calls: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

describe('current PR publication guard', () => {
  it('checks inside the actual publisher before AWS access on every opted-in preview attempt', () => {
    expect(reusable).toContain('      require-current-pr:')
    expect(reusable).toMatch(/      require-current-pr:[\s\S]*?type: boolean\n        default: false/)
    const start = reusable.indexOf('      - name: Require current tested pull request')
    const aws = reusable.indexOf('      - uses: aws-actions/configure-aws-credentials')
    expect(start).toBeGreaterThan(reusable.indexOf('      - name: Verify artifact and build provenance'))
    expect(start).toBeLessThan(aws)
    const check = reusable.slice(start, aws)
    expect(check).toContain("inputs.version-kind == 'pr' &&")
    expect(check).toContain("(inputs.require-current-pr || (github.event_name == 'workflow_dispatch' && inputs.port == 'lua'))")
    expect(check).toContain('TESTED_MERGE: ${{ github.sha }}')
    expect(check).toContain('EXPECTED_HEAD: ${{ github.event.pull_request.head.sha }}')
    expect(check).toContain('GH_TOKEN: ${{ github.token }}')
    expect(check).not.toMatch(/needs\.|GITHUB_OUTPUT|continue-on-error/)
    // Default success() must stop all later AWS steps after a failed check.
    expect(reusable.slice(start)).not.toMatch(/always\(\)|!cancelled\(\)|continue-on-error/)
  })

  it.each(['powershell', 'julia', 'elixir'])('allows the current tested same-repository %s preview', (port) => {
    const repo = `libtmux/libtmux-${port}`
    const result = requireCurrentPullRequest({ ...currentPullRequest, head: { repo: { full_name: repo }, sha: testedHead } }, { PORT: port, REPOSITORY: repo })
    expect(result.status, result.stderr).toBe(0)
    expect(result.calls).toEqual([['api', '--method', 'GET', `repos/${repo}/pulls/42`]])
  })

  it.each([
    ['closed PR', { ...currentPullRequest, state: 'closed' }],
    ['fork head', { ...currentPullRequest, head: { repo: { full_name: 'other/fork' }, sha: testedHead } }],
    ['new head', { ...currentPullRequest, head: { ...currentPullRequest.head, sha: 'c'.repeat(40) } }],
    ['new merge', { ...currentPullRequest, merge_commit_sha: 'd'.repeat(40) }],
    ['pending merge', { ...currentPullRequest, merge_commit_sha: null }],
    ['wrong PR', { ...currentPullRequest, number: 43 }],
    ['string PR', { ...currentPullRequest, number: '42' }],
    ['missing head', { ...currentPullRequest, head: null }],
    ['empty response', ''],
    ['malformed JSON', 'not json'],
    ['null JSON', null],
    ['array JSON', [currentPullRequest]],
    ['multiple JSON responses', `${JSON.stringify(currentPullRequest)}\n${JSON.stringify(currentPullRequest)}`],
  ])('fails before AWS for %s', (_name, response) => {
    const result = requireCurrentPullRequest(response)
    expect(result.status, result.stderr).not.toBe(0)
    expect(result.calls).toHaveLength(1)
  })

  it('fails closed on API errors', () => {
    expect(requireCurrentPullRequest(currentPullRequest, {}, 31).status).toBe(31)
  })

  it.each<Record<string, string>>([
    { EVENT: 'workflow_dispatch' }, { EVENT: 'pull_request_target' }, { PORT: '' },
    { PR: '' }, { PR: '0' }, { PR: '../42' }, { VERSION: 'pr-43' },
    { EXPECTED_HEAD: '' }, { TESTED_MERGE: '' }, { ARTIFACT_SOURCE_SHA: 'c'.repeat(40) },
  ])('rejects invalid tested identity before API access: %j', (env) => {
    const result = requireCurrentPullRequest(currentPullRequest, env)
    expect(result.status).toBe(1)
    expect(result.calls).toEqual([])
  })

  it.each(['failed-jobs', 'specific-publish-job', 'reusable-publisher-child-job'])('rechecks current state on %s reruns with cached successful upstream outputs', () => {
    expect(requireCurrentPullRequest(currentPullRequest, { GITHUB_RUN_ATTEMPT: '1' }).status).toBe(0)
    // Build/provenance may legitimately reuse attempt 1. This same-job gate
    // still executes after cleanup, even without a new upstream job output.
    const rerun = requireCurrentPullRequest({ ...currentPullRequest, state: 'closed' }, { GITHUB_RUN_ATTEMPT: '2' })
    expect(rerun.status).toBe(1)
    expect(rerun.calls).toHaveLength(1)
  })
})
