import { expect, it, vi } from 'vitest'

/** A port can be registered before it publishes. Until then, no build has its settings. */
vi.mock('../src/lib/registered-ports', async (original) => {
  const { REGISTERED } = await original<{ REGISTERED: readonly { slug: string }[] }>()
  return { REGISTERED: REGISTERED.filter(({ slug }) => slug !== 'raku') }
})

vi.mock('astro:content', () => ({ getCollection: async () => [], getEntry: async () => undefined, render: async () => ({}) }))

it('reads the guides of the ports it has, and of no other', async () => {
  const { SOURCE_GUIDE_PORTS, sourceGuidesFor } = await import('../src/lib/port-documentation')
  expect(SOURCE_GUIDE_PORTS).toContain('perl')
  expect(SOURCE_GUIDE_PORTS).not.toContain('raku')
  for (const slug of SOURCE_GUIDE_PORTS) expect(() => sourceGuidesFor(slug), slug).not.toThrow()
})

it('loads everything the pages are built from', { timeout: 60_000 }, async () => {
  const failed: string[] = []
  for (const [file, load] of Object.entries(import.meta.glob(['../src/lib/*.ts', '!../src/lib/*-browser.ts']))) {
    await load().catch((error: Error) => failed.push(`${file}: ${error.message.split('\n')[0]}`))
  }
  expect(failed).toEqual([])
})
