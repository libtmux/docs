import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { gzipSync } from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import lean from '../src/data/api/lean.json'
import { reviewedCompilers } from '../../packages/api-model/src/languages/lean'
import { LEAN_EXPORTER, LEAN_REVISION } from '../src/lib/lean-revisions'
import { API_MODEL_PORTS, PORTS } from '../src/lib/ports'
import { CLOUDFRONT_LIMIT, excluded, expectLargeJsonGzipped, recordedCommands, recordingAws, writeSized } from './aws-uploads'

const reusable = readFileSync(new URL('../../.github/workflows/reusable-deploy.yml', import.meta.url), 'utf8')
const shell = readFileSync(new URL('../../.github/workflows/deploy-shell.yml', import.meta.url), 'utf8')
const testWorkflow = readFileSync(new URL('../../.github/workflows/test.yml', import.meta.url), 'utf8')
const previewCleanup = readFileSync(new URL('../../.github/workflows/pr-preview-cleanup.yml', import.meta.url), 'utf8')
const publicationAudit = readFileSync(new URL('../../scripts/test-all.sh', import.meta.url), 'utf8')
const publishRoot = readFileSync(new URL('../../scripts/publish-root.sh', import.meta.url), 'utf8')
const sourceGuidePorts = ['ruby', 'lua', 'powershell', 'julia', 'elixir', 'ocaml', 'haskell', 'perl', 'lisp', 'erlang', 'raku']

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

interface ManifestResponse {
  operation: 'get-object' | 'put-object'
  document?: unknown
  etag?: string
  error?: string
  status?: number
}

const publication = {
  build: { url: '/en/go/next/build-provenance.json', sha256: 'a'.repeat(64) },
  artifact: { id: 17, name: 'docs-go-next', sha256: 'b'.repeat(64) },
  run: { url: 'https://github.com/libtmux/libtmux-go/actions/runs/42', attempt: 1 },
  publisher: { repository: 'libtmux/docs', sha: 'c'.repeat(40) },
  destination: { prefix: 'en/go/next/', url: 'https://libtmux.org/en/go/next/' },
}

function publishManifest(responses: ManifestResponse[], env: Record<string, string> = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-manifest-publish-'))
  try {
    const calls = join(directory, 'calls.jsonl')
    writeFileSync(calls, '')
    writeFileSync(join(directory, 'publication-receipt.json'), JSON.stringify(publication))
    writeFileSync(join(directory, 'summary'), '')
    writeFileSync(join(directory, 'responses.json'), JSON.stringify(responses))
    writeFileSync(join(directory, 'aws'), `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
const calls = fs.readFileSync(process.env.CALLS, 'utf8').trim().split('\\n').filter(Boolean)
const response = JSON.parse(fs.readFileSync(process.env.RESPONSES, 'utf8'))[calls.length]
const call = { args }
if (args[1] === 'put-object') call.document = JSON.parse(fs.readFileSync(args[args.indexOf('--body') + 1], 'utf8'))
fs.appendFileSync(process.env.CALLS, JSON.stringify(call) + '\\n')
if (!response || args[0] !== 's3api' || args[1] !== response.operation) {
  console.error('Unexpected AWS operation: ' + args.join(' '))
  process.exit(90)
}
if (response.error) {
  console.error(response.error)
  process.exit(response.status)
}
if (args[1] === 'get-object') {
  fs.writeFileSync(args.at(-1), JSON.stringify(response.document))
  console.log(response.etag)
}
`, { mode: 0o755 })
    const body = /- name: Upsert manifest\/<port>\.json[\s\S]*?        run: \|\n((?: {10}[^\n]*\n|\n)*)/.exec(reusable)![1]
      .replace(/^ {10}/gm, '')
    const result = spawnSync('bash', ['-c', body], {
      encoding: 'utf8', timeout: 10000, env: {
        ...process.env, PATH: `${directory}:${process.env.PATH}`, RUNNER_TEMP: directory,
        CALLS: calls, RESPONSES: join(directory, 'responses.json'), BUCKET: 'docs-test',
        PORT: 'go', SLUG: 'next', KIND: 'alias', LABEL: 'Next', IS_DEFAULT: 'true', RESOLVES_TO: 'v2',
        GITHUB_STEP_SUMMARY: join(directory, 'summary'), PREFIX: 'en/go/next', ...env,
      },
    })
    expect(result.error, result.stderr).toBeUndefined()
    return {
      ...result,
      summary: readFileSync(join(directory, 'summary'), 'utf8'),
      calls: readFileSync(calls, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line)) as {
        args: string[]
        document?: { ports: Record<string, { slug: string; publication?: typeof publication & { operation: string } }[]>; defaultVersion: Record<string, string> }
      }[],
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

function existingManifest(slugs: string[]) {
  return {
    schema: 1,
    ports: { go: slugs.map((slug) => ({ slug, label: slug, kind: 'tag', supported: true })) },
    defaultVersion: { go: slugs[0] },
  }
}

function manifestError(operation: ManifestResponse['operation'], code: string, status = 254, prefix = ''): ManifestResponse {
  const name = operation === 'get-object' ? 'GetObject' : 'PutObject'
  return { operation, error: `${prefix}An error occurred (${code}) when calling the ${name} operation: request failed`, status }
}

describe('port manifest publication', () => {
  it.each([
    manifestError('get-object', '403'),
    manifestError('get-object', 'SlowDown'),
    manifestError('get-object', '403', 254, 'aws: [ERROR]: '),
    manifestError('get-object', 'AccessDenied', 254, 'aws: [ERROR]: '),
    manifestError('get-object', 'SlowDown', 254, 'aws: [ERROR]: '),
    manifestError('get-object', 'NoSuchKey', 254, 'Unexpected error: '),
    { operation: 'get-object', error: 'Could not connect to the endpoint URL: https://docs-test.s3.amazonaws.com', status: 255 },
  ] satisfies ManifestResponse[])('reports a failed read without writing: $error', (response) => {
    const result = publishManifest([response])
    expect(result.status, result.stderr).toBe(response.status)
    expect(result.stderr).toContain('::error::could not read manifest/go.json')
    expect(result.stderr).toContain(response.error)
    expect(result.calls.map(({ args }) => args[1])).toEqual(['get-object'])
  })

  it.each(['404', 'NoSuchKey'].flatMap((code) => ['', 'aws: [ERROR]: '].map((prefix) => ({ code, prefix }))))(
    'creates a missing manifest after $prefix$code with a conditional first write', ({ code, prefix }) => {
      const result = publishManifest([manifestError('get-object', code, 254, prefix), { operation: 'put-object' }])
      expect(result.status, result.stderr).toBe(0)
      expect(result.calls[1].args.slice(-2)).toEqual(['--if-none-match', '*'])
      expect(result.calls[1].document).toEqual({
        schema: 1, ports: { go: [{ slug: 'next', label: 'Next', kind: 'alias', supported: true, resolvesTo: 'v2', publication: { ...publication, operation: 'published' } }] },
        defaultVersion: { go: 'next' },
      })
    },
  )

  it('merges an existing document using the ETag returned with its bytes', () => {
    const result = publishManifest([
      { operation: 'get-object', document: existingManifest(['v1']), etag: '"first"' },
      { operation: 'put-object' },
    ])
    expect(result.status, result.stderr).toBe(0)
    expect(result.calls.map(({ args }) => args[1])).toEqual(['get-object', 'put-object'])
    expect(result.calls[0].args).toContain('ETag')
    expect(result.calls[1].args.slice(-2)).toEqual(['--if-match', '"first"'])
    expect(result.calls[1].document?.ports.go.map(({ slug }) => slug)).toEqual(['v1', 'next'])
  })

  it.each(['existing', 'missing'])('re-reads after a conditional write loses the race on an %s manifest', (mode) => {
    const result = publishManifest([
      mode === 'existing'
        ? { operation: 'get-object', document: existingManifest(['v1']), etag: '"first"' }
        : manifestError('get-object', 'NoSuchKey'),
      manifestError('put-object', 'PreconditionFailed'),
      { operation: 'get-object', document: existingManifest(['v1', 'v2']), etag: '"second"' },
      { operation: 'put-object' },
    ])
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toContain('manifest write raced on attempt 1')
    expect(result.calls.map(({ args }) => args[1])).toEqual(['get-object', 'put-object', 'get-object', 'put-object'])
    expect(result.calls[3].args.slice(-2)).toEqual(['--if-match', '"second"'])
    expect(result.calls[3].document?.ports.go.map(({ slug }) => slug)).toEqual(['v1', 'v2', 'next'])
  })

  it('reports a failed read during a retry without writing stale content', () => {
    const failure = manifestError('get-object', 'SlowDown')
    const result = publishManifest([
      { operation: 'get-object', document: existingManifest(['v1']), etag: '"first"' },
      manifestError('put-object', '412'), failure,
    ])
    expect(result.status, result.stderr).toBe(failure.status)
    expect(result.stderr).toContain(failure.error)
    expect(result.calls.map(({ args }) => args[1])).toEqual(['get-object', 'put-object', 'get-object'])
  })

  it('reports non-conflict write errors without retrying', () => {
    const failure = manifestError('put-object', 'AccessDenied')
    const result = publishManifest([
      { operation: 'get-object', document: existingManifest(['v1']), etag: '"first"' }, failure,
    ])
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(failure.error)
    expect(result.calls).toHaveLength(2)
    expect(result.summary).toBe('')
  })

  it('preserves the original receipt only for identical immutable bytes', () => {
    const original = { ...publication, operation: 'published', artifact: { ...publication.artifact, id: 9 } }
    const document = { schema: 1, ports: { go: [{ slug: 'next', publication: original }] }, defaultVersion: { go: 'next' } }
    const responses: ManifestResponse[] = [{ operation: 'get-object', document, etag: '"old"' }, { operation: 'put-object' }]
    const immutable = publishManifest(responses, { KIND: 'tag', SKIP_SYNC: 'true' })
    expect(immutable.status, immutable.stderr).toBe(0)
    expect(immutable.calls[1].document?.ports.go[0].publication).toEqual(original)
    expect(immutable.summary).toContain('original receipt was preserved')
    const mutable = publishManifest(responses)
    expect(mutable.status, mutable.stderr).toBe(0)
    expect(mutable.calls[1].document?.ports.go[0].publication?.artifact.id).toBe(17)
  })

  it('describes legacy immutable bytes without a receipt as verified existing', () => {
    const result = publishManifest([
      { operation: 'get-object', document: existingManifest(['next']), etag: '"old"' }, { operation: 'put-object' },
    ], { KIND: 'tag', SKIP_SYNC: 'true' })
    expect(result.status, result.stderr).toBe(0)
    expect(result.calls[1].document?.ports.go[0].publication?.operation).toBe('verified-existing')
  })

  it('fails without a successful receipt if an immutable manifest disagrees with the verified build', () => {
    const document = { schema: 1, ports: { go: [{ slug: 'next', publication: { ...publication, build: { ...publication.build, sha256: 'd'.repeat(64) } } }] }, defaultVersion: {} }
    const result = publishManifest([{ operation: 'get-object', document, etag: '"old"' }], { KIND: 'tag', SKIP_SYNC: 'true' })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('immutable publication receipt disagrees')
    expect(result.calls).toHaveLength(1)
    expect(result.summary).toBe('')
  })

  it('reports a conflict after three conditional write attempts', () => {
    const responses = [1, 2, 3].flatMap((attempt): ManifestResponse[] => [
      { operation: 'get-object', document: existingManifest([`v${attempt}`]), etag: `"${attempt}"` },
      manifestError('put-object', '412'),
    ])
    const result = publishManifest(responses)
    expect(result.status).toBe(1)
    expect(result.stderr).toContain('::error::manifest/go.json still conflicting after 3 attempts')
    expect(result.calls).toHaveLength(6)
  })
})

describe('immutable byte guard', () => {
  // The first three differ in a small file. The rest differ in a JSON file above
  // CloudFront's compression limit, which the bucket holds gzip-encoded and
  // `aws s3 sync` downloads that way.
  const modes = {
    identical: true, changed: false, 'legacy-no-record': false,
    'large-gzip': true, 'large-before-gzip': true, 'large-gzip-other-bytes': false, 'large-missing': false,
  } as const
  it.each(Object.entries(modes))('handles %s remote bytes without rewriting them', (mode, accepted) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-immutable-'))
    try {
      mkdirSync(join(directory, 'dist'))
      mkdirSync(join(directory, 'remote'))
      for (const folder of ['dist', 'remote']) {
        writeFileSync(join(directory, folder, 'index.html'), folder === 'remote' && mode === 'changed' ? 'other bytes' : 'same page')
        if (folder === 'dist' || mode !== 'legacy-no-record') writeFileSync(join(directory, folder, 'build-provenance.json'), '{}')
      }
      if (mode.startsWith('large-')) {
        writeSized(join(directory, 'dist/targets.json'), CLOUDFRONT_LIMIT + 1)
        const stored = {
          'large-gzip': () => gzipSync(readFileSync(join(directory, 'dist/targets.json'))),
          'large-before-gzip': () => readFileSync(join(directory, 'dist/targets.json')),
          'large-gzip-other-bytes': () => gzipSync(Buffer.from('{"other":true}')),
          'large-missing': () => null,
        }[mode as 'large-gzip']()
        if (stored) writeFileSync(join(directory, 'remote/targets.json'), stored)
      }
      mkdirSync(join(directory, 'publisher/scripts'), { recursive: true })
      copyFileSync(new URL('../../scripts/large-json.sh', import.meta.url), join(directory, 'publisher/scripts/large-json.sh'))
      writeFileSync(join(directory, 'env'), '')
      writeFileSync(join(directory, 'aws'), `#!${process.execPath}
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === 's3api' && args[1] === 'list-objects-v2') console.log('1')
else if (args[0] === 's3' && args[1] === 'sync' && args[2] === 's3://docs-test/en/go/v1/') fs.cpSync(process.env.REMOTE, args[3], { recursive: true })
else process.exit(90)
`, { mode: 0o755 })
      const body = /- name: Protect immutable tag contents[\s\S]*?        run: \|\n((?: {10}[^\n]*\n|\n)*)/.exec(reusable)![1].replace(/^ {10}/gm, '')
      const result = spawnSync('bash', ['-c', body], { cwd: directory, encoding: 'utf8', env: {
        ...process.env, PATH: `${directory}:${process.env.PATH}`, RUNNER_TEMP: directory,
        BUCKET: 'docs-test', PREFIX: 'en/go/v1', GITHUB_ENV: join(directory, 'env'), REMOTE: join(directory, 'remote'),
      } })
      expect(result.status, result.stderr).toBe(accepted ? 0 : 1)
      expect(readFileSync(join(directory, 'env'), 'utf8')).toBe(accepted ? 'SKIP_SYNC=true\n' : '')
      if (!accepted) expect(result.stderr).toContain('already exists with different bytes')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('port publisher contract', () => {
  function validatePrefix(repository: string, port = '', prefix = 'pr-42', env: Record<string, string> = {}) {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-publish-prefix-'))
    try {
      const environment = join(directory, 'env')
      writeFileSync(environment, '')
      const body = /- name: Validate path-prefix[\s\S]*?        run: \|\n((?: {10}[^\n]*\n|\n)*)/.exec(reusable)![1].replace(/^ {10}/gm, '')
      const result = spawnSync('bash', ['-c', body], { encoding: 'utf8', env: {
        ...process.env, GITHUB_REPOSITORY: repository, GITHUB_ENV: environment,
        PREFIX_IN: prefix, PORT_IN: port, VERSION_IN: 'pr-42', KIND_IN: 'pr', DEFAULT_IN: 'false', LIBTMUX_DOCS_LOCALE: 'en', ...env,
      } })
      return { ...result, environment: readFileSync(environment, 'utf8') }
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  }

  it.each([...new Set(PORTS.map((port) => port.repo)), 'unknown/docs', ''])('rejects an empty port from %s before selecting an artifact or AWS credentials', (repository) => {
    const result = validatePrefix(repository)
    expect(result.status, result.stderr).toBe(1)
    expect(result.stderr).toContain('must supply a port and its publication provenance')
    expect(result.environment).toBe('')
    expect(reusable.indexOf('Validate path-prefix')).toBeLessThan(reusable.indexOf('uses: actions/download-artifact'))
    expect(reusable.indexOf('Validate path-prefix')).toBeLessThan(reusable.indexOf('uses: aws-actions/configure-aws-credentials'))
  })

  it.each(['libtmux/docs', 'tony/libtmux-docs'])('retains the shared preview contract for %s', (repository) => {
    const result = validatePrefix(repository)
    expect(result.status, result.stderr).toBe(0)
    expect(result.environment).toBe('PREFIX=pr-42\n')
  })

  it.each(PORTS)('passes $slug through to its required provenance validation', ({ repo, slug }) => {
    const result = validatePrefix(repo, slug, `${slug}/pr-42`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.environment).toBe(`PREFIX=en/${slug}/pr-42\n`)
  })

  it.each(['powershell', 'julia', 'elixir', 'haskell', 'lean'])('accepts %s latest while rejecting bare and cross-port prefixes', (slug) => {
    const repo = `libtmux/libtmux-${slug}`
    const latest = validatePrefix(repo, slug, `${slug}/latest`, { VERSION_IN: 'latest', KIND_IN: 'trunk' })
    expect(latest.status, latest.stderr).toBe(0)
    expect(latest.environment).toBe(`PREFIX=en/${slug}/latest\n`)
    for (const prefix of [slug, `${slug}/pr-42/child`, 'go/pr-42']) {
      const result = validatePrefix(repo, slug, prefix)
      expect(result.status, prefix).toBe(1)
      expect(result.environment).toBe('')
    }
    const shared = validatePrefix('libtmux/docs', '', slug)
    expect(shared.status, shared.stderr).toBe(1)
    expect(shared.stderr).toContain('bare reserved top-level name')
    expect(shared.environment).toBe('')
  })

  it.each(['v1\nPROVENANCE_REVIEW_MARKER=1', 'v1\rMARKER=1', 'v1\n', 'v1/other', 'v1..2', 'v1+build'])('rejects malformed version %j without writing environment bytes', (version) => {
    const result = validatePrefix('libtmux/libtmux-go', 'go', `go/${version}`, { VERSION_IN: version, KIND_IN: 'tag' })
    expect(result.status, result.stderr).toBe(1)
    expect(result.environment).toBe('')
  })

  it.each(['en\nPROVENANCE_REVIEW_MARKER=1', 'en\n', '../en', 'en/py', 'english'])('rejects malformed locale %j without writing environment bytes', (locale) => {
    const result = validatePrefix('libtmux/libtmux-go', 'go', 'go/pr-42', { LIBTMUX_DOCS_LOCALE: locale })
    expect(result.status, result.stderr).toBe(1)
    expect(result.stderr).toContain('invalid publication locale')
    expect(result.environment).toBe('')
  })

  it('reserves every port and requires its exact port/version prefix', () => {
    const reserved = reusable.match(/reserved=\(([^)]+)\)/)?.[1].trim().split(/\s+/)
    expect(reserved).toEqual([...PORTS.map((port) => port.slug), 'manifest', '_shell'])
    expect(reusable).toContain('"$p" != "$PORT_IN/$VERSION_IN"')
    expect(reusable).toContain('^pr-[0-9]+$')
    expect(reusable).toContain('PR previews cannot be defaults')
  })

  it('protects immutable releases before upload and excludes previews from production manifests', () => {
    expect(reusable).toContain("if: inputs.version-kind == 'tag'")
    expect(reusable).toContain('diff -qr dist "$remote"')
    // Counted in one server-side request. The CLI-paginated form returned a
    // null Contents for any prefix and failed every tag publish.
    const guard = reusable.slice(reusable.indexOf('Protect immutable tag contents'), reusable.indexOf('diff -qr dist'))
    expect(guard).toContain('--max-keys 1')
    expect(guard).toContain("--query 'KeyCount'")
    expect(guard).not.toMatch(/^\s+--max-items/m)
    expect(reusable).toContain('immutable tag \'$PREFIX\' already exists with different bytes')
    expect(reusable).toContain("if: inputs.port != '' && inputs.version-kind != 'pr'")
  })

  it('validates a specific artifact before credentials and only records a receipt after a successful sync', () => {
    const verify = reusable.indexOf('Verify artifact and build provenance')
    const credentials = reusable.indexOf('uses: aws-actions/configure-aws-credentials')
    const sync = reusable.indexOf("Sync to this call's own prefix")
    const manifest = reusable.indexOf('Upsert manifest/<port>.json')
    expect(verify).toBeGreaterThan(0)
    expect(verify).toBeLessThan(credentials)
    expect(credentials).toBeLessThan(sync)
    expect(sync).toBeLessThan(manifest)
    expect(reusable.slice(sync)).not.toMatch(/continue-on-error|if:.*always\(\)/)
    expect(reusable).toContain('artifact-ids: ${{ steps.descriptor.outputs.artifact-id }}')
    expect(reusable).toContain('skip-decompress: true')
    expect(reusable).toContain('digest-mismatch: error')
    expect(reusable).not.toContain('actions: read')
    expect(reusable).toContain('ref: ${{ job.workflow_sha }}')
    expect(reusable).toContain('"$WORKFLOW_SHA" =~ ^[0-9a-f]{40}$')
  })

  it('merges successful per-port fragments into both runtime switchers on the next shell publish', () => {
    expect(shell).toContain('Merge successfully published port versions')
    expect(shell).toContain('merge-version-manifests.mjs')
    expect(shell).toContain('aws s3 sync "s3://$BUCKET/manifest/" published-manifests/')
    // A manifest the shell cannot read fails the deploy. Silencing that copy
    // is how every deploy merged nothing while logging success.
    const merge = shell.slice(
      shell.indexOf('Merge successfully published port versions'),
      shell.indexOf('Sync top-level directories'),
    )
    expect(merge).not.toMatch(/\|\| true|2>\/dev\/null/)
  })

  it('merges the published manifests on every scheduled run that skips the build', () => {
    // On a schedule the two conditions are complements: a run either builds
    // and merges in publish-root, or merges into the live files.
    expect(job(shell, 'build')).toContain("(github.event_name != 'schedule' || needs.registry.outputs.changed == 'true')")
    const refresh = job(shell, 'refresh-versions')
    expect(refresh).toContain('needs: [locales, registry]')
    expect(refresh).toContain("if: github.event_name == 'schedule' && needs.registry.outputs.changed != 'true'")
    expect(refresh).toMatch(/\n {4}environment:\n {6}name: docs\n {6}deployment: false\n/)
    expect(refresh).toContain('role-to-assume: ${{ secrets.LIBTMUX_DOCS_ROLE_ARN }}')
  })

  it('passes every locale to the refresh as its own argument', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-refresh-step-'))
    try {
      mkdirSync(join(directory, 'scripts'))
      writeFileSync(join(directory, 'scripts/refresh-versions.sh'), 'printf "%s\\n" "$@"\n')
      const result = spawnSync('bash', ['-c', stepBody(shell, 'Merge published port versions into the live versions.json')], {
        cwd: directory, encoding: 'utf8', env: { ...process.env, LOCALES: '["en","ja"]' },
      })
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toBe('en\nja\n')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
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

  const reviewedLean = `leanprover/lean4:v${lean.nativeProvenance.exporter.compiler}`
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

  it.each([['port build', leanPortStep], ['integrated build', leanIntegratedStep]])('starts the Lean %s only on the compiler that made the committed reference', (_name, step) => {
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
    expect(publicationAudit).toContain('./scripts/build-site.sh --versions latest')
    expect(publicationAudit.indexOf("step 'unit tests'")).toBeLessThan(publicationAudit.indexOf("step 'build'"))
    expect(shell).not.toMatch(/^  (pull_request|build-preview|publish-preview|check-publish-preview):/m)
  })

  it('deletes a closed pull request\'s preview on pull_request, for the pull requests that publish one', () => {
    const code = previewCleanup.replace(/^\s*#.*$/gm, '')
    expect(code).toMatch(/^on:\n  pull_request:\n    types: \[closed\]\n  workflow_dispatch:\n/m)
    expect(code).not.toMatch(/pull_request_target|workflow_run|actions\/checkout/)
    // The same guard as publish-preview: a fork never gets a preview, and its run gets no credentials.
    expect(code).toContain("if: github.event_name == 'workflow_dispatch' || github.event.pull_request.head.repo.full_name == github.repository")
    expect(code).toContain('environment: docs-preview-cleanup')
    // A dispatched delete names its pull request the way a closed one does, in the publish's queue and the prefix.
    const number = '${{ github.event.pull_request.number || inputs.pr }}'
    expect(code).toContain(`group: deploy-shell-pr-${number}`)
    expect(code).toContain(`PR: ${number}`)
    expect(code).toContain('[[ -z "$PR" || ! "$PR" =~ ^[0-9]+$ ]]')
    expect(code).toContain('aws s3 rm "s3://$BUCKET/pr-$PR/" --recursive')
  })

  it('publishes only the same-run artifact that passed both the audit and publisher dry-run', () => {
    const matrix = testWorkflow.slice(testWorkflow.indexOf('  browser-matrix:'), testWorkflow.indexOf('  test:'))
    const audit = testWorkflow.slice(testWorkflow.indexOf('  test:'), testWorkflow.indexOf('  check-publish-preview:'))
    const check = testWorkflow.slice(testWorkflow.indexOf('  check-publish-preview:'), testWorkflow.indexOf('  publish-preview:'))
    const publish = testWorkflow.slice(testWorkflow.indexOf('  publish-preview:'))
    expect(audit.indexOf('name: test-all')).toBeLessThan(audit.indexOf('name: Upload audited preview'))
    expect(audit).toContain('preview-artifact-id: ${{ steps.preview-artifact.outputs.artifact-id }}')
    expect(check).toContain('needs: test')
    expect(check).toContain('artifact-ids: ${{ needs.test.outputs.preview-artifact-id }}')
    expect(check).toContain('digest-mismatch: error')
    expect(publish).toContain('needs: [test, check-publish-preview, browser-matrix]')
    expect(publish).toContain('artifact-id: ${{ needs.test.outputs.preview-artifact-id }}')
    expect(publish).toContain('github.event.pull_request.head.repo.full_name == github.repository')
    expect(publish).toMatch(/github\.event\.pull_request\.head\.repo\.full_name == github\.repository &&\s+!contains\(github\.event\.pull_request\.labels\.\*\.name, 'no-preview'\)/)
    expect(matrix + audit + check).not.toContain('labels.*.name')
    expect(publish).toContain('environment: docs-preview')
    expect(testWorkflow).toContain("format('deploy-shell-pr-{0}', github.event.pull_request.number)")
    expect((matrix + audit + check).replace(/^\s*#.*$/gm, '')).not.toMatch(/id-token:|secrets\.|continue-on-error|always\(\)|run-id:|github-token:/)
    expect(testWorkflow + shell).not.toMatch(/pull_request_target:|workflow_run:/)
    expect(publish).not.toMatch(/continue-on-error|always\(\)/)
    const download = reusable.slice(reusable.indexOf('      # Without github-token'), reusable.indexOf("      - if: inputs.port == '' && inputs.version-kind != 'pr'"))
    expect(download).toContain('artifact-ids: ${{ inputs.artifact-id }}')
    expect(download).toContain('digest-mismatch: error')
    expect(download).not.toMatch(/^\s*(name|run-id|github-token|repository):/m)
    expect(reusable.indexOf('Validate preview artifact identity')).toBeLessThan(reusable.indexOf('uses: aws-actions/configure-aws-credentials'))
  })

  it.each(['', '0', '-1', '12,13', '12other', '12\n', '12\nMARKER=1', '17'])(
    'validates one immutable preview artifact ID: %j', (id) => {
      const body = /- name: Validate preview artifact identity[\s\S]*?        run: \|\n((?: {10}[^\n]*\n|\n)*)/.exec(reusable)![1].replace(/^ {10}/gm, '')
      const result = spawnSync('bash', ['-c', body], { encoding: 'utf8', env: { ...process.env, ARTIFACT_ID: id } })
      expect(result.status).toBe(id === '17' ? 0 : 1)
      if (id !== '17') expect(result.stderr).toContain('requires one audited artifact ID from this run')
    },
  )

  it('retains fresh production root renders before output checks on preview audits', () => {
    expect(publicationAudit).toContain("step 'production root renders'")
    expect(publicationAudit).toContain('LIBTMUX_DOCS_VERSION_KIND=trunk LIBTMUX_DOCS_IS_DEFAULT=true')
    expect(publicationAudit).toContain('--outDir "$LIBTMUX_DOCS_TEST_PRODUCTION_SITE/$locale"')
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
        const page = join(directory, slug, 'latest/concepts')
        const reference = join(directory, slug, 'latest/reference')
        mkdirSync(page, { recursive: true })
        mkdirSync(reference, { recursive: true })
        if (!missing || slug !== 'rs') writeFileSync(join(reference, 'index.html'), 'reference')
        const host = ({ rs: 'docs.rs', go: 'pkg.go.dev', java: 'javadoc.io' } as Record<string, string>)[slug]
        const links = `<div class="surface-options"><a href="${hrefPrefix}/en/${slug}/latest/">Home</a><a href="${hrefPrefix}/en/${slug}/latest/reference/">API reference</a></div>`
          + '<div class="surface-alternatives">'
          + (host ? `<a href="https://${host}/" target="_blank" rel="noopener noreferrer">${host}</a>` : '')
          + (slug === 'py' ? `<a href="${hrefPrefix}/en/py/latest/api/">Upstream reference</a>` : '') + '</div>'
        writeFileSync(join(page, 'index.html'), `<details data-surface-picker><details data-surface-group><summary><strong>Core Library</strong></summary>${links}</details></details>`
          + '<nav class="sidebar-nav"><a href="#concept">Concepts</a></nav>'.repeat(2))
      }
      const result = spawnSync(process.execPath, ['scripts/check-sidebar-refs.mjs', directory], {
        cwd: new URL('../..', import.meta.url), encoding: 'utf8',
        env: { ...process.env, LIBTMUX_DOCS_LOCALES_ROOT: prefix, LIBTMUX_DOCS_LOCALE: 'en' },
      })
      expect(result.status, result.stderr).toBe(valid ? 0 : 1)
      if (!valid) expect(result.stderr).toContain('is linked but not built')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it.each([
    ['', '/en/py/latest/reference/server/', true],
    ['/pr-49', '/pr-49/en/py/latest/reference/server/', true],
    ['/pr-49', '/en/py/latest/reference/server/', false],
    ['/pr-49', '/pr-50/en/py/latest/reference/server/', false],
  ] as const)('checks the declared canonical within %j', (prefix, canonical, valid) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-canonical-prefix-'))
    try {
      const page = join(directory, 'py/latest/reference/server')
      mkdirSync(page, { recursive: true })
      writeFileSync(join(page, 'index.html'), `<link rel="canonical" href="https://libtmux.org${canonical}">`)
      const result = spawnSync(process.execPath, ['scripts/check-canonicals.mjs', directory], {
        cwd: new URL('../..', import.meta.url), encoding: 'utf8',
        env: { ...process.env, LIBTMUX_DOCS_LOCALES_ROOT: prefix, LIBTMUX_DOCS_LOCALE: 'en' },
      })
      expect(result.status, result.stderr).toBe(valid ? 0 : 1)
      if (!valid) expect(result.stderr).toContain('canonicalise somewhere other than themselves')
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
    expect(shell).toContain('cp scripts/skip-unchanged.mjs skip-unchanged.mjs')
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
  return new RegExp(`- name: ${escaped}\\n[\\s\\S]*?        run: \\|\\n((?: {10}[^\\n]*\\n|\\n)*)`).exec(workflow)![1].replace(/^ {10}/gm, '')
}

// A JSON file above 10,000,000 bytes leaves CloudFront whole unless the
// object is stored gzip-encoded. The reusable publisher writes every port
// version and every pull request preview, so it holds to the same rule as the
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
    copyFileSync(new URL('../../scripts/large-json.sh', import.meta.url), join(directory, 'publisher/scripts/large-json.sh'))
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

  it('publishes a port version\'s catalogs gzip-encoded and keeps them out of the sync', () => {
    const large = ['targets.json', 'reference/data/index.json', '_astro/catalog.json']
    const directory = workspace(large, ['docs.json', 'guides/_astro/more.json'])
    sync(directory, 'en/py/latest', MUTABLE)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/en/py/latest', MUTABLE)).toEqual([...large].sort())
    const deleting = recordedCommands(directory).find((args) => args[1] === 'sync' && args.includes('--delete'))!
    expect(deleting).toContain('--delete')
    expect(deleting.filter((arg, index) => deleting[index - 1] === '--exclude' && arg.endsWith('.json')).sort())
      .toEqual(['_astro/catalog.json', 'reference/data/index.json', 'targets.json'])
    const assetSyncs = recordedCommands(directory).filter((args) => args[1] === 'sync' && args[3].includes('/_astro/'))
    expect(assetSyncs.length).toBeGreaterThan(0)
    expect(assetSyncs.every((args) => !args.includes('--delete') && args.includes(IMMUTABLE))).toBe(true)
  })

  it('excludes a catalog whose name holds wildcards or a newline, and nothing else', () => {
    // Unescaped, `[symbol]x.json` would also match `sx.json`, and `a*b?.json` would match `aXXbY.json`.
    const large = ['reference/[symbol]x.json', 'reference/a*b?.json', 'reference/two\nlines.json']
    const directory = workspace(large, ['reference/sx.json', 'reference/aXXbY.json', 'reference/two'])
    sync(directory, 'en/py/latest', MUTABLE)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/en/py/latest', MUTABLE)).toEqual([...large].sort())
  })

  it('reads an exclude pattern the way the CLI does', () => {
    expect(excluded('reference/[symbol]x.json', 'reference/sx.json')).toBe(true)
    expect(excluded('reference/[[]symbol[]]x.json', 'reference/sx.json')).toBe(false)
    expect(excluded('reference/[[]symbol[]]x.json', 'reference/[symbol]x.json')).toBe(true)
    expect(excluded('a[*]b[?].json', 'aXXbY.json')).toBe(false)
    expect(excluded('*/_astro/*', 'guides/_astro/more.json')).toBe(true)
  })

  it('gives an immutable tag\'s catalogs the immutable policy', () => {
    const directory = workspace(['targets.json'])
    sync(directory, 'en/py/v0.46.2', IMMUTABLE)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/en/py/v0.46.2', IMMUTABLE)).toEqual(['targets.json'])
  })

  it('publishes a preview\'s nested catalogs, not just those at its top', () => {
    const large = ['en/targets.json', 'en/tmux/3.7c/targets.json']
    const directory = workspace(large)
    sync(directory, 'pr-42', MUTABLE)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/pr-42', MUTABLE)).toEqual([...large].sort())
  })

  it('sends a build with none exactly as before', () => {
    const directory = workspace([])
    sync(directory, 'en/py/latest', MUTABLE)
    expect(recordedCommands(directory).some((args) => args.includes('--content-encoding'))).toBe(false)
    expect(expectLargeJsonGzipped(directory, 'dist', 's3://docs-test/en/py/latest', MUTABLE)).toEqual([])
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
    for (const workflow of [shell, testWorkflow]) expect(workflow).toContain('cp scripts/large-json.sh large-json.sh')
    const artifact = shell.slice(shell.indexOf('name: reserved-prefixes'), shell.indexOf('retention-days', shell.indexOf('name: reserved-prefixes')))
    expect(artifact).toMatch(/^\s+publish-root\.sh$/m)
    expect(artifact).toMatch(/^\s+large-json\.sh$/m)
  })

  it('has the reusable publisher and the shell write catalogs through the same library', () => {
    expect(reusable).toContain('. publisher/scripts/large-json.sh')
    expect(reusable).toContain('large_json_upload dist "s3://$BUCKET/$PREFIX" "$CACHE_CONTROL"')
    expect(publishRoot).toContain('large_json_upload dist "s3://$BUCKET/$locale"')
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
