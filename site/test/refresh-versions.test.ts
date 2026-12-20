import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'
import { merge } from '../../scripts/merge-version-manifests.mjs'
import { recordedCommands } from './aws-uploads'

// The script the scheduled deploy runs, not a copy of it.
const script = fileURLToPath(new URL('../../scripts/refresh-versions.sh', import.meta.url))
const publishRoot = readFileSync(new URL('../../scripts/publish-root.sh', import.meta.url), 'utf8')
// The header publish-root gives the files at a locale's root, versions.json among them.
const rootHeader = /for file in dist\/\*; do[\s\S]*?--cache-control "([^"]+)"/.exec(publishRoot)![1]

const latest = { slug: 'latest', label: 'latest', kind: 'trunk', supported: true }
const seed = {
  schema: 1,
  ports: { ruby: [latest], lua: [latest] },
  defaultVersion: { ruby: 'latest', lua: 'latest' },
}
// What the Ruby publisher wrote after the last shell build.
const ruby = {
  schema: 1,
  ports: { ruby: [latest, { slug: 'v0.1.4', label: 'v0.1.4', kind: 'tag', supported: true }] },
  defaultVersion: { ruby: 'latest' },
}
// The merge script's own formatting, which publish-root uploaded.
const written = (manifest: object) => `${JSON.stringify(manifest, null, 2)}\n`

const scratch: string[] = []
afterEach(() => scratch.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })))

// A bucket held in a directory: `s3://site/<key>` is `bucket/<key>`. The
// stand-in answers the two reads the script makes, writes what it uploads,
// and records every call in `recordedCommands`' format.
function bucket(objects: Record<string, string>): string {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-refresh-versions-'))
  scratch.push(directory)
  for (const [key, body] of Object.entries(objects)) {
    mkdirSync(dirname(join(directory, 'bucket', key)), { recursive: true })
    writeFileSync(join(directory, 'bucket', key), body)
  }
  mkdirSync(join(directory, 'bin'))
  writeFileSync(join(directory, 'bin/aws'), `#!/bin/bash
printf "%s\\0" "$#" "$@" >> "$AWS_RECORD"
if [[ "$2" == "\${FAIL:-}" ]]; then echo "An error occurred (AccessDenied)" >&2; exit 1; fi
object() { printf '%s/bucket/%s' "$ROOT" "\${1#s3://*/}"; }
if [[ "$1 $2" == "s3 sync" ]]; then
  for file in "$(object "$3")"*.json; do if [[ -f "$file" ]]; then cp "$file" "$4"; fi; done
elif [[ "$1 $2" == "s3 cp" && "$3" == s3://* ]]; then
  [[ -f "$(object "$3")" ]] || { echo "fatal error: (404) Key does not exist" >&2; exit 1; }
  cp "$(object "$3")" "$4"
elif [[ "$1 $2" == "s3 cp" ]]; then
  mkdir -p "$(dirname "$(object "$4")")" && cp "$3" "$(object "$4")"
fi
`, { mode: 0o755 })
  return directory
}

function refresh(directory: string, locales: string[], env: Record<string, string> = {}) {
  const summary = join(directory, 'summary.md')
  const result = spawnSync('bash', [script, ...locales], {
    cwd: directory, encoding: 'utf8', timeout: 20_000,
    env: {
      ...process.env, PATH: `${join(directory, 'bin')}:${process.env.PATH}`,
      AWS_RECORD: join(directory, 'aws.args'), ROOT: directory, BUCKET: 'site', GITHUB_STEP_SUMMARY: summary, ...env,
    },
  })
  expect(result.error, result.stderr).toBeUndefined()
  const uploads = recordedCommands(directory).filter((args) => args[1] === 'cp' && args[3]?.startsWith('s3://'))
  return { ...result, uploads, summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '' }
}

const stored = (directory: string, key: string) => readFileSync(join(directory, 'bucket', key), 'utf8')

describe('refresh-versions.sh', () => {
  it('uploads the locale a port published to since the last build, and leaves a current one alone', () => {
    const merged = merge(seed, [{ port: 'ruby', manifest: ruby }])
    const directory = bucket({
      'en/versions.json': written(seed),
      'ja/versions.json': written(merged),
      'manifest/ruby.json': JSON.stringify(ruby),
    })
    const result = refresh(directory, ['en', 'ja'])
    expect(result.status, result.stderr).toBe(0)
    expect(result.uploads).toHaveLength(1)
    const [upload] = result.uploads
    expect(upload![3]).toBe('s3://site/en/versions.json')
    expect(upload!.slice(upload!.indexOf('--cache-control'), upload!.indexOf('--cache-control') + 2)).toEqual(['--cache-control', rootHeader])
    expect(upload!.slice(upload!.indexOf('--content-type'), upload!.indexOf('--content-type') + 2)).toEqual(['--content-type', 'application/json'])
    // Lua published nothing, so its entries are the ones the last build merged.
    expect(stored(directory, 'en/versions.json')).toBe(written(merged))
    expect(JSON.parse(stored(directory, 'en/versions.json')).ports.lua).toEqual([latest])
    expect(result.summary).toContain('Manifests: ruby\n')
    expect(result.summary).toContain('- en: updated')
    expect(result.summary).toContain('- ja: unchanged')
  })

  it('uploads nothing when every live file already lists every published version', () => {
    const directory = bucket({ 'en/versions.json': written(seed) })
    const result = refresh(directory, ['en'])
    expect(result.status, result.stderr).toBe(0)
    expect(result.uploads).toEqual([])
    expect(result.summary).toContain('Manifests: none\n')
    expect(result.summary).toContain('- en: unchanged')
  })

  it('fails without uploading when the manifests cannot be read', () => {
    const directory = bucket({ 'en/versions.json': written(seed), 'manifest/ruby.json': JSON.stringify(ruby) })
    const result = refresh(directory, ['en'], { FAIL: 'sync' })
    expect(result.status).not.toBe(0)
    expect(result.uploads).toEqual([])
    expect(stored(directory, 'en/versions.json')).toBe(written(seed))
  })

  it('fails before any locale is uploaded when a published manifest is invalid', () => {
    const preview = { schema: 1, ports: { ruby: [{ slug: 'pr-3', label: 'pr-3', kind: 'pr', supported: true }] }, defaultVersion: {} }
    const directory = bucket({ 'en/versions.json': written(seed), 'ja/versions.json': written(seed), 'manifest/ruby.json': JSON.stringify(preview) })
    const result = refresh(directory, ['en', 'ja'])
    expect(result.status).not.toBe(0)
    expect(result.stdout).toContain('Merging the port manifests into en/versions.json')
    expect(result.stderr).toContain('ruby.json contains a preview entry')
    expect(result.uploads).toEqual([])
  })

  it('fails without writing a locale that has no live versions.json', () => {
    const directory = bucket({ 'manifest/ruby.json': JSON.stringify(ruby) })
    const result = refresh(directory, ['en'])
    expect(result.status).not.toBe(0)
    expect(result.uploads).toEqual([])
    expect(existsSync(join(directory, 'bucket/en/versions.json'))).toBe(false)
  })

  it('requires the bucket and at least one locale', () => {
    const directory = bucket({})
    expect(refresh(directory, []).status).toBe(2)
    const unset = spawnSync('bash', [script, 'en'], { encoding: 'utf8', env: { ...process.env, BUCKET: '' } })
    expect(unset.status).not.toBe(0)
    expect(unset.stderr).toContain('BUCKET names the site bucket')
  })
})
