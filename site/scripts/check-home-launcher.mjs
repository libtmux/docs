import { newCheckContext } from './browser-context.mjs'
import assert from 'node:assert/strict'
import { PORTS } from '../src/lib/ports.ts'
import { TOOLS } from '../src/lib/tools.ts'
import HOME_PROOF from '../test/fixtures/home-examples.json' with { type: 'json' }
import HOME_EXAMPLES from '../src/data/home-examples.json' with { type: 'json' }
import { createHash } from 'node:crypto'
import { checkHomeHover } from './check-home-hover.mjs'
import { checkWorkspaceHover } from './check-workspace-hover.mjs'
import { checkWorkspaceShift } from './check-workspace-shift.mjs'
import { checkHomeTaskReset, chooseHomeTask } from './check-home-task-reset.mjs'
import { checkColorScheme } from './check-color-scheme.mjs'
import { checkLanguageIconScheme } from './check-language-icon-scheme.mjs'
import { checkHomeExampleOptions } from './check-home-example-options.mjs'

/** Only the homepage trigger changes artwork; reset retains the code glyph. */
export async function checkHomeLanguageIcon(page, port = null) {
  const trigger = page.locator('[data-home-launcher] [data-page-port-switcher] > summary')
  const icons = trigger.locator('img:visible')
  assert.equal(await icons.count(), port ? 1 : 0, 'Only the selected language icon is visible')
  assert.equal(await trigger.locator('[data-home-default-icon]').isVisible(), !port, 'An unset language keeps the code glyph')
  const geometry = await trigger.evaluate((element) => {
    const icon = element.querySelector('.home-language-icon').getBoundingClientRect()
    const label = [...element.querySelectorAll('.page-port-name, .page-port-short-name')]
      .find((node) => node.checkVisibility()).getBoundingClientRect()
    const button = element.getBoundingClientRect()
    const clear = element.closest('.clearable-picker').querySelector('.picker-clear')
    const caretElement = element.querySelector('.doc-picker-caret')
    const caret = caretElement.getBoundingClientRect()
    const clearBox = clear.getBoundingClientRect()
    const sizer = element.querySelector('.page-port-label-sizer')
    return { height: button.height, iconHeight: icon.height, iconRight: icon.right, labelLeft: label.left,
      clearFits: clear.hidden || (label.right < clearBox.left && clearBox.right <= button.right
        && Math.abs(clearBox.x + clearBox.width / 2 - caret.x - caret.width / 2) < 1),
      caretVisible: getComputedStyle(caretElement).visibility !== 'hidden',
      sizerHidden: getComputedStyle(sizer).visibility === 'hidden' && sizer.getBoundingClientRect().height === 0,
      centerOffset: Math.abs(icon.y + icon.height / 2 - (button.y + button.height / 2)) }
  })
  assert.equal(geometry.height, 32, `The trigger keeps the same height for every language: ${JSON.stringify(geometry)}`)
  assert.equal(geometry.iconHeight, 20, 'Every language uses the same icon box')
  assert(geometry.clearFits, 'Clear occupies the chevron slot without covering the language label')
  assert.equal(geometry.caretVisible, !port, 'The clear button replaces the chevron only for an explicit language')
  assert(geometry.sizerHidden, 'Width measurement never exposes extra language labels')
  assert.equal((await trigger.innerText()).trim(), port ? PORTS.find((entry) => entry.slug === port).name
    : 'Port', 'The trigger shows only its current label')
  const solution = await page.locator('[data-home-launcher] .home-launcher-solution:not([hidden]) .surface-picker > summary').boundingBox()
  const solutionIcon = await page.locator('[data-home-launcher] .home-launcher-solution:not([hidden]) .surface-picker > summary > .surface-artwork').boundingBox()
  assert.equal(solution.height, geometry.height, 'The two launcher buttons have equal heights')
  assert.equal(solutionIcon.height, geometry.iconHeight, 'Language and solution icons use the same size')
  assert(geometry.centerOffset < 1 && geometry.iconRight < geometry.labelLeft, 'The icon sits beside and centered with its label')
  if (port) {
    assert.equal(await icons.getAttribute('data-home-language-icon'), port)
    assert((await icons.getAttribute('src')).endsWith(`/brand/languages/${port}/icon.svg`))
    assert(await icons.evaluate((img) => img.complete && img.naturalWidth > 0), 'The selected language SVG is already loaded')
    const image = await icons.boundingBox()
    const box = await trigger.locator('.home-language-icon').boundingBox()
    assert(Math.abs(image.width - 20) < .1, 'The image fits the icon box width')
    assert(Math.abs(image.height - 20) < .1, 'Non-square artwork fits the icon box height')
    assert(Math.abs(image.x - box.x) < 1 && Math.abs(image.y - box.y) <= 2, 'The image fits beside the label, allowing a small optical correction')
  }
  const menuIcons = await page.locator('[data-home-launcher] .doc-picker-option[data-port] .port-artwork').evaluateAll((images) => images.map((img) => [img.dataset.languageIcon, img.getAttribute('src')]))
  assert(menuIcons.length === PORTS.length && menuIcons.every(([port, src]) => src.endsWith(`/brand/languages/${port}/icon.svg`)), 'Menu options show each language icon')
  assert.deepEqual(new Set(menuIcons.map(([port]) => port)), new Set(PORTS.map((port) => port.slug)), 'Every port has one menu icon')
  assert.deepEqual(await page.locator('[data-home-launcher] .tools-area .doc-picker-option').evaluateAll((rows) => rows.map((row) => [row.getAttribute('href'), row.querySelector('.port-artwork').getAttribute('src')])),
    TOOLS.map(({ slug, artwork }) => [`/${slug}/`, artwork]), 'Every tool has its own icon beside its link')
}

/** Keep compact labels inside their row and example options inside the code panel. */
export async function checkHomeResponsiveLayout(page, width, port = null) {
  await page.setViewportSize({ width, height: 789 })
  // The block is fetched when a language other than the default is named, so a layout is read once it is in place.
  await page.locator('[data-home-landing][data-home-settled] > [data-home-language][data-bound]').waitFor()
  await page.evaluate(async () => {
    await document.fonts.ready
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
  })
  const launcher = page.locator('[data-home-launcher]')
  const compact = width <= 736
  assert.equal(await launcher.locator('.page-port-name').isVisible(), !compact)
  assert.equal(await launcher.locator('.page-port-short-name').isVisible(), compact)
  if (!port && compact) assert.equal(await launcher.locator('.page-port-short-name').innerText(), 'Port')
  if (port && compact) assert.equal(await launcher.locator('.page-port-short-name').innerText(), PORTS.find((entry) => entry.slug === port).name, 'Compact layouts retain the full language name')
  const solution = launcher.locator('.home-launcher-solution:not([hidden])')
  assert.equal(await solution.locator('.home-solution-name-full').isVisible(), !compact)
  assert.equal(await solution.locator('.home-solution-name-short').isVisible(), compact)
  assert.equal(await solution.locator('.surface-current').innerText(), compact ? 'Solution' : 'Choose a solution')
  await checkHomeLanguageIcon(page, port)
  const layout = await page.evaluate(() => {
    const bounds = (node) => node.getBoundingClientRect()
    const launcher = document.querySelector('[data-home-launcher]')
    const language = bounds(launcher.querySelector('[data-page-port-switcher] > summary'))
    const solution = bounds(launcher.querySelector('.home-launcher-solution:not([hidden]) summary'))
    // The showcase's first program is the quickstart; the program has no heading, so its options are measured against the panel alone.
    const example = document.querySelector('.home-landing > [data-home-language] [data-home-example]')
    const panel = bounds(example.querySelector('.home-example-code'))
    const toolbar = example.querySelector('.home-example-toolbar')
    const options = toolbar ? bounds(toolbar) : null
    return {
      singleView: example.hasAttribute('data-single-view'),
      hasOptions: Boolean(example.querySelector('[data-example-errors], [data-example-cleanup]')),
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
      pickerRow: Math.abs(language.y - solution.y) < 1,
      pickerRight: solution.right,
      headerHeight: bounds(document.querySelector('.site-header__bar')).height,
      optionsInPanel: !options || (options.left >= panel.left - 1 && options.right <= panel.right + 1 && options.bottom <= panel.bottom + 1),
    }
  })
  assert(!layout.overflow && layout.pickerRight <= width, `${width}: the header fits without page overflow`)
  assert(layout.pickerRow, `${width}: Port and Solution stay on the same row`)
  const singleView = Boolean(HOME_EXAMPLES[port ?? PORTS[0].slug].singleView)
  assert.equal(layout.singleView, singleView, `${port}: the example declares its available views`)
  assert.equal(layout.hasOptions, !singleView, `${port}: only selectable examples offer detail toggles`)
  if (width >= 561) assert(layout.headerHeight <= 53, `${width}: the entire header fits on one row`)
  assert(layout.optionsInPanel, `${width}: example options stay inside the code panel's bottom row`)
}

/**
 * At 200% text (a 32px root) on a 1280px window the header controls do not fit one row. The bar wraps: nothing overlaps or runs past the
 * window, and the language picker keeps its label. `css` lets a control break the rule under test.
 */
export async function checkHomeEnlargedText(page, css = '', width = 1280) {
  await page.setViewportSize({ width, height: 789 })
  const style = css ? await page.addStyleTag({ content: css }) : null
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%' })
  try {
    await page.evaluate(async () => {
      await new Promise(requestAnimationFrame)
      await new Promise(requestAnimationFrame)
    })
    const bar = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.site-header__bar > :not(script)')]
        .map((node) => [node.className, node.getBoundingClientRect()]).filter(([, box]) => box.width > 0 && box.height > 0)
      const overlapping = items.flatMap(([name, box], index) => items.slice(index + 1)
        .filter(([, other]) => box.left < other.right - 1 && other.left < box.right - 1 && box.top < other.bottom - 1 && other.top < box.bottom - 1)
        .map(([other]) => `${name} and ${other}`))
      const summary = document.querySelector('[data-home-launcher] [data-page-port-switcher] > summary')
      const label = [...summary.querySelectorAll('.page-port-name, .page-port-short-name')].find((node) => node.checkVisibility())
      // The label has its own width, and its picker is wide enough to hold it: a collapsed picker leaves the label drawn outside it.
      const labelClipped = !label || label.clientWidth === 0 || label.scrollWidth > label.clientWidth || summary.scrollWidth > summary.clientWidth + 1
      return { overflow: document.documentElement.scrollWidth > innerWidth + 1, overlapping, labelClipped }
    })
    assert(!bar.overflow, '200% text: the header fits without page overflow')
    assert.deepEqual(bar.overlapping, [], '200% text: the header controls do not overlap')
    assert(!bar.labelClipped, '200% text: the language picker keeps its label')
  } finally {
    await page.evaluate(() => { document.documentElement.style.fontSize = '' })
    await style?.evaluate((node) => node.remove())
  }
}

/** The chosen language's Home leads its solution menu, opens that language's page, and is not a product. */
async function checkSolutionHome(page, solution, port) {
  const rows = solution.locator('nav a[data-picker-option]')
  const home = rows.first()
  assert.equal(await home.locator('.surface-group-name strong').textContent(), 'Home', `${port}: Home leads the solution menu`)
  const intro = await page.locator(`.home-landing > [data-home-language="${port}"] .brand-action`).getAttribute('href')
  assert.equal(await home.getAttribute('href'), intro, `${port}: Home opens the language page`)
  assert.equal(Number(await solution.locator('.doc-picker-count').textContent()), (await rows.count()) - 1, `${port}: the count excludes Home`)
  await solution.locator('summary').click()
  await home.waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
}

/** Exercise the real homepage, including the prompt controlled by its picker. */
export async function checkHomeLauncher(browser, base) {
  const context = await newCheckContext(browser, base, { reducedMotion: 'reduce' })
  const page = await context.newPage()
  page.setDefaultTimeout(process.env.CI ? 20000 : 10000)
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const language = page.locator('[data-home-launcher] [data-page-port-switcher]')
  const solution = page.locator('.home-launcher-solution:not([hidden])')
  const prompt = page.locator('.lm-agent-prompt')
  const reset = page.locator('[data-home-launcher] .picker-clear[data-home-reset]')
  const logo = page.locator('.site-header__mark img')
  const choose = async (port) => {
    const previousWidth = (await language.locator('summary').boundingBox()).width
    await language.locator('summary').click()
    await language.locator(`a[data-port="${port}"]`).click()
    await page.waitForFunction((port) => document.querySelector('.lm-agent-prompt')?.dataset.activePort === port, port)
    // The block is fetched when the language is chosen, so it follows the prompt; the page holds only the language it shows.
    await page.locator(`[data-home-landing][data-home-settled] > [data-home-language="${port}"][data-bound]`).waitFor()
    assert.equal(await page.locator('.home-landing > [data-home-language]').count(), 1, `${port}: the page holds only the language it shows`)
    assert.equal(await solution.getAttribute('data-home-language'), port)
    assert.equal(new URL(page.url()).searchParams.get('port'), port, 'The address carries the chosen language')
    assert(await reset.isVisible(), 'A chosen language can be reset')
    assert.equal(await logo.count(), 0, 'The top header keeps only the wordmark')
    await checkHomeLanguageIcon(page, port)
    assert.equal((await language.locator('summary').boundingBox()).width, previousWidth, 'Changing language leaves the adjacent solution selector in place')
    const landing = await page.locator(`.home-landing > [data-home-language="${port}"]`).evaluate((block) => ({
      brand: block.querySelector('.brand-action')?.textContent.trim(),
      brandArrow: Boolean(block.querySelector('.brand-action svg.ui-arrow')),
      brandShown: Boolean(block.querySelector('.brand-action')?.getClientRects().length),
      core: Boolean(block.querySelector('[data-landing-panel="core"]')?.getClientRects().length),
      // A language with a single product has no tabs; with more, exactly one is chosen.
      tabs: [...block.querySelectorAll('.landing-products label')].map((label) => ({ shown: label.getClientRects().length > 0, checked: label.querySelector('input').checked })),
    }))
    assert.equal(landing.brand, `Explore ${PORTS.find((entry) => entry.slug === port).name}`, `${port}: the way into the language leads the block`)
    assert(landing.brandArrow, `${port}: the primary CTA renders an inline SVG arrow`)
    assert(landing.brandShown && landing.core, `${port}: the way in and the core product are shown`)
    assert(landing.tabs.every((tab) => tab.shown) && (landing.tabs.length === 0 || landing.tabs.filter((tab) => tab.checked).length === 1), `${port}: the product tabs are shown with one chosen`)
  }
  try {
    await page.goto(`${base}/`)
    await page.locator('[data-home-launcher] [data-page-port-switcher][data-enhanced]').waitFor()
    assert.equal(await prompt.locator('[role="tablist"]').count(), 0, 'Homepage has one language picker')
    assert.equal(await page.getByRole('heading', { name: /^(Language libraries|Read the docs)$/ }).count(), 0)
    assert.equal(await reset.isVisible(), false, 'The default example is not a saved choice')
    await checkHomeLanguageIcon(page)
    for (const width of [944, 840, 778, 763, 736, 659, 628, 596, 561, 560, 518, 390, 320, 280]) {
      await checkHomeResponsiveLayout(page, width)
    }
    await checkHomeEnlargedText(page)
    // Control: a bar that never wraps collapses the language picker, and the check notices.
    await assert.rejects(checkHomeEnlargedText(page, '.site-header__bar { flex-wrap: nowrap !important }', 820), /200% text/)
    await page.setViewportSize({ width: 1280, height: 777 })
    assert.equal(await logo.count(), 0, 'The top header has no duplicate artwork')
    for (const { slug } of PORTS) {
      await choose(slug)
      await checkSolutionHome(page, solution, slug)
      // Product destinations only: a status badge's card links to the shared concept page.
      const links = await solution.locator('a.surface-destination:not(.surface-home)').evaluateAll((links) => links.map((link) => link.getAttribute('href')))
      assert(links.length > 0 && links.every((href) => href.startsWith(new URL(`${base}/${slug}/`).pathname)), `${slug}: owned solution destinations`)
      if (['kotlin', 'scala', 'fsharp'].includes(slug)) assert.equal(links.length, 1, `${slug}: core library only`)
      assert.match(await prompt.locator(`[data-port="${slug}"] [data-prompt-text]`).innerText(), new RegExp(`/${slug}/`))
      await checkHomeResponsiveLayout(page, 840, slug)
      await checkHomeResponsiveLayout(page, 280, slug)
      await page.setViewportSize({ width: 1280, height: 777 })
    }
    // Controls: a Home that points at another language, or that no longer leads, fails the check.
    const last = PORTS.at(-1).slug
    await page.evaluate((other) => {
      const intro = document.querySelector(`[data-home-launcher] [data-page-port-switcher] a[data-port="${other}"]`).getAttribute('href')
      document.querySelector('.home-launcher-solution:not([hidden]) a.surface-home').setAttribute('href', intro)
    }, PORTS[0].slug)
    await assert.rejects(checkSolutionHome(page, solution, last), /Home opens the language page/)
    await page.reload()
    await choose(last)
    await page.evaluate(() => {
      const entry = document.querySelector('.home-launcher-solution:not([hidden]) a.surface-home').closest('.surface-entry')
      entry.parentElement.append(entry)
    })
    await assert.rejects(checkSolutionHome(page, solution, last), /Home leads the solution menu/)
    await page.reload()
    await choose('ruby')
    const rubyLink = solution.locator('a[href$="/ruby/mcp/"]')
    await solution.locator('summary').click()
    await rubyLink.click()
    await page.waitForURL('**/ruby/mcp/')
    await page.goto(`${base}/`)
    await page.waitForFunction(() => document.querySelector('.lm-agent-prompt')?.dataset.activePort === 'ruby')
    assert.equal(await solution.getAttribute('data-home-language'), 'ruby', 'Saved language restores both controls')
    await checkHomeLanguageIcon(page, 'ruby')
    await page.goto(`${base}/?port=fsharp&prompt=session-switcher&from=shared#example`)
    await page.waitForFunction(() => document.querySelector('.lm-agent-prompt')?.dataset.activePort === 'fsharp')
    assert.equal(await language.locator('.page-port-name').innerText(), 'F#', 'The URL overrides the saved language')
    await checkHomeLanguageIcon(page, 'fsharp')
    assert.equal(await prompt.locator('[data-select="topic"]').inputValue(), 'session-switcher')
    await choose('go')
    assert.equal(new URL(page.url()).searchParams.get('prompt'), 'session-switcher', 'Language changes preserve the task')
    assert.equal(new URL(page.url()).searchParams.get('from'), 'shared', 'Language changes preserve unrelated parameters')
    assert.equal(new URL(page.url()).hash, '#example')
    await prompt.locator('[data-action="reroll"]').click()
    const rerolled = await prompt.locator('[data-select="topic"]').inputValue()
    assert.notEqual(rerolled, 'session-switcher')
    assert.equal(new URL(page.url()).searchParams.get('port'), 'go', 'Task changes preserve the language')
    await page.reload()
    await page.waitForFunction(() => document.querySelector('.lm-agent-prompt')?.dataset.activePort === 'go')
    assert.equal(await prompt.locator('[data-select="topic"]').inputValue(), rerolled, 'Reload restores the language and task')
    await language.locator('summary').click()
    const resetGap = await language.locator('.doc-picker-title-actions').evaluate((actions) => {
      const button = actions.querySelector('button').getBoundingClientRect()
      const count = actions.querySelector('.doc-picker-count').getBoundingClientRect()
      return count.left - button.right
    })
    assert(resetGap >= 11.5, 'Reset is separated from the language count')
    await language.locator('[data-home-reset]').click()
    assert.equal(new URL(page.url()).searchParams.has('port'), false, 'The picker reset removes the port parameter')
    assert.equal(new URL(page.url()).searchParams.get('prompt'), rerolled, 'Reset preserves the task')
    assert.equal(new URL(page.url()).searchParams.get('from'), 'shared')
    assert.equal(new URL(page.url()).hash, '#example')
    assert.equal(await page.evaluate(() => localStorage.getItem('libtmux-docs.package-install.port')), null)
    assert.equal(await reset.isVisible(), false)
    assert.equal(await logo.count(), 0, 'Reset keeps the wordmark without duplicate artwork')
    await checkHomeLanguageIcon(page)
    assert.equal(await language.locator('[aria-current]').count(), 0, 'Reset leaves no selected language')
    assert(await language.locator('summary').evaluate((element) => document.activeElement === element), 'Reset keeps focus on the language picker')
    await page.reload()
    await page.waitForFunction(() => document.querySelector('[data-home-launcher] .page-port-name')?.innerText.trim() === 'Port')
    assert.equal(await reset.isVisible(), false, 'The cleared choice stays cleared on reload')
    await checkHomeLanguageIcon(page)
    assert.equal(await prompt.getAttribute('data-active-port'), PORTS[0].slug)
    await choose('fsharp')
    await reset.click()
    assert.equal(new URL(page.url()).searchParams.has('port'), false, 'The header reset also removes the port parameter')
    await page.goto(`${base}/?port=constructor&prompt=setup`)
    await page.waitForFunction(() => document.querySelector('[data-home-launcher] .page-port-name')?.innerText.trim() === 'Port')
    assert.equal(new URL(page.url()).searchParams.has('port'), false, 'Unknown languages do not become a selection')
    await page.goto(`${base}/?port=fsharp&prompt=setup#first`)
    await page.waitForFunction(() => document.querySelector('.lm-agent-prompt')?.dataset.activePort === 'fsharp')
    await page.evaluate(() => { location.hash = 'second' })
    await choose('go')
    await chooseHomeTask(page, 'session-switcher')
    await page.evaluate(() => {
      window.__homePreparations = 0
      document.addEventListener('astro:before-preparation', () => { window.__homePreparations++ })
    })
    await page.goBack()
    await page.waitForFunction(() => document.querySelector('.lm-agent-prompt')?.dataset.activePort === 'fsharp'
      && document.querySelector('.lm-agent-prompt [data-select="topic"]')?.value === 'setup')
    assert.equal(new URL(page.url()).hash, '#first', 'Back restores the matching language and task')
    await checkHomeLanguageIcon(page, 'fsharp')
    await page.goForward()
    await page.waitForFunction(() => document.querySelector('.lm-agent-prompt')?.dataset.activePort === 'go'
      && document.querySelector('.lm-agent-prompt [data-select="topic"]')?.value === 'session-switcher')
    assert.equal(new URL(page.url()).hash, '#second', 'Forward restores the matching language and task')
    assert.equal(await page.evaluate(() => window.__homePreparations), 0, 'Back and Forward between the home page\'s entries fetch nothing')
    await checkHomeLanguageIcon(page, 'go')
    await choose('py')
    const topic = prompt.locator('[data-select="topic"]')
    await chooseHomeTask(page, 'setup')
    const original = await prompt.locator('[data-port="py"] [data-prompt-text]').innerText()
    const tasks = await topic.locator('option').evaluateAll((options) => options.map((option) => option.value))
    await chooseHomeTask(page, tasks.find((value) => value !== 'setup'))
    const text = await prompt.locator('[data-port="py"] [data-prompt-text]').innerText()
    assert.notEqual(text, original, 'Task selection still recomposes the prompt')
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      writeText: async (text) => { window.__homeCopiedPrompt = text },
    } }))
    await prompt.locator('[data-port="py"] [data-action="copy"]').click()
    assert.equal(await page.evaluate(() => window.__homeCopiedPrompt), text, 'Copy preserves all prompt bytes')
    for (const theme of ['light', 'dark']) {
      await page.evaluate((theme) => { document.documentElement.dataset.themeMode = theme }, theme)
      const colors = await page.evaluate(() => {
        const code = document.querySelector('.home-landing > [data-home-language="py"] .expressive-code pre')
        const prompt = document.querySelector('.lm-agent-prompt__code')
        return [getComputedStyle(code).backgroundColor, getComputedStyle(prompt).backgroundColor]
      })
      assert.equal(colors[0], colors[1], `${theme}: code and prompt use the same background`)
      for (const width of [1920, 1440, 1135, 906, 390, 320]) {
        await page.setViewportSize({ width, height: 777 })
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), `${theme}/${width}: no page overflow`)
        assert(await language.isVisible() && await solution.isVisible(), `${theme}/${width}: both header pickers visible`)
      }
    }
    await choose('rs')
    await page.setViewportSize({ width: 1093, height: 777 })
    for (const proof of HOME_PROOF.examples) {
      await choose(proof.port)
      await page.locator(`[data-home-landing][data-home-settled] > [data-home-language="${proof.port}"][data-bound]`).waitFor()
      // The quickstart is the showcase's first program; its other capabilities are programs of their own.
      const panel = page.locator(`.home-landing > [data-home-language="${proof.port}"] [data-home-example]`).first()
      const rendered = await panel.evaluate((element) => ({
        files: [...element.querySelectorAll('.home-example-run [data-home-file]')].map((file) => ({
          name: file.dataset.homeFile,
          code: file.querySelector('[data-code]').getAttribute('data-code').replaceAll('\x7f', '\n'),
        })),
        commands: [...element.querySelectorAll('[data-home-command] [data-code]')].map((button) => button.getAttribute('data-code').replaceAll('\x7f', '\n')),
      }))
      const hash = (text) => createHash('sha256').update(text).digest('hex')
      assert.deepEqual(rendered.commands, proof.shellRecipe, `${proof.port}: exact setup and run copy payloads`)
      const singleView = Boolean(HOME_EXAMPLES[proof.port].singleView)
      assert.equal(await panel.evaluate((element) => element.hasAttribute('data-single-view')), singleView)
      if (singleView) assert.equal(await panel.locator('.home-example-options').count(), 0)
      for (const view of singleView ? ['full'] : ['concise', 'errors', 'cleanup', 'full']) {
        if (!singleView) {
          await panel.locator('[data-example-errors]').setChecked(view === 'errors' || view === 'full')
          await panel.locator('[data-example-cleanup]').setChecked(view === 'cleanup' || view === 'full')
        }
        const selected = panel.locator(`[data-home-view="${view}"]`)
        assert.equal(await panel.locator('[data-home-view]:visible').count(), 1, `${proof.port}/${view}: exactly one complete program is shown`)
        assert(await selected.isVisible(), `${proof.port}/${view}: the selected program is shown`)
        const binding = view === 'full' ? proof : proof.variants[view]
        // The player draws its Copy in the toolbar below the code or, with no toolbar, over the program shown; an example without a player uses Expressive Code's own Copy button.
        const copyButton = await panel.evaluate((element) => element.hasAttribute('data-player'))
          ? (singleView ? selected : panel.locator('.home-example-toolbar')).locator('.core-copy')
          : selected.locator('[data-code]')
        await page.evaluate(() => { window.__homeCopiedPrompt = null })
        await copyButton.click()
        await page.waitForFunction(() => window.__homeCopiedPrompt, undefined, { timeout: 3000 }).catch(() => assert.fail(`${proof.port}/${view}: Copy wrote nothing`))
        const codeText = await page.evaluate(() => window.__homeCopiedPrompt)
        assert.equal(hash(codeText), binding.excerptSha256, `${proof.port}/${view}: Copy writes the exact visible program`)
        const files = [{ name: await selected.getAttribute('data-home-file'), code: codeText }, ...rendered.files]
        const byName = (a, b) => a.name.localeCompare(b.name)
        assert.deepEqual(files.map((file) => ({ name: file.name, sha256: hash(file.code) })).sort(byName), binding.files.map((file) => ({ name: file.name, sha256: file.clipboardSha256 })).sort(byName), `${proof.port}/${view}: complete native-verified file copy payloads`)
        const pre = selected.locator('pre')
        const width = await pre.evaluate(async (element) => {
          // Container-query sizes settle after a previously hidden panel is painted.
          await new Promise(requestAnimationFrame)
          await new Promise(requestAnimationFrame)
          await document.fonts.ready
          await new Promise(requestAnimationFrame)
          return { available: element.clientWidth, content: element.scrollWidth,
            font: getComputedStyle(element.querySelector('code')).fontSize,
            gutter: getComputedStyle(element).scrollbarGutter,
            container: getComputedStyle(element).containerType,
            columns: element.closest('[data-home-view]').style.getPropertyValue('--home-code-columns'),
            lines: [...element.querySelectorAll('.code')].map((line) => {
              const range = document.createRange(); range.selectNodeContents(line)
              return { text: line.textContent, width: range.getBoundingClientRect().width,
                font: getComputedStyle(line).font, padding: getComputedStyle(line).padding }
            }).sort((a, b) => b.width - a.width).slice(0, 2) }
        })
        assert(width.content <= width.available + 1, `${proof.port}/${view}: no horizontal scrollbar at 1093px ${JSON.stringify(width)}`)
      }
    }
    await choose('rs')
    // The program is sized to its own column, from 13px to 14px, whatever the page's width.
    const quickstart = '.home-landing > [data-home-language="rs"] [data-home-example]'
    const code = page.locator(`${quickstart} [data-home-view]:visible pre code`).first()
    const fontSizes = []
    for (const width of [906, 1135, 1920]) {
      await page.setViewportSize({ width, height: 777 })
      const layout = await page.evaluate((quickstart) => {
        const landing = document.querySelector('.home-landing').getBoundingClientRect()
        const example = document.querySelector(quickstart)
        const panel = example.querySelector('.home-example-code').getBoundingClientRect()
        const view = [...example.querySelectorAll('[data-home-view]')].find((candidate) => candidate.getClientRects().length > 0)
        return { landing: landing.width, panel: panel.width, font: parseFloat(getComputedStyle(view.querySelector('pre code')).fontSize) }
      }, quickstart)
      assert(layout.panel > 0 && layout.panel <= layout.landing + 1, `${width}: the code panel fills no more than the landing`)
      assert(layout.font >= 13 && layout.font <= 14, `${width}: readable font bounds`)
      fontSizes.push(layout.font)
    }
    assert(fontSizes[0] < fontSizes[2], 'Code grows with its container')
    await page.locator(`${quickstart} .home-example-stage`).first().evaluate((element) => { element.style.width = '360px' })
    assert.equal(await code.evaluate((element) => getComputedStyle(element).fontSize), '13px', 'Sizing follows the container at the same viewport')
    await code.locator('.ec-line').first().evaluate((line) => { line.textContent = 'unusuallyLongSymbol'.repeat(12) })
    assert(await code.locator('..').evaluate((pre) => pre.scrollWidth > pre.clientWidth), 'An indivisible symbol remains scrollable')
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'Long symbols do not widen the page')
    await page.reload()
    await language.locator('[data-port="rs"]').waitFor({ state: 'attached' })
    await page.setViewportSize({ width: 906, height: 777 })
    await language.locator('summary').focus()
    await page.keyboard.press('Enter')
    await page.keyboard.press('Escape')
    assert.equal(await language.getAttribute('open'), null, 'Escape closes the picker')
    assert(await language.locator('summary').evaluate((element) => document.activeElement === element), 'Escape restores focus')
    assert.deepEqual(errors, [], 'Homepage has no runtime errors')
  } finally {
    await context.close()
  }
  const blockedStorage = await newCheckContext(browser, base)
  try {
    // Astro's development toolbar reads storage unguarded; it is absent from published pages.
    await blockedStorage.route('**/astro/runtime/client/dev-toolbar/entrypoint.js', (route) => new URL(route.request().url()).origin !== new URL(base).origin ? route.fallback() : route.fulfill({ contentType: 'application/javascript', body: 'export {}' }))
    await blockedStorage.addInitScript(() => Object.defineProperty(window, 'localStorage', {
      get() { throw new DOMException('Storage blocked', 'SecurityError') },
    }))
    const page = await blockedStorage.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`${base}/?port=fsharp&prompt=session-switcher`)
    await page.waitForFunction(() => document.querySelector('.lm-agent-prompt')?.dataset.activePort === 'fsharp')
    const launcher = page.locator('[data-home-launcher]')
    assert.equal(await launcher.locator('.page-port-name').innerText(), 'F#', 'Shared language works without storage')
    await checkHomeLanguageIcon(page, 'fsharp')
    assert.equal(await page.locator('.lm-agent-prompt [data-select="topic"]').inputValue(), 'session-switcher')
    await launcher.locator('.picker-clear[data-home-reset]').click()
    await checkHomeLanguageIcon(page)
    assert.equal(new URL(page.url()).searchParams.has('port'), false)
    await page.reload()
    await page.waitForFunction(() => document.querySelector('[data-home-launcher] .page-port-name')?.innerText.trim() === 'Port')
    assert.deepEqual(errors, [], 'Shared links and reset work without storage')
  } finally {
    await blockedStorage.close()
  }
  const noScript = await newCheckContext(browser, base, { javaScriptEnabled: false, viewport: { width: 390, height: 777 } })
  try {
    const page = await noScript.newPage()
    await page.goto(`${base}/`)
    const picker = page.locator('[data-home-launcher] [data-page-port-switcher]')
    // Without script the page shows the default language, says so, and a named language changes nothing.
    const note = `Showing ${PORTS[0].name}. Pick another programming language in the header.`
    for (const path of ['/', '/?port=ts']) {
      await page.goto(`${base}${path}`)
      assert.equal(await page.locator('.home-noscript').innerText(), note, `No-JS ${path}: the note says which language the page shows`)
      assert.deepEqual(await page.locator('.home-landing > [data-home-language]').evaluateAll((blocks) => blocks.map((block) => block.dataset.homeLanguage)), [PORTS[0].slug], `No-JS ${path}: the default block is the only one`)
      assert(await page.locator(`.home-landing > [data-home-language="${PORTS[0].slug}"]`).isVisible(), `No-JS ${path}: the default block is shown`)
    }
    const example = page.locator('[data-home-example]').first()
    for (const view of ['concise', 'errors', 'cleanup', 'full']) {
      await example.locator('[data-example-errors]').setChecked(view === 'errors' || view === 'full')
      await example.locator('[data-example-cleanup]').setChecked(view === 'cleanup' || view === 'full')
      assert.equal(await example.locator('[data-home-view]:visible').count(), 1, 'No-JS shows one selected program')
      assert(await example.locator(`[data-home-view="${view}"]`).isVisible(), `No-JS supports ${view}`)
    }
    await picker.locator('summary').click()
    await checkHomeLanguageIcon(page)
    assert.equal(await picker.locator('a[data-port]:visible').count(), PORTS.length, 'No-JS still exposes real language links')
    assert(await picker.locator('.tmux-area a').isVisible(), 'No-JS retains the separate tmux destination')
    assert.equal(await picker.locator('.tools-area a:visible').count(), TOOLS.length, 'No-JS retains a link to each tool')
    assert(await page.locator('.lm-agent-prompt__panel[data-default] [data-prompt-text]').isVisible(), 'Default prompt remains readable without JavaScript')
    await picker.locator('a[data-port="ruby"]').click()
    await page.waitForURL('**/ruby/')
  } finally {
    await noScript.close()
  }
  await checkHomeHover(browser, base)
  await checkWorkspaceHover(browser, base)
  await checkWorkspaceShift(browser, base)
  await checkHomeTaskReset(browser, base)
  await checkColorScheme(browser, base)
  await checkLanguageIconScheme(browser, base)
  await checkHomeExampleOptions(browser, base)
  console.log('Homepage: every language, complete programs/copy, owned solutions, shared URLs, reset, blocked storage, prompt tasks/copy, shared themes, container sizing, keyboard and no-JS PASS')
}
