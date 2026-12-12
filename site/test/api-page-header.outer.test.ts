import { readFileSync } from 'node:fs'
import { chromium } from 'playwright'
import { expect, it } from 'vitest'
import { siteCss } from './site-css'

const api = readFileSync(new URL('../src/styles/api.css', import.meta.url), 'utf8')

it('keeps the Rust client row and summary stable while the page font loads', { timeout: 60_000 }, async () => {
  const browser = await chromium.launch({ headless: true })
  try {
    const page = await browser.newPage({ isMobile: true, hasTouch: true })
    // Measured fallback text widths keep the check independent of the fonts installed on the runner.
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width">
      <style>${await siteCss(['px-4'])}\n${api}</style>
      <header class="api-reference-heading px-4"><div class="api-reference-eyebrow">
        <span style="width:70px">struct</span>
        <span class="api-client-switch">
          <a aria-current="page"><span style="width:61px">Blocking</span></a><a><span style="width:32px">Tokio</span></a>
        </span>
        <details class="api-build"><summary><span style="width:32px">Build</span>
          <span class="api-build__state" style="width:47px">default</span><svg width="12" height="12"></svg>
        </summary></details>
      </div><p class="api-reference-summary">One tmux pane, as reached through one window link.</p></header>`)
    for (const width of [320, 384, 402, 416]) {
      await page.setViewportSize({ width, height: 714 })
      const client = (await page.locator('.api-client-switch').boundingBox())!
      const build = (await page.locator('summary').boundingBox())!
      expect(build.y, `Build wrapped at ${width}px`).toBeLessThan(client.y + client.height)
      expect(await page.locator('.api-build__state').isVisible()).toBe(width >= 384)
    }
    // At this width only Plex used to fit the Pane summary on one line.
    await page.setViewportSize({ width: 411, height: 777 })
    const [fallback, plex] = await page.locator('.api-reference-summary').evaluate((summary) => {
      const range = document.createRange()
      range.selectNodeContents(summary)
      summary.style.whiteSpace = 'nowrap'
      const natural = range.getBoundingClientRect().width
      summary.style.whiteSpace = ''
      return [421, 372].map((width) => {
        summary.style.fontSize = `${width / natural}rem`
        return summary.getBoundingClientRect().height
      })
    })
    expect(plex).toBe(fallback)
  } finally { await browser.close() }
})
