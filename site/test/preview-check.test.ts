import { expect, it } from 'vitest'
import { payloadGaps } from '../scripts/check-page-readiness.mjs'

const request = (answers: Record<string, number>) => ({ get: async (url: string) => ({ ok: () => answers[url] === 200, status: () => answers[url] ?? 404 }) })

it('reports each marked link whose preview card has no payload', async () => {
  const asked = request({ 'http://x/cxx/reference/a.preview.json': 200 })
  expect(await payloadGaps(asked, 'http://x', ['/cxx/reference/a/', '/cxx/reference/missing/', '/py/reference/b/']))
    .toEqual(['/cxx/reference/missing/ answers 404', '/py/reference/b/ answers 404'])
})
