import { mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Port } from '../src/lib/ports.ts'
import { checkoutCandidates, checkoutOverride, mcpCheckoutCandidates, mcpCheckoutOverride, resolveCheckout } from '../../scripts/lib/port-checkout.mjs'

const ports = [
  { slug: 'java', repo: 'libtmux/libtmux-java', checkout: '/src/java', worktree: '/src/java-docs' },
  { slug: 'clojure', repo: 'libtmux/libtmux-java', checkout: '/src/java', worktree: '/src/java-clojure', parentLibrary: { slug: 'java', runtime: 'JVM' } },
  { slug: 'other', repo: 'libtmux/libtmux-other', checkout: '/src/other-clone', worktree: '/src/other-docs' },
] as unknown as readonly Port[]

describe('port checkout resolver', () => {
  it('prefers the port override over ports.ts', () => {
    expect(resolveCheckout('other', { ports, env: { LIBTMUX_DOCS_CHECKOUT_OTHER: '/ci/other' } })).toBe('/ci/other')
  })

  it('falls back to the worktree, then the checkout, in the order asked', () => {
    expect(checkoutCandidates('other', { ports, env: {} })).toEqual(['/src/other-docs', '/src/other-clone'])
    expect(resolveCheckout('other', { ports, env: {}, order: ['checkout'] })).toBe('/src/other-clone')
  })

  it('serves the parent from a wrapper checkout when only the wrapper is set', () => {
    const env = { LIBTMUX_DOCS_CHECKOUT_CLOJURE: '/ci/java' }
    expect(resolveCheckout('java', { ports, env })).toBe('/ci/java')
    expect(checkoutOverride('other', { ports, env })).toBeUndefined()
  })

  it('lets an explicit parent override win over the wrapper', () => {
    const env = { LIBTMUX_DOCS_CHECKOUT_CLOJURE: '/ci/clojure', LIBTMUX_DOCS_CHECKOUT_JAVA: '/ci/java' }
    expect(resolveCheckout('java', { ports, env })).toBe('/ci/java')
    expect(resolveCheckout('clojure', { ports, env })).toBe('/ci/clojure')
  })

  it('reads an MCP server checkout only from its own variable', () => {
    const release = mkdtempSync(join(tmpdir(), 'mcp-checkout-'))
    try {
      const env = { LIBTMUX_DOCS_MCP_OTHER: release, LIBTMUX_DOCS_CHECKOUT_OTHER: '/ci/model', LIBTMUX_DOCS_MCP_PY: '' }
      expect(mcpCheckoutOverride('other', env)).toBe(release)
      expect(resolveCheckout('other', { ports, env })).toBe('/ci/model')
      expect(mcpCheckoutOverride('other', { LIBTMUX_DOCS_CHECKOUT_OTHER: '/ci/model' }), 'a library checkout alone names no MCP checkout').toBeUndefined()
      expect(mcpCheckoutOverride('py', env)).toBeUndefined()
      expect(mcpCheckoutOverride('java', env)).toBeUndefined()
      expect(mcpCheckoutOverride('other', { LIBTMUX_DOCS_MCP_OTHER: '~/' })).toBe(homedir())
    } finally { rmSync(release, { recursive: true, force: true }) }
  })

  it('refuses an MCP checkout that does not exist, naming the variable and the path', () => {
    const directory = mkdtempSync(join(tmpdir(), 'mcp-checkout-'))
    try {
      const missing = join(directory, 'absent')
      expect(() => mcpCheckoutOverride('other', { LIBTMUX_DOCS_MCP_OTHER: missing }))
        .toThrow(`LIBTMUX_DOCS_MCP_OTHER names ${missing}, which does not exist`)
      expect(() => mcpCheckoutCandidates('other', { ports, env: { LIBTMUX_DOCS_MCP_OTHER: missing } }))
        .toThrow(`LIBTMUX_DOCS_MCP_OTHER names ${missing}, which does not exist`)
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('offers only the named MCP checkout, else Python\'s clone or the library\'s checkouts in the order asked', () => {
    const release = mkdtempSync(join(tmpdir(), 'mcp-checkout-'))
    try {
      const env = { LIBTMUX_DOCS_MCP_OTHER: release, LIBTMUX_DOCS_CHECKOUT_OTHER: '/ci/model', LIBTMUX_DOCS_CHECKOUT_PY: '/ci/libtmux' }
      expect(mcpCheckoutCandidates('other', { ports, env })).toEqual([release])
      expect(mcpCheckoutCandidates('other', { ports, env: { LIBTMUX_DOCS_CHECKOUT_OTHER: '/ci/model' } })).toEqual(['/ci/model', '/src/other-docs', '/src/other-clone'])
      expect(mcpCheckoutCandidates('other', { ports, env: {}, order: ['worktree'] })).toEqual(['/src/other-docs'])
      expect(mcpCheckoutCandidates('clojure', { ports, env: { LIBTMUX_DOCS_CHECKOUT_JAVA: '/ci/java' } }), 'a wrapper reads its own checkout, not its parent\'s')
        .toEqual(['/src/java-clojure', '/src/java'])
      expect(mcpCheckoutCandidates('py', { ports, env }), 'Python\'s server is not its library').toEqual([join(homedir(), 'work/python/libtmux-mcp')])
      expect(mcpCheckoutCandidates('fennel', { ports, env: {} })).toEqual([])
    } finally { rmSync(release, { recursive: true, force: true }) }
  })
})

describe('call sites use the resolver', () => {
  it('serves tmux-usage scans of the parent from the only checkout a wrapper leg has', async () => {
    const { checkoutFor } = await import('../../scripts/gen-tmux-usage.mjs')
    const { PORT_BY_SLUG } = await import('../src/lib/ports.ts')
    const before = process.env.LIBTMUX_DOCS_CHECKOUT_CLOJURE
    const javaBefore = process.env.LIBTMUX_DOCS_CHECKOUT_JAVA
    delete process.env.LIBTMUX_DOCS_CHECKOUT_JAVA
    process.env.LIBTMUX_DOCS_CHECKOUT_CLOJURE = '/ci/java-only'
    try {
      expect(checkoutFor(PORT_BY_SLUG.java)).toBe('/ci/java-only')
    } finally {
      if (before === undefined) delete process.env.LIBTMUX_DOCS_CHECKOUT_CLOJURE
      else process.env.LIBTMUX_DOCS_CHECKOUT_CLOJURE = before
      if (javaBefore !== undefined) process.env.LIBTMUX_DOCS_CHECKOUT_JAVA = javaBefore
    }
  })
})
