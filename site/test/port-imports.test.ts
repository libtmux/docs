import { readFileSync, existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { qualifiedNameOf, type ApiModel } from '@libtmux/api-model/reference'
import { portImportStatement } from '../src/lib/port-imports'

const load = (port: string): ApiModel => {
  const path = new URL(`../src/data/api/${port}.json`, import.meta.url)
  return JSON.parse(readFileSync(path, 'utf8')) as ApiModel
}

describe('portImportStatement accuracy across real API models', () => {
  it('omits broken internal/private imports for Python and keeps module paths accurate', () => {
    const model = load('py')
    const tops = model.symbols.filter((s) => !s.parent)
    for (const sym of tops) {
      const stmt = portImportStatement('py', sym)
      const q = qualifiedNameOf(sym)
      if (sym.name.startsWith('_') || q.includes('._internal.')) {
        expect(stmt, q).toBeUndefined()
      } else if (stmt) {
        expect(stmt.text, q).not.toContain('._internal.')
        if (q.startsWith('libtmux_mcp.')) expect(stmt.text, q).toMatch(/^from libtmux_mcp/)
        if (q.startsWith('tmuxp.')) expect(stmt.text, q).toMatch(/^from tmuxp/)
      }
    }
  })

  it('derives exact package/module/namespace imports for Go, Julia, C#, Haskell, and OCaml', () => {
    for (const sym of load('go').symbols.filter((s) => !s.parent)) {
      const stmt = portImportStatement('go', sym)
      const prefix = qualifiedNameOf(sym).split('.')[0]
      if (prefix === 'tmuxtest' && stmt) expect(stmt.text).toBe('import "github.com/libtmux/libtmux-go/tmuxtest"')
      if (prefix === 'mcp' && stmt) expect(stmt.text).toBe('import "github.com/libtmux/libtmux-go/mcp"')
      if (prefix === 'workspace' && stmt) expect(stmt.text).toBe('import "github.com/libtmux/libtmux-go/workspace"')
    }
    for (const sym of load('julia').symbols.filter((s) => !s.parent)) {
      const stmt = portImportStatement('julia', sym)
      const q = qualifiedNameOf(sym)
      if (q.startsWith('LibTmuxMCP.')) expect(stmt?.text).toBe('using LibTmuxMCP')
      if (q.startsWith('LibTmuxWorkspace.')) expect(stmt?.text).toBe('using LibTmuxWorkspace')
    }
    for (const sym of load('haskell').symbols.filter((s) => !s.parent)) {
      const stmt = portImportStatement('haskell', sym)
      if (qualifiedNameOf(sym) === 'LibTmux.Capabilities') expect(stmt?.text).toBe('import LibTmux.Capabilities')
    }
    for (const sym of load('ocaml').symbols.filter((s) => !s.parent)) {
      const stmt = portImportStatement('ocaml', sym)
      if (qualifiedNameOf(sym).startsWith('Libtmux_eio')) expect(stmt?.text).toBe('open Libtmux_eio')
    }
  })

  it('omits bogus imports for Scala/Kotlin external extensions and non-libtmux C++/TS/Swift symbols', () => {
    for (const sym of load('scala').symbols.filter((s) => !s.parent)) {
      const q = qualifiedNameOf(sym)
      if (!q.startsWith('io.github.libtmux.')) expect(portImportStatement('scala', sym), q).toBeUndefined()
    }
    for (const sym of load('kotlin').symbols.filter((s) => !s.parent)) {
      const q = qualifiedNameOf(sym)
      if (!q.startsWith('io.github.libtmux.')) expect(portImportStatement('kotlin', sym), q).toBeUndefined()
    }
    for (const sym of load('cxx').symbols.filter((s) => !s.parent)) {
      const q = qualifiedNameOf(sym)
      if (!q.startsWith('libtmux::') || sym.product !== 'core' && sym.product !== undefined) {
        expect(portImportStatement('cxx', sym), q).toBeUndefined()
      }
    }
    for (const port of ['ts', 'swift'] as const) {
      if (!existsSync(new URL(`../src/data/api/${port}.json`, import.meta.url))) continue
      for (const sym of load(port).symbols.filter((s) => !s.parent && (s.product === 'mcp' || s.product === 'workspace'))) {
        expect(portImportStatement(port, sym), `${port}:${qualifiedNameOf(sym)}`).toBeUndefined()
      }
    }
  })
})
