import { copyFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, expect, it, vi } from 'vitest'
import { allExtractions, seed, symbolsOfKind } from '../src/db'

const models = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  return mkdtempSync(join(tmpdir(), 'libtmux-models-'))
})
vi.mock('../src/db/paths', async (original) => ({ ...await original<typeof import('../src/db/paths')>(), MODEL_DIR: models }))
afterAll(() => rmSync(models, { recursive: true, force: true }))

/**
 * Seeding rebuilds into a scratch file and renames it over the old store. An incremental seed would keep rows for a
 * model that is gone, in queries that look correct.
 */
it('drops a port from the store once its model is gone', () => {
  const fixture = new URL('./fixtures/api/py.json', import.meta.url)
  for (const port of ['py', 'ruby']) copyFileSync(fixture, join(models, `${port}.json`))
  seed()
  expect(allExtractions().map((entry) => entry.port).sort()).toEqual(['py', 'ruby'])
  expect(symbolsOfKind('ruby', 'latest', 'class').length).toBeGreaterThan(0)

  rmSync(join(models, 'ruby.json'))
  seed()
  expect(allExtractions().map((entry) => entry.port)).toEqual(['py'])
  expect(symbolsOfKind('ruby', 'latest', 'class')).toEqual([])
})
