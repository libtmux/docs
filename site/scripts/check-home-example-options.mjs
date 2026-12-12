import { newCheckContext } from './browser-context.mjs'
import assert from 'node:assert/strict'
import { PORTS } from '../src/lib/ports.ts'
import HOME_EXAMPLES from '../src/data/home-examples.json' with { type: 'json' }
import { chooseHomeTask } from './check-home-task-reset.mjs'

export async function checkHomeExampleOptions(browser, base) {
  for (const blocked of [false, true]) {
    const context = await newCheckContext(browser, base, { viewport: { width: 944, height: 777 }, reducedMotion: 'reduce' })
    try {
      if (blocked) {
        await context.route('**/astro/runtime/client/dev-toolbar/entrypoint.js', (route) => new URL(route.request().url()).origin !== new URL(base).origin ? route.fallback() : route.fulfill({ contentType: 'application/javascript', body: 'export {}' }))
        await context.addInitScript(() => Object.defineProperty(window, 'localStorage', {
          get() { throw new DOMException('Storage blocked', 'SecurityError') },
        }))
      }
      const page = await context.newPage()
      const runtimeErrors = []
      page.on('pageerror', (error) => runtimeErrors.push(error.message))
      // The page holds one language's block. It is fetched when a language is chosen or named, so a check first waits for the
      // block to be in place and bound; every block that arrives takes the same two choices.
      const active = page.locator('.home-landing > [data-home-language]')
      const errors = active.locator('[data-example-errors]').first()
      const cleanup = active.locator('[data-example-cleanup]').first()
      const arrived = (slug = '') => page.locator(`[data-home-landing][data-home-settled] > [data-home-language${slug ? `="${slug}"` : ''}][data-bound]`).waitFor()
      const check = async (handling, cleaning, slug = '') => {
        await arrived(slug)
        // The showcase's first program is the quickstart, which carries the choices; its other capabilities are programs of their own.
        const actual = await page.locator('[data-home-example]').first().evaluate((example) => ({
          port: example.dataset.homeExample,
          singleView: example.hasAttribute('data-single-view'),
          handling: example.querySelector('[data-example-errors]')?.checked ?? null,
          cleaning: example.querySelector('[data-example-cleanup]')?.checked ?? null,
        }))
        const port = await active.getAttribute('data-home-language')
        assert.deepEqual(actual, {
          port, singleView: Boolean(HOME_EXAMPLES[port].singleView),
          handling: HOME_EXAMPLES[port].singleView ? null : handling,
          cleaning: HOME_EXAMPLES[port].singleView ? null : cleaning,
        }, 'The shown example takes both choices; a single-view example has no toggles')
        const view = HOME_EXAMPLES[port].singleView ? 'full'
          : handling ? (cleaning ? 'full' : 'errors') : (cleaning ? 'cleanup' : 'concise')
        assert.equal(await active.locator('[data-home-view]:visible').getAttribute('data-home-view'), view)
      }
      await page.goto(`${base}/?port=rs&prompt=eval-sweep&from=a&from=b#program`)
      await page.waitForSelector('[data-task-enhanced]:not([hidden])')
      await check(false, false, 'rs')
      // The toggles are the code panel's own bottom row, outside the scrolling code, and toggling moves no edge of the panel (in the document, which a click's scroll does not move).
      const panel = async () => active.locator('[data-home-example] .home-example-code').first().evaluate((element) => {
        const toolbar = element.querySelector('.home-example-toolbar')
        const box = element.getBoundingClientRect()
        const bar = toolbar.getBoundingClientRect()
        const view = [...element.querySelectorAll('.home-example-view')].find((candidate) => candidate.getClientRects().length > 0)
        return { inside: toolbar.parentElement === element, outsidePre: ![...element.querySelectorAll('pre')].some((pre) => pre.contains(toolbar)),
          below: Math.abs(bar.bottom - box.bottom) <= 2 && view.getBoundingClientRect().bottom <= bar.top + 1, box: [box.x + scrollX, box.y + scrollY, box.width, box.height].map(Math.round) }
      })
      const resting = await panel()
      assert.deepEqual([resting.inside, resting.outsidePre, resting.below], [true, true, true], 'The toggles are a row of the code panel, below the code and outside its scroll area')
      await errors.check()
      await cleanup.check()
      assert.deepEqual((await panel()).box, resting.box, 'Toggling changes the code and moves no edge of the panel')
      await cleanup.uncheck()
      await errors.uncheck()
      await errors.check()
      await check(true, false)
      assert.equal(new URL(page.url()).searchParams.get('errors'), '1')
      await cleanup.check()
      await check(true, true)
      for (const { slug } of PORTS) {
        const picker = page.locator('[data-home-launcher] [data-page-port-switcher]')
        await picker.locator('summary').click()
        await picker.locator(`[data-port="${slug}"]`).click()
        await check(true, true, slug)
      }
      await chooseHomeTask(page, 'agent-orchestrator')
      const selectedUrl = new URL(page.url())
      assert.equal(selectedUrl.searchParams.get('errors'), '1')
      assert.equal(selectedUrl.searchParams.get('cleanup'), '1')
      assert.deepEqual(selectedUrl.searchParams.getAll('from'), ['a', 'b'])
      assert.equal(selectedUrl.hash, '#program')
      await page.reload()
      await page.waitForSelector('[data-task-enhanced]:not([hidden])')
      await check(true, true)
      if (!blocked) {
        assert.equal(await page.evaluate(() => localStorage.getItem('libtmux-docs.home-example.errors')), '1')
        assert.equal(await page.evaluate(() => localStorage.getItem('libtmux-docs.home-example.cleanup')), '1')
        await page.goto(`${base}/?port=py`)
        await page.waitForSelector('[data-task-enhanced]:not([hidden])')
        await check(true, true, 'py')
        assert.equal(new URL(page.url()).searchParams.get('errors'), '1', 'Stored choices are reflected in shareable URLs')
      }
      await page.goto(`${base}/?port=rs&errors=0&cleanup=0`)
      await page.waitForSelector('[data-task-enhanced]:not([hidden])')
      await check(false, false, 'rs')
      assert.equal(new URL(page.url()).searchParams.get('errors'), '0', 'An explicit off URL overrides saved choices')
      await errors.check()
      await cleanup.check()
      await errors.uncheck()
      await cleanup.uncheck()
      assert.equal(new URL(page.url()).searchParams.has('errors'), false)
      assert.equal(new URL(page.url()).searchParams.has('cleanup'), false)
      if (!blocked) assert.deepEqual(await page.evaluate(() => [
        localStorage.getItem('libtmux-docs.home-example.errors'),
        localStorage.getItem('libtmux-docs.home-example.cleanup'),
      ]), [null, null])
      await page.reload()
      await page.waitForSelector('[data-task-enhanced]:not([hidden])')
      await check(false, false)

      const transition = async (navigate) => {
        // A swap keeps the root's readiness, so a move to another path is done once the router has replaced the body.
        await page.evaluate(() => { window.__transition = { body: document.body, path: location.pathname } })
        await navigate()
        await page.waitForFunction(() => !window.__transition || location.pathname === window.__transition.path
          || document.body !== window.__transition.body)
        await page.locator('html[data-page-readiness="ready"]').waitFor({ state: 'attached' })
      }
      await page.goto(`${base}/?port=rs&errors=1&cleanup=0#first`)
      await page.waitForSelector('[data-task-enhanced]:not([hidden])')
      await page.evaluate(() => { location.hash = 'second' })
      await errors.uncheck()
      await cleanup.check()
      await check(false, true)
      await page.goBack()
      await page.waitForFunction(() => location.hash === '#first')
      await check(true, false)
      await transition(() => page.goForward())
      await page.waitForFunction(() => location.hash === '#second')
      await check(false, true)

      const documentation = `${base}/tmux/?from=doc#start`
      await page.goto(documentation)
      await transition(() => page.locator('.site-header__mark').click())
      await page.waitForSelector('[data-task-enhanced]:not([hidden])')
      await errors.check()
      await cleanup.check()
      await transition(() => page.goBack())
      assert.equal(await page.locator('[data-home-example]').count(), 0)
      assert.equal(page.url(), documentation, 'Back from home never adds homepage preferences to a documentation URL')
      assert.equal(await page.evaluate(() => history.state?.libtmuxHomeExamples), undefined)
      await transition(() => page.goForward())
      await page.waitForSelector('[data-task-enhanced]:not([hidden])')
      await check(true, true)
      assert.deepEqual(runtimeErrors, [])
    } finally {
      await context.close()
    }
  }
  console.log('Example options: selectable and single-view programs, independent defaults, URL/storage/reload/history, explicit zero, uncheck removal, task and URL preservation, blocked storage PASS')
}
