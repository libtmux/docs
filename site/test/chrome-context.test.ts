import { readFileSync } from 'node:fs'
import { Window, type HTMLButtonElement, type HTMLElement } from 'happy-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { initDocumentationNavigation } from '../src/components/docs/documentation-navigation'
import { atLeast, below, BP, PANEL_QUERIES } from '../src/lib/breakpoints'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'
import { parseHtml } from './header-page'

/**
 * The ContextStrip's phone composition from the design system: below
 * `bp-phone` the page's settings fold into one trigger.
 */
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('breakpoints', () => {
  it('carry the design tokens bp-phone, bp-tablet, bp-nav, bp-outline and bp-large', () => {
    expect(BP).toEqual({ phone: 30, tablet: 48, nav: 64, outline: 80, large: 120 })
  })

  it('open panels as a bottom sheet on phones in portrait and a side sheet on short landscape screens', () => {
    expect(PANEL_QUERIES.sheet).toBe('(max-width: 29.999rem), (max-width: 47.999rem) and (orientation: portrait)')
    expect(PANEL_QUERIES.side).toBe('(max-height: 29.999rem) and (orientation: landscape)')
  })

  it('answer "below" a thousandth of a rem under the width that "at least" starts at, so no width matches both', () => {
    expect(below('phone')).toBe('(max-width: 29.999rem)')
    expect(atLeast('phone')).toBe('(min-width: 30rem)')
    expect(atLeast('tablet')).toBe('(min-width: 48rem)')
  })
})

describe('the context trigger below bp-phone', () => {
  async function render() {
    vi.stubEnv('LIBTMUX_DOCS_BASE', '/')
    const strip = await loadAstroTemplate('components/docs/DocumentationContext.astro', {
      modules: { '../../lib/documentation-navigation': { getDocumentationSurfaces: async () => [] } },
    })
    return parseHtml(await renderAstroTemplate(strip, {
      url: 'https://libtmux.org/go/guides/capturing-output/',
      props: { port: 'go', version: 'latest', sourcePath: 'go/guides/capturing-output' },
    })).document
  }

  function mount(phone: boolean) {
    const win = new Window({ url: 'https://libtmux.org/go/' })
    for (const name of ['window', 'document', 'HTMLElement', 'HTMLDetailsElement', 'Element', 'Node', 'AbortController', 'Event', 'KeyboardEvent']) {
      vi.stubGlobal(name, name === 'window' ? win : name === 'document' ? win.document : win[name as keyof Window])
    }
    const queries: string[] = []
    vi.spyOn(win, 'matchMedia').mockImplementation(((query: string) => {
      queries.push(query)
      return { matches: phone && query === below('phone'), media: query, addEventListener() {}, removeEventListener() {} }
    }) as unknown as typeof win.matchMedia)
    win.document.body.innerHTML = `<div data-documentation-context>
      <div data-context-settings id="documentation-settings"><button type="button" data-context-settings-back hidden>Back</button></div>
      <button type="button" data-context-settings-toggle hidden aria-expanded="false">latest · EN</button>
    </div>`
    initDocumentationNavigation()
    return { win, queries, context: win.document.querySelector<HTMLElement>('[data-documentation-context]')!,
      toggle: win.document.querySelector<HTMLButtonElement>('[data-context-settings-toggle]')!,
      back: win.document.querySelector<HTMLButtonElement>('[data-context-settings-back]')! }
  }

  it('opens the settings view from the trigger below bp-phone, focuses Back, and Escape returns to the trigger', async () => {
    const { win, queries, context, toggle, back } = mount(true)
    expect(queries).toContain(below('phone'))
    expect(toggle.hidden).toBe(false)
    toggle.dispatchEvent(new win.Event('click'))
    expect(context.hasAttribute('data-settings-open')).toBe(true)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(win.document.activeElement).toBe(back)
    context.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(context.hasAttribute('data-settings-open')).toBe(false)
    expect(win.document.activeElement).toBe(toggle)
    await win.happyDOM.abort()
  })

  it('leaves the pickers in place from bp-phone up', async () => {
    const { win, context, toggle } = mount(false)
    toggle.dispatchEvent(new win.Event('click'))
    expect(context.hasAttribute('data-settings-open')).toBe(false)
    await win.happyDOM.abort()
  })
})

/** Zero layout shift: the fold is drawn by the stylesheet on the first paint, not by the script that binds the trigger afterwards. */
describe('the context strip below bp-phone, before its script runs', () => {
  const strip = readFileSync(new URL('../src/components/docs/DocumentationContext.astro', import.meta.url), 'utf8')
  const phoneRules = (css: string) => css.slice(css.indexOf('@media (max-width: 29.999rem)'), css.indexOf('/* Below 22rem'))
  /** True when the fold waits for the script: the two pickers show on the first paint and the trigger replaces them after it. */
  const foldsAfterScript = (css: string) => phoneRules(css).includes('data-settings-enhanced')

  it('folds the version and language into one trigger from the first paint, keyed on the flag the head sets', () => {
    expect(foldsAfterScript(strip), 'a script that sets data-settings-enhanced moves the selectors after the first paint').toBe(false)
    expect(phoneRules(strip)).toMatch(/:global\(\[data-js\]\) \.documentation-context \.documentation-context-settings \{ display: none; \}/)
    expect(phoneRules(strip)).toMatch(/:global\(\[data-js\]\) \.documentation-context \.context-settings-toggle \{ display: inline-flex; \}/)
  })

  it('keeps the drawer openers outside the version and language switcher on a narrow phone', () => {
    expect(strip).not.toMatch(/\.documentation-context \.documentation-context-navigation \{ display: none;/)
    expect(strip).toContain('.context-settings-summary { display: grid;')
  })

  // "Common Lisp / Workspace" beside two openers is the longest pair: 13px short at 360px and 7px short at 344px before these rules.
  it('makes room for the product\'s name on a small phone without a smaller opener', () => {
    const at = (css: string, query: string) => css.slice(css.indexOf(`@media (max-width: ${query})`)).split(/\n {0,2}\}/)[0]!
    const header = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8')
    expect(at(strip, '22.5rem')).toMatch(/:has\(:global\(\.toolbar-button ~ \.toolbar-button\)\) :global\(\.surface-picker > summary > \.surface-artwork\) \{ display: none; \}/)
    expect(at(strip, '21.875rem')).toMatch(/:global\(\.surface-picker > summary\) \{ padding-inline: \.2rem; gap: \.2rem; \}/)
    expect(at(strip, '21.875rem')).not.toContain('.toolbar-button')
    expect(at(header, '21.875rem')).toMatch(/\.site-header-language \[data-page-port-switcher\] > summary \{ padding-inline: \.25rem; gap: \.2rem; \}/)
  })

  // The guides and the API reference each draw their own sidebar button; both look like the menu button above them.
  it('draws every opener like the menu button, whichever page it is on', () => {
    const openers = String.raw`:global\(:is\(\.toolbar-button, \.api-nav-toggle\)\)`
    const look = new RegExp(String.raw`\n  \.documentation-context-navigation ${openers} \{([^}]*)\}`).exec(strip)?.[1] ?? ''
    const menu = /\n\.site-header__menu-button \{([^}]*background[^}]*)\}/.exec(readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8'))![1]!
    for (const property of ['border', 'border-radius', 'background', 'color']) {
      const value = (css: string) => new RegExp(String.raw`(?:^|[\s;])${property}: ([^;]+);`).exec(css)?.[1]
      expect(value(look), property).toBeDefined()
      expect(value(look), property).toBe(value(menu))
    }
    expect(look).toContain('width: 2rem; height: 2rem;')
    const touch = strip.slice(strip.indexOf('@media (pointer: coarse)')).split(/\n {2}\}/)[0]!
    expect(touch).toMatch(new RegExp(String.raw`${openers} \{ min-width: 2\.25rem; \}`))
    expect(strip, 'no opener keeps a width of its own').not.toMatch(/:global\(\.toolbar-button\) \{[^}]*width/)
  })

  it('keeps one row height on every page and in the version view, so nothing below it moves', () => {
    expect(strip).toMatch(/:global\(\.site-header-context-inline\) \.documentation-context-inner \{[^}]*min-height: 2\.125rem;/)
    expect(strip).toMatch(/:global\(\[data-version-picker\] > summary\) \{ height: 2rem; min-height: 2rem; padding-block: 0; \}/)
    expect(strip).not.toContain('min-height: 2.5rem')
    // The front page draws its own row, so a reader who goes from it to a language keeps the header still.
    const launcher = readFileSync(new URL('../src/components/HomeLauncher.astro', import.meta.url), 'utf8')
    expect(launcher).toMatch(/@media \(max-width: 35rem\) \{\n    \.home-launcher \{ order: 5; flex-basis: 100%; min-height: 2\.125rem; padding-block: 0; \}/)
  })

  // The openers have `margin-left: auto`; it reaches the edge only when every box around them takes the row's width.
  it('keeps the openers at the row\'s right edge, under the menu button, whatever the names beside them', () => {
    const header = readFileSync(new URL('../src/styles/global.css', import.meta.url), 'utf8')
    const row = header.slice(header.indexOf('@media (width <= 35rem) {\n  .site-header__bar')).split('\n}')[0]!
    expect(row).toMatch(/\.site-header-language \{ flex: 1 1 auto;/)
    expect(row).toMatch(/\.site-header-context-inline \{ flex: 1 1 0;/)
    expect(strip).toMatch(/\n  \.documentation-context \{ flex: 1 1 auto;/)
    expect(strip).toMatch(/\.documentation-context-navigation \{[^}]*margin-left: auto;/)
    // A picker as wide as the free room would carry its caret away from the name it opens.
    expect(strip.match(/\.documentation-context-surface \{[^}]*flex: ([^;]+);/g)).toEqual([expect.stringContaining('flex: 0 1 auto;')])
  })

  it('leaves a page without script its two pickers: the trigger is hidden by its base rule, not by an attribute the script removes', () => {
    expect(strip).not.toMatch(/data-context-settings-toggle hidden/)
    expect(strip).toMatch(/\.context-settings-toggle, \.context-settings-back \{[^}]*display: none;/)
  })

  it('has a negative case: the fold that waits for the script is what the check refuses', () => {
    const before = '@media (max-width: 29.999rem) {\n .documentation-context[data-settings-enhanced] .context-settings-toggle { display: inline-flex; }\n}\n/* Below 22rem */'
    expect(foldsAfterScript(before)).toBe(true)
  })
})
