import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { localFiles, remoteObjects, unchanged } from '../../scripts/skip-unchanged.mjs'

const md5 = 'd41d8cd98f00b204e9800998ecf8427e'
const emptyMd5 = 'd41d8cd98f00b204e9800998ecf8427e'
const file = { path: 'rs/latest/index.html', size: 10, md5 }
const object = { Key: 'en/rs/latest/index.html', ETag: `"${md5}"`, Size: 10, LastModified: '2026-09-27T18:00:00Z' }
const since = '2026-09-27'

const scratch: string[] = []
afterEach(() => scratch.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })))

describe('skip-unchanged', () => {
  it('skips a file the bucket holds byte for byte', () => {
    expect(unchanged([file], [object], 'en/', since)).toEqual([file.path])
  })

  it('uploads anything it cannot prove unchanged', () => {
    const cases = {
      'no object': [],
      'another size': [{ ...object, Size: 11 }],
      'other content': [{ ...object, ETag: '"0cc175b9c0f1b6a831c399e269772661"' }],
      'a multipart ETag': [{ ...object, ETag: `"${md5}-2"` }],
      'another locale': [{ ...object, Key: 'ja/rs/latest/index.html' }],
      'written under an older header policy': [{ ...object, LastModified: '2026-09-26T23:59:59Z' }],
    }
    for (const [name, objects] of Object.entries(cases)) {
      expect(unchanged([file], objects, 'en/', since), name).toEqual([])
    }
  })

  it('hashes nested local files and fans out S3 listing across top-level subprefixes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'libtmux-skip-unchanged-'))
    scratch.push(dir)
    const dist = join(dir, 'dist')
    const bin = join(dir, 'bin')
    mkdirSync(join(dist, 'en/py'), { recursive: true })
    mkdirSync(join(dist, '_astro'), { recursive: true })
    mkdirSync(bin, { recursive: true })
    writeFileSync(join(dist, 'index.html'), '')
    writeFileSync(join(dist, 'en/py/index.html'), 'hello')
    writeFileSync(join(dist, '_astro/app.js'), 'world')

    const callsLog = join(dir, 'aws-calls.log')
    const aws = join(bin, 'aws')
    writeFileSync(aws, `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(${JSON.stringify(callsLog)}, JSON.stringify(args) + '\\n')
const p = args[args.indexOf('--prefix') + 1]
if (p === 'en/' && args.includes('--delimiter')) {
  console.log(JSON.stringify([{ Key: 'en/index.html', ETag: '"${emptyMd5}"', Size: 0, LastModified: '2026-10-15T00:00:00Z' }]))
} else if (p === 'en/en/') {
  console.log('null')
} else if (p === 'en/_astro/') {
  console.log(JSON.stringify([]))
} else {
  console.log('null')
}
`)
    chmodSync(aws, 0o755)

    const prevPath = process.env.PATH
    process.env.PATH = `${bin}:${prevPath}`
    try {
      const files = await localFiles(dist)
      expect(files.map((entry) => entry.path).sort()).toEqual(['_astro/app.js', 'en/py/index.html', 'index.html'])
      const objects = await remoteObjects('docs-test', 'en/', dist)
      expect(objects).toHaveLength(1)
      const calls = readFileSync(callsLog, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
      const prefixes = calls.map((args) => args[args.indexOf('--prefix') + 1]).sort()
      expect(prefixes).toEqual(['en/', 'en/_astro/', 'en/en/'])
    } finally {
      process.env.PATH = prevPath
    }
  })

  it('sets mtime to epoch for unchanged files end to end', () => {
    const dir = mkdtempSync(join(tmpdir(), 'libtmux-skip-unchanged-cli-'))
    scratch.push(dir)
    const dist = join(dir, 'dist')
    const bin = join(dir, 'bin')
    mkdirSync(dist, { recursive: true })
    mkdirSync(bin, { recursive: true })
    const target = join(dist, 'index.html')
    writeFileSync(target, '')
    writeFileSync(join(bin, 'aws'), `#!/usr/bin/env node
console.log(JSON.stringify([{ Key: 'en/index.html', ETag: '"${emptyMd5}"', Size: 0, LastModified: '2026-10-15T00:00:00Z' }]))
`)
    chmodSync(join(bin, 'aws'), 0o755)
    const script = new URL('../../scripts/skip-unchanged.mjs', import.meta.url).pathname
    const result = spawnSync(process.execPath, [script, '--dir', dist, '--bucket', 'docs-test', '--prefix', 'en/', '--policy-since', '2026-10-12'], {
      encoding: 'utf8',
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stderr).toContain('1 of 1 file(s) unchanged, 0 to upload')
    expect(statSync(target).mtimeMs).toBe(0)
  })
})
