import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { chromium, type Browser } from 'playwright'
import { createRenderer } from 'astro-expressive-code'
import { toHtml } from 'astro-expressive-code/hast'
import ecConfig from '../ec.config.mjs'

const read = (path: string) => readFileSync(new URL(`../src/styles/${path}`, import.meta.url), 'utf8')
let browser: Browser
let body: string

beforeAll(async () => {
  const renderer = await createRenderer(ecConfig)
  const { renderedGroupAst } = await renderer.ec.render({ code: Array(40).fill(`run(${'"a long argument", '.repeat(12)})`).join('\n'), language: 'ts', meta: 'height="8"' })
  body = `<style>${read('gp-sphinx-tokens.css')}${read('tokens.css')}${read('scrollbars.css')}${renderer.baseStyles}${renderer.themeStyles}</style>
    <div id="box" style="overflow: scroll; width: 200px; height: 100px"><div style="width: 900px; height: 900px"></div></div>
    <div id="hidden" style="overflow: scroll; width: 200px; height: 100px; scrollbar-width: none"><div style="width: 900px; height: 900px"></div></div>
    <div id="code">${toHtml(renderedGroupAst)}</div><div style="height: 3000px"></div>`
  // Playwright hides every scrollbar in a headless browser unless told not to.
  browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ['--hide-scrollbars'] })
}, 60_000)
afterAll(() => browser?.close())

async function measure(mode: 'light' | 'dark', options: Parameters<Browser['newPage']>[0] = {}) {
  const page = await browser.newPage(options)
  try {
    await page.setContent(`<!doctype html><html data-theme-mode="${mode}">${body}</html>`)
    return await page.evaluate(() => {
      const root = document.documentElement
      const lane = (element: HTMLElement) => {
        const { borderLeftWidth, borderRightWidth } = getComputedStyle(element)
        return element.offsetWidth - element.clientWidth - parseFloat(borderLeftWidth) - parseFloat(borderRightWidth)
      }
      const probe = document.createElement('i')
      root.append(probe)
      const colour = (value: string) => { probe.style.color = value; return getComputedStyle(probe).color }
      const thumb = (element: Element) => getComputedStyle(element, '::-webkit-scrollbar-thumb').backgroundColor
      const box = document.querySelector<HTMLElement>('#box')!
      const code = document.querySelector<HTMLElement>('#code pre')!
      return {
        lanes: [innerWidth - root.clientWidth, lane(box), lane(code), lane(document.querySelector('#hidden')!)],
        thumbs: [...new Set([root, box, code].map(thumb))],
        token: colour('var(--control-border)'),
        // Chrome draws its own bar, arrows and all, on an element that has either property.
        native: [root, box, code].map((element) => getComputedStyle(element)).flatMap((style) => [style.scrollbarWidth, style.scrollbarColor]),
      }
    })
  } finally {
    await page.close()
  }
}

describe('every scrollbar', () => {
  it.each(['light', 'dark'] as const)('is slim and in the %s theme’s colour on the page, a box and a code block', async (mode) => {
    const { lanes, thumbs, token, native } = await measure(mode)
    expect(lanes).toEqual([8, 8, 8, 0])
    expect(thumbs).toEqual([token])
    expect(new Set(native)).toEqual(new Set(['auto']))
  })

  it('leaves a touch screen’s bars over the page, in the theme’s colour', async () => {
    const { lanes, token, native } = await measure('dark', { isMobile: true, hasTouch: true })
    expect(lanes).toEqual([0, 0, 0, 0])
    expect(new Set(native)).toEqual(new Set(['thin', `${token} rgba(0, 0, 0, 0)`]))
  })

  it('leaves the system’s own bars in forced colours', async () => {
    expect((await measure('dark', { forcedColors: 'active' })).lanes[1]).toBeGreaterThan(8)
  })
})
