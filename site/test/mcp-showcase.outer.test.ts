import { readFileSync } from 'node:fs'
import { createComponent, renderTemplate } from 'astro/runtime/server/index.js'
import { chromium, type Browser } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mcpShowcase } from '../src/lib/mcp-showcase'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'

/**
 * The showcase's tier rows in a real browser, for the boxes its stylesheet makes.
 *
 * The home draws one row per tier (#444): the tier's badge, what it permits and a count that links to the Tools
 * index on that tier. The rows share three columns through a subgrid, so the sentences line up from one row to the
 * next, and on a phone the sentence takes the full width under the badge and the count. Neither is a claim a
 * parsed document can make. The tool names are the index's business, not the home's (record 0102), so no link
 * here goes to a protocol object. The count is a grid item, which the browser blockifies; it holds inline text
 * only, which `check-dev.mjs` reads as a link form that is not a card.
 *
 * The component's `<style>` is applied unscoped over the site's own tokens and the shared tier badge; the claims
 * are about boxes, not about the colours of the tokens it reads.
 */
const read = (name: string) => readFileSync(new URL(`../src/${name}`, import.meta.url), 'utf8')
const COMPONENT = /<style>([\s\S]*?)<\/style>/.exec(read('components/mcp/McpShowcase.astro'))![1]!
const STYLES = `${read('styles/tokens.css')}\n${read('styles/mcp-showcase.css')}\n${COMPONENT}
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 52rem; padding: 0 1rem; font: 16px/1.5 sans-serif; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); }`
const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre>${props.code}</pre>`)

let browser: Browser
let page: string
let tiers: number

beforeAll(async () => {
  browser = await chromium.launch({ headless: true })
  const component = await loadAstroTemplate('components/mcp/McpShowcase.astro', { modules: { 'astro-expressive-code/components': { Code } } })
  const showcase = (await mcpShowcase('go', 'latest'))!
  tiers = showcase.groups.filter((group) => group.tier).length
  page = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>MCP</title><style>${STYLES}</style></head><body>${await renderAstroTemplate(component, { props: { showcase, part: 'tools' } })}</body></html>`
}, 60_000)
afterAll(async () => { await browser?.close() })

/** Each tier row's badge, sentence and count as boxes, with the list they sit in and what the count holds. */
async function measure(width: number) {
  const context = await browser.newContext({ viewport: { width, height: 1000 } })
  const tab = await context.newPage()
  await tab.setContent(page)
  const result = await tab.evaluate(() => {
    const box = (node: Element) => {
      const { left, right, top, bottom, width, height } = node.getBoundingClientRect()
      return { left, right, top, bottom, width, height, middle: (top + bottom) / 2 }
    }
    const list = document.querySelector('ul.mcp-tiers')!
    return {
      list: box(list),
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      toolNames: document.querySelectorAll('a.mcp-tool__name').length,
      rows: [...list.querySelectorAll('li.mcp-tierrow')].map((row) => {
        const link = row.querySelector<HTMLElement>('a.mcp-tierrow__link')!
        return {
          badge: box(row.querySelector('.mcp-tier')!), what: box(row.querySelector('.mcp-tierrow__what')!), link: box(link),
          blocks: link.querySelectorAll('p, div, ul, ol, li, table, pre, section, h1, h2, h3, h4, h5, h6').length,
        }
      }),
    }
  })
  await context.close()
  return result
}

describe('the MCP showcase in Chromium', { timeout: 60_000 }, () => {
  it('lines the badge, the sentence and the count up on one row, in columns the rows share', async () => {
    const { rows, list, sideways, toolNames } = await measure(1440)
    expect(rows).toHaveLength(tiers)
    expect(toolNames, 'the tool names are listed on the Tools index, not here').toBe(0)
    for (const row of rows) {
      expect(row.badge.right).toBeLessThanOrEqual(row.what.left)
      expect(row.what.right).toBeLessThanOrEqual(row.link.left)
      expect(Math.abs(row.badge.middle - row.what.middle), 'the badge and the sentence share a line').toBeLessThanOrEqual(1)
      expect(Math.abs(row.link.middle - row.what.middle), 'the count and the sentence share a line').toBeLessThanOrEqual(1)
      expect(row.blocks, 'the count holds inline text only, so it is not a card').toBe(0)
    }
    for (const column of ['badge', 'what', 'link'] as const) {
      expect(new Set(rows.map((row) => Math.round(row[column].left))).size, `${column}: the rows share one column`).toBe(1)
    }
    expect(Math.round(rows[0]!.link.right), 'the counts end at the list\'s edge').toBe(Math.round(list.right))
    expect(sideways).toBeLessThanOrEqual(0)
  })

  it('puts the badge and the count on the first line of a phone row, and the sentence under them across the full width', async () => {
    const { rows, list, sideways } = await measure(390)
    expect(rows).toHaveLength(tiers)
    for (const row of rows) {
      expect(Math.abs(row.badge.middle - row.link.middle), 'the badge and the count share a line').toBeLessThanOrEqual(1)
      expect(row.what.top, 'the sentence starts under both').toBeGreaterThanOrEqual(Math.max(row.badge.bottom, row.link.bottom))
      expect(Math.abs(row.what.left - list.left)).toBeLessThanOrEqual(1)
      expect(Math.abs(row.what.right - list.right)).toBeLessThanOrEqual(1)
      expect(Math.abs(row.link.right - list.right), 'the count ends at the list\'s edge').toBeLessThanOrEqual(1)
    }
    expect(sideways).toBeLessThanOrEqual(0)
  })
})
