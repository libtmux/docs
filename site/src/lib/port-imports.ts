import { qualifiedNameOf, type ApiSymbol } from '@libtmux/api-model/reference'

export interface ImportStatement {
  text: string
  lang: string
  label: string
  done: string
}

const PY_CORE_EXPORTS = new Set(['Client', 'Format', 'Pane', 'Server', 'Session', 'Window'])
const GO_PACKAGES: Record<string, string> = {
  tmux: 'github.com/libtmux/libtmux-go/tmux',
  tmuxtest: 'github.com/libtmux/libtmux-go/tmuxtest',
  tmuxq: 'github.com/libtmux/libtmux-go/tmuxq',
  workspace: 'github.com/libtmux/libtmux-go/workspace',
  mcp: 'github.com/libtmux/libtmux-go/mcp',
}

/**
 * Accurate quick-import statement for top-level symbols across ports.
 * Returns `undefined` for member symbols, private/internal symbols, external
 * extension functions, or unmapped sub-products so the UI never shows a broken import.
 */
export function portImportStatement(
  port: string | undefined,
  owner: ApiSymbol | undefined,
  rustPath?: string,
): ImportStatement | undefined {
  if (!owner || owner.parent) return undefined
  if (rustPath) {
    return {
      text: `use ${rustPath};`,
      lang: 'rust',
      label: 'Copy the use statement',
      done: 'Use statement copied',
    }
  }
  if (!port || !owner.name) return undefined

  const name = owner.name
  const qname = qualifiedNameOf(owner)
  const product = owner.product ?? 'core'

  if (name.startsWith('_') || qname.includes('._internal.')) return undefined

  switch (port) {
    case 'py': {
      if (product === 'core' && PY_CORE_EXPORTS.has(name) && qname === `libtmux.${name}`) {
        return { text: `from libtmux import ${name}`, lang: 'python', label: 'Copy the import statement', done: 'Import statement copied' }
      }
      const lastDot = qname.lastIndexOf('.')
      if (lastDot <= 0) return undefined
      const mod = qname.slice(0, lastDot)
      if (!mod || mod.startsWith('_') || mod.split('.').some((part) => part.startsWith('_'))) return undefined
      if (mod !== 'libtmux' && !mod.startsWith('libtmux.') && !mod.startsWith('tmuxp.') && mod !== 'tmuxp' && !mod.startsWith('libtmux_mcp.') && mod !== 'libtmux_mcp') {
        return undefined
      }
      return { text: `from ${mod} import ${name}`, lang: 'python', label: 'Copy the import statement', done: 'Import statement copied' }
    }
    case 'ts':
      return product === 'core'
        ? { text: `import { ${name} } from 'libtmux'`, lang: 'typescript', label: 'Copy the import statement', done: 'Import statement copied' }
        : undefined
    case 'go': {
      const prefix = qname.split('.')[0] ?? ''
      const pkg = GO_PACKAGES[prefix]
      return pkg
        ? { text: `import "${pkg}"`, lang: 'go', label: 'Copy the import statement', done: 'Import statement copied' }
        : undefined
    }
    case 'ruby':
      return product === 'core'
        ? { text: `require "libtmux"`, lang: 'ruby', label: 'Copy the require statement', done: 'Require statement copied' }
        : undefined
    case 'lua':
      return product === 'core'
        ? { text: `local libtmux = require("libtmux")`, lang: 'lua', label: 'Copy the require statement', done: 'Require statement copied' }
        : undefined
    case 'php':
      return qname.startsWith('LibTmux\\')
        ? { text: `use ${qname};`, lang: 'php', label: 'Copy the use statement', done: 'Use statement copied' }
        : undefined
    case 'csharp': {
      if (!qname.startsWith('LibTmux.')) return undefined
      const ns = qname.slice(0, qname.lastIndexOf('.'))
      return ns ? { text: `using ${ns};`, lang: 'csharp', label: 'Copy the using directive', done: 'Using directive copied' } : undefined
    }
    case 'cxx':
      return product === 'core' && qname.startsWith('libtmux::')
        ? { text: `#include <libtmux/libtmux.hpp>`, lang: 'cpp', label: 'Copy the include directive', done: 'Include directive copied' }
        : undefined
    case 'elixir':
      return qname === 'LibTmux' || qname.startsWith('LibTmux.')
        ? { text: `alias ${qname}`, lang: 'elixir', label: 'Copy the alias statement', done: 'Alias statement copied' }
        : undefined
    case 'haskell':
      return qname === 'LibTmux' || qname.startsWith('LibTmux.')
        ? { text: `import ${qname}`, lang: 'haskell', label: 'Copy the import statement', done: 'Import statement copied' }
        : undefined
    case 'julia': {
      const root = qname.split('.')[0]
      if (root === 'LibTmux' || root === 'LibTmuxMCP' || root === 'LibTmuxWorkspace') {
        return { text: `using ${root}`, lang: 'julia', label: 'Copy the using statement', done: 'Using statement copied' }
      }
      return undefined
    }
    case 'swift':
      return product === 'core'
        ? { text: `import LibTmux`, lang: 'swift', label: 'Copy the import statement', done: 'Import statement copied' }
        : undefined
    case 'java':
      return qname.startsWith('io.github.libtmux.')
        ? { text: `import ${qname};`, lang: 'java', label: 'Copy the import statement', done: 'Import statement copied' }
        : undefined
    case 'kotlin':
      return qname.startsWith('io.github.libtmux.')
        ? { text: `import ${qname}`, lang: 'kotlin', label: 'Copy the import statement', done: 'Import statement copied' }
        : undefined
    case 'scala':
      return qname.startsWith('io.github.libtmux.')
        ? { text: `import ${qname}`, lang: 'scala', label: 'Copy the import statement', done: 'Import statement copied' }
        : undefined
    case 'fsharp':
      return qname === 'LibTmux.FSharp' || qname.startsWith('LibTmux.FSharp.')
        ? { text: `open LibTmux.FSharp`, lang: 'fsharp', label: 'Copy the open statement', done: 'Open statement copied' }
        : undefined
    case 'ocaml': {
      const mod = qname.split('.')[0] ?? ''
      return mod.startsWith('Libtmux')
        ? { text: `open ${mod}`, lang: 'ocaml', label: 'Copy the open statement', done: 'Open statement copied' }
        : undefined
    }
    case 'perl':
      return qname === 'LibTmux' || qname.startsWith('LibTmux::')
        ? { text: `use ${qname};`, lang: 'perl', label: 'Copy the use statement', done: 'Use statement copied' }
        : undefined
    case 'raku':
      return product === 'core' && (qname === 'LibTmux' || qname.startsWith('LibTmux::'))
        ? { text: `use LibTmux;`, lang: 'raku', label: 'Copy the use statement', done: 'Use statement copied' }
        : undefined
    default:
      return undefined
  }
}
