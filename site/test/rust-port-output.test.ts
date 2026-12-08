import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { routesOf } from './core-routes'

const pages = [...new Set(['', ...routesOf('rs')])].map((route) => join(route, 'index.html'))
const rendered = process.env.LIBTMUX_DOCS_TEST_RUST_TREE

function missingPages(root: string): string[] {
  return pages.filter((page) => {
    const path = join(root, page)
    return !existsSync(path) || !statSync(path).isFile()
  })
}

const temporary: string[] = []
afterEach(() => { for (const root of temporary.splice(0)) rmSync(root, { recursive: true, force: true }) })

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'libtmux-rust-port-output-'))
  temporary.push(root)
  for (const page of pages) {
    const path = join(root, page)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, '<h1>Rust</h1>')
  }
  return root
}

describe('Rust port guide and reference output', () => {
  it('accepts a Rust tree without other ports or root prompts', () => {
    expect(missingPages(fixture())).toEqual([])
  })

  it.each(['guides/getting-started/index.html', 'reference/index.html'])(
    'refuses a missing %s', (page) => {
      const root = fixture()
      rmSync(join(root, page))
      expect(missingPages(root)).toEqual([page])
    },
  )

  it.skipIf(!rendered)('publishes every selected Rust guide and reference route', () => {
    const missing = missingPages(resolve(rendered!))
    expect(missing, `Missing Rust pages: ${missing.join(', ')}`).toEqual([])
  })
})
