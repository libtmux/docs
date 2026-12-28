import assert from 'node:assert/strict'
import { newCheckContext } from './browser-context.mjs'

/**
 * A port landing and the product homes keep their layout from first paint to ready.
 *
 * The design system asks for zero layout shift from players, tabs, filters and panes. This probe measures
 * `layout-shift` entries (those without recent input) from navigation to the point where the page's scripts
 * have bound, on a landing's three Core programs and on the Core, MCP and Workspace homes, at a phone and a
 * desktop width, in both colour schemes. A shift is named by the element that moved, so a failure points at
 * the element that grew rather than at a score.
 *
 * A shift counts once the document has finished parsing. Before that the browser paints what has arrived, and
 * the strip or a column that is still streaming in settles as its siblings are parsed; that is the order a
 * server sends the page in, and no script or stylesheet of the page decides it. After parsing, every move is
 * the page changing itself: a script closing a list, a button unhidden, a face swapped in.
 *
 * Run it against a production build, where it reads 0: a dev server adds its own shifts. The Go tree is built
 * like `scripts/build-site.sh` builds it (`LIBTMUX_DOCS_BASE=/go/ ... astro build`) and served so that
 * `/go/` maps to the build directory:
 *
 *   node scripts/check-landing-shift.mjs http://127.0.0.1:4321 go
 *
 * The root landing (`/`) draws the default language's block and fetches another when it is chosen. `root`
 * measures it for the default language and for a deep link (`?port=ts`), which keeps the default hidden, in its
 * place, until the chosen block arrives. On the default page it also checks that a failed switch leaves
 * the example in place while the reader decides whether to retry.
 *
 *   node scripts/check-landing-shift.mjs http://127.0.0.1:4321 root
 */

export const WIDTHS = [390, 1280]
export const SCHEMES = ['light', 'dark']
/** Product homes under a port's version root. Each one carries a player or a chrome strip that must not move. */
export const PRODUCT_HOMES = ['core/', 'mcp/', 'workspace/']
/** What the page may still add before it counts as settled: the showcase binds its script on `data-live`. */
const BOUND = '[data-core-plan]:not([data-live]), [data-home-landing][aria-busy]'

/** Records layout shifts with the element that moved, from the first byte. */
function recordShifts() {
  window.__shift = 0
  window.__streamed = 0
  window.__sources = []
  // The shifts before the parser finishes are the page arriving, not the page moving.
  let parsed = Infinity
  document.addEventListener('readystatechange', () => { if (document.readyState !== 'loading') parsed = Math.min(parsed, performance.now()) })
  const name = (node) => {
    if (!node || node.nodeType !== 1) return String(node?.nodeName)
    const classes = [...node.classList].slice(0, 3).map((c) => `.${c}`).join('')
    return `${node.localName}${node.id ? `#${node.id}` : ''}${classes}`
  }
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      if (entry.hadRecentInput) continue
      if (entry.startTime < parsed) { window.__streamed += entry.value; continue }
      window.__shift += entry.value
      for (const source of entry.sources ?? []) {
        const { previousRect: before, currentRect: after } = source
        window.__sources.push(`${Math.round(entry.startTime)}ms ${entry.value.toFixed(4)} ${name(source.node)} y ${Math.round(before.y)}->${Math.round(after.y)} h ${Math.round(before.height)}->${Math.round(after.height)} x ${Math.round(before.x)}->${Math.round(after.x)} w ${Math.round(before.width)}->${Math.round(after.width)}`)
      }
    }
  }).observe({ type: 'layout-shift', buffered: true })
}

/**
 * Load `url` and return the layout shift, after parsing, up to the moment its scripts have bound and a further
 * second has passed (`streamed` is what moved while the page was still arriving). `disturb` runs once the page is ready, for a probe that must prove it sees a shift.
 */
export async function measureShift(browser, base, url, { width, colorScheme, disturb } = {}) {
  const context = await newCheckContext(browser, base, { viewport: { width, height: width < 600 ? 844 : 900 }, colorScheme })
  try {
    const page = await context.newPage()
    await page.addInitScript(recordShifts)
    const response = await page.goto(url, { waitUntil: 'load' })
    assert(response?.ok(), `${url} answers (${response?.status()})`)
    await page.waitForFunction(() => document.documentElement.dataset.pageReadiness === 'ready', null, { timeout: 60000 })
    await page.waitForFunction((selector) => !document.querySelector(selector), BOUND, { timeout: 60000 })
    if (disturb) await page.evaluate(disturb)
    await page.waitForTimeout(1000)
    return await page.evaluate(() => ({ shift: window.__shift, streamed: window.__streamed, sources: window.__sources }))
  } finally {
    await context.close()
  }
}

/** A new line in either introduction or the example picker moves the whole player. */
async function checkFontSwap(page) {
  for (const width of [320, 411, 540, 800, 1024, 1114]) {
    await page.setViewportSize({ width, height: 777 })
    const [plex, fallback] = await page.locator('main').evaluate(async (main) => {
      await document.fonts.ready
      const parts = main.querySelectorAll('.port-hero h1, .port-hero--product .port-hero__tagline, [data-port-definition], .port-hero__links, .core-showcase__picker')
      const heights = () => [...parts].map((part) => part.offsetHeight)
      const before = heights()
      main.style.fontFamily = getComputedStyle(main).fontFamily.split(',').slice(1).join(',')
      const after = heights()
      main.style.removeProperty('font-family')
      return [before, after]
    })
    assert(plex.length > 0, `${page.url()}: the page has a heading to check`)
    assert.deepEqual(plex, fallback, `${page.url()} at ${width}px: the heading, introduction, links and example picker keep their height when the font loads`)
  }
}

/** Every example is one choice away in the dropdown, whose own size does not follow the name it shows. */
async function checkPicker(page) {
  const menu = page.locator('.core-showcase__menu:visible')
  for (const width of [390, 1024]) {
    await page.setViewportSize({ width, height: 768 })
    const summary = menu.locator('summary')
    const size = () => page.locator('.core-showcase__picker:visible').evaluate((bar) => [bar, bar.querySelector('summary')].map((part) => [part.offsetWidth, part.offsetHeight]))
    const before = await size()
    const options = menu.locator('[data-capability-option]')
    // Last to first, so the page ends on the example it opened with.
    for (let index = await options.count() - 1; index >= 0; index--) {
      await summary.click()
      const id = await options.nth(index).getAttribute('data-capability-option')
      await options.nth(index).click()
      const where = `${page.url()} at ${width}px`
      assert.deepEqual(await size(), before, `${where}: the dropdown keeps its size when it shows ${id}`)
      assert(await page.locator(`[data-capability-panel="${id}"]`).isVisible(), `${where}: choosing ${id} shows its program`)
      assert.equal(await page.locator('[data-capability-panel]:visible').count(), 1, `${where}: one program shows at a time`)
      assert(await summary.evaluate((node) => node === document.activeElement && !node.parentElement.open), `${where}: choosing ${id} closes the menu and returns focus to it`)
    }
    // The button beside it goes through the same list in order, and past the last example to the first.
    const ids = await options.evaluateAll((links) => links.map((link) => link.dataset.capabilityOption))
    for (const id of [...ids.slice(1), ids[0]]) {
      await page.locator('[data-capability-next]:visible').click()
      assert(await page.locator(`[data-capability-panel="${id}"]`).isVisible(), `${page.url()} at ${width}px: the next example is ${id}`)
      assert.deepEqual(await size(), before, `${page.url()} at ${width}px: the dropdown keeps its size when it shows ${id}`)
    }
  }
}

/** Check the initial Core panel and return its capability ids in tab order. */
async function checkCorePanel(browser, base, url, homes) {
  const context = await newCheckContext(browser, base, { viewport: { width: 1280, height: 900 } })
  try {
    const page = await context.newPage()
    await page.goto(url, { waitUntil: 'load' })
    const install = page.locator('[data-landing-panel="core"] .landing-install .lm-pkg-install')
    if (await install.count()) {
      const slack = await install.evaluate((widget) => widget.closest('.landing-panel').getBoundingClientRect().bottom
        - widget.getBoundingClientRect().bottom - parseFloat(getComputedStyle(widget).marginBlockEnd))
      assert(slack < 1, `${url}: another product leaves ${slack}px below the Core installer`)
    }
    const capabilities = await page.locator('nav[aria-label="Examples"] [data-capability-option]').evaluateAll((links) => links.map((link) => link.dataset.capabilityOption))
    await checkFontSwap(page)
    const workspace = page.locator('[data-landing-product][value="workspace"]')
    if (await workspace.count()) {
      await workspace.check()
      assert(await page.locator('[data-landing-panel="workspace"]').isVisible(), 'the workspace panel opens')
      assert(await page.locator('[data-landing-panel="core"]').isHidden(), 'the Core player leaves the workspace layout')
    }
    if (homes.includes('core/')) {
      await page.goto(`${url}core/`, { waitUntil: 'load' })
      await checkFontSwap(page)
      if (capabilities.length > 1) await checkPicker(page)
    }
    return capabilities
  } finally {
    await context.close()
  }
}

/** Zero, to the precision a browser reports a sub-pixel shift. */
export const SHIFT_LIMIT = 0.00001

export async function checkLandingShift(browser, base, { port = 'go', widths = WIDTHS, schemes = SCHEMES, homes = PRODUCT_HOMES } = {}) {
  const root = `${base.replace(/\/$/, '')}/${port}/`
  const ids = await checkCorePanel(browser, base, root, homes)
  assert(ids.length >= 1, `${port}: the landing offers a Core program`)
  const pages = [...ids.map((id, index) => (index === 0 ? '' : `?capability=${id}`)), ...homes]
  const failures = []
  for (const width of widths) {
    for (const colorScheme of schemes) {
      for (const page of pages) {
        const { shift, streamed, sources } = await measureShift(browser, base, `${root}${page}`, { width, colorScheme })
        console.log(`  ${port} ${width}px ${colorScheme} ${page || '(landing)'}: shift ${shift.toFixed(5)} (${streamed.toFixed(5)} while streaming in)`)
        if (shift > SHIFT_LIMIT) failures.push(`${port} ${width}px ${colorScheme} ${page || '(landing)'}: layout shift ${shift.toFixed(5)}\n    ${sources.join('\n    ')}`)
      }
    }
  }
  assert.deepEqual(failures, [], `${port}: nothing moves between first paint and ready\n${failures.join('\n')}`)
  console.log(`${port} landing (${ids.length} Core programs) and ${homes.join(', ')}: layout shift 0 at ${widths.join(', ')}px in ${schemes.join(' and ')} PASS`)
}

/** The root landing as a reader opens it: with the default language, and with one named in the address. */
export const ROOT_PAGES = ['', '?port=ts']

/** Check the actual block, since the address changes before the language arrives. */
async function checkRootLanguage() {
  const current = document.querySelector('[data-home-landing] > [data-home-language]')
  const port = new URL(location.href).searchParams.get('port')
  if (port) {
    if (current.dataset.homeLanguage !== port) throw new Error(`Expected ${port}, found ${current.dataset.homeLanguage}`)
    return
  }
  const landing = window.lmHomeLanding
  const top = current.getBoundingClientRect().top
  landing.prefetch = () => Promise.reject(new Error('offline'))
  await landing.show('ts')
  if (!document.querySelector('[data-home-notice]')?.offsetHeight) throw new Error('No visible retry notice')
  if (!current.isConnected || current.getBoundingClientRect().top !== top) throw new Error('The notice displaced the current language')
}

export async function checkRootLandingShift(browser, base, { widths = WIDTHS, schemes = SCHEMES, pages = ROOT_PAGES } = {}) {
  const root = `${base.replace(/\/$/, '')}/`
  const failures = []
  for (const width of widths) {
    for (const colorScheme of schemes) {
      for (const page of pages) {
        const { shift, streamed, sources } = await measureShift(browser, base, `${root}${page}`, { width, colorScheme, disturb: checkRootLanguage })
        console.log(`  root ${width}px ${colorScheme} ${page || '(default language)'}: shift ${shift.toFixed(5)} (${streamed.toFixed(5)} while streaming in)`)
        if (shift > SHIFT_LIMIT) failures.push(`root ${width}px ${colorScheme} ${page || '(default language)'}: layout shift ${shift.toFixed(5)}\n    ${sources.join('\n    ')}`)
      }
    }
  }
  assert.deepEqual(failures, [], `root: nothing moves between first paint and ready\n${failures.join('\n')}`)
  console.log(`root landing (${pages.map((page) => page || 'default').join(', ')}): layout shift 0 at ${widths.join(', ')}px in ${schemes.join(' and ')} PASS`)
}

/** The probe fails on a page whose showcase grows after it is ready: 120px of content slides in above it. */
export async function checkLandingShiftFail(browser, base, { port = 'go' } = {}) {
  const root = `${base.replace(/\/$/, '')}/${port}/`
  const { shift, sources } = await measureShift(browser, base, root, {
    width: 390,
    colorScheme: 'light',
    disturb: () => {
      const notice = document.createElement('div')
      notice.style.height = '120px'
      notice.textContent = 'late content'
      document.querySelector('main')?.prepend(notice)
    },
  })
  assert(shift > 0.01, `a block inserted above the page's content is a layout shift (${shift})`)
  assert(sources.some((line) => line.includes('main') || line.includes('.')), 'the shift names the element that moved')
  console.log(`Landing shift probe fails on injected content (${shift.toFixed(3)}) PASS`)
}

// node scripts/check-landing-shift.mjs [http://127.0.0.1:4321] [go | root]
if (import.meta.url === `file://${process.argv[1]}`) {
  const { chromium } = await import('playwright')
  const browser = await chromium.launch()
  try {
    const base = (process.argv[2] ?? 'http://127.0.0.1:4321').replace(/\/$/, '')
    const port = process.argv[3] ?? 'go'
    if (port === 'root') {
      await checkRootLandingShift(browser, base)
    } else {
      await checkLandingShiftFail(browser, base, { port })
      await checkLandingShift(browser, base, { port })
    }
  } finally {
    await browser.close()
  }
}
