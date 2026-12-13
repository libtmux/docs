/** What the loader installs on `window`, for the module script that binds the picker to it. */
export interface HomeLandingApi {
  /** Starts fetching a language's block, so a choice that follows finds it. A rejected promise is a block that did not arrive. */
  prefetch(slug: string): Promise<string>
  /** Makes `slug`'s block the one shown. A preview is a hover the reader may take back, so its failure raises no notice. */
  show(slug: string, preview?: boolean): Promise<void>
  /** Binds the shown block once the picker is closed. */
  settle(): void
}

export interface HomeLandingConfig {
  /** Milliseconds a block, and each stylesheet it brings, has to arrive. */
  timeout: number
  /** Fired on `window` when a language could not be shown, so the picker names the one the page shows. */
  failedEvent: string
  /** The `sessionStorage` key that lets a build mismatch reload the page once. */
  skewKey: string
}

export const HOME_LANDING_FAILED_EVENT = 'lm-home-landing:failed'

export const HOME_LANDING_CONFIG: HomeLandingConfig = {
  timeout: 4000,
  failedEvent: HOME_LANDING_FAILED_EVENT,
  skewKey: 'libtmux-docs.home-landing.skew',
}

type Retained = { host: HTMLElement; block: HTMLElement }
type HomeLandingState = HomeLandingApi & { pages: Map<string, Promise<string>>; wanted: string; kept: Retained | null }
export type HomeLandingWindow = Window & typeof globalThis & { lmHomeLanding?: HomeLandingState }

/**
 * Draws the root landing's language block and swaps it when another language is chosen.
 *
 * Serialized into the page straight after the landing container, so a deep link or saved choice
 * (`<html data-pkg-port>`, from the head) is fetched before the first paint while the head's rules keep
 * the default block hidden in its place. It reads the languages, their names and landings from the
 * picker's options, and holds nothing outside this function: it runs as text.
 *
 * A block that does not arrive in `timeout` leaves the current block in place and offers a retry.
 * A block built apart from the page, one whose files are the same ones under another hash, is
 * not injected: the page loads again at the chosen language, once.
 */
export function initializeHomeLanding(win: HomeLandingWindow, config: HomeLandingConfig): void {
  const doc = win.document
  const ASSETS = 'link[rel="stylesheet"], script[src]'
  const landing = () => doc.querySelector<HTMLElement>('[data-home-landing]')
  const liveOf = (host: HTMLElement | null) => host?.querySelector<HTMLElement>(':scope > [data-home-language]') ?? null
  const slugOf = (block: Element | null) => block?.getAttribute('data-home-language') ?? null
  const keyOf = (element: Element) => element.getAttribute('href') ?? element.getAttribute('src') ?? ''
  // A build names each file with a content hash, so a name that differs only in it is the same file from another build.
  const stemOf = (key: string) => key.replace(/\.[\w-]{5,}(\.(?:js|css))$/, '$1')
  const optionFor = (slug: string | null) => [...doc.querySelectorAll<HTMLAnchorElement>('[data-page-port-switcher] a[data-port]')]
    .find((link) => link.dataset.port === slug) ?? null
  const nameOf = (slug: string | null) => optionFor(slug)?.dataset.portName ?? slug ?? ''
  /** Lifts the head's hold on the default block and the loading state with it. */
  const settled = (host: HTMLElement) => {
    host.setAttribute('data-home-settled', '')
    host.removeAttribute('aria-busy')
    host.querySelector(':scope > [data-home-loading]')?.remove()
  }
  // The memory outlives the script, which runs again for each router navigation to the page.
  const state = win.lmHomeLanding ?? (win.lmHomeLanding = { pages: new Map(), wanted: '', kept: null } as HomeLandingState)

  state.prefetch = (slug) => {
    const host = landing()
    if (!host || !optionFor(slug)) return Promise.reject(new Error(`no language ${slug}`))
    const url = `${host.dataset.homeFragments}${slug}/`
    let page = state.pages.get(url)
    if (!page) {
      page = win.fetch(url, { signal: win.AbortSignal.timeout(config.timeout) }).then((response) => {
        if (!response.ok) throw new Error(`${url}: ${response.status}`)
        return response.text()
      })
      state.pages.set(url, page)
      page.catch(() => state.pages.delete(url))
    }
    return page
  }

  /* Binds what is live, once the choice is made. Dispatching the router's event is how every widget binds a block it did
   * not draw with the page; it also re-runs the launcher, which closes the picker, so a block shown for a preview waits. */
  state.settle = () => {
    const block = liveOf(landing())
    const picker = doc.querySelector<HTMLDetailsElement>('[data-page-port-switcher]')
    if (picker?.open) return
    // The picker is closed, so no preview is left to take back.
    state.kept = null
    if (!block || block.hasAttribute('data-bound')) return
    block.setAttribute('data-bound', '')
    // While the page is parsing no module script has run: each will bind the block that is there.
    if (doc.readyState !== 'loading') doc.dispatchEvent(new win.Event('astro:after-swap'))
  }

  const clearNotice = (host: HTMLElement) => {
    host.querySelector(':scope > [data-home-notice]')?.remove()
    host.removeAttribute('data-home-failed')
  }

  /** Keep the current example visible when the reader cannot load another language. */
  const notify = (host: HTMLElement, slug: string, option: HTMLAnchorElement) => {
    const notice = doc.createElement('div')
    notice.className = 'home-landing-notice'
    notice.setAttribute('role', 'status')
    notice.setAttribute('data-home-notice', '')
    const fact = doc.createElement('strong')
    fact.textContent = `${nameOf(slug)} did not load.`
    const reason = doc.createElement('span')
    reason.textContent = `This page shows ${nameOf(slugOf(liveOf(host)))}.`
    const retry = doc.createElement('button')
    retry.type = 'button'
    retry.textContent = 'Try again'
    // The choice again, as the reader made it, so the picker and the saved language follow the page.
    retry.addEventListener('click', () => option.click())
    const landingLink = doc.createElement('a')
    landingLink.href = option.getAttribute('href') ?? '#'
    landingLink.textContent = `Open ${nameOf(slug)} docs`
    const dismiss = doc.createElement('button')
    dismiss.type = 'button'
    dismiss.textContent = 'Dismiss'
    dismiss.addEventListener('click', () => notice.remove())
    const actions = doc.createElement('div')
    actions.append(retry, landingLink, dismiss)
    notice.append(fact, reason, actions)
    clearNotice(host)
    host.prepend(notice)
    host.setAttribute('data-home-failed', slug)
    if (typeof notice.showPopover === 'function') {
      notice.popover = 'auto'
      notice.showPopover()
    }
  }

  /** The page loads again at the chosen language, once: a second mismatch is a failure like any other. */
  const reload = (slug: string) => {
    try {
      if (Date.now() - Number(win.sessionStorage.getItem(config.skewKey)) < 30_000) return false
      win.sessionStorage.setItem(config.skewKey, String(Date.now()))
    } catch { return false }
    const url = new URL(win.location.href)
    url.searchParams.set('port', slug)
    // The picker writes a choice into the address before the block is fetched, and an address that does not change is no
    // navigation when it carries a fragment: the page is loaded again instead.
    if (url.href === win.location.href) win.location.reload()
    else win.location.assign(url.href)
    return true
  }

  /** Waits for `work`, for no longer than the deadline. */
  const within = (work: Promise<unknown>) => new Promise<void>((resolve, reject) => {
    const timer = win.setTimeout(() => reject(new Error('timed out')), config.timeout)
    work.then(() => { win.clearTimeout(timer); resolve() }, (error: unknown) => { win.clearTimeout(timer); reject(error) })
  })

  state.show = async (slug, preview = false) => {
    const host = landing()
    if (!host) return
    const option = optionFor(slug)
    // A name the picker does not list is no language: nothing to fetch, nothing to say.
    if (!option) return settled(host)
    state.wanted = slug
    // A preview is not a choice: the notice stays until the reader asks for a language.
    if (!preview) clearNotice(host)
    const current = liveOf(host)
    if (slugOf(current) === slug) {
      settled(host)
      return state.settle()
    }
    // A preview that ends puts back the block it replaced, still bound, and fetches nothing.
    if (state.kept && state.kept.host === host && slugOf(state.kept.block) === slug) {
      const { block } = state.kept
      state.kept = null
      if (current) current.replaceWith(block)
      else host.prepend(block)
      return settled(host)
    }
    host.setAttribute('aria-busy', 'true')
    if (!host.hasAttribute('data-home-settled') && !host.querySelector(':scope > [data-home-loading]')) {
      const loading = doc.createElement('p')
      loading.className = 'home-landing-loading'
      loading.setAttribute('role', 'status')
      loading.setAttribute('data-home-loading', '')
      loading.textContent = `Loading ${nameOf(slug)}…`
      host.prepend(loading)
    }
    const added: Element[] = []
    try {
      const html = await state.prefetch(slug)
      if (state.wanted !== slug || landing() !== host) return
      const block = doc.createRange().createContextualFragment(html)
      // The block's stylesheets and module scripts belong to the page: a block that carried them would take them along
      // when the next one replaces it. Keep those the page lacks, unless the page has another build of one it has.
      const assets = [...block.querySelectorAll(ASSETS)]
      const have = [...doc.querySelectorAll(ASSETS)].map(keyOf)
      if (assets.some((asset) => have.some((key) => stemOf(key) === stemOf(keyOf(asset)) && key !== keyOf(asset)))) {
        if (!preview && reload(slug)) return
        throw new Error('the block and the page are from different builds')
      }
      const loading: Promise<void>[] = []
      for (const asset of assets) {
        if (have.includes(keyOf(asset))) { asset.remove(); continue }
        have.push(keyOf(asset))
        added.push(asset)
        if (asset.localName === 'link') {
          loading.push(new Promise<void>((resolve, reject) => {
            asset.addEventListener('load', () => resolve(), { once: true })
            asset.addEventListener('error', () => reject(new Error(`${keyOf(asset)} did not load`)), { once: true })
          }))
        }
        doc.head.append(asset)
      }
      // The block is drawn once its stylesheets are, so it never paints bare.
      if (loading.length) await within(Promise.all(loading))
      if (state.wanted !== slug || landing() !== host) return
      const was = liveOf(host)
      // While the picker is open the swap is a preview, which the reader may take back: keep the bound block it replaces.
      const picker = doc.querySelector<HTMLDetailsElement>('[data-page-port-switcher]')
      if (was && picker?.open && was.hasAttribute('data-bound') && !state.kept) state.kept = { host, block: was }
      if (was) was.replaceWith(block)
      else host.prepend(block)
      settled(host)
      state.settle()
    } catch {
      if (state.wanted !== slug || landing() !== host) return
      // A stylesheet that never loaded must be asked for again by the next try.
      for (const asset of added) if (asset.localName === 'link') asset.remove()
      settled(host)
      if (!preview) notify(host, slug, option)
      win.dispatchEvent(new win.CustomEvent(config.failedEvent))
    }
  }

  const host = landing()
  try {
    const first = liveOf(host)
    if (!host || !first) return
    // The block drawn with the page is bound by the module scripts that load with it.
    first.setAttribute('data-bound', '')
    const named = doc.documentElement.getAttribute('data-pkg-port')
    if (named && named !== slugOf(first)) state.show(named).catch(() => settled(host))
    else settled(host)
  } catch {
    // Whatever went wrong, the default block shows, and nothing is left hidden for a page that has no loader.
    host?.setAttribute('data-home-settled', '')
  }
}
