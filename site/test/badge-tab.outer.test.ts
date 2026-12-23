import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { ApiSymbol } from '@libtmux/api-model/reference'
import { chromium, type Browser, type BrowserContextOptions, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { closeWindows, entry, go, symbolOf } from './api-page-fixtures'

vi.mock('astro:content', () => ({ getCollection: async () => [] }))

/**
 * The folder tab in a real browser (records 0082 and 0107): the site's own markup, styles and script, on a card too narrow for
 * its badges. The kind and Source keep their places, the badges between them scroll, and "+N" counts and shows those past the edge.
 */
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8')
const styles = ['tokens', 'gp-sphinx-tokens', 'api-kinds', 'kind-marks', 'api'].map((name) => read(`../src/styles/${name}.css`)).join('\n')
const MODIFIERS = ['async', 'static', 'readonly', 'classmethod', 'deprecated']
let browser: Browser
let script = ''
let markup = ''
/** The same tab with a first badge that no phone's row holds, with one badge beside a kind that leaves it hardly any row, and with an MCP tier as its only badge. */
let longBadge = ''
let narrowRow = ''
let tierAlone = ''
beforeAll(async () => {
  browser = await chromium.launch({ headless: true })
  const require = createRequire(realpathSync(new URL('../node_modules/astro/package.json', import.meta.url)))
  const { build } = await import(/* @vite-ignore */ pathToFileURL(require.resolve('vite')).href)
  const built = await build({ configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), logLevel: 'silent', build: {
    write: false, lib: { entry: fileURLToPath(new URL('../src/lib/badge-rail.ts', import.meta.url)), formats: ['es'], fileName: 'rail' },
  } })
  script = [built].flat()[0].output[0].code
  const document = await entry({ ...symbolOf(go, 'tmux.Pane.Capture'), modifiers: MODIFIERS } as ApiSymbol)
  const card = document.querySelector('dl.gp-sphinx-api-container')!, rail = card.querySelector('.api-rail')!
  markup = card.outerHTML
  rail.querySelector('.api-badge__label')!.textContent = 'io.github.libtmux:libtmux-clojure-core-async'
  longBadge = card.outerHTML
  const kind = card.querySelector('.api-corner > .api-leg .api-leg__w')!, word = kind.textContent
  while (rail.children.length > 1) rail.lastElementChild!.remove()
  rail.querySelector('.api-badge__label')!.textContent = 'libtmux-haskell'
  kind.textContent = 'data constructor'
  narrowRow = card.outerHTML
  kind.textContent = word
  rail.innerHTML = '<a class="mcp-tier" href="#">Inspect</a>'
  tierAlone = card.outerHTML
}, 60_000)
afterAll(async () => { await browser?.close(); await closeWindows() })

async function visit(width: number, check: (page: Page) => Promise<void>, { scripted = true, card = markup, ...options }: BrowserContextOptions & { scripted?: boolean, card?: string } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce', javaScriptEnabled: scripted, ...options })
  const page = await context.newPage()
  try {
    await page.route('https://docs.test/**', (route) => route.fulfill(route.request().url().endsWith('.js') ? { contentType: 'text/javascript', body: script }
      : { contentType: 'text/html', body: `<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>${styles} :root { --focus-ring-color: #ff00ff; } body { margin: 0; padding: 16px; }</style></head><body><p>Above</p>${card}
        ${scripted ? '<script type="module">import { initBadgeRails } from "/rail.js"; initBadgeRails(); document.documentElement.dataset.ready = ""</script>' : ''}</body></html>` }))
    await page.goto('https://docs.test/')
    if (scripted) await page.locator('html[data-ready]').waitFor()
    await check(page)
  } finally { await context.close() }
}
/** What a reader sees of the tab: each part's box against the card, and the badges that the row shows whole, from their start or to their end. */
const seen = (page: Page) => page.evaluate(async () => {
  // Without scripts the page runs no frame callbacks, and nothing in the tab waits for one.
  if (!matchMedia('(scripting: none)').matches) await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
  const tab = document.querySelector<HTMLElement>('.api-corner')!, rail = tab.querySelector<HTMLElement>('.api-rail')!, more = tab.querySelector<HTMLElement>('.api-tab-more')!
  const card = tab.closest('dl')!.getBoundingClientRect(), row = rail.getBoundingClientRect()
  const badges = [...rail.children].map((badge) => ({ word: badge.textContent!.trim(), box: badge.getBoundingClientRect() }))
  const ends = [...tab.children].filter((part) => part !== rail && part.getClientRects().length).map((part) => part.getBoundingClientRect())
  return {
    more: more.checkVisibility() ? { text: more.textContent, label: more.getAttribute('aria-label') } : null,
    whole: badges.filter(({ box }) => box.left >= row.left - 1 && box.right <= row.right + 1).map(({ word }) => word),
    started: badges.filter(({ box }) => box.left >= row.left - 1 && box.left < row.right - 1).map(({ word }) => word),
    ended: badges.filter(({ box }) => box.right <= row.right + 1 && box.right > row.left + 1).map(({ word }) => word),
    past: badges.filter(({ box }) => box.right > row.right + 1).length, before: badges.filter(({ box }) => box.left < row.left - 1).length,
    inside: ends.every((box) => box.left >= card.left && box.right <= card.right), sideways: document.documentElement.scrollWidth > innerWidth,
  }
})

/** Whether a scrolling box is masked, and at which sides the mask hides or dims a badge. */
const edges = (page: Page, box: string) => page.locator(box).evaluate((element) => {
  const style = getComputedStyle(element), side = (name: string) => ['cut', 'fade'].some((part) => parseFloat(style.getPropertyValue(`--${part}-${name}`)) > 0)
  return { drawn: style.maskImage !== 'none', start: side('start'), end: side('end') }
})
/** The sides where an edge of the row cuts a badge. */
const cuts = (page: Page) => page.locator('.api-rail').evaluate((rail) => {
  const row = rail.getBoundingClientRect(), cut = (at: number) => [...rail.children].map((badge) => badge.getBoundingClientRect()).some((box) => box.left < at - 0.5 && box.right > at + 0.5)
  return { start: cut(row.left), end: cut(row.right) }
})
/** Turn the wheel sideways over a box, as a reader does. Setting `scrollLeft` would also move a box that no reader can scroll. */
async function wheel(page: Page, box: string) {
  const { x, y, width, height } = (await page.locator(box).boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.wheel(2000, 0)
  await expect.poll(() => page.locator(box).evaluate((element) => Math.round(element.scrollWidth - element.clientWidth - element.scrollLeft))).toBeLessThanOrEqual(1)
}

describe('the folder tab on a card narrower than its badges', () => {
  it('shows every badge and no button where they fit', () => visit(1280, async (page) => {
    expect(await seen(page)).toMatchObject({ more: null, whole: MODIFIERS, inside: true })
  }), 30_000)

  it.each([375, 320])('counts the badges past the edge, and shows each of them on the way to the end and back, at %ipx', (width) => visit(width, async (page) => {
    const ends = () => page.evaluate(() => [...document.querySelectorAll('.api-corner > .api-badge:not(.api-tab-more)')].map((part) => Math.round(part.getBoundingClientRect().left)))
    const places = await ends()
    const shown = new Set<string>()
    let view = await seen(page)
    for (let press = 0; view.more?.text?.startsWith('+') && press < 10; press++) {
      expect(view).toMatchObject({ inside: true, sideways: false, more: { text: `+${view.past}`, label: `+${view.past} more ${view.past === 1 ? 'badge, scroll to it' : 'badges, scroll to them'}` } })
      for (const word of view.started) shown.add(word)
      await page.locator('.api-tab-more').click()
      view = await seen(page)
      expect(await ends(), 'the kind and Source keep their places').toEqual(places)
    }
    for (const word of view.started) shown.add(word)
    expect([...shown]).toEqual(MODIFIERS)
    expect(view.ended, 'the row ends with the last badge').toContain(MODIFIERS.at(-1))
    expect(view.more).toEqual({ text: `‹ ${view.before}`, label: `‹ ${view.before} earlier ${view.before === 1 ? 'badge, scroll to it' : 'badges, scroll to them'}` })
    await page.locator('.api-tab-more').click()
    expect(await seen(page)).toMatchObject({ before: 0 })
  }), 30_000)

  it.each([
    { width: 375, name: 'a long badge', card: () => longBadge },
    { width: 320, name: 'a long badge', card: () => longBadge },
    { width: 320, name: 'a badge beside a long kind on a touch screen', card: () => narrowRow, last: 'libtmux-haskell', touch: true },
  ])('shows every part of $name on the way to the end, where the row is narrower, at $width px', ({ width, card, last = MODIFIERS.at(-1)!, touch = false }) => visit(width, async (page) => {
    /** The part of the first badge that this stop shows clear of the fades. */
    const part = () => page.evaluate(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const rail = document.querySelector<HTMLElement>('.api-rail')!, row = rail.getBoundingClientRect(), badge = rail.firstElementChild!.getBoundingClientRect()
      const dim = (side: string) => ['cut', 'fade'].reduce((sum, name) => sum + parseFloat(rail.style.getPropertyValue(`--${name}-${side}`)), 0)
      return { from: Math.max(row.left + dim('start'), badge.left) - badge.left, to: Math.min(row.right - dim('end'), badge.right) - badge.left, width: badge.width, row: row.width }
    })
    let view = await part(), shown = 0
    expect(view.width, 'the badge is wider than the row').toBeGreaterThan(view.row)
    for (let press = 0; press < 20; press++) {
      if (view.from <= shown + 1) shown = Math.max(shown, view.to)
      if (!(await seen(page)).more?.text?.startsWith('+')) break
      await page.locator('.api-tab-more').click()
      view = await part()
    }
    expect(shown).toBeGreaterThanOrEqual(view.width - 1)
    expect((await seen(page)).ended).toContain(last)
  }, { card: card(), hasTouch: touch, isMobile: touch }), 30_000)

  it('fades the row at each edge that cuts a badge', () => visit(375, async (page) => {
    await seen(page)
    expect(await cuts(page)).toEqual({ start: false, end: true })
    expect(await edges(page, '.api-rail')).toEqual({ drawn: true, start: false, end: true })
    await page.locator('.api-rail').evaluate((rail) => { rail.scrollLeft = rail.children[0]!.getBoundingClientRect().width / 2 })
    await seen(page)
    expect(await cuts(page)).toMatchObject({ start: true })
    expect(await edges(page, '.api-rail')).toEqual({ drawn: true, ...await cuts(page) })
  }), 30_000)

  it('gives the row the room of Source\'s word under 22rem, unless an MCP tier is its only badge', async () => {
    const word = (page: Page) => page.locator('.api-corner > .api-source-anchor > .api-leg__w').isVisible()
    await visit(375, async (page) => expect(await word(page)).toBe(true))
    await visit(320, async (page) => {
      expect(await word(page)).toBe(false)
      expect(await page.getByRole('link', { name: /^Source of / }).isVisible()).toBe(true)
    })
    await visit(320, async (page) => {
      expect(await word(page)).toBe(true)
      expect(await seen(page)).toMatchObject({ more: null, whole: ['Inspect'], inside: true })
    }, { card: tierAlone })
  }, 60_000)

  it('lets an MCP tier grow with the text', () => visit(1280, async (page) => {
    expect(await page.locator('.mcp-tier').evaluate((tier: HTMLElement) => { tier.style.cssText = 'display: inline-flex; font-size: 32px'; return tier.clientHeight })).toBeGreaterThanOrEqual(32)
  }, { card: tierAlone }), 30_000)

  it('keeps an MCP tier as tall as the kind beside it when the reader enlarges text', () => visit(1280, async (page) => {
    const heights = (size: string) => page.evaluate((fontSize) => {
      document.documentElement.style.fontSize = fontSize
      return ['.api-corner > .api-leg', '.mcp-tier'].map((part) => document.querySelector(part)!.getBoundingClientRect().height)
    }, size)
    for (const size of ['100%', '200%']) { const [kind, tier] = await heights(size); expect(tier, size).toBe(kind) }
  }, { card: tierAlone }), 30_000)

  it('draws the whole focus ring inside a badge, where the row does not clip it', () => visit(375, async (page) => {
    await page.locator('.api-rail > a').first().focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    const ring = await page.locator('.api-rail > a:focus-visible').evaluate((badge) => { const { outlineStyle, outlineWidth, outlineOffset } = getComputedStyle(badge); return { outlineStyle, outlineWidth: parseFloat(outlineWidth), reach: parseFloat(outlineWidth) + parseFloat(outlineOffset) } })
    expect(ring).toEqual({ outlineStyle: 'solid', outlineWidth: 2, reach: 0 })
  }), 30_000)

  it('draws no scrollbar over the badges', () => visit(375, async (page) => {
    // This browser hides every scrollbar, so the rule is read, not its effect.
    expect(await page.locator('.api-rail').evaluate((rail) => getComputedStyle(rail).scrollbarWidth)).toBe('none')
  }), 30_000)

  it('keeps the row out of the Tab order', () => visit(375, async (page) => {
    // Firefox makes a scrolling box a Tab stop unless it is told not to.
    expect(await page.locator('.api-rail').getAttribute('tabindex')).toBe('-1')
  }), 30_000)

  it('watches one tab once, however often a navigation starts it', () => visit(375, async (page) => {
    await page.addScriptTag({ type: 'module', content: `
      const { observe, disconnect } = ResizeObserver.prototype, observers = new Set()
      ResizeObserver.prototype.observe = function (...args) { observers.add(this); return observe.apply(this, args) }
      ResizeObserver.prototype.disconnect = function () { observers.delete(this); return disconnect.apply(this) }
      const { initBadgeRails } = await import('/rail.js')
      for (let visits = 0; visits < 3; visits++) initBadgeRails()
      document.documentElement.dataset.watching = observers.size` })
    await expect.poll(() => page.locator('html').getAttribute('data-watching')).toBe('1')
  }), 30_000)

  it('keeps "+N" in its system colours under the pointer, and fades nothing, in forced colours', () => visit(375, async (page) => {
    const more = page.locator('.api-tab-more'), colours = () => more.evaluate((button) => { const { backgroundColor, color } = getComputedStyle(button); return { backgroundColor, color } })
    const system = await page.evaluate(() => {
      const probe = document.body.appendChild(Object.assign(document.createElement('i'), { style: 'forced-color-adjust: none; background: ButtonFace; color: ButtonText' }))
      const { backgroundColor, color } = getComputedStyle(probe)
      return { backgroundColor, color }
    })
    expect(await colours()).toEqual(system)
    await more.hover()
    expect(await colours()).toEqual(system)
    expect(await edges(page, '.api-rail')).toMatchObject({ drawn: false })
  }, { forcedColors: 'active' }), 30_000)

  it('brings a focused badge into the row', () => visit(375, async (page) => {
    const last = page.locator('.api-rail > a').last()
    await last.focus()
    expect((await seen(page)).started).toContain((await last.textContent())!.trim())
  }), 30_000)

  it('drops the button, and gives its focus to Source, once the card has room', () => visit(375, async (page) => {
    await page.locator('.api-tab-more').focus()
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.locator('.api-tab-more').waitFor({ state: 'hidden' })
    expect(await seen(page)).toMatchObject({ more: null, whole: MODIFIERS })
    // Focus on any other badge would open its preview card.
    expect(await page.evaluate(() => document.activeElement?.matches('.api-corner > .api-source-anchor'))).toBe(true)
  }), 30_000)

  it('still scrolls, and fades where more badges follow, without the script', () => visit(375, async (page) => {
    expect(await seen(page)).toMatchObject({ more: null, inside: true, sideways: false })
    await expect.poll(() => edges(page, '.api-rail')).toEqual({ drawn: true, start: false, end: true })
    await wheel(page, '.api-rail')
    expect((await seen(page)).ended).toContain(MODIFIERS.at(-1))
    await expect.poll(() => edges(page, '.api-rail')).toEqual({ drawn: true, start: true, end: false })
  }, { scripted: false }), 30_000)

  it('scrolls as one row on a zoomed phone, down to a Source that keeps its name', () => visit(187, async (page) => {
    expect(await seen(page)).toMatchObject({ more: null })
    expect(await page.locator('.api-corner').evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
    await expect.poll(() => edges(page, '.api-corner')).toEqual({ drawn: true, start: false, end: true })
    await wheel(page, '.api-corner')
    await expect.poll(() => edges(page, '.api-corner')).toEqual({ drawn: true, start: true, end: false })
    const source = page.getByRole('link', { name: /^Source of / })
    expect(await source.evaluate((link) => { const box = link.getBoundingClientRect(), tab = link.parentElement!.getBoundingClientRect(); return box.width > 0 && box.right <= tab.right + 1 && box.left >= tab.left })).toBe(true)
  }), 30_000)

  it.each([375, 187])('gives each link and the button a touch target of 44px each way, at %ipx', (width) => visit(width, async (page) => {
    const targets = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.api-corner > a, .api-tab-more, .api-rail > a:first-child')].filter((part) => part.getClientRects().length).map((part) => {
      part.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'instant' })
      const box = part.getBoundingClientRect(), hit = (x: number, y: number) => part.contains(document.elementFromPoint(x, y))
      const middle = box.left + box.width / 2
      let top = box.bottom - 1, left = middle, right = middle
      while (top > box.bottom - 64 && hit(middle, top)) top--
      while (left > box.left - 64 && hit(left, box.bottom - 4)) left--
      while (right < box.right + 64 && hit(right, box.bottom - 4)) right++
      return { part: part.textContent!.trim(), tall: box.bottom - top >= 43, wide: right - left >= 43 }
    }))
    expect(targets.length).toBeGreaterThan(width === 375 ? 2 : 1)
    expect(targets.filter(({ tall, wide }) => !tall || !wide)).toEqual([])
  }, { hasTouch: true, isMobile: true }), 30_000)

  it('prints one row of badges close above the card on an ordinary page', () => visit(718, async (page) => {
    await page.emulateMedia({ media: 'print' })
    const { rows, gap } = await page.evaluate(() => ({
      rows: new Set([...document.querySelectorAll('.api-corner .api-badge')].filter((badge) => badge.getClientRects().length).map((badge) => Math.round(badge.getBoundingClientRect().bottom))).size,
      gap: document.querySelector('dl')!.getBoundingClientRect().top - document.querySelector('p')!.getBoundingClientRect().bottom,
    }))
    expect(rows).toBe(1)
    expect(gap).toBeLessThan(30)
  }), 30_000)

  it('prints every badge between a narrow card and the text above it, none over another', () => visit(375, async (page) => {
    await page.emulateMedia({ media: 'print' })
    expect(await page.evaluate(() => Math.min(...[...document.querySelectorAll('.api-corner .api-badge')].filter((badge) => badge.getClientRects().length).map((badge) => badge.getBoundingClientRect().top)) - document.querySelector('p')!.getBoundingClientRect().bottom)).toBeGreaterThanOrEqual(0)
    const boxes = await page.evaluate(() => [...document.querySelectorAll('.api-corner .api-badge')].filter((badge) => badge.getClientRects().length).map((badge) => { const { left, right, top, bottom } = badge.getBoundingClientRect(); return { left, right, top, bottom } }))
    expect(boxes).toHaveLength(MODIFIERS.length + 2)
    // An upper row has no card under it, so a two-part badge, whose floor is open on a screen, draws it here.
    const floors = await page.evaluate(() => [...document.querySelectorAll('.api-corner .api-leg')].map((badge) => getComputedStyle(badge))
      .map((style) => `${style.borderBottomWidth} ${style.borderBottomStyle} ${style.borderBottomColor}`))
    expect(floors).toEqual(['1px solid rgb(0, 0, 0)', '1px solid rgb(0, 0, 0)'])
    expect(Math.max(...boxes.map(({ right }) => right))).toBeLessThanOrEqual(375 - 16)
    expect(Math.min(...boxes.map(({ left }) => left))).toBeGreaterThanOrEqual(16)
    for (const [index, a] of boxes.entries()) for (const b of boxes.slice(index + 1)) expect(Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5).toBe(false)
  }), 30_000)
})
