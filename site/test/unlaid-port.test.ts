import { describe, expect, it, vi } from 'vitest'

// A port has no record here until it first publishes, and other ports' builds must not wait for it.
vi.mock('../src/lib/ports', async (original) => {
  const ports = await original<typeof import('../src/lib/ports')>()
  const { go: _go, ...held } = ports.PORT_BY_SLUG
  return { ...ports, PORTS: ports.PORTS.filter(({ slug }) => slug !== 'go'), PORT_BY_SLUG: held }
})

describe('a port that is not laid out', () => {
  it('has no API model and no tmux usage, and the other ports keep theirs', async () => {
    const { API_MODELS } = await import('../src/lib/api-models')
    const { TMUX_USAGE } = await import('../src/lib/tmux-library-usage')
    expect(Object.keys(API_MODELS)).not.toContain('go')
    expect(Object.keys(TMUX_USAGE)).not.toContain('go')
    expect(Object.keys(API_MODELS)).toContain('rs')
    expect(Object.keys(TMUX_USAGE)).toContain('rs')
  })
})
