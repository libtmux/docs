import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
vi.mock('astro:content', () => ({ getCollection: vi.fn(async () => []), render: vi.fn(async () => ({})) }))
import { Window, type Document, type Element, type HTMLAnchorElement } from 'happy-dom'
import { getDocumentationSurfaces } from '../src/lib/documentation-navigation'
import { HOME_LANDING_CONFIG, HOME_LANDING_FAILED_EVENT, initializeHomeLanding, type HomeLandingWindow } from '../src/lib/home-landing'
import { pickerPaintRules } from '../src/lib/picker-paint'
import { DOC_PRODUCTS, PORTS, portHomeUrl } from '../src/lib/ports'
import { withRoot } from '../src/lib/site-root'
import { linkedVersionFor } from '../src/lib/versions'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'

const windows: Window[] = []
afterEach(async () => {
  for (const win of windows.splice(0)) await win.happyDOM.abort()
  vi.unstubAllEnvs()
})

const text = (node: { textContent: string | null } | null | undefined) => node?.textContent?.replace(/\s+/g, ' ').trim()
const open = (html: string) => {
  const win = new Window()
  windows.push(win)
  win.document.write(html)
  return win.document
}

// The first code frame a page renders carries Expressive Code's stylesheet and script; the stub draws them where a frame would.
const PORT_LANDING = '---\nconst { port } = Astro.props\nconst assets = \'<link rel="stylesheet" href="/x/ec.abcde.css"><\' + \'script type="module" src="/x/ec.abcde.js"></\' + \'script>\'\n---\n<section class="port-landing" data-port-landing={port.slug}><Fragment set:html={assets} /></section>'

let page: unknown
let picker: unknown
let fragment: unknown
beforeAll(async () => {
  // The real front page, launcher, picker, intro and each language's block; the layout only passes its slots through,
  // and the port landing inside a block (its own tests draw it) is a marked element.
  page = await loadAstroTemplate('pages/index.astro', {
    real: ['components/HomeLauncher.astro', 'components/HomeIntro.astro', 'components/landing/HomePort.astro', 'components/PagePortSwitcher.astro', 'components/docs/SurfacePicker.astro', 'components/docs/DocumentationIcon.astro'],
    inlineScripts: true,
    stubs: {
      'layouts/BaseLayout.astro': '<slot name="header-navigation" /><slot />',
      'components/PortLanding.astro': PORT_LANDING,
    },
    modules: {
      'astro-expressive-code/components': { Code: () => '' },
    },
  })
  picker = await loadAstroTemplate('components/docs/SurfacePicker.astro', { real: ['components/docs/DocumentationIcon.astro'] })
  // The route that draws one language's block as a file of its own, which the page fetches when a reader chooses that language.
  fragment = await loadAstroTemplate('pages/home-landing/[port].astro', {
    real: ['components/landing/HomePort.astro'],
    stubs: { 'components/PortLanding.astro': PORT_LANDING },
    modules: { 'astro:content': { getCollection: async () => [] } },
  })
})

async function frontPage() {
  vi.stubEnv('LIBTMUX_DOCS_PORT', '')
  return open(await renderAstroTemplate(page, { url: 'https://libtmux.org/' }))
}

const panelOf = (document: Document, slug: string) => document.querySelector(`.home-launcher-solution[data-home-language="${slug}"]`)!
const fragmentHtml = (port: (typeof PORTS)[number]) => renderAstroTemplate(fragment, { url: `https://libtmux.org/home-landing/${port.slug}/`, props: { port } })
/** A language's block as the page serves it to a reader who chooses it: a file of its own. */
const fragmentOf = async (port: (typeof PORTS)[number]) => open(await fragmentHtml(port))
const rowsOf = (panel: Element) => [...panel.querySelectorAll<HTMLAnchorElement>('nav a[data-picker-option]')]

describe('the front page without JavaScript', () => {
  it('shows the first language on purpose and says so, naming where the others are (PageHome)', async () => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    const html = await renderAstroTemplate(page, { url: 'https://libtmux.org/' })
    const note = [...html.matchAll(/<noscript[^>]*>([\s\S]*?)<\/noscript>/g)].map((match) => match[1]!.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim())
      .find((text) => text.startsWith('Showing '))
    expect(note, 'a noscript note').toBe(`Showing ${PORTS[0]!.name}. Pick another programming language in the header.`)
    // The one block the page draws is that language's, and it is not hidden.
    const document = open(html)
    const shown = [...document.querySelectorAll('.home-landing > [data-home-language]')]
    expect(shown.map((panel) => panel.getAttribute('data-home-language'))).toEqual([PORTS[0]!.slug])
    expect(shown[0]!.hasAttribute('hidden')).toBe(false)
  })
})

// Record 0103: a page that switches language in place renders the shown one; every other is a file the page fetches when it is chosen.
describe('the front page mounts only the language it shows', () => {
  it('draws one port landing, no templates, and names where the other languages are fetched from', async () => {
    const document = await frontPage()
    expect([...document.querySelectorAll('[data-port-landing]')].map((landing) => landing.getAttribute('data-port-landing')), 'the page itself').toEqual([PORTS[0]!.slug])
    expect(document.querySelectorAll('template'), 'no other language in the page').toHaveLength(0)
    expect(document.querySelector('.home-landing')!.getAttribute('data-home-fragments')).toBe(withRoot('/home-landing/'))
  })

  it.each(PORTS)('serves $name as one block of its own, with its own landing and no page around it', async (port) => {
    const html = await fragmentHtml(port)
    expect(html, 'a block, not a page').not.toMatch(/<(?:!doctype|html|head|body)\b/i)
    expect(html, 'Pagefind indexes pages with a body marker, and a block has none').not.toContain('data-pagefind-body')
    const block = open(html)
    expect(block.querySelectorAll('[data-home-language]'), 'one block').toHaveLength(1)
    expect(block.querySelector('[data-home-language]')!.getAttribute('data-home-language')).toBe(port.slug)
    expect(block.querySelector('[data-port-landing]')!.getAttribute('data-port-landing'), 'its own landing').toBe(port.slug)
  })

  it('keeps the scripts and stylesheets a block carries out of the block, so replacing it never removes them', async () => {
    const document = await frontPage()
    const [block] = document.querySelectorAll('.home-landing > [data-home-language]')
    expect(block!.querySelector('script[src], link[rel="stylesheet"]'), 'nothing page-level inside the shown block').toBeNull()
    const kept = [...document.querySelectorAll('.home-preview > script[src], .home-preview > link[rel="stylesheet"]')]
    expect(kept.map((element) => element.getAttribute('src') ?? element.getAttribute('href')).sort()).toEqual(['/x/ec.abcde.css', '/x/ec.abcde.js'])
  })

  // The head hides a block that is not the chosen one, keeping its space, until the loader has settled the first choice.
  it('hides the default block without taking its space while another language is fetched, and never hides the launcher\'s panels by the block\'s rule', () => {
    const rules = pickerPaintRules()
    const [initial, other] = PORTS
    const block = `html[data-home-ports][data-pkg-port="${other!.slug}"] [data-home-landing]:not([data-home-settled]) > [data-home-language]:not([data-home-language="${other!.slug}"])`
    // Its descendants too, and `!important`: a panel that shows itself with `visibility: visible` would paint through a hidden ancestor.
    expect(rules).toContain(`${block},${block} *{visibility:hidden!important}`)
    expect(rules, 'a bare language rule would hide the block with its space').not.toMatch(/[ >}]\[data-home-language\]\{display:none/)
    expect(rules).toContain(`html[data-home-ports][data-pkg-port="${initial!.slug}"] .home-launcher-solution[data-home-language]{display:none!important}`)
  })

  /**
   * The loader on the real page, run as the page runs it: `fetch` serves each language's block from the route, the head's
   * choice is on `<html data-pkg-port>`, and the deadline is short so that a stall ends the test.
   */
  const OTHER = PORTS.find((port) => port.slug === 'ts')!
  const NAME = PORTS[0]!.name
  type Serve = (url: string, init: { signal: AbortSignal }) => Promise<Response>
  const serveRoute: Serve = async (url) => {
    const port = PORTS.find((entry) => url.endsWith(`/${entry.slug}/`))
    return port ? new Response(await fragmentHtml(port)) : new Response('', { status: 404 })
  }
  /** A request that neither answers nor fails until its deadline passes. */
  const stall: Serve = (_url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))
  const withAssets = (slug: string, assets: string): Serve => async (url, init) => {
    const response = await serveRoute(url, init)
    return url.endsWith(`/${slug}/`) ? new Response(`${await response.text()}${assets}`) : response
  }
  let pageHtml: string
  const mount = async (named: string | null, { serve = serveRoute, url = 'https://libtmux.org/' }: { serve?: Serve; url?: string } = {}) => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    pageHtml ??= await renderAstroTemplate(page, { url: 'https://libtmux.org/' })
    const win = new Window({ url, settings: { disableJavaScriptFileLoading: true } })
    windows.push(win)
    win.document.write(pageHtml)
    const { document } = win
    // The window loads no files and answers a stylesheet with an error at once; a stylesheet the page adds stays pending until the test says it loaded.
    const head = document.head as unknown as { append: (...nodes: unknown[]) => void }
    const append = head.append.bind(head)
    head.append = (...nodes) => {
      for (const node of nodes) {
        if (!(node instanceof win.HTMLLinkElement)) continue
        const dispatch = node.dispatchEvent.bind(node)
        let answered = false
        node.dispatchEvent = (event) => (!answered && event.type === 'error' ? (answered = true) : dispatch(event))
      }
      append(...nodes)
    }
    const served: string[] = []
    ;(win as unknown as { fetch: unknown }).fetch = (target: string, init: { signal: AbortSignal }) => {
      served.push(target)
      return serve(target, init)
    }
    if (named !== null) document.documentElement.setAttribute('data-pkg-port', named)
    const assign = vi.spyOn(win.location, 'assign').mockImplementation(() => {})
    const reloaded = vi.spyOn(win.location, 'reload').mockImplementation(() => {})
    const events: string[] = []
    document.addEventListener('astro:after-swap', () => events.push('astro:after-swap'))
    win.addEventListener(HOME_LANDING_FAILED_EVENT, () => events.push('failed'))
    const host = document.querySelector('.home-landing')!
    const api = () => (win as unknown as HomeLandingWindow).lmHomeLanding!
    const run = (timeout = 40) => initializeHomeLanding(win as unknown as HomeLandingWindow, { ...HOME_LANDING_CONFIG, timeout })
    const blocks = () => [...host.querySelectorAll(':scope > [data-home-language]')].map((block) => block.getAttribute('data-home-language'))
    const notice = () => host.querySelector(':scope > [data-home-notice]')
    const option = (slug: string) => document.querySelector<HTMLAnchorElement>(`[data-page-port-switcher] a[data-port="${slug}"]`)!
    return { win, document, host, served, events, assign, reloaded, api, run, blocks, notice, option, settled: () => host.hasAttribute('data-home-settled') }
  }

  it('fetches the language the head names, swaps it in for the default, and lifts the hold', async () => {
    const page = await mount('ts')
    page.run()
    expect(page.host.getAttribute('aria-busy'), 'the area says it waits').toBe('true')
    expect(page.settled(), 'the default stays hidden while it waits').toBe(false)
    await vi.waitFor(() => expect(page.blocks()).toEqual(['ts']))
    expect(page.served).toEqual([`${withRoot('/home-landing/')}ts/`])
    expect(page.settled()).toBe(true)
    expect(page.host.hasAttribute('aria-busy'), 'no wait is left').toBe(false)
    expect(page.notice()).toBeNull()
  })

  it('fills the hidden default\'s place with a status that names the language it waits for', async () => {
    let arrive!: () => void
    const arrived = new Promise<void>((resolve) => { arrive = resolve })
    const page = await mount('ts', { serve: async (url, init) => { await arrived; return serveRoute(url, init) } })
    page.run(5000)
    const loading = page.host.querySelector(':scope > [data-home-loading]')!
    expect(loading.getAttribute('role')).toBe('status')
    expect(text(loading)).toBe(`Loading ${OTHER.name}…`)
    expect(page.blocks(), 'the default is still the block in the place').toEqual([PORTS[0]!.slug])
    arrive()
    await vi.waitFor(() => expect(page.blocks()).toEqual(['ts']))
    expect(page.host.querySelector(':scope > [data-home-loading]'), 'the status leaves with the wait').toBeNull()
  })

  // What an address names is data, and a name that is not a language is no language.
  it.each([null, '', PORTS[0]!.slug, 'nowhere', '__proto__', 'constructor', 'toString', 'hasOwnProperty', 'TS', 'ts ', 'ts/../py'])(
    'fetches nothing and shows the default when the head names %j', async (named) => {
      const page = await mount(named)
      page.run()
      await page.win.happyDOM.waitUntilComplete()
      expect(page.served).toEqual([])
      expect(page.blocks()).toEqual([PORTS[0]!.slug])
      expect(page.settled()).toBe(true)
      expect(page.notice(), 'a name that is no language has nothing to report').toBeNull()
      expect(page.host.hasAttribute('aria-busy')).toBe(false)
    })

  it.each([
    ['answers with an error', async () => new Response('', { status: 503 })],
    ['cannot be reached', async () => { throw new TypeError('network') }],
    ['does not answer', stall],
  ] as [string, Serve][])('reveals the default with a notice when the language the head names %s', async (_, serve) => {
    const page = await mount('ts', { serve })
    page.run()
    await vi.waitFor(() => expect(page.notice()).not.toBeNull())
    expect(page.blocks()).toEqual([PORTS[0]!.slug])
    expect(page.settled(), 'the default is shown, not held').toBe(true)
    expect(page.host.hasAttribute('aria-busy')).toBe(false)
    expect(page.host.querySelector(':scope > [data-home-loading]')).toBeNull()
    const notice = page.notice()!
    expect(notice.getAttribute('role')).toBe('status')
    expect(text(notice.querySelector('strong'))).toBe(`${OTHER.name} did not load.`)
    expect(text(notice.querySelector('span'))).toBe(`This page shows ${NAME}.`)
    expect(notice.querySelector('a')!.getAttribute('href'), 'its own landing').toBe(portHomeUrl(OTHER, linkedVersionFor('ts')))
    expect(page.host.getAttribute('data-home-failed')).toBe('ts')
    expect(page.events).toEqual(['failed'])
  })

  it('offers Try again as the reader\'s own choice of the language, so the picker and the saved language follow', async () => {
    const page = await mount('ts', { serve: async () => new Response('', { status: 500 }) })
    page.run()
    await vi.waitFor(() => expect(page.notice()).not.toBeNull())
    const chosen = vi.fn()
    page.option('ts').addEventListener('click', chosen)
    page.notice()!.querySelector('button')!.dispatchEvent(new page.win.MouseEvent('click', { bubbles: true }))
    expect(chosen).toHaveBeenCalledOnce()
  })

  it('keeps the block that is there when a later switch fails, says so, and tells the picker', async () => {
    const page = await mount(null)
    page.run()
    expect(page.blocks()).toEqual([PORTS[0]!.slug])
    page.api().prefetch = () => Promise.reject(new Error('offline'))
    await page.api().show('ts')
    expect(page.blocks(), 'nothing replaced it').toEqual([PORTS[0]!.slug])
    expect(text(page.notice()!.querySelector('strong'))).toBe(`${OTHER.name} did not load.`)
    expect(page.events).toEqual(['failed'])
    // Asking for the language that is shown answers the notice.
    await page.api().show(PORTS[0]!.slug)
    expect(page.notice()).toBeNull()
    expect(page.host.hasAttribute('data-home-failed')).toBe(false)
  })

  it('dismisses a failed switch without losing the current language or trying another request', async () => {
    const page = await mount(null, { serve: async () => new Response('', { status: 503 }) })
    page.run()
    const current = page.host.querySelector('[data-home-language]')
    await page.api().show('ts')
    const dismiss = [...page.notice()!.querySelectorAll('button')].find((button) => text(button) === 'Dismiss')
    expect(dismiss).toBeDefined()
    dismiss!.click()
    expect(page.notice()).toBeNull()
    expect(page.host.querySelector('[data-home-language]')).toBe(current)
    expect(page.served).toHaveLength(1)
  })

  it('tells the picker about a preview that fails, and leaves the notice to a choice', async () => {
    const page = await mount(null, { serve: async () => new Response('', { status: 503 }) })
    page.run()
    await page.api().show('ts', true)
    expect(page.notice(), 'a hover the reader may take back is not a choice').toBeNull()
    expect(page.events).toEqual(['failed'])
    await page.api().show('ts')
    expect(page.notice()).not.toBeNull()
  })

  it('fails a switch whose stylesheet never loads, and asks for the stylesheet again on the next try', async () => {
    const sheet = '<link rel="stylesheet" href="/x/only-here.abc12345.css">'
    const page = await mount(null, { serve: withAssets('ts', sheet) })
    page.run()
    await page.api().show('ts')
    expect(page.blocks(), 'not drawn bare').toEqual([PORTS[0]!.slug])
    expect(page.notice()).not.toBeNull()
    expect(page.document.head.querySelector('link[href$="only-here.abc12345.css"]'), 'a stylesheet that did not load is not kept').toBeNull()
    const shown = page.api().show('ts')
    await vi.waitFor(() => expect(page.document.head.querySelector('link[href$="only-here.abc12345.css"]')).not.toBeNull(), { interval: 2 })
    page.document.head.querySelector('link[href$="only-here.abc12345.css"]')!.dispatchEvent(new page.win.Event('load'))
    await shown
    expect(page.blocks()).toEqual(['ts'])
    expect(page.notice()).toBeNull()
  })

  it('keeps the stylesheets and module scripts a fetched block carries, once each, outside the block', async () => {
    const page = await mount('ts')
    page.run()
    await vi.waitFor(() => expect(page.blocks()).toEqual(['ts']))
    const block = page.host.querySelector(':scope > [data-home-language]')!
    expect(block.querySelector('script[src], link[rel="stylesheet"]'), 'nothing page-level inside the swapped block').toBeNull()
    const kept = [...page.document.querySelectorAll('script[src], link[rel="stylesheet"]')].map((element) => element.getAttribute('src') ?? element.getAttribute('href'))
    expect(kept.sort((a, b) => String(a).localeCompare(String(b))), 'the page has them already, so the block adds none').toEqual(['/x/ec.abcde.css', '/x/ec.abcde.js'])
  })

  it('adds a stylesheet or module script that only the fetched block carries to the page, outside the block', async () => {
    const assets = '<link rel="stylesheet" href="/x/only-here.abc12345.css"><script type="module" src="/x/only-here.abc12345.js"></script>'
    const page = await mount(null, { serve: withAssets('ts', assets) })
    page.run()
    const shown = page.api().show('ts')
    await vi.waitFor(() => expect(page.document.head.querySelector('link[href$="only-here.abc12345.css"]')).not.toBeNull(), { interval: 2 })
    expect(page.blocks(), 'not drawn bare while its stylesheet loads').toEqual([PORTS[0]!.slug])
    page.document.head.querySelector('link[href$="only-here.abc12345.css"]')!.dispatchEvent(new page.win.Event('load'))
    await shown
    const block = page.host.querySelector(':scope > [data-home-language]')!
    expect(block.getAttribute('data-home-language')).toBe('ts')
    // Beside the block, not in it: the next block that replaces this one leaves them in the page.
    expect(block.querySelector('link[href$="only-here.abc12345.css"], script[src$="only-here.abc12345.js"]')).toBeNull()
    expect(page.document.head.querySelectorAll('[href$="only-here.abc12345.css"], [src$="only-here.abc12345.js"]')).toHaveLength(2)
  })

  describe('a block from another build than the page', () => {
    // The page names its files with a content hash; the block asks for the same file under another one.
    const newer = '<script type="module" src="/x/ec.zzz99999.js"></script>'
    const search = 'https://libtmux.org/?product=mcp&port=py#core'

    it('loads the page again at the language, with the rest of the address kept, instead of injecting its files', async () => {
      const page = await mount(null, { serve: withAssets('ts', newer), url: search })
      page.run()
      await page.api().show('ts')
      expect(page.assign).toHaveBeenCalledExactlyOnceWith('https://libtmux.org/?product=mcp&port=ts#core')
      expect(page.document.head.querySelector('script[src*="zzz99999"]'), 'no file of the other build is added').toBeNull()
      expect(page.blocks()).toEqual([PORTS[0]!.slug])
    })

    it('reloads the page in place when its address already names the language, which assigning would not', async () => {
      // The picker writes the choice into the address before the block is fetched, and an address that only repeats itself with a
      // fragment is no navigation.
      const page = await mount(null, { serve: withAssets('ts', newer), url: 'https://libtmux.org/?port=ts#core' })
      page.run()
      await page.api().show('ts')
      expect(page.reloaded).toHaveBeenCalledOnce()
      expect(page.assign).not.toHaveBeenCalled()
    })

    it('says so instead of loading again when the page has just loaded again', async () => {
      const page = await mount(null, { serve: withAssets('ts', newer), url: search })
      page.run()
      page.win.sessionStorage.setItem(HOME_LANDING_CONFIG.skewKey, String(Date.now()))
      await page.api().show('ts')
      expect(page.assign).not.toHaveBeenCalled()
      expect(page.notice()).not.toBeNull()
      expect(page.blocks()).toEqual([PORTS[0]!.slug])
    })

    it('leaves a preview alone, so a hover never loads the page again', async () => {
      const page = await mount(null, { serve: withAssets('ts', newer), url: search })
      page.run()
      await page.api().show('ts', true)
      expect(page.assign).not.toHaveBeenCalled()
      expect(page.notice()).toBeNull()
    })
  })

  it('puts back the block a hover preview replaced, as it was and without fetching it again', async () => {
    const page = await mount(null)
    page.run()
    ;(page.document.querySelector('[data-page-port-switcher]') as unknown as { open: boolean }).open = true
    const original = page.host.querySelector(':scope > [data-home-language]')
    await page.api().show('ts', true)
    expect(page.blocks(), 'previewed').toEqual(['ts'])
    expect(page.events, 'a preview is not bound while the picker is open').toEqual([])
    await page.api().show(PORTS[0]!.slug, true)
    expect(page.host.querySelector(':scope > [data-home-language]'), 'the same block, not a copy').toBe(original)
    expect(page.served, 'the default was never fetched').toEqual([`${withRoot('/home-landing/')}ts/`])
  })

  it('keeps the block that is there until the chosen one arrives, and the last choice wins', async () => {
    const page = await mount(null)
    page.run()
    const first = page.api().show('ts')
    const second = page.api().show('rs')
    expect(page.blocks(), 'nothing is hidden or removed while fetching').toEqual([PORTS[0]!.slug])
    await Promise.all([first, second])
    expect(page.blocks()).toEqual(['rs'])
    // A block shown after the page has parsed is bound by the same pass a page swap gives them.
    expect(page.events.filter((event) => event === 'astro:after-swap')).toHaveLength(1)
  })

  it('shows the default when the loader itself throws, so nothing stays hidden', async () => {
    const page = await mount('ts')
    vi.spyOn(page.document.documentElement, 'getAttribute').mockImplementation(() => { throw new Error('broken') })
    page.run()
    expect(page.settled()).toBe(true)
    expect(page.blocks()).toEqual([PORTS[0]!.slug])
  })

  // The page carries the loader as text, from the typed module: running that text is what a reader's browser does.
  it('runs from the text the page carries straight after the container', async () => {
    const page = await mount('ts')
    const [script] = page.document.querySelectorAll('.home-preview > script[data-astro-rerun]')
    expect(script, 'one loader, straight after the container').toBeDefined()
    expect(script!.previousElementSibling).toBe(page.host)
    page.win.eval(script!.textContent!)
    await vi.waitFor(() => expect(page.blocks()).toEqual(['ts']))
    expect(page.served).toEqual([`${withRoot('/home-landing/')}ts/`])
    expect(page.settled()).toBe(true)
  })
})

describe('the front page solution picker', () => {
  it.each(PORTS)('lists $name Home first, at the latest home of that language', async (port) => {
    const document = await frontPage()
    const [first, ...products] = rowsOf(panelOf(document, port.slug))
    expect(text(first!.querySelector('.surface-group-name strong')), 'the first row is Home').toBe('Home')
    const productNames = products.map((product) => {
      const label = text(product.querySelector('.surface-label'))
      return label === 'Core Library for tmux' ? 'core library'
        : label === 'MCP for tmux' ? 'MCP'
          : label === 'Workspace Manager for tmux' ? 'workspace manager'
            : label
    })
    const expectedHomeSummary = productNames.length <= 1
      ? 'tmux core library overview'
      : productNames.length === 2
        ? `tmux ${productNames[0]} and ${productNames[1]}`
        : `tmux ${productNames.slice(0, -1).join(', ')}, and ${productNames.at(-1)}`
    expect(text(first!.querySelector('.surface-group-name small')), 'Home summarizes the available products').toBe(expectedHomeSummary)
    expect(first!.getAttribute('data-match')).not.toMatch(/\b(core|mcp|workspace)\b/i)
    expect(first!.getAttribute('href')).toBe(portHomeUrl(port, linkedVersionFor(port.slug)))
    // The language page that the language's block already offers is the page the row opens.
    const explore = (await fragmentOf(port)).querySelector('.brand-action')!
    expect(first!.getAttribute('href')).toBe(explore.getAttribute('href'))
    // Home is a destination like the products below it, and only it is Home.
    expect(first!.classList.contains('surface-destination')).toBe(true)
    expect(first!.querySelector('.surface-destination-arrow')).not.toBeNull()
    expect(products.length).toBeGreaterThan(0)
    for (const row of products) {
      expect(row.classList.contains('surface-destination'), text(row)).toBe(true)
      expect(row.getAttribute('href'), text(row)).not.toBe(first!.getAttribute('href'))
      expect(text(row), 'one Home row').not.toMatch(/^Home\b/)
    }
  })

  it.each(PORTS)('counts the $name products without counting Home', async (port) => {
    const document = await frontPage()
    const panel = panelOf(document, port.slug)
    const rows = rowsOf(panel)
    const products = (await getDocumentationSurfaces(port.slug, linkedVersionFor(port.slug))).filter((surface) => surface.id !== 'home')
    expect(text(panel.querySelector('.doc-picker-count'))).toBe(String(products.length))
    expect(rows.length).toBe(products.length + 1)
    expect(rows.slice(1).map((row) => row.getAttribute('href'))).toEqual(products.map((surface) => surface.href))
  })

  // Record 0026: a language without a package for a product says so, instead of the product silently dropping out.
  it('says which products a language has no package for yet, names no other, and says nothing where every product exists', async () => {
    let withLine = 0
    for (const port of PORTS) {
      const panel = await fragmentOf(port)
      const surfaces = await getDocumentationSurfaces(port.slug, linkedVersionFor(port.slug))
      const lacking = (['mcp', 'workspace'] as const).filter((id) => !surfaces.some((surface) => surface.id === id)).map((id) => DOC_PRODUCTS[id].label)
      const line = panel.querySelector('[data-home-no-package]')
      if (!lacking.length) {
        expect(line, `${port.name} publishes every product`).toBeNull()
        continue
      }
      withLine++
      expect(text(line), port.name).toBe(`${port.name} has no ${lacking.join(' or ')} package yet.`)
      expect(line!.querySelector('a'), `${port.name}: a product with no package has nothing to link to`).toBeNull()
      expect(panel.querySelectorAll('[data-home-no-package]'), `${port.name}: one line`).toHaveLength(1)
    }
    // Languages on both sides of the line, so the loop above can fail.
    expect(withLine).toBeGreaterThan(0)
    expect(withLine).toBeLessThan(PORTS.length)
  })

  it('draws the Home row with the port language logo and summary equal to the documentation picker', async () => {
    const document = await frontPage()
    const [port] = PORTS
    const home = rowsOf(panelOf(document, port!.slug))[0]!
    const surfaces = await getDocumentationSurfaces(port!.slug, linkedVersionFor(port!.slug))
    const current = surfaces[0]!.href
    const portPage = open(await renderAstroTemplate(picker, {
      url: `https://libtmux.org${current}`,
      props: { surfaces, currentPath: current, port: port!.slug, version: linkedVersionFor(port!.slug) },
    }))
    const reference = portPage.querySelector('[data-surface-home] a')!
    expect(home.querySelector('img[data-language-icon]')?.getAttribute('data-language-icon')).toBe(port!.slug)
    expect(reference.querySelector('img[data-language-icon]')?.getAttribute('data-language-icon')).toBe(port!.slug)
    expect(home.querySelector('.surface-group-name strong')?.textContent).toBe('Home')
    const expectedSummary = surfaces.filter((entry) => entry.id !== 'home').map((entry) =>
      entry.id === 'core' ? 'core library' : entry.id === 'mcp' ? 'MCP' : entry.id === 'workspace' ? 'workspace manager' : entry.label,
    )
    const summaryText = expectedSummary.length <= 1
      ? 'tmux core library overview'
      : expectedSummary.length === 2
        ? `tmux ${expectedSummary[0]} and ${expectedSummary[1]}`
        : `tmux ${expectedSummary.slice(0, -1).join(', ')}, and ${expectedSummary.at(-1)}`
    expect(home.querySelector('.surface-group-name small')?.textContent).toBe(summaryText)
    // The port page keeps the current mark and no arrow.
    expect(text(reference)).toBe(`Home ${summaryText} ✓`)
    expect(reference.classList.contains('surface-destination')).toBe(false)
    expect(reference.querySelector('.surface-destination-arrow')).toBeNull()
    // The launcher only offers a place to go: no current mark on any row.
    expect(home.hasAttribute('aria-current')).toBe(false)
    expect(home.querySelector('.doc-picker-check')).toBeNull()
  })

  it('shows the default language Home before any script runs', async () => {
    const document = await frontPage()
    const shown = [...document.querySelectorAll('.home-launcher-solution')].filter((panel) => !panel.hasAttribute('hidden'))
    expect(shown.map((panel) => panel.getAttribute('data-home-language'))).toEqual([PORTS[0]!.slug])
    expect(rowsOf(shown[0]!)[0]!.getAttribute('href')).toBe(portHomeUrl(PORTS[0]!, linkedVersionFor(PORTS[0]!.slug)))
    // Every other language keeps its own Home in its own hidden panel, so selecting one only reveals it.
    for (const port of PORTS.slice(1)) {
      const panel = panelOf(document, port.slug)
      expect(panel.hasAttribute('hidden'), port.slug).toBe(true)
      expect(rowsOf(panel)[0]!.getAttribute('href'), port.slug).toBe(portHomeUrl(port, linkedVersionFor(port.slug)))
    }
  })
})
