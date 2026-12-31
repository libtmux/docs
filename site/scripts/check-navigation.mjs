import { newCheckContext, newCheckPage, showSidebarTools } from './browser-context.mjs'
import { checkBrowserNetwork } from './check-browser-network.mjs'
import assert from 'node:assert/strict'
import { PORTS, productAvailable, productStatus } from '../src/lib/ports.ts'
import { documentationSectionsFor } from '../src/lib/port-documentation.ts'
import registry from '../src/data/registry.json' with { type: 'json' }
import mcpCatalogs from '../src/data/mcp-tools.json' with { type: 'json' }
import { checkPickerFilters } from './check-picker-filters.mjs'

/** A legacy guide loads with third-party requests blocked by its context. */
export async function checkGuideRedirect(browser, base) {
  await checkBrowserNetwork(browser)
  const page = await newCheckPage(browser, base, { reducedMotion: 'reduce' })
  page.setDefaultTimeout(process.env.CI ? 20000 : 10000)
  try {
    await page.goto(`${base}/ruby/guides/overview/`, { waitUntil: 'load' })
    await page.waitForURL(`${base}/ruby/guides/getting-started/`, { waitUntil: 'load' })
    await page.locator('html[data-page-readiness="ready"]').waitFor({ state: 'attached' })
    assert.equal((await page.locator('main h1').textContent()).trim(), 'Getting started')
    assert(await page.locator('main h1').isVisible(), 'The loaded guide is readable')
    assert.equal(await page.title(), 'Getting started | Ruby guide | libtmux.org')
    assert.equal(await page.evaluate(() => document.readyState), 'complete')
    console.log('Guide redirect: the legacy Ruby URL loads its article without third-party requests')
  } finally {
    await page.close()
  }
}

/** Optional scripts injected at the end of the body cannot gate navigation. */
export async function checkNavigationBeforeAnalytics(browser, base) {
  const page = await newCheckPage(browser, base, { viewport: { width: 390, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(5000)
  await page.clock.install({ time: 0 })
  await page.clock.pauseAt(1000)
  const url = `${base}/tmux/concepts/server-session-window-pane/`
  const analytics = `${base}/pending-analytics.js`
  let release
  const pending = new Promise((resolve) => { release = resolve })
  let requested = false
  let completed = false
  await page.route(analytics, async (route) => {
    requested = true
    await pending
    await route.fulfill({ contentType: 'text/javascript', body: '' })
    completed = true
  })
  await page.route(url, async (route) => {
    const response = await route.fetch()
    const body = await response.text()
    assert(body.includes('</body>'), 'The real documentation page has a body')
    await route.fulfill({ response, body: body.replace('</body>',
      `<script type="module" data-cf-beacon="{}" src="${analytics}"></script></body>`) })
  })
  try {
    await page.goto(url, { waitUntil: 'commit' })
    await page.locator('html[data-page-readiness="ready"]').waitFor({ state: 'attached' })
    const readiness = await page.evaluate(() => {
      const root = document.documentElement
      return { visibility: getComputedStyle(document.body).visibility,
        suppressed: root.classList.contains('link-hints-suppressed') }
    })
    assert.equal(readiness.suppressed, false, 'Actual icon readiness succeeds while the page clock is frozen')
    assert.equal(readiness.visibility, 'visible', 'Loaded fonts and icons reveal the page while analytics is pending')
    await page.clock.resume()
    const picker = page.locator('[data-surface-picker][data-enhanced]')
    await picker.waitFor({ state: 'visible' })
    await picker.locator(':scope > summary').focus()
    await page.keyboard.press('Enter')
    const search = picker.locator('[data-surface-search]')
    await search.waitFor({ state: 'visible' })
    assert(await search.evaluate((input) => input === document.activeElement), 'Picker search receives keyboard focus')
    await page.keyboard.press('Escape')
    assert.equal(await picker.getAttribute('open'), null, 'Escape closes the picker')
    assert(await picker.locator(':scope > summary').evaluate((node) => node === document.activeElement), 'Picker returns focus')
    const drawer = page.locator('#mobile-sidebar-toggle')
    await drawer.click()
    assert.equal(await drawer.getAttribute('aria-expanded'), 'true', 'Mobile navigation opens')
    await page.keyboard.press('Escape')
    assert.equal(await drawer.getAttribute('aria-expanded'), 'false', 'Escape closes mobile navigation')
    assert(await drawer.evaluate((node) => node === document.activeElement), 'Mobile navigation returns focus')
    assert(requested && !completed, 'Navigation works while the injected analytics module is still pending')
    assert.equal(await page.evaluate(() => document.readyState), 'interactive', 'Navigation does not await document load')
    console.log('Navigation: picker and mobile drawer work before pending analytics completes')
  } finally {
    release()
    await page.unrouteAll({ behavior: 'wait' })
    await page.close()
  }
}

async function checkNoticeAlignment(page, centered = false) {
  const { noticeLeft, contentLeft } = await page.evaluate((landing) => {
    const badge = [...document.querySelectorAll('.prerelease-notice__badge')].find((element) => element.checkVisibility())
    if (!badge) return { noticeLeft: null, contentLeft: null }
    const content = document.querySelector(landing ? 'main' : '.site-header__mark')
    return {
      noticeLeft: badge.getBoundingClientRect().left,
      contentLeft: content.getBoundingClientRect().left + (landing ? parseFloat(getComputedStyle(content).paddingLeft) : 0),
    }
  }, centered)
  if (noticeLeft === null) return
  assert(Math.abs(noticeLeft - contentLeft) <= 1, `${page.url()}: notice at ${noticeLeft}px aligns with ${centered ? 'landing content' : 'documentation header'} at ${contentLeft}px`)
}

async function checkContextControls(page) {
  // Native view transitions temporarily route hit testing to the root element.
  await page.waitForFunction(() => !document.documentElement.hasAttribute('data-astro-transition'))
  await page.locator('[data-documentation-context] :is(.doc-picker > summary, [data-context-settings-toggle], [data-context-settings-back]):visible')
    .first().click({ trial: true })
  const layout = await page.evaluate(() => {
    const bar = document.querySelector('[data-documentation-context]')
    const controls = [...bar.querySelectorAll('.doc-picker > summary, .documentation-context-navigation > button, [data-context-settings-toggle], [data-context-settings-back]')]
      .map((element) => {
        const { x, y, width, height } = element.getBoundingClientRect()
        const hit = document.elementFromPoint(x + width / 2, y + height / 2)
        return { name: element.getAttribute('aria-label') ?? element.textContent.trim(), x, y, width, height,
          selector: element.matches('.documentation-context-selectors .doc-picker > summary'),
          reachable: element.contains(hit), coveredBy: hit?.outerHTML.slice(0, 180) }
      }).filter(({ width, height }) => width > 0 && height > 0)
    const right = (element) => element?.getBoundingClientRect().right
    const lastButton = [...bar.querySelectorAll('.documentation-context-navigation > button')].filter((element) => element.checkVisibility()).at(-1)
    const edges = matchMedia('(width <= 35rem)').matches && lastButton ? { button: right(lastButton), menu: right(document.querySelector('.site-header__controls')) } : undefined
    const look = (element) => { const { width, height } = element.getBoundingClientRect(), style = getComputedStyle(element); return [width, height, style.borderColor, style.backgroundColor, style.color, style.borderRadius].join(' ') }
    const menu = document.querySelector('.site-header__menu-button')
    // At 20rem and below the openers are 4px narrower on a touch screen, so the names stay whole.
    const looks = lastButton && menu?.checkVisibility() && matchMedia('(width > 20rem)').matches ? { button: look(lastButton), menu: look(menu) } : undefined
    return { height: bar.getBoundingClientRect().height, controls, edges, looks }
  })
  for (const [index, control] of layout.controls.entries()) {
    if (control.selector) assert.equal(control.height, 32, `${page.url()}: ${control.name} is as tall as the buttons beside it`)
    assert(control.reachable, `${page.url()}: context control is reachable: ${JSON.stringify(control)}`)
    for (const other of layout.controls.slice(index + 1)) {
      const overlap = Math.min(control.x + control.width, other.x + other.width) - Math.max(control.x, other.x)
      assert(overlap <= 1, `${page.url()}: ${control.name} and ${other.name} do not overlap`)
    }
  }
  assert(layout.height <= 58, `${page.url()}: context remains a single compact row`)
  // On its own row the bar's buttons stay in one place, whatever the names beside them.
  if (layout.edges) assert(Math.abs(layout.edges.button - layout.edges.menu) <= 1, `${page.url()}: the bar's buttons end at ${layout.edges.button}px, under the menu button at ${layout.edges.menu}px`)
  if (layout.looks) assert.equal(layout.looks.button, layout.looks.menu, `${page.url()}: the bar's button is drawn like the menu button`)
}

/** tmux's version, the only one there is to choose, uses the existing bar on a phone and preserves a keyboard return path. */
async function checkContextSettings(page, javaScriptEnabled) {
  const context = page.locator('[data-documentation-context]')
  const toggle = context.locator('[data-context-settings-toggle]')
  const settings = context.locator('[data-context-settings]')
  const back = context.locator('[data-context-settings-back]')
  const navigation = context.locator('.documentation-context-navigation > button')
  // Below bp-phone the version folds into one trigger.
  const compact = await page.evaluate(() => matchMedia('(max-width: 29.999rem)').matches)
  assert.equal(await toggle.isVisible(), javaScriptEnabled && compact, 'The version trigger appears on enhanced phone screens')
  if (!await toggle.isVisible()) {
    assert(await settings.isVisible(), 'The version remains directly available without compact enhancement')
    return
  }
  for (const button of await navigation.all()) assert(await button.isVisible(), 'Navigation is available before opening settings')
  const before = await context.boundingBox()
  await toggle.focus()
  await page.keyboard.press('Enter')
  assert(await settings.isVisible(), 'Cog opens the version in the bar')
  assert(!await context.locator('[data-surface-picker] > summary').isVisible(), 'Settings replace the primary controls')
  assert(await back.evaluate((button) => button === document.activeElement), 'Settings focus Back')
  const after = await context.boundingBox()
  assert(Math.abs(before.height - after.height) <= 1 && before.width === after.width, 'Settings stay within the same container')
  await checkContextControls(page)
  for (const button of await navigation.all()) {
    assert(await button.isVisible(), 'The cog view exposes navigation controls')
    await button.click()
    assert.equal(await button.getAttribute('aria-expanded'), 'true', 'Navigation opens from the cog view')
    await page.keyboard.press('Escape')
    assert.equal(await button.getAttribute('aria-expanded'), 'false', 'Escape closes navigation')
    assert(await settings.isVisible(), 'Closing navigation returns to the cog view')
    assert(await button.evaluate((control) => control === document.activeElement), 'Closing navigation restores its control focus')
  }
  const version = settings.locator('[data-version-picker]')
  await version.locator(':scope > summary').click()
  await version.locator('[data-picker-panel]').waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  assert(await settings.isVisible(), 'First Escape dismisses the picker without leaving settings')
  await page.keyboard.press('Escape')
  assert(!await settings.isVisible(), 'Second Escape returns to the primary view')
  assert(await toggle.evaluate((button) => button === document.activeElement), 'Returning restores focus to the cog')
  await toggle.click()
  await back.click()
  assert(!await settings.isVisible(), 'Back returns to the primary view')
  assert(await page.locator('.site-header-language [data-page-port-switcher] > summary').isVisible(), 'The language picker remains available in the top bar')
  const drawerButton = (await navigation.all())[0]
  if (drawerButton) {
    const viewport = page.viewportSize()
    await page.setViewportSize({ ...viewport, width: 641 })
    await drawerButton.click()
    await page.setViewportSize(viewport)
    assert(!await settings.isVisible(), 'Resizing an open drawer keeps the product picker in place')
    await page.keyboard.press('Escape')
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert(await drawerButton.isVisible(), 'Resizing an open drawer keeps its return control visible')
    assert(await drawerButton.evaluate((button) => button === document.activeElement), 'Drawer return focus survives a resize into compact mode')
  }
}

/** Surface selection changes the page tree without losing the port. */
export async function checkDocumentationNavigation(browser, base, complete = false) {
  await checkPickerFilters(browser, base, complete)
  await checkNavigationBeforeAnalytics(browser, base)
  const ports = complete ? PORTS : PORTS.filter((port) => ['fsharp', 'ruby'].includes(port.slug))
  const page = await newCheckPage(browser, base, { viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' })
  page.setDefaultTimeout(process.env.CI ? 20000 : 10000)
  await observeInitialPageLoad(page)
  const desktopPicker = (reader) => reader.locator('[data-documentation-context] [data-surface-picker]')
  const group = (picker, label) => picker.locator('[data-surface-group]').filter({
    has: picker.page().locator('summary .surface-label', { hasText: new RegExp(`^${label}$`) }),
  })
  const openPicker = async (picker, enhanced = true) => {
    await picker.locator(':scope > summary').click()
    if (enhanced) {
      const search = picker.locator('[data-surface-search]')
      await search.waitFor({ state: 'visible' })
      assert(await search.evaluate((element) => element === document.activeElement), 'Opening the picker focuses search')
    }
  }
  try {
    await page.goto(`${base}/`, { waitUntil: 'load' })
    await page.waitForFunction(() => window.__docsPageLoaded)
    await checkNoticeAlignment(page, true)
    for (const port of ports) {
      const { slug, parentLibrary } = port
      const response = await page.goto(`${base}/${slug}/`, { waitUntil: 'load' })
      assert(response?.ok(), `${slug}: documentation home responds`)
      await checkNoticeAlignment(page)
      assert.equal(await page.locator('[data-page-toolbar]').count(), 0, `${slug}: home has no redundant breadcrumb/action row`)
      assert.equal(await page.locator('.port-hero h1').count(), 1, `${slug}: one port heading`)
      assert.equal((await page.locator('.port-hero h1').innerText()).trim(), `libtmux for ${port.language}`, `${slug}: the heading names the library and the language`)
      const picker = desktopPicker(page)
      await picker.locator(':scope > summary').waitFor({ state: 'visible' })
      assert.equal((await picker.locator('.surface-current .surface-label, .surface-current small').allInnerTexts()).join(' '), 'Overview')
      assert.equal(await picker.locator('.surface-current .status-badge').count(), 0, `${slug}: the language Home states no product status`)
      await openPicker(picker)
      const languageHome = picker.locator('[data-surface-home]')
      assert.equal(await languageHome.locator('details, .surface-chevron').count(), 0, `${slug}: the language Home is one row, not a group`)
      assert.equal((await languageHome.locator('strong').innerText()).trim(), 'Home', `${slug}: the row is labelled Home`)
      assert.match((await languageHome.locator('small').innerText()).trim(), /tmux/i, `${slug}: the Home row summarizes tmux products`)
      assert.equal(await languageHome.locator('a').getAttribute('href'), new URL(`${base}/${slug}/`).pathname, `${slug}: the language Home links the language page`)
      assert.equal(await languageHome.locator('img.surface-artwork, svg').count() > 0, true, `${slug}: the Home row has its icon`)
      const sidebar = page.locator('.sidebar-nav:visible')
      assert.equal(await sidebar.locator(`a[href="${new URL(`${base}/${slug}/core/`).pathname}"]`).count(), 1, `${slug}: the language sidebar links the Core Library home`)
      assert.equal(await sidebar.locator(`a[href="${new URL(`${base}/${slug}/guides/`).pathname}"]`).count(), 1, `${slug}: the language sidebar links the guides`)
      const core = group(picker, 'Core Library')
      const sections = await core.locator('.surface-options a').evaluateAll((links) =>
        links.map((link) => ({ label: link.textContent.trim().replace(/\s*✓$/, ''), href: link.getAttribute('href') })))
      for (const label of ['Home', 'Guides', 'Concepts', 'Examples', 'API reference']) {
        const expected = label === 'Concepts' && !documentationSectionsFor(slug).includes('concepts') ? 0 : 1
        assert.equal(sections.filter((section) => section.label === label).length, expected,
          `${slug}: ${label} matches the port’s sections`)
      }
      assert(sections.every(({ href }) => href.startsWith(new URL(`${base}/${slug}/`).pathname)),
        `${slug}: sections retain the selected port and version`)
      const groups = picker.locator('[data-surface-group]')
      const names = await groups.locator(':scope > summary .surface-label').allTextContents()
      assert.equal(await picker.locator('[data-surface-entry]').first().getAttribute('data-surface-home'), '', `${slug}: the Home row leads the menu`)
      assert.equal(names[0], 'Core Library', `${slug}: the library follows the Home`)
      assert.equal(await core.locator('.surface-options a', { hasText: /^\s*Home\s*$/ }).getAttribute('href'), new URL(`${base}/${slug}/core/`).pathname, `${slug}: Core Library Home is core/`)
      const appNames = parentLibrary ? [] : [
        ...(productAvailable(port, 'mcp') ? ['MCP'] : []),
        ...(productAvailable(port, 'workspace') ? ['Workspace Manager'] : []),
      ]
      assert.deepEqual(names.slice(1).sort(), appNames, `${slug}: only available applications appear`)
      // A badge is the group's sibling, never inside its summary.
      const badgeOf = (entry) => entry.locator('xpath=..').locator(':scope > .status-toggletip > .status-badge')
      assert.equal(await core.locator('.status-badge').count(), 0, `${slug}: no badge inside the core summary`)
      assert.equal(await badgeOf(core).getAttribute('data-status'), productStatus(port, 'core', registry), `${slug}: core states its release stage`)
      assert.notEqual(await badgeOf(core).getAttribute('data-status'), 'concept', `${slug}: core has no example scope badge`)
      for (const label of appNames) {
        const app = group(picker, label)
        const badge = badgeOf(app)
        assert.equal(await badge.count(), 1, `${slug}: ${label} badge`)
        assert.equal(await badge.getAttribute('data-status'), productStatus(port, label === 'MCP' ? 'mcp' : 'workspace', registry), `${slug}: ${label} status`)
        if (slug !== 'py') {
          await app.locator(':scope > summary').click()
          assert.equal(await app.locator('.surface-concept-description').count(), 0, `${slug}: expanding a companion adds no paragraph`)
          await app.locator(':scope > summary').click()
        }
      }
      const catalog = appNames.includes('MCP') ? mcpCatalogs.ports[slug] : undefined
      const emptySections = catalog ? [
        ...(catalog.registrations.length ? [] : ['Tools']),
        ...(catalog.protocol.prompts.length ? [] : ['Prompts']),
        ...(catalog.protocol.resources.length || catalog.protocol.resourceTemplates.length ? [] : ['Resources']),
      ] : []
      const disabled = await picker.locator('[data-surface-option]:not(a[href])').evaluateAll((items) =>
        items.map((item) => ({ label: item.textContent.trim(), role: item.getAttribute('role'),
          disabled: item.getAttribute('aria-disabled'), title: item.getAttribute('title') })))
      assert.deepEqual(disabled, emptySections.map((label) => ({ label, role: 'link', disabled: 'true',
        title: `No ${label.toLowerCase()} advertised in the reference configuration` })),
      `${slug}: only empty protocol catalogs are disabled`)
      assert.equal(await picker.getByText('Navigation preview').count(), 0, `${slug}: no empty section placeholders`)
      await page.keyboard.press('Escape')
      assert.equal(await picker.getAttribute('open'), null)
    }
    for (const slug of ['fsharp', 'ruby']) {
      await page.goto(`${base}/${slug}/guides/`, { waitUntil: 'load' })
      assert.equal((await page.locator('main h1').textContent()).trim(), 'Guides')
      const nav = page.locator('.sidebar-nav:visible')
      assert.equal(await nav.getByRole('link', { name: 'Overview', exact: true }).getAttribute('href'), new URL(`${base}/${slug}/guides/`).pathname)
      const guideLinks = nav.locator('a').filter({ hasNotText: /^\s*Overview\s*$/ })
      assert.deepEqual((await guideLinks.allTextContents()).slice(0, 2).map((label) => label.trim()),
        ['Getting started', 'Attaching to tmux'], `${slug}: setup leads the guides`)
      assert.equal(await nav.locator('a[href*="api-overview"]').count(), 0, `${slug}: no duplicate API guide`)
      // Six or fewer guides are cards; seven or more are a compact list (section-index directoryPattern).
      assert.equal((await page.locator('main :is(.doc-card h3, .doc-dirlist > li > a)').first().textContent()).trim(), 'Getting started')
      await guideLinks.first().click()
      await page.waitForURL(`${base}/${slug}/guides/getting-started/`)
      const selected = page.locator('.sidebar-nav:visible a[aria-current="page"]')
      assert.equal((await selected.textContent()).trim(), 'Getting started')
      assert(await selected.isVisible(), `${slug}: current child remains visible`)
      const browse = slug === 'fsharp' ? 'Concepts' : 'Examples'
      const picker = desktopPicker(page)
      await openPicker(picker)
      await group(picker, 'Core Library').getByRole('link', { name: browse, exact: true }).click()
      await page.waitForURL(`${base}/${slug}/${browse.toLowerCase()}/`)
      assert.equal((await page.locator('main h1').textContent()).trim(), browse)
      assert.equal(await page.locator('main .doc-card').count(), slug === 'fsharp' ? 4 : 2,
        `${slug}: browse pages use the shared cards`)
    }
    await page.goto(`${base}/fsharp/guides/api-overview/?from=bookmark`, { waitUntil: 'load' })
    await page.waitForURL(`${base}/fsharp/reference/?from=bookmark`)
    assert.equal((await page.locator('main h1').textContent()).trim(), 'API reference')
    assert.equal(await page.title(), 'F# API reference | libtmux.org')
    await checkGuideRedirect(browser, base)
    console.log(`Documentation surfaces: ${ports.length} ports retain real section links; Ruby/F# setup, cards and legacy links pass`)
  } finally {
    await page.close()
  }

  if (!complete) return
  for (const javaScriptEnabled of [true, false]) {
    for (const colorScheme of ['light', 'dark']) {
      const context = await newCheckContext(browser, base, { javaScriptEnabled, colorScheme, reducedMotion: 'reduce' })
      const reader = await context.newPage()
      reader.setDefaultTimeout(process.env.CI ? 20000 : 10000)
      try {
        if (javaScriptEnabled) await reader.addInitScript((scheme) => localStorage.setItem('color-scheme', scheme), colorScheme)
        for (const width of [320, 344, 350, 351, 390, 641, 768, 1440, 1920]) {
          await reader.setViewportSize({ width, height: 900 })
          await reader.goto(`${base}/go/workspace/`, { waitUntil: 'load' })
          await checkNoticeAlignment(reader)
          await checkContextControls(reader)
          const picker = desktopPicker(reader)
          const layout = await reader.evaluate(() => {
            const bounds = (selector) => {
              const visible = [...document.querySelectorAll(selector)].find((node) => node.checkVisibility())
              const { top, bottom, height, width } = visible.getBoundingClientRect()
              return { top, bottom, height, width }
            }
            const buttons = ['.site-header__search', '.scheme-switch, .scheme-cycle']
            const narrow = matchMedia('(width < 48rem)').matches
            if (narrow) buttons.push('.site-header__menu-button')
            return { bar: bounds('[data-documentation-context]'), surface: bounds('[data-surface-picker] > summary'),
              header: buttons.map(bounds) }
          })
          assert(layout.bar.height <= 58, `${width}: context remains a single compact row`)
          assert(Math.abs((layout.surface.top + layout.surface.bottom) - (layout.bar.top + layout.bar.bottom)) <= 1,
            `${width}: the surface trigger is vertically centered in its row`)
          assert(layout.surface.width >= 60, `${width}: the surface trigger remains usable`)
          assert.equal(await reader.locator('.site-header__menu-button').isVisible(), width < 768, `${width}: Menu appears below the tablet breakpoint`)
          assert(layout.header.every((item) => Math.abs(item.height - layout.header[0].height) < .1
            && Math.abs(item.top - layout.header[0].top) < .1), `${width}: visible header controls have equal heights`)
          assert.equal((await picker.locator('.surface-current .surface-label').innerText()).trim(), width < 896 ? 'Workspace' : 'Workspace Manager')
          assert.equal(await picker.locator('.surface-current small').count(), 0)
          assert.equal(await picker.locator('.surface-current .status-badge[data-status="concept"]').count(), 1)
          await openPicker(picker, javaScriptEnabled)
          if (javaScriptEnabled) {
            const search = picker.locator('[data-surface-search]')
            await search.fill('no-such-documentation')
            assert(await picker.locator('[data-surface-empty]').isVisible(), 'Unknown searches show an empty state')
            await search.fill('mcp guides')
            const links = picker.locator('a[data-surface-option]:visible')
            assert.equal(await links.count(), 1, 'Search matches both the surface and section')
            assert.equal(await links.first().getAttribute('href'), new URL(`${base}/go/mcp/guides/`).pathname)
            await search.press('ArrowDown')
            assert(await links.first().evaluate((link) => link === document.activeElement), 'ArrowDown reaches a result')
            await reader.keyboard.press('Escape')
            assert.equal(await picker.getAttribute('open'), null, 'Escape closes the picker')
            await openPicker(picker)
            await search.fill('workspace guides')
          }
          const panel = await picker.locator('[data-surface-panel]').boundingBox()
          const usableWidth = await reader.evaluate(() => document.documentElement.clientWidth)
          assert(panel.x >= 0 && panel.x + panel.width <= usableWidth + 1, `${width}/${colorScheme}: picker fits beside the scrollbar`)
          if (javaScriptEnabled) assert(panel.y >= 0 && panel.y + panel.height <= 901, `${width}: floating picker fits vertically`)
          const target = group(picker, 'Workspace Manager').getByRole('link', { name: 'Guides', exact: true })
          if (javaScriptEnabled) await picker.locator('[data-surface-search]').press('Enter')
          else { await target.focus(); await reader.keyboard.press('Enter') }
          await reader.waitForURL(`${base}/go/workspace/guides/`)
          assert.equal((await reader.locator('main h1').textContent()).trim(), 'Guides', 'Guides has a real browse page')
          assert(await reader.locator('main .doc-card').count() >= 5, 'Workspace guides show task cards')
          if (width < 1024 && javaScriptEnabled) assert.equal(await reader.locator('#mobile-sidebar-toggle').getAttribute('aria-expanded'), 'false',
            'Changing sections closes the mobile drawer')
          if (javaScriptEnabled) {
            if (width < 1024) await reader.locator('#mobile-sidebar-toggle').click()
            const search = reader.locator('[data-section-search]:visible')
            await search.fill('troubleshoot')
            const links = reader.locator('.sidebar-nav:visible a:visible')
            assert.equal(await links.count(), 1, 'Section search filters its own pages')
            assert((await links.first().getAttribute('href')).endsWith('/workspace/guides/troubleshooting/'))
            await search.fill('')
            assert(await links.count() > 1, 'Clearing search restores the page list')
          }
          await reader.goBack()
          await reader.waitForURL(`${base}/go/workspace/`)
          await reader.goForward()
          await reader.waitForURL(`${base}/go/workspace/guides/`)
          assert(await reader.locator('[data-surface-picker] > summary').first().getAttribute('aria-label').then((label) => label.includes('Workspace Manager, Guides')),
            'History restores the selected surface and section')
          assert(await reader.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${width}: page has no horizontal overflow`)
          await openPicker(picker, javaScriptEnabled)
          if (javaScriptEnabled) await picker.locator('[data-surface-search]').fill('')
          const core = group(picker, 'Core Library')
          if (!(await core.evaluate((element) => element.open))) await core.locator(':scope > summary').click()
          await core.getByRole('link', { name: 'API reference', exact: true }).click()
          await reader.waitForURL(`${base}/go/reference/`)
          await checkNoticeAlignment(reader)
          await checkContextControls(reader)
          assert(await reader.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${width}: reference has no horizontal overflow`)
          if (width === 320 || width === 1920) {
            await reader.goto(`${base}/`, { waitUntil: 'load' })
            await checkNoticeAlignment(reader, true)
          }
        }
        for (const width of [390, 1440]) {
          await reader.setViewportSize({ width, height: 900 })
          await reader.goto(`${base}/tmux/latest/manual/list-panes/`, { waitUntil: 'load' })
          await checkContextSettings(reader, javaScriptEnabled)
        }
      } finally {
        await context.close()
      }
    }
  }
  console.log('Surface picker: search, keyboard, history and scoped page lists pass on phone/tablet/desktop, both themes and without JavaScript')
}

/** Observe the first complete appearance in every destination document: the gate has lifted. */
async function observeInitialPageLoad(page) {
  await page.addInitScript(() => {
    window.__docsPageLoaded = false
    const loaded = () => { window.__docsPageLoaded = true }
    document.addEventListener('libtmux:page-ready', loaded, { once: true })
    // A move to another page swaps it in without another page-ready, and Back changes the URL some time before that.
    document.addEventListener('astro:before-preparation', ({ from, to }) => { if (from.pathname !== to.pathname) window.__docsPageLoaded = false })
    document.addEventListener('astro:after-swap', () => document.addEventListener('astro:page-load', loaded, { once: true }))
    const observe = () => {
      if (document.querySelector('main h1') && getComputedStyle(document.body).visibility === 'visible' &&
          !document.documentElement.matches('.fonts-pending, .link-hints-pending')) {
        window.__firstVisibleAppearance = {
          readiness: document.documentElement.dataset.pageReadiness,
          theme: document.documentElement.dataset.themeMode,
          cooldown: document.documentElement.dataset.mcpInstallCooldownEnabled,
        }
      } else requestAnimationFrame(observe)
    }
    requestAnimationFrame(observe)
  })
}

/** Keep API controls and history usable across document navigation. */
export async function checkApiNavigation(page, base, { sabotage } = {}) {
  if (sabotage) await page.addInitScript(sabotage)
  await showSidebarTools(page)
  await observeInitialPageLoad(page)
  const server = `${base}/lua/reference/libtmux-server/`
  const snapshot = `${base}/lua/reference/libtmux-server-snapshot/`
  for (const width of [688, 390]) {
    await page.setViewportSize({ width, height: 759 })
    await page.goto(server, { waitUntil: 'commit' })
    await page.waitForFunction(() => window.__docsPageLoaded)
    await page.locator('[data-api-nav-toggle]').waitFor({ state: 'visible' })
    await page.evaluate(() => { window.__apiNavigationProbe = true })
    await page.locator('.api-member-link[href$="libtmux-server-snapshot/"]').click()
    await page.waitForURL(snapshot, { waitUntil: 'commit' })
    await page.waitForFunction(() => window.__docsPageLoaded)
    assert(await page.evaluate(() => window.__apiNavigationProbe), 'API navigation swaps the page in place')
    assert(await page.locator('html').evaluate((el) => el.hasAttribute('data-api-nav')),
      `API navigation restores the drawer styles at ${width}px`)
    const nav = page.locator('#api-nav')
    const toggle = page.locator('[data-api-nav-toggle]')
    await nav.waitFor({ state: 'hidden' })
    const open = async () => {
      await toggle.click()
      await nav.waitFor({ state: 'visible' })
      await page.waitForFunction(() => document.querySelector('#api-nav').getBoundingClientRect().left >= 0)
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true')
    }
    for (const close of ['button', 'Escape', 'overlay']) {
      await open()
      await nav.locator('[role="tree"]').evaluate((el) => { el.scrollTop = el.scrollHeight })
      if (close === 'button') await nav.locator('[data-api-nav-close]').click()
      else if (close === 'Escape') await page.keyboard.press('Escape')
      else {
        const overlay = page.locator('[data-api-nav-overlay]')
        const bounds = await overlay.boundingBox()
        assert(bounds, 'The open drawer exposes its dismissal overlay')
        await overlay.click({ position: { x: bounds.width - 2, y: 400 } })
      }
      assert.equal(await toggle.getAttribute('aria-expanded'), 'false', `${close}: API drawer closes`)
      await nav.waitFor({ state: 'hidden' })
      assert.equal(await page.evaluate(() => document.body.style.overflow), '')
    }
    await page.goBack({ waitUntil: 'commit' })
    await page.waitForURL(server, { waitUntil: 'commit' })
    await page.waitForFunction(() => window.__docsPageLoaded)
    assert.equal((await page.locator('main h1').textContent()).trim(), 'Server', 'Back shows the page that its URL names')
    const menu = page.locator('[data-documentation-context] [data-surface-picker]')
    assert(await menu.locator(':scope > summary').isVisible(), 'Documentation context is available above the closed API drawer')
    await menu.locator(':scope > summary').click()
    assert.equal(await menu.evaluate((el) => el.open), true)
    await page.keyboard.press('Escape')
    assert.equal(await menu.evaluate((el) => el.open), false)
  }
  for (const path of ['', 'guides/overview/']) {
    const response = await page.goto(`${base}/lua/${path}`, { waitUntil: 'commit' })
    assert(response?.ok(), `Lua ${path || 'home'}: HTTP ${response?.status()}`)
    await page.waitForFunction(() => window.__docsPageLoaded)
    const picker = page.locator('[data-documentation-context] [data-surface-picker]')
    await picker.locator(':scope > summary').click()
    // The language Home is no product's page, so every product group starts closed;
    // a Core Library page opens its own group.
    const core = picker.locator('details[data-surface-group]', { has: page.locator('a[href$="/lua/reference/"]') })
    assert.equal(await core.evaluate((el) => el.open), path !== '', `Lua ${path || 'home'}: Core Library group starts ${path ? 'open' : 'closed'}`)
    if (!path) await core.locator(':scope > summary').click()
    await picker.locator('a[href$="/lua/reference/"]').click()
    await page.waitForURL(`${base}/lua/reference/`, { waitUntil: 'commit' })
    await page.locator('.api-index-card__link[href$="/reference/libtmux-server/"]').click()
    await page.waitForURL(server, { waitUntil: 'commit' })
    // URL arrival precedes completion of required appearance.
    await page.locator('[data-api-nav-toggle]').waitFor({ state: 'visible' })
    assert(await page.locator('[data-api-nav-toggle]').isVisible(), `${path || 'Port home'} to API keeps the drawer toggle`)
    await page.locator('[data-api-nav-toggle]').click()
    await page.locator('[data-api-nav-close]').click()
    await page.locator('#api-nav').waitFor({ state: 'hidden' })
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.locator('#api-nav').waitFor({ state: 'visible' })
  assert.equal(await page.locator('#api-nav').evaluate((el) => el.inert), false)
  assert.equal(await page.locator('[data-api-nav-toggle]').isVisible(), false)
  const { height, fallbackHeight } = await page.locator('#api-nav [data-sidebar-head]').evaluate((head) => {
    const height = head.offsetHeight
    const fallback = getComputedStyle(head).fontFamily.split(',').slice(1).join(',')
    head.style.setProperty('--font-sans', fallback)
    const fallbackHeight = head.offsetHeight
    head.style.removeProperty('--font-sans')
    return { height, fallbackHeight }
  })
  assert.equal(fallbackHeight, height, 'Loading the API sidebar font keeps the search box in place')
  console.log('API navigation: page swaps, Back, drawer close controls, disclosure alignment and desktop pass')

  const actions = page.locator('[data-api-actions]')
  await actions.locator('summary').click()
  for (const tool of ['filters', 'picker']) {
    const box = actions.locator(`[data-api-tool="${tool}"]`)
    const label = actions.locator(`label:has([data-api-tool="${tool}"])`)
    const initial = await box.isChecked()
    // A checkbox click misses the blur between a press on the label text and its forwarded click.
    for (const expected of [!initial, initial]) {
      await label.click()
      assert.equal(await actions.evaluate((menu) => menu.open), true, `The ${tool} label keeps the menu open`)
      assert.equal(await box.isChecked(), expected)
      assert.equal(await page.locator('html').evaluate((root, tool) => root.hasAttribute(`data-api-show-${tool}`), tool), expected)
    }
  }
  await page.keyboard.press('Escape')

  const search = page.getByRole('searchbox', { name: 'Find a type or member' })
  const results = page.locator('[data-api-search-results]')
  await search.fill('Server:snapshot')
  await results.locator('a[href$="libtmux-server-snapshot/"]').waitFor()
  assert.equal(await page.locator('[role="tree"]').isVisible(), false)
  await page.locator('[data-api-search-kind="types"]').click()
  await page.waitForFunction(() => document.querySelector('[data-api-search-status]').textContent === '0 results')
  await page.locator('[data-api-search-kind="members"]').click()
  await results.locator('a[href$="libtmux-server-snapshot/"]').waitFor()
  await search.fill('Server snapshot')
  await results.locator('a[href$="libtmux-server-snapshot/"]').waitFor()
  await search.focus()
  await page.keyboard.press('ArrowDown')
  assert(await results.locator('a').first().evaluate((link) => link === document.activeElement))
  await page.keyboard.press('End')
  assert(await results.locator('a').last().evaluate((link) => link === document.activeElement))
  await page.keyboard.press('Home')
  assert(await results.locator('a').first().evaluate((link) => link === document.activeElement))
  await page.keyboard.press('Escape')
  assert(await search.evaluate((input) => input === document.activeElement))
  await page.keyboard.press('Escape')
  assert.equal(await search.inputValue(), '')
  assert(await page.locator('[role="tree"]').isVisible())
  await page.setViewportSize({ width: 390, height: 759 })
  await page.locator('[data-api-nav-toggle]').click()
  await search.fill('Server:snapshot')
  await results.locator('a[href$="libtmux-server-snapshot/"]').waitFor()
  assert.equal(await page.locator('[role="tree"]').isVisible(), false, 'Phone search replaces the tree')
  await page.locator('[data-api-nav-close]').click()
  await page.evaluate(() => {
    const nav = document.querySelector('.api-nav')
    sessionStorage.removeItem(`libtmux:api-tree:${nav.dataset.base}`)
  })
  await page.route('**/tree.json', (route) => new URL(route.request().url()).origin !== new URL(base).origin ? route.fallback() : route.fulfill({ status: 503, body: 'Unavailable' }))
  await page.reload({ waitUntil: 'commit' })
  await page.waitForFunction(() => window.__docsPageLoaded)
  await page.locator('[data-api-nav-toggle]').click()
  await search.fill('Server:snapshot')
  await page.waitForFunction(() => document.querySelector('[data-api-search-status]').textContent.includes('did not load'))
  await page.unroute('**/tree.json')
  await page.getByRole('button', { name: 'Try again' }).click()
  await results.locator('a[href$="libtmux-server-snapshot/"]').waitFor()
  console.log('API search: full member names, category filters, keyboard focus, phone layout and visible retryable failures pass')

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  await search.fill('')
  await page.locator('[data-lazy="bucket:pane"]').focus()
  await page.keyboard.press('ArrowRight')
  await page.locator('[data-lazy="type:libtmux.Pane"]').focus()
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => document.querySelector('[data-lazy="type:libtmux.Pane"]')?.getAttribute('aria-expanded') === 'true')
  await page.locator('.api-nav__tree a[href$="/reference/libtmux-session/"]').click()
  await page.waitForURL(`${base}/lua/reference/libtmux-session/`, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.__docsPageLoaded)
  assert.equal(await page.locator('[data-lazy="type:libtmux.Pane"]').getAttribute('aria-expanded'), 'true', 'Outline keeps other owners expanded across document navigation')
  const layout = async (mode) => {
    await page.locator('[data-api-actions] summary').click()
    await page.getByRole('radio', { name: mode, exact: true }).click()
    await page.waitForFunction((mode) => document.querySelector('.api-nav')?.dataset.presentation === mode, mode.toLowerCase())
  }
  await layout('Grouped')
  await page.reload({ waitUntil: 'commit' })
  await page.waitForFunction(() => window.__docsPageLoaded)
  assert.equal(await page.locator('.api-nav').getAttribute('data-presentation'), 'grouped', 'A chosen layout survives reload')
  await page.locator('[data-api-owner]').click()
  await page.getByRole('combobox', { name: 'Filter types' }).fill('Window')
  await page.locator('[data-owner-id="libtmux.Window"]').click()
  await page.waitForURL(`${base}/lua/reference/libtmux-window/`, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.__docsPageLoaded)
  assert.equal(await page.locator('.api-nav').getAttribute('data-symbol'), 'libtmux.Window', 'The picker navigates to the selected type')
  assert.equal(await page.locator('.api-nav').getAttribute('data-presentation'), 'grouped')

  await page.goto(`${base}/tmux/latest/manual/capture-pane/`, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.__docsPageLoaded)
  assert.equal(await page.locator('.api-nav').getAttribute('data-presentation'), 'grouped', 'The layout persists between a port and tmux CLI')
  await page.locator('[data-api-actions] summary').click()
  await page.getByRole('radio', { name: 'Grouped', exact: true }).focus()
  await page.keyboard.press('ArrowUp')
  await page.waitForFunction(() => document.querySelector('.api-nav').dataset.presentation === 'focus')
  assert.equal(await page.getByRole('radio', { name: 'Focus', exact: true }).evaluate((button) => button === document.activeElement), true, 'Arrow keys select and focus a layout')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('[data-api-actions] summary').evaluate((button) => button === document.activeElement), true)
  await page.locator('[data-api-owner]').click()
  await page.getByRole('combobox', { name: 'Filter sections' }).fill('Key bindings')
  await page.locator('[data-owner-id="section:key-bindings"]').click()
  await page.waitForURL(`${base}/tmux/latest/manual/#key-bindings`, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.__docsPageLoaded && document.querySelector('.api-nav')?.dataset.symbol === 'section:key-bindings')
  assert.equal(await page.locator('.api-nav__tree [aria-current="page"]').count(), 1, 'A manual section has one selected row')
  // The sidebar follows the reader: the section before while the heading is far down, this one from where its link left it.
  const scrolledTo = async (offset, selected) => {
    await page.evaluate((top) => window.scrollBy({ top, behavior: 'instant' }), offset)
    await page.waitForFunction((selected) => {
      window.dispatchEvent(new Event('scroll'))
      return (document.querySelector('.api-nav').dataset.symbol === 'section:key-bindings') === selected
    }, selected)
  }
  await scrolledTo(-200, false)
  await scrolledTo(200, true)
  await page.setViewportSize({ width: 390, height: 759 })
  await page.locator('[data-api-nav-toggle]').click()
  await layout('Outline')
  assert.equal(await page.locator('.api-nav').getAttribute('role'), 'dialog')
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.api-nav').evaluate((nav) => nav.inert), true, 'The CLI drawer dismisses with Escape')
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.route('**/tree.json', (route) => new URL(route.request().url()).origin !== new URL(base).origin ? route.fallback() : route.fulfill({ status: 503, body: 'Unavailable' }))
  await page.goto(`${base}/lua/reference/`, { waitUntil: 'commit' })
  await page.waitForFunction(() => window.__docsPageLoaded)
  assert.equal(await page.locator('.api-nav__tree [role="treeitem"][tabindex="0"]').count(), 1, 'The server-rendered index remains keyboard reachable when its inventory cannot load')
  await page.unroute('**/tree.json')
  console.log('Sidebar layouts: persisted choice, native type navigation, radio keyboard controls and tmux section/mobile navigation pass')
}

/** Public symbol fragments and earlier declaration links reach the same bar. */
export async function checkApiAnchorArrival(browser, base) {
  const paths = new Set([`${base}/py/reference/libtmux-_internal-query_list-querylist/`])
  const catalog = await newCheckPage(browser, base)
  try {
    for (const port of PORTS) {
      await catalog.goto(`${base}/${port.slug}/reference/`, { waitUntil: 'load' })
      const href = await catalog.locator('.api-index-card__link').first().getAttribute('href')
      assert(href, `${port.slug}: the reference index links a real declaration`)
      paths.add(new URL(href, base).href)
    }
  } finally {
    await catalog.close()
  }
  for (const [width, colorScheme, javaScriptEnabled] of [
    [390, 'light', true], [1280, 'dark', true],
    [390, 'dark', false], [1280, 'light', false],
  ]) {
    const context = await newCheckContext(browser, base, { viewport: { width, height: 1000 }, colorScheme,
      javaScriptEnabled, reducedMotion: 'reduce' })
    const page = await context.newPage()
    page.setDefaultTimeout(process.env.CI ? 20000 : 10000)
    try {
      for (const path of paths) {
        const response = await page.goto(path, { waitUntil: 'load' })
        assert(response?.ok(), `${path}: HTTP ${response?.status()}`)
        const declaration = page.locator('dt.gp-sphinx-api-header').first()
        // The page is the entry, so its header draws no permalink: its id is the fragment.
        const identity = await declaration.getAttribute('id')
        const idleColor = await declaration.evaluate((element) => getComputedStyle(element).backgroundColor)
        assert.equal(await declaration.getAttribute('id'), identity, `${path}: the symbol link reaches its declaration`)
        for (const fragment of [identity, `${identity}.declaration`]) {
          await page.goto(`${path}#${encodeURIComponent(fragment)}`, { waitUntil: 'load' })
          await page.evaluate(() => document.fonts.ready)
          if (javaScriptEnabled) await page.waitForFunction((id) =>
            document.getElementById(id)?.hasAttribute('data-anchor-arrival'), identity)
          const arrival = await declaration.evaluate((element, fragment) => {
            const rect = element.getBoundingClientRect()
            return { ownsFragment: element.contains(document.getElementById(fragment)),
              target: element.matches(':target, :has(> .section-anchor-alias:target)'),
              color: getComputedStyle(element).backgroundColor, top: rect.top,
              header: document.querySelector('.site-header').getBoundingClientRect().bottom,
              // The folder tab stands above the card (record 0082), so arrival clears the sticky section bar for it too.
              bars: Math.max(document.querySelector('.site-header').getBoundingClientRect().bottom, document.querySelector('.api-section-bar')?.getBoundingClientRect().bottom ?? 0),
              tab: element.querySelector('.api-corner')?.getBoundingClientRect().top ?? null,
              viewport: innerHeight, overflow: document.documentElement.scrollWidth - innerWidth }
          }, fragment)
          assert(arrival.ownsFragment && arrival.target, `${path}: ${fragment} targets the declaration`)
          // Arrival draws nothing around the declaration (design record 0049): the section bar marks the section.
          assert.equal(arrival.color, idleColor, `${path}#${fragment}: arrival leaves the declaration background as it was`)
          assert(arrival.top >= arrival.header - 1 && arrival.top < arrival.viewport && arrival.overflow <= 1,
            `${path}#${fragment} at ${width}px (JavaScript ${javaScriptEnabled}): the declaration is visible below the header without overflow: ${JSON.stringify(arrival)}`)
          assert(arrival.tab !== null && arrival.tab >= arrival.bars - 1,
            `${path}#${fragment} at ${width}px (JavaScript ${javaScriptEnabled}): the folder tab stands clear of the sticky bars: ${JSON.stringify(arrival)}`)
        }
      }
    } finally {
      await context.close()
    }
  }
  console.log(`API anchors: ${paths.size} declarations across ${PORTS.length} ports, primary and retained fragments, phone/desktop, both themes and no-JavaScript navigation pass`)
}

/**
 * A heading's link icon (design record 0006) is muted and visible at rest, in a fine pointer, on touch and in forced
 * colours alike, and stronger with the heading's hover, keyboard focus or target. It never leaves the tab order or the
 * accessibility tree. The prose row permalinks and section signs beside it stay quiet until revealed. `only` limits the
 * scenarios, and `sabotage` adds a style (`css`) or a script (`script`) to each page, for the control below.
 */
export async function checkPermalinkReveal(browser, base, { only, sabotage } = {}) {
  const engine = browser.browserType().name()
  const timeout = process.env.CI ? 20000 : 10000
  const wants = (scenario) => !only || only.includes(scenario)
  // A hash beside a heading that owns its id, beside a heading whose section wrapper owns it, and on a parameter line.
  const pages = [
    ['swift/reference/server/', [['the Members heading', '.api-members > h2 a.heading-link'],
      ['a member group heading', '.api-members .api-member-group > h3[id] a.heading-link']]],
    ['py/reference/libtmux-server-new_session/', [['a heading in a section wrapper', '.gp-sphinx-api-description > h2 a.heading-link'],
      ['a parameter line', 'ul.api-parameters > li[id] > p > a.heading-link']]],
  ]
  const open = async (options) => {
    const context = await newCheckContext(browser, base, { reducedMotion: 'reduce', ...options })
    if (sabotage?.css) await context.addInitScript((css) => document.addEventListener('DOMContentLoaded', () => {
      document.head.append(Object.assign(document.createElement('style'), { textContent: css }))
    }), sabotage.css)
    if (sabotage?.script) await context.addInitScript(sabotage.script)
    const page = await context.newPage()
    page.setDefaultTimeout(timeout)
    return { context, page }
  }
  // A page-side promise has no timeout of its own, and a context without JavaScript never settles a
  // frame or timer callback. Only a wait that settles there may be awaited, and a stall names its step.
  const within = async (step, work) => {
    let timer
    try {
      return await Promise.race([work, new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${step}: no answer within ${timeout}ms`)), timeout)
      })])
    } finally {
      clearTimeout(timer)
    }
  }
  const progress = (...parts) => { if (!only) console.log(`Permalink reveal: ${engine}/${parts.join('/')}`) }
  const visit = async (page, path, hash = '') => {
    const response = await page.goto(`${base}/${path}${hash}`, { waitUntil: 'load' })
    // A fragment change on the open page is a same-document navigation and has no response.
    if (!hash) assert(response?.ok(), `${path}: HTTP ${response?.status()}`)
    await within(`${path}${hash}: fonts load`, page.evaluate(() => document.fonts.ready))
  }
  // Whether the pointer is the fine one the quiet hash is written for.
  const fineInput = (page) => page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)
  // A cold dev server can reach `load` before a reference body is in the document, so a link is
  // waited for, not counted once. A page that never gets it fails with what was missing; any other
  // error, such as a destroyed context, passes through for `retryReload` to recognise.
  const present = async (link, what) => {
    await within(what, link.waitFor({ state: 'attached', timeout })).catch((error) => {
      if (error?.name !== 'TimeoutError') throw error
      assert.fail(`${what} (not attached within ${timeout}ms)`)
    })
  }
  const subjectsOf = async (page, list, path) => {
    const found = []
    for (const [name, selector] of list) {
      const link = page.locator(selector).first()
      await present(link, `${engine}: ${path} has ${name} (${selector})`)
      found.push({ name, link, id: await link.evaluate((node) => node.closest('[id]').id) })
    }
    return found
  }
  const opacity = (link) => link.evaluate((node) => getComputedStyle(node).opacity)
  const tone = (link) => link.evaluate((node) => getComputedStyle(node).color)
  // The resting colour of a heading link is the muted text token; anything else is stronger.
  const mutedTone = (page) => page.evaluate(() => {
    const probe = Object.assign(document.createElement('span'), { style: 'color: var(--color-foreground-muted)' })
    document.body.append(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  })
  const pseudoOpacity = (link) => link.evaluate((node) => getComputedStyle(node, '::after').opacity)
  // The prose permalinks: a table row's link, and the section sign after an option's name.
  const SECTION_SIGN_PAGE = 'tmux/latest/manual/capture-pane/'
  const SECTION_SIGN = '.tmux-option-list a.row-label-link'
  const proseLinks = [
    ['tmux/concepts/server-session-window-pane/', 'a[data-row-permalink]', 'the row permalink', opacity],
    [SECTION_SIGN_PAGE, SECTION_SIGN, 'the section sign', pseudoOpacity],
  ]
  const park = async (page) => {
    await page.evaluate(() => document.activeElement?.blur())
    await page.mouse.move(0, 0)
  }
  // Move the pointer onto the line that holds the hash, with nothing stacked over it.
  const hover = async (page, link, where, javaScriptEnabled) => {
    const line = link.locator('xpath=..')
    await line.evaluate((node) => node.scrollIntoView({ block: 'center', behavior: 'instant' }))
    // Scripts that react to the scroll settle in a frame; the instant scroll and the box below need none.
    if (javaScriptEnabled) await within(`${where}: a frame after scrolling`, page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve()))))
    const box = await line.boundingBox()
    const x = box.x + Math.min(12, box.width / 2)
    const y = box.y + box.height / 2
    assert(await line.evaluate((node, [x, y]) => node.contains(document.elementFromPoint(x, y)), [x, y]),
      `${where}: nothing covers the line to hover`)
    await page.mouse.move(x, y)
  }
  // Land on the tab stop before the hash, then press Tab as a keyboard user does.
  const tabTo = async (page, link, where) => {
    await page.keyboard.press('Shift')
    const ready = await link.evaluate((node) => {
      const stops = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')]
        .filter((element) => element.tabIndex >= 0 && !element.disabled && element.checkVisibility({ visibilityProperty: true }))
      const at = stops.indexOf(node)
      if (at < 1) return false
      stops[at - 1].focus({ preventScroll: true })
      return true
    })
    assert(ready, `${where}: the hash has a tab stop before it`)
    for (let press = 0; press < 3; press++) {
      await page.keyboard.press('Tab')
      if (await link.evaluate((node) => node === document.activeElement)) return
    }
    assert.fail(`${where}: Tab reaches the hash`)
  }
  const fine = { viewport: { width: 1440, height: 1000 } }
  // Hover, focus and the target are plain CSS, so the same readings hold without JavaScript.
  const variants = !['rest', 'hover', 'focus', 'target'].some(wants) ? []
    : only ? [['light', true]] : [['light', true], ['dark', true], ['light', false], ['dark', false]]
  for (const [colorScheme, javaScriptEnabled] of variants) {
    const mode = `${colorScheme}/${javaScriptEnabled ? 'JavaScript' : 'no JavaScript'}`
    const { context, page } = await open({ ...fine, colorScheme, javaScriptEnabled })
    try {
      for (const [path, list] of pages) {
        const where = (name) => `${engine}/${mode}/${path} ${name}`
        progress(mode, path)
        await visit(page, path)
        const subjects = await subjectsOf(page, list, path)
        for (const { name, link } of subjects) {
          if (wants('rest')) {
            await park(page)
            assert(await fineInput(page), `${where(name)}: the context has a fine pointer that can hover`)
            const rest = await link.evaluate((node) => {
              const style = getComputedStyle(node)
              return { opacity: style.opacity, display: style.display, visibility: style.visibility,
                transition: style.transitionDuration, tabIndex: node.tabIndex }
            })
            assert.equal(rest.opacity, '1', `${where(name)}: the hash is visible at rest`)
            assert.equal(await tone(link), await mutedTone(page), `${where(name)}: the hash rests in the muted text colour`)
            assert(rest.display !== 'none' && rest.visibility === 'visible' && rest.tabIndex >= 0,
              `${where(name)}: the hash keeps its box and tab stop: ${JSON.stringify(rest)}`)
            const label = await link.getAttribute('aria-label')
            const named = page.getByRole('link', { name: label, exact: true })
            assert(await named.evaluateAll((nodes, target) => nodes.includes(target), await link.elementHandle()),
              `${where(name)}: the hash keeps its accessible name "${label}"`)
          }
          if (wants('hover')) {
            await park(page)
            await hover(page, link, where(name), javaScriptEnabled)
            assert.notEqual(await tone(link), await mutedTone(page), `${where(name)}: the hash is stronger when its heading is hovered`)
            await page.mouse.move(0, 0)
            assert.equal(await tone(link), await mutedTone(page), `${where(name)}: the hash is muted again once the pointer leaves`)
          }
          if (wants('focus')) {
            await park(page)
            await tabTo(page, link, where(name))
            assert(await link.evaluate((node) => node.matches(':focus-visible')), `${where(name)}: Tab gives the hash a focus ring`)
            assert.notEqual(await tone(link), await mutedTone(page), `${where(name)}: the hash is stronger on keyboard focus`)
            await park(page)
            assert.equal(await tone(link), await mutedTone(page), `${where(name)}: the hash is muted again once focus leaves`)
          }
        }
        if (wants('target')) {
          for (const { name, id } of subjects) {
            await visit(page, path, `#${encodeURIComponent(id)}`)
            await park(page)
            for (const other of subjects) {
              const targeted = other.id === id
              assert.equal(await other.link.evaluate((node) => node.closest('[id]').matches(':target')), targeted,
                `${where(name)}: ${other.name} ${targeted ? 'is' : 'is not'} the target of #${id}`)
              assert.equal((await tone(other.link)) === (await mutedTone(page)), !targeted,
                targeted ? `${where(name)}: the hash is stronger when it is the target` : `${where(name)}: ${other.name} stays muted when #${id} is the target`)
            }
          }
        }
      }
      if (wants('rest')) {
        // The section sign beside a prose row is a pseudo-element, so it is read through its owner.
        progress(mode, SECTION_SIGN_PAGE)
        await visit(page, SECTION_SIGN_PAGE)
        await park(page)
        const sign = page.locator(SECTION_SIGN).first()
        await present(sign, `${engine}: ${SECTION_SIGN_PAGE} has a section sign`)
        assert.equal(await pseudoOpacity(sign), '0', `${engine}/${mode}/${SECTION_SIGN_PAGE}: the section sign is quiet at rest`)
      }
    } finally {
      await context.close()
    }
  }
  // Touch has no hover and a forced palette has no quiet: both keep every hash in view, prose row permalinks included.
  // A heading link is visible at rest everywhere; the rows are the ones a fine pointer keeps quiet.
  const touch = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: engine !== 'firefox' }
  const premises = {
    touch: ['(hover: none)', 'visible on touch', touch],
    forced: ['(forced-colors: active)', 'visible in forced colours', { ...fine, forcedColors: 'active' }],
  }
  for (const [scenario, [query, claim, options]] of Object.entries(premises)) {
    if (!wants(scenario)) continue
    const { context, page } = await open(options)
    try {
      progress(scenario, pages[0][0])
      await visit(page, pages[0][0])
      if (!await page.evaluate((query) => matchMedia(query).matches, query)) {
        // Chromium is the engine the gate relies on; another engine may not emulate the input.
        assert.notEqual(engine, 'chromium', `${engine}: the ${scenario} context matches ${query}`)
        console.log(`Permalink reveal: ${engine} skips ${scenario}; its emulation does not match ${query}`)
        continue
      }
      // A touch screen is not a fine pointer; a forced palette on a desktop still is one, so only quiet by its rule.
      if (scenario === 'touch') assert(!await fineInput(page), `${engine}: the touch context is not a fine pointer`)
      for (const [path, list] of pages) {
        progress(scenario, path)
        if (path !== pages[0][0]) await visit(page, path)
        for (const { name, link } of await subjectsOf(page, list, path)) {
          assert.equal(await opacity(link), '1', `${engine}/${path} ${name}: the hash is ${claim}`)
        }
      }
      for (const [path, selector, name, read] of proseLinks) {
        progress(scenario, path)
        await visit(page, path)
        const link = page.locator(selector).first()
        await present(link, `${engine}: ${path} has ${name}`)
        assert.equal(await read(link), '1', `${engine}/${path}: ${name} is ${claim}`)
      }
    } finally {
      await context.close()
    }
  }
  if (!only) console.log(`Permalink reveal: ${engine} keeps the heading link muted and visible at rest, strengthens it on hover, keyboard focus and target in light and dark, with and without JavaScript, and shows it on touch and in forced colours`)
}

/** The permalink check fails when a heading link is hidden, never strengthened, hidden from touch or removed from the tree, or a section sign is always shown. */
export async function checkPermalinkRevealFail(browser, base) {
  const engine = browser.browserType().name()
  const never = '.heading-link { opacity: 0 !important }'
  // A link that holds its resting colour in every state is never stronger.
  const flat = '.heading-link { color: var(--color-foreground-muted) !important }'
  const controls = [
    ['a hash hidden at rest', { only: ['rest'], sabotage: { css: never } }, /the hash is visible at rest/],
    ['a hash that cannot be tabbed to', { only: ['rest'], sabotage: { css: '.heading-link { visibility: hidden !important }' } }, /the hash keeps its box and tab stop/],
    ['a hash without an accessible name', { only: ['rest'], sabotage: { script: 'document.addEventListener("DOMContentLoaded", () => document.querySelectorAll(".heading-link").forEach((link) => link.setAttribute("aria-hidden", "true")))' } },
      /the hash keeps its accessible name/],
    ['a hash that is never stronger on hover', { only: ['hover'], sabotage: { css: flat } }, /stronger when its heading is hovered/],
    ['a hash that is never stronger on focus', { only: ['focus'], sabotage: { css: flat } }, /stronger on keyboard focus/],
    ['a hash that is never stronger on its target', { only: ['target'], sabotage: { css: flat } }, /stronger when it is the target/],
    ['a hash hidden from touch', { only: ['touch'], sabotage: { css: `@media (hover: none) { ${never} }` } }, /visible on touch/],
    ['a hash hidden in forced colours', { only: ['forced'], sabotage: { css: `@media (forced-colors: active) { ${never} }` } }, /visible in forced colours/],
    ['a section sign hidden from touch', { only: ['touch'], sabotage: { css: '@media (hover: none) { .prose .row-label-link::after { opacity: 0 !important } }' } }, /the section sign is visible on touch/],
    ['a section sign shown at rest', { only: ['rest'], sabotage: { css: '.prose .row-label-link::after { opacity: 1 !important }' } }, /the section sign is quiet at rest/],
  ]
  for (const [name, options, failure] of controls) {
    console.log(`Permalink reveal: ${engine} control: ${name}`)
    await assert.rejects(() => checkPermalinkReveal(browser, base, options), failure, `${engine}: the check fails with ${name}`)
  }
  console.log(`Permalink reveal: ${engine} fails with a hash hidden at rest, one that is untabbable or unnamed, one that is never stronger on hover, focus or target, and one hidden on touch or in forced colours`)
}

/** The control for `checkApiNavigation`: a drawer whose close button does nothing must fail it. */
export async function checkApiNavigationFail(browser, base) {
  const page = await newCheckPage(browser, base, { reducedMotion: 'reduce' })
  try {
    await assert.rejects(() => checkApiNavigation(page, base, { sabotage: () => {
      document.addEventListener('click', (event) => {
        if (event.target.closest('[data-api-nav-close]')) event.stopImmediatePropagation()
      }, true)
    } }), /button: API drawer closes/, 'The navigation check detects a broken close button')
  } finally { await page.close() }
}

/**
 * The tmux manual's sidebar in each layout: controls stay reachable and the column ends at the footer
 * while the page scrolls, and the highlighted section follows the one being read. `sabotage` adds a
 * style to the page, for the control below.
 */
export async function checkReferenceSidebarBounds(browser, base, { sabotage } = {}) {
  const page = await newCheckPage(browser, base, { viewport: { width: 1233, height: 1220 }, reducedMotion: 'reduce', colorScheme: 'dark' })
  try {
    await showSidebarTools(page)
    await page.goto(`${base}/tmux/latest/manual/#options`)
    await page.locator('html[data-page-readiness="ready"]').waitFor()
    await page.locator('.api-nav[data-presentation-ready="true"]').waitFor()
    if (sabotage) await page.addStyleTag({ content: sabotage })
    for (const mode of ['outline', 'focus', 'grouped']) {
      await page.locator('[data-api-actions] > summary').click()
      await page.getByRole('radio', { name: mode, exact: false }).click()
      await page.evaluate(() => { document.activeElement.blur(); scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }) })
      await page.waitForFunction(() => {
        const nav = document.querySelector('.api-nav').getBoundingClientRect()
        return Math.abs(nav.top - document.querySelector('.site-header').getBoundingClientRect().bottom) < 1
      }, undefined, { timeout: 1000 })
      const bounds = await page.evaluate(() => {
        const rect = selector => document.querySelector(selector).getBoundingClientRect()
        const search = rect('.api-nav__search'), picker = rect('[data-api-owner]')
        return { nav: rect('.api-nav').toJSON(), column: rect('.api-nav-column').toJSON(), footer: rect('footer').toJSON(),
          searchVisible: document.querySelector('.api-nav__search').contains(document.elementFromPoint(search.x + search.width / 2, search.y + search.height / 2)),
          pickerVisible: document.querySelector('[data-api-owner]').contains(document.elementFromPoint(picker.x + picker.width / 2, picker.y + picker.height / 2)) }
      })
      assert(bounds.searchVisible && bounds.pickerVisible, `${mode}: sidebar controls remain reachable at the footer`)
      assert(Math.abs(bounds.column.bottom - bounds.footer.top) < 1, `${mode}: sidebar column meets the footer: ${JSON.stringify(bounds)}`)
      assert(bounds.nav.bottom <= bounds.footer.top + 1, `${mode}: navigation does not cover the footer`)
      await page.evaluate(() => scrollTo({ top: 0, behavior: 'instant' }))
      await page.waitForFunction(() => document.querySelector('.api-nav').dataset.symbol === 'section:clients-and-sessions', undefined, { timeout: 1000 })
      await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
      await page.waitForFunction(() => document.querySelector('.api-nav').dataset.symbol === 'section:options', undefined, { timeout: 1000 }).catch(() => {})
      assert.equal(await page.locator('.api-nav').getAttribute('data-symbol'), 'section:options', `${mode}: sidebar follows the last visible section`)
    }
    await page.setViewportSize({ width: 1233, height: 760 })
    await page.evaluate(() => scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }))
    await page.waitForFunction(() => {
      const nav = document.querySelector('.api-nav').getBoundingClientRect()
      return nav.top >= document.querySelector('.site-header').getBoundingClientRect().bottom - 1 && nav.bottom <= innerHeight
    }, undefined, { timeout: 1000 })
    console.log('Reference sidebar: controls stay pinned, tree fits above footer, and sections follow scrolling in all layouts')
  } finally { await page.close() }
}

/** The controls for `checkReferenceSidebarBounds`: a column pushed off the footer and a hidden last section must each fail it. */
export async function checkReferenceSidebarBoundsFail(browser, base) {
  for (const [sabotage, failure] of [
    ['.api-nav-column { margin-bottom: 40px !important; }', /sidebar column meets the footer/],
    ['h2#options { display: none !important; }', /sidebar follows the last visible section/],
  ]) await assert.rejects(() => checkReferenceSidebarBounds(browser, base, { sabotage }), failure,
    'The sidebar check detects broken footer alignment and section tracking')
}

/**
 * A left column's scrollbar stands on the column's edge, and its rows keep the same room on both sides. The room belongs
 * inside the box that scrolls: outside it, the bar floats in from the edge and the rows run up against it.
 * `sabotage` adds a style to the page, for the control below.
 */
export async function checkSidebarScrollbars(browser, base, { sabotage } = {}) {
  for (const [path, width, column, box, row] of [
    ['/py/topics/', 1280, 'aside:has(> [data-documentation-scroll="desktop"])', '[data-documentation-scroll="desktop"]', '.sidebar-link'],
    ['/py/reference/', 1280, '.api-nav-column', '.api-nav__tree', '.api-nav__row'],
    ['/py/reference/', 600, '.api-nav', '.api-nav__tree', '.api-nav__row'],
  ]) {
    const page = await newCheckPage(browser, base, { viewport: { width, height: 420 }, reducedMotion: 'reduce' })
    try {
      await page.goto(`${base}${path}`)
      await page.locator('html[data-page-readiness="ready"]').waitFor()
      if (sabotage) await page.addStyleTag({ content: sabotage })
      const at = await page.evaluate(([column, box, row]) => {
        const outer = document.querySelector(column), scroller = document.querySelector(box)
        const style = getComputedStyle(outer), edge = outer.getBoundingClientRect(), area = scroller.getBoundingClientRect()
        // The widest row starts at the first level; the others are indented.
        const rows = [...scroller.querySelectorAll(row)].filter((node) => node.checkVisibility()).map((node) => node.getBoundingClientRect())
        return { scrolls: scroller.scrollHeight > scroller.clientHeight, rows: rows.length,
          bar: edge.right - parseFloat(style.borderRightWidth) - area.right,
          left: Math.min(...rows.map((r) => r.left)) - edge.left - parseFloat(style.borderLeftWidth),
          right: area.left + scroller.clientLeft + scroller.clientWidth - Math.max(...rows.map((r) => r.right)) }
      }, [column, box, row])
      const where = `${path} at ${width}px: ${JSON.stringify(at)}`
      assert(at.scrolls && at.rows, `${where}: the column scrolls`)
      assert(Math.abs(at.bar) < 1, `${where}: the scrollbar stands on the column's edge`)
      assert(at.left > 4 && Math.abs(at.left - at.right) < 1, `${where}: rows keep the same room on both sides`)
    } finally { await page.close() }
  }
  console.log('Sidebar scrollbars: on the edge of each column, with the same room on both sides of the rows')
}

/** The control for `checkSidebarScrollbars`: the room put back outside the scrolling box must fail it. */
export async function checkSidebarScrollbarsFail(browser, base) {
  await assert.rejects(() => checkSidebarScrollbars(browser, base, {
    sabotage: 'aside:has(> [data-documentation-scroll="desktop"]) { padding-inline: .75rem !important; } [data-documentation-scroll="desktop"] { padding-inline: 0 !important; }',
  }), /stands on the column's edge/, 'The scrollbar check detects room outside the scrolling box')
}

/**
 * Sticky Members and group bars in a real engine. Mocked geometry cannot show
 * where a browser aligns a sticky heading or whether the bars cover focus, so
 * this check drives the production reference page. `only` limits the scenarios
 * and `sabotage` adds a script or style to every page, for the control below.
 */
export async function checkApiStickyHeadings(browser, base, { only, sabotage } = {}) {
  const engine = browser.browserType().name()
  const path = `${base}/swift/reference/server/`
  const timeout = process.env.CI ? 20000 : 10000
  const wants = (scenario) => !only || only.includes(scenario)
  const open = async (viewport) => {
    const context = await newCheckContext(browser, base, { viewport })
    if (sabotage?.script) await context.addInitScript(sabotage.script)
    const page = await context.newPage()
    page.setDefaultTimeout(timeout)
    await page.goto(path, { waitUntil: 'load' })
    await page.waitForFunction(() => document.documentElement.dataset.pageReadiness === 'ready' && document.fonts.status === 'loaded')
    await page.waitForSelector('.api-members[data-api-sticky-members]', { state: 'attached' })
    if (sabotage?.css) await page.addStyleTag({ content: sabotage.css })
    return { context, page }
  }
  // The scroll position holds still and no heading is mid-arrival.
  const quiet = async (page) => {
    await page.evaluate(() => { window.__quiet = { y: -1, still: 0 } })
    await page.waitForFunction(() => {
      const state = window.__quiet
      if (scrollY === state.y && !document.querySelector('[data-api-arriving]')) state.still++
      else { state.y = scrollY; state.still = 0 }
      return state.still >= 12
    }, undefined, { polling: 'raf' })
  }
  const scrollTo = async (page, top) => {
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), top)
    await quiet(page)
  }
  // Where a heading sits against the line below the bars above it, and whether anything covers it.
  const landing = (page, id) => page.evaluate((id) => {
    const heading = document.getElementById(id)
    const owner = heading.matches('.api-members > h2')
    const box = heading.parentElement.getBoundingClientRect()
    const rect = heading.getBoundingClientRect()
    const line = owner
      ? document.querySelector('.api-section-bar').getBoundingClientRect().bottom +
        (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) * 0.75
      : document.querySelector('.api-members > h2').getBoundingClientRect().bottom
    const hit = document.elementFromPoint(rect.left + 20, rect.top + rect.height / 2)
    return { y: Math.round(scrollY), top: Math.round(rect.top), line: Math.round(line),
      start: Math.round(box.top), covered: !(hit && heading.contains(hit)) }
  }, id)
  const reached = (arrival, label) => {
    const where = JSON.stringify(arrival)
    assert(Math.abs(arrival.top - arrival.line) <= 2, `${engine}: ${label} lands at the reading line: ${where}`)
    assert(Math.abs(arrival.start - arrival.top) <= 2, `${engine}: ${label} lands at the start of its group, not its end: ${where}`)
    assert(!arrival.covered, `${engine}: ${label} is not covered by the bars above it: ${where}`)
  }
  // Keep the main thread busy through the next click, as a loaded page does.
  const hold = (page, busy) => page.evaluate((busy) => addEventListener('click', () => {
    for (const end = performance.now() + busy; performance.now() < end;);
  }, { capture: true, once: true }), busy)
  // A real pointer click where the link is. Locator clicks scroll the page first in some engines.
  const press = async (page, anchor) => {
    const box = await anchor.boundingBox()
    assert(box, `${engine}: the link to press is on screen`)
    const x = box.x + box.width / 2
    const y = box.y + box.height / 2
    assert(await anchor.evaluate((element, [x, y]) => element.contains(document.elementFromPoint(x, y)), [x, y]),
      `${engine}: nothing covers the link to press`)
    await page.mouse.click(x, y)
  }

  // Long member lists stay in normal document flow with collapsible domain groups and viewport-sticky headings.
  // The Members heading and each group heading stick under the page's bars as the document scrolls.
  const boxOf = (page) => page.evaluate(() => {
    const box = document.querySelector('.api-members > .api-member-budget')
    if (!box) return null
    const groups = [...box.querySelectorAll(':scope > .api-member-group')].flatMap((group) => {
      const heading = group.querySelector(':scope > h3[id]')
      const rect = group.getBoundingClientRect()
      return heading ? [{
        id: heading.id,
        top: Math.round(rect.top + scrollY),
        height: Math.round(rect.height),
        collapsed: group.hasAttribute('data-collapsed'),
      }] : []
    })
    return {
      overflowY: getComputedStyle(box).overflowY,
      groups,
    }
  })
  const expandGroup = async (page, id) => {
    const collapsed = await page.evaluate((id) => {
      const group = document.getElementById(id)?.closest('.api-member-group')
      return Boolean(group?.hasAttribute('data-collapsed'))
    }, id)
    if (collapsed) {
      await page.locator(`[id="${id}"] [data-group-toggle]`).click()
      await quiet(page)
    }
  }

  const desktop = { width: 1800, height: 1000 }
  for (const viewport of only ? [desktop] : [desktop, { width: 390, height: 844 }]) {
    const phone = viewport.width < 600
    const size = `${viewport.width}px`

    // Tabbing backward through a group leaves each stop clear of the sticky Members and group headings above it.
    if (wants('focus')) {
      const { context, page } = await open(viewport)
      try {
        const box = await boxOf(page)
        assert(box && box.groups.length >= 3, `${engine}: the Swift Server page keeps grouped members in a box: ${JSON.stringify(box)}`)
        assert.equal(box.overflowY, 'visible', `${engine}: the member box does not introduce a nested scrollbox`)
        const tall = box.groups.reduce((a, b) => a.height > b.height ? a : b)
        await expandGroup(page, tall.id)
        const expanded = (await boxOf(page)).groups.find((group) => group.id === tall.id)
        await scrollTo(page, expanded.top + Math.round(expanded.height / 2) - Math.round(viewport.height / 2))
        await page.evaluate(() => {
          const links = [...document.querySelectorAll('.api-member-budget .api-member-group a[href]:not(.heading-link)')]
            .filter((link) => link.checkVisibility())
          links.find((a) => a.getBoundingClientRect().top >= innerHeight * 0.65).focus({ preventScroll: true })
        })
        let stops = 0
        for (let tab = 0; tab < 14; tab++) {
          await page.keyboard.press('Shift+Tab')
          await quiet(page)
          const stop = await page.evaluate(() => {
            const active = document.activeElement
            if (!active?.closest('.api-member-budget .api-member-group')) return null
            const rect = active.getClientRects()[0]
            const x = rect.left + Math.min(rect.width / 2, 30)
            // Which of five points down the control show the control itself rather than a stuck heading or bar.
            const shown = [2, rect.height * 0.25, rect.height * 0.5, rect.height * 0.75, rect.height - 2]
              .map((offset) => active.contains(document.elementFromPoint(x, rect.top + offset)))
            return { top: Math.round(rect.top), shown, name: (active.getAttribute('aria-label') || active.textContent).trim().slice(0, 24) }
          })
          if (!stop) break
          stops++
          // WCAG 2.2 SC 2.4.11: a focused control is never entirely hidden. Gecko scrolls a focused
          // control only when none of it is visible; the other engines also clear its top edge.
          assert(stop.shown.some(Boolean), `${engine}/${size}: backward tab stop ${stops} is not entirely hidden by the sticky bars: ${JSON.stringify(stop)}`)
          if (engine !== 'firefox') assert(stop.shown[0], `${engine}/${size}: backward tab stop ${stops} starts below the sticky bars: ${JSON.stringify(stop)}`)
        }
        assert(stops >= 10, `${engine}/${size}: tabbing backward crosses a stuck group (${stops} stops)`)
        // Keyboard focus returns the Members bar to flow; the gap cover must not paint over it.
        await scrollTo(page, expanded.top + Math.round(expanded.height / 2))
        await page.keyboard.press('Shift')
        await page.evaluate(() => document.querySelector('.api-members > h2 a.heading-link').focus())
        await quiet(page)
        const owner = await page.evaluate(() => {
          const heading = document.querySelector('.api-members > h2')
          const link = heading.querySelector('a.heading-link')
          const rect = link.getBoundingClientRect()
          const x = rect.left + rect.width / 2
          return { visible: link.matches(':focus-visible'), link: heading.contains(document.elementFromPoint(x, rect.top + 1)),
            bar: heading.contains(document.elementFromPoint(x, heading.getBoundingClientRect().top + 4)) }
        })
        assert(owner.visible && owner.link && owner.bar, `${engine}/${size}: the focused Members permalink is covered: ${JSON.stringify(owner)}`)
      } finally {
        await context.close()
      }
    }

    // The permalink of a group heading stuck below the Members bar returns to the group's start, every time, also on a busy page.
    if (!phone && wants('permalink')) {
      const { context, page } = await open(viewport)
      try {
        const tall = (await boxOf(page)).groups.reduce((a, b) => a.height > b.height ? a : b)
        await expandGroup(page, tall.id)
        const expanded = (await boxOf(page)).groups.find((group) => group.id === tall.id)
        const permalink = page.locator(`[id="${tall.id}"] a.heading-link`)
        await scrollTo(page, expanded.top + Math.round(expanded.height / 2))
        await press(page, permalink); await quiet(page)
        const once = await landing(page, tall.id)
        reached(once, 'a permalink to a stuck group heading')
        await scrollTo(page, expanded.top + Math.round(expanded.height * 0.75))
        await hold(page, 30)
        await press(page, permalink); await quiet(page)
        const again = await landing(page, tall.id)
        reached(again, 'the same permalink clicked again on a busy page')
        assert(Math.abs(again.y - once.y) <= 2, `${engine}: the repeated permalink returns to ${once.y}, not ${again.y}`)
      } finally {
        await context.close()
      }
    }

    // A typed or scripted hash lands at the reading line under the page's sticky bars and auto-expands a collapsed group.
    for (const kind of wants('typed') ? ['group', 'collapsed', 'owner'] : []) {
      const { context, page } = await open(viewport)
      try {
        const { groups } = await boxOf(page)
        const last = groups.at(-1)
        const collapsed = groups.find((group) => group.collapsed)
        if (kind === 'collapsed' && !collapsed) continue
        await scrollTo(page, last.top + Math.round(last.height / 2))
        if (kind === 'owner') await scrollTo(page, await page.evaluate(() => Math.round(scrollY + innerHeight / 2)))
        const id = kind === 'owner' ? 'api-members' : kind === 'collapsed' ? collapsed.id : groups[0].id
        await page.evaluate((id) => { location.hash = `#${id}` }, id)
        await quiet(page)
        if (kind === 'collapsed') {
          const isCollapsed = await page.evaluate((id) => Boolean(document.getElementById(id)?.closest('.api-member-group')?.hasAttribute('data-collapsed')), id)
          assert.equal(isCollapsed, false, `${engine}: a typed hash for collapsed group ${id} expands it`)
        }
        reached(await landing(page, id), `a typed hash for ${id}`)
      } finally {
        await context.close()
      }
    }
    if (!only) console.log(`API sticky headings: ${engine} at ${size} keeps focus clear in the member list and lands permalinks and typed hashes at the start of their group`)
  }
}

/** The sticky heading check fails when the clearance or the typed-hash handling it guards is removed. */
export async function checkApiStickyHeadingsFail(browser, base) {
  const engine = browser.browserType().name()
  const controls = [
    ['focus clearance', { only: ['focus'], sabotage: { css: '.api-members :where(a[href], button, summary, input, select, textarea, [tabindex]) { scroll-margin-top: 0 !important }' } },
      /backward tab stop \d+ (is not entirely hidden by|starts below) the sticky bars/],
    // Remove the property, as a browser without the API has none: Astro's router tests
    // `'navigation' in window`, and a property left undefined makes its startup throw.
    ['the Navigation API', { only: ['typed'], sabotage: { script: 'delete window.navigation' } },
      /a typed hash for [\w-]+ lands at the (reading line|start of its group)/],
    ['a positioned Members bar in flow', { only: ['focus'], sabotage: { css: '.api-members[data-api-sticky-members] > h2:has(:focus-visible) { position: static !important }' } },
      /the focused Members permalink is covered/],
  ]
  for (const [name, options, failure] of controls) {
    await assert.rejects(() => checkApiStickyHeadings(browser, base, options), failure, `${engine}: the check fails without ${name}`)
  }
  console.log(`API sticky headings: ${engine} fails without focus clearance, typed-hash handling or a positioned Members bar`)
}

/** Check document navigation, persisted preferences and controls at each arrival. */
export async function checkNavigation(page, base) {
  await observeInitialPageLoad(page)
  await page.goto(`${base}/tmux/examples/attach-and-send-keys/`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__docsPageLoaded)
  await page.evaluate(() => {
    localStorage.setItem('color-scheme', 'dark')
    localStorage.removeItem('libtmux-code-tab')
    localStorage.setItem('libtmux-docs.mcp-install.cooldown.enabled', '1')
    window.__applyTheme()
    window.__navigationProbe = { swaps: 0, wrongTheme: false, gated: false }
    document.addEventListener('astro:after-swap', () => {
      window.__navigationProbe.swaps++
      window.__navigationProbe.wrongTheme ||= document.documentElement.dataset.themeMode !== 'dark'
      window.__navigationProbe.gated ||= document.documentElement.classList.contains('fonts-pending')
    })
  })
  const assertArrival = async ({ fresh = false } = {}) => {
    const arrived = { readiness: 'ready', theme: 'dark', cooldown: '1' }
    // A swap keeps the first document, so only a fresh document has a first complete frame of its own.
    if (fresh) {
      await page.waitForFunction(() => window.__firstVisibleAppearance)
      assert.deepEqual(await page.evaluate(() => window.__firstVisibleAppearance), arrived,
        'Saved preferences are present at the first complete frame')
    }
    await page.waitForFunction(() => document.documentElement.dataset.pageReadiness === 'ready')
    assert.deepEqual(await page.evaluate(() => ({ readiness: document.documentElement.dataset.pageReadiness,
      theme: document.documentElement.dataset.themeMode, cooldown: document.documentElement.dataset.mcpInstallCooldownEnabled })),
    arrived, 'Saved preferences are present on the page that arrived')
  }
  await page.getByRole('navigation', { name: 'Breadcrumb', exact: true }).getByRole('link', { name: 'Examples', exact: true }).click()
  await page.waitForURL(`${base}/tmux/examples/`)
  await page.waitForFunction(() => window.__docsPageLoaded)
  await assertArrival()
  assert.deepEqual(await page.evaluate(() => window.__navigationProbe), { swaps: 1, wrongTheme: false, gated: false },
    'A link swaps the page in place, with the saved theme and no gate')
  assert.match(page.url(), /\/examples\/$/)
  const example = page.locator('main').getByRole('link').filter({
    has: page.getByRole('heading', { name: 'Attach and send keys', exact: true }),
  })
  await example.click()
  await page.waitForURL(`${base}/tmux/examples/attach-and-send-keys/`)
  await page.waitForFunction(() => window.__docsPageLoaded)
  await assertArrival()
  assert.match(page.url(), /\/examples\/attach-and-send-keys\/$/)
  await page.keyboard.press('Control+k')
  await page.locator('#search-modal[open] .search-panel__input').waitFor({ state: 'visible' })
  assert(await page.locator('#search-modal .search-panel__input').evaluate((input) => document.activeElement === input))
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('#search-modal').open)
  await page.locator('[data-page-actions] summary').click()
  await page.getByRole('button', { name: 'Print', exact: true }).waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('[data-page-actions]').getAttribute('open'), null)
  assert.equal(await page.locator('main libtmux-code-tabs').count(), 0, 'Native tmux prose has no language tabs')
  await page.goBack()
  await page.waitForURL(`${base}/tmux/examples/`)
  // History arrives before the router has swapped the page back.
  await page.waitForFunction(() => window.__navigationProbe.swaps === 3)
  await assertArrival()
  assert.deepEqual(await page.evaluate(() => window.__navigationProbe), { swaps: 3, wrongTheme: false, gated: false },
    'Back swaps the previous page in place')
  assert.equal(await page.locator('html').getAttribute('data-theme-mode'), 'dark')
  assert.equal(await page.locator('html').getAttribute('data-page-readiness'), 'ready')
  assert.equal(await page.locator('html').getAttribute('data-mcp-install-cooldown-enabled'), '1')

  await page.goto(`${base}/code-tabs-probe/`, { waitUntil: 'load' })
  await page.waitForFunction(() => window.__docsPageLoaded)
  await page.waitForFunction(() => customElements.get('libtmux-code-tabs'))
  await assertArrival({ fresh: true })
  const savedTab = page.locator('.code-tab[aria-selected="false"]').first()
  const savedPort = await savedTab.getAttribute('data-port')
  await savedTab.click()
  assert.equal(await page.locator(`.code-tab-panel[data-port="${savedPort}"]:not([hidden])`).count(), 2)
  await page.evaluate(() => { window.__codeTabsProbeDocument = true })
  await page.getByRole('link', { name: 'Open the code tabs fixture', exact: true }).click()
  await page.waitForURL(`${base}/code-tabs-probe/?from=client`)
  await page.waitForFunction(() => window.__docsPageLoaded)
  await page.waitForFunction(() => customElements.get('libtmux-code-tabs'))
  await assertArrival()
  assert(await page.evaluate(() => window.__codeTabsProbeDocument), 'The query link swaps the page in place')
  assert.match(page.url(), /\/code-tabs-probe\/\?from=client$/)
  assert.equal(await page.locator(`.code-tab-panel[data-port="${savedPort}"]:not([hidden])`).count(), 2,
    'The swapped page restores the saved language in both real Markdown tab groups')
  const otherTab = page.locator('.code-tab[aria-selected="false"]').first()
  const port = await otherTab.getAttribute('data-port')
  await otherTab.click()
  assert.equal(await page.locator(`.code-tab[data-port="${port}"]`).first().getAttribute('aria-selected'), 'true')
  assert.equal(await page.locator(`.code-tab-panel[data-port="${port}"]:not([hidden])`).count(), 2,
    'The swapped page initializes both real Markdown tab groups')
  assert.equal(await page.evaluate(() => localStorage.getItem('libtmux-code-tab')), port)
  await page.goBack()
  await page.waitForURL(`${base}/code-tabs-probe/`)
  await page.waitForFunction(() => window.__docsPageLoaded)
  await assertArrival()
  assert.equal(await page.locator('main libtmux-code-tabs').count(), 2)
  assert.equal(await page.evaluate(() => localStorage.getItem('libtmux-code-tab')), port,
    'Back preserves the saved language preference')
  console.log('Navigation: page swaps, Back, search, code tabs, menu and saved theme/cooldown pass')

  for (const port of ['ts', 'py']) {
    const prefix = new URL(`${base}/${port}/`).pathname
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 })
      const response = await page.goto(`${base}/${port}/examples/capture-pane-output/`, { waitUntil: 'load' })
      assert(response?.ok(), `${port}: owned example exists in the root build`)
      const sidebars = page.locator('nav.sidebar-nav')
      assert.equal(await sidebars.count(), 2, 'Desktop and mobile both have navigation')
      for (const sidebar of await sidebars.all()) {
        const current = sidebar.locator('a[aria-current="page"]')
        assert.equal(await current.getAttribute('href'), `${prefix}examples/capture-pane-output/`,
          `${port} at ${width}px: the section menu identifies the current example`)
        const links = await sidebar.locator('a[href^="/"]').evaluateAll((items) => items.map((a) => a.getAttribute('href')))
        for (const href of links) assert(href.startsWith(prefix), `${port} sidebar leaves ${prefix}: ${href}`)
      }
    }
  }
  console.log('Sidebars: root-mounted port pages retain the selected port on desktop and mobile')

  const legacy = `${base}/go/examples/workspace-from-file/`
  const current = `${base}/go/workspace/internals/examples/`
  await page.goto(`${legacy}?from=legacy#where-this-comes-from`, { waitUntil: 'load' })
  await page.waitForURL(`${current}?from=legacy#where-this-comes-from`)
  assert.equal(await page.locator('#where-this-comes-from').count(), 1, 'Legacy section still exists')
  const fallback = await newCheckContext(page.context().browser(), base, { javaScriptEnabled: false })
  try {
    const reader = await fallback.newPage()
    await reader.goto(legacy, { waitUntil: 'load' })
    await reader.waitForURL(current)
    assert.match(await reader.locator('h1').textContent(), /Go workspace/)
  } finally {
    await fallback.close()
  }
  console.log('Redirects: legacy query/section links and the JavaScript-disabled fallback pass')
}

/** Port references keep examples in the selected language. */
export async function checkApiExampleOwnership(page, base, path = 'ts/reference/pane-pane-capture/') {
  await page.goto(`${base}/${path}`, { waitUntil: 'load' })
  const languages = await page.locator('main pre[data-language]').evaluateAll((blocks) =>
    blocks.map((block) => block.getAttribute('data-language')))
  assert(languages.length > 0, 'The capture reference keeps its own example')
  assert(languages.every((language) => language === 'typescript' || language === 'ts'),
    `TypeScript reference contains another language: ${languages.join(', ')}`)
  assert.equal(await page.locator('main .api-example-tabs').count(), 0)
  assert.equal(await page.locator('[data-page-port-switcher]').count(), 1,
    'Readers can still switch ports from the documentation context')
  console.log('Reference examples: TypeScript examples stay visible without other languages')
}

/**
 * A swap back to a page the reader already saw keeps the MCP install command.
 * The router skips a head snippet it ran before, and the swap strips the
 * attributes that snippet set on <html>, so the widget has to restore them.
 */
export async function checkMcpInstallRevisit(browser, base) {
  const page = await newCheckPage(browser, base, { reducedMotion: 'reduce' })
  try {
    const shown = () => page.evaluate(() => [...document.querySelectorAll('.lm-install__body .lm-mcp-install__panel')]
      .filter((panel) => panel.checkVisibility()).length)
    await page.goto(`${base}/ts/mcp/`)
    await page.locator('html[data-page-readiness="ready"]').waitFor({ state: 'attached' })
    assert.equal(await shown(), 1, 'The MCP page shows one install command')
    await page.evaluate(() => {
      window.__mcpRevisit = 0
      document.addEventListener('astro:after-swap', () => { window.__mcpRevisit++ })
    })
    for (const back of [false, true]) {
      await page.locator('a[href$="/ts/mcp/reference/"]').filter({ visible: true }).first().click()
      await page.waitForURL(/\/mcp\/reference\/$/)
      await page.waitForFunction((count) => window.__mcpRevisit === count, back ? 3 : 1)
      if (back) await page.goBack()
      else await page.locator('a[href$="/ts/mcp/"]').filter({ visible: true }).first().click()
      await page.waitForURL(/\/ts\/mcp\/$/)
      await page.waitForFunction((count) => window.__mcpRevisit === count, back ? 4 : 2)
      assert.equal(await shown(), 1, `${back ? 'Back' : 'A link'} to the MCP page keeps its install command`)
    }
    console.log('MCP install: a link and Back to a page seen before keep the install command PASS')
  } finally { await page.close() }
}
