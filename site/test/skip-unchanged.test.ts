import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { collectPrefixQueries, remoteObjects, unchanged } from '../../scripts/skip-unchanged.mjs'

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

  // Each query is a process, and a tree has a folder per page: listing them one by one took most of an hour.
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
      const collected = await remoteObjects('example-bucket', 'go/', dir, async () => largeChunk)
      expect(collected).toHaveLength(total)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
