import { mkdtempSync, mkdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectPrefixQueries, mark, remoteObjects, unchanged } from '../../scripts/skip-unchanged.mjs'

const md5 = 'd41d8cd98f00b204e9800998ecf8427e'
const file = { path: 'rs/index.html', size: 10, md5 }
const object = { Key: 'go/rs/index.html', ETag: `"${md5}"`, Size: 10, LastModified: '2026-09-27T18:00:00Z' }
const since = '2026-09-27'

describe('skip-unchanged', () => {
  it('skips a file the bucket holds byte for byte', () => {
    expect(unchanged([file], [object], 'go/', since)).toEqual([file.path])
  })

  it('uploads anything it cannot prove unchanged', () => {
    const cases = {
      'no object': [],
      'another size': [{ ...object, Size: 11 }],
      'other content': [{ ...object, ETag: '"0cc175b9c0f1b6a831c399e269772661"' }],
      'a multipart ETag': [{ ...object, ETag: `"${md5}-2"` }],
      'another port': [{ ...object, Key: 'go/go/index.html' }],
      'written under an older header policy': [{ ...object, LastModified: '2026-09-26T23:59:59Z' }],
    }
    for (const [name, objects] of Object.entries(cases)) {
      expect(unchanged([file], objects, 'go/', since), name).toEqual([])
    }
  })

  // The publisher removes an asset by the date it was last sent, so one in use needs a new date each time.
  it.each(['_astro/page.js', 'api/_astro/page.js'])('sends the asset %s again though the bucket holds it', (path) => {
    expect(unchanged([{ ...file, path }], [{ ...object, Key: `go/${path}` }], 'go/', since)).toEqual([])
  })

  // Each query is a process, and a tree has a folder per page: listing them one by one took most of an hour.
  it('dates a changed file now, so sync sends it even when a later build published in between', () => {
    const dir = mkdtempSync(join(tmpdir(), 'libtmux-skip-unchanged-'))
    try {
      for (const name of ['same.html', 'changed.html']) {
        writeFileSync(join(dir, name), 'x')
        utimesSync(join(dir, name), 1000, 1000)
      }
      const before = Date.now() - 1000
      mark(dir, [{ path: 'same.html' }, { path: 'changed.html' }], ['same.html'])
      expect(statSync(join(dir, 'same.html')).mtimeMs).toBe(0)
      expect(statSync(join(dir, 'changed.html')).mtimeMs).toBeGreaterThan(before)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('gives every upload the same transfer settings', () => {
    const root = new URL('../..', import.meta.url).pathname
    const files = ['.github/workflows/deploy-shell.yml', '.github/workflows/reusable-deploy.yml']
    const uploads = files.flatMap((name) => {
      const workflow = readFileSync(join(root, name), 'utf8')
      expect(workflow).not.toContain('aws configure set')
      return workflow.split(/\n(?= {2}[a-z][a-z-]*:\n)/).filter((job) => job.includes('AWS_CONFIG_FILE=')).map((job) => ({ workflow, job }))
    })
    expect(uploads).toHaveLength(3)
    // The AWS client says nothing about a settings file that is not there, and opens ten connections.
    for (const { workflow, job } of uploads) {
      const path = /AWS_CONFIG_FILE=\$PWD\/([^"]+)/.exec(job)![1]!
      const fromCheckout = job.includes('uses: actions/checkout') && /(?:^|\/)scripts\/aws-config$/.test(path)
      const fromArtifact = [...job.matchAll(/name: ([a-z-]+)\n/g)].some(([, artifact]) =>
        new RegExp(`upload-artifact@[^\\n]+\\n +with:\\n +name: ${artifact}\\n +path: \\|\\n(?: {12}.*\\n)* {12}${path}\\n`).test(workflow))
      expect(fromCheckout || fromArtifact, `${/ {2}([a-z-]+):/.exec(job)![1]} has no ${path}`).toBe(true)
    }
    expect(readFileSync(join(root, 'scripts/docs-action.sh'), 'utf8')).toContain('AWS_CONFIG_FILE="$scripts/aws-config"')
    // AWS's newer client ignores a queue size, and opens ten connections unless it is given a bandwidth to reach.
    const settings = readFileSync(join(root, 'scripts/aws-config'), 'utf8')
    for (const setting of ['preferred_transfer_client = crt', 'target_bandwidth = 30Gb/s', 'max_concurrent_requests = 64', 'multipart_threshold = 64MB']) expect(settings).toContain(`\n  ${setting}\n`)
  })

  it('lists each top folder once, and only the ones this build holds', () => {
    const dir = mkdtempSync(join(tmpdir(), 'libtmux-skip-unchanged-'))
    try {
      mkdirSync(join(dir, '_astro'), { recursive: true })
      mkdirSync(join(dir, 'py/guides'), { recursive: true })
      mkdirSync(join(dir, 'py/reference/deep'), { recursive: true })
      writeFileSync(join(dir, 'index.html'), '')
      writeFileSync(join(dir, '_astro/app.js'), '')
      writeFileSync(join(dir, 'py/index.html'), '')
      writeFileSync(join(dir, 'py/guides/index.html'), '')
      writeFileSync(join(dir, 'py/reference/deep/index.html'), '')

      expect(collectPrefixQueries(dir, 'go/')).toEqual([
        { prefix: 'go/', delimiter: '/' },
        { prefix: 'go/_astro/', delimiter: null },
        { prefix: 'go/py/', delimiter: null },
      ])
      // One listing reads a thousand files a second or more, and each process takes about a second to start.
      expect(collectPrefixQueries(dir, 'go/', 14_000)).toEqual([{ prefix: 'go/', delimiter: null }])
      expect(collectPrefixQueries(dir, 'pr-12/', 280_000)).toHaveLength(3)
      // The site's root holds the ports' folders too, so it is never listed whole.
      expect(collectPrefixQueries(dir, '', 14_000)).toHaveLength(3)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('collects large remote object chunks without overflowing the call stack', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'libtmux-skip-unchanged-large-'))
    try {
      mkdirSync(join(dir, '_astro'), { recursive: true })
      writeFileSync(join(dir, '_astro/app.js'), '')
      const total = 200_000
      const largeChunk = Array.from({ length: total }, (_, index) => ({ Key: `en/_astro/${index}.js` }))
      const collected = await remoteObjects('example-bucket', 'go/', dir, undefined, async () => largeChunk)
      expect(collected).toHaveLength(total)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
