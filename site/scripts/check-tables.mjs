#!/usr/bin/env node
import { newCheckPage } from './browser-context.mjs'
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { docsRoutePath } from '../src/lib/docs-paths.ts'

const base = (process.argv.find((arg) => arg.startsWith('http')) ?? 'http://localhost:8080').replace(/\/$/, '')
const content = fileURLToPath(new URL('../src/content/docs/', import.meta.url))
const paths = [
  ...globSync('**/*.{md,mdx}', { cwd: content })
    .map((path) => {
      const raw = readFileSync(join(content, path), 'utf8')
      const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(raw)?.[1] ?? ''
      const port = /^port:\s*['"]?([a-z]+)['"]?\s*$/m.exec(frontmatter)?.[1]
      const product = /^product:\s*['"]?(core|workspace|mcp)['"]?\s*$/m.exec(frontmatter)?.[1]
      const route = /^route:\s*['"]?([^'"\r\n]+)['"]?\s*$/m.exec(frontmatter)?.[1]
      const id = path.replace(/\.(md|mdx)$/, '').replace(/\/index$/, '')
      return `/${docsRoutePath({ id, data: { port, product, route } })}/`
    }),
  '/mcp/tools/',
  '/meta/parity/',
]
const browser = await chromium.launch({ channel: process.env.LIBTMUX_DOCS_BROWSER_CHANNEL })
let checked = 0
try {
  for (const width of [1440, 768, 390]) {
    const page = await newCheckPage(browser, base, { viewport: { width, height: 1000 } })
    for (const path of paths) {
      const response = await page.goto(base + path)
      assert(response?.ok(), `${path}: HTTP ${response?.status()}`)
      await page.evaluate(() => document.fonts.ready)
      const result = await page.evaluate(() => ({
        pageOverflow: document.documentElement.scrollWidth - innerWidth,
        // From a tablet up, the name of a row and the name of a tmux format, option or command stay on one line.
        broken: innerWidth < 768 ? [] : [...document.querySelectorAll('.prose td:first-child code, .prose td .tmux-mention code')]
          .filter((name) => /^\w+(\(\))?$/.test(name.textContent) && name.getClientRects().length > 1)
          .map((name) => name.textContent),
        tables: [...document.querySelectorAll('table')].map((table) => {
          const head = [...(table.tHead?.rows[0]?.cells ?? [])]
          const body = [...(table.tBodies[0]?.rows[0]?.cells ?? [])]
          const comparable = head.length === body.length &&
            [...head, ...body].every((cell) => cell.colSpan === 1)
          return {
            columns: comparable ? head.map((cell, i) =>
              Math.abs(cell.getBoundingClientRect().x - body[i].getBoundingClientRect().x),
            ) : [],
          }
        }),
      }))
      assert(result.pageOverflow <= 1, `${path} at ${width}px: page overflows by ${result.pageOverflow}px`)
      assert.deepEqual(result.broken, [], `${path} at ${width}px: names broken across lines in a table`)
      for (const table of result.tables) {
        assert(table.columns.every((offset) => offset <= 1),
          `${path} at ${width}px: header/body columns differ by ${table.columns.join(', ')}px`)
        checked++
      }
    }
    await page.close()
  }
  assert(checked > 0, 'No rendered tables checked')
  console.log(`Table layout: ${checked} tables checked at desktop, tablet and phone widths`)
} finally {
  await browser.close()
}
