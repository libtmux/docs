import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { Window } from 'happy-dom'
import { describe, expect, it } from 'vitest'
import { normalizeNativeShell } from '../../scripts/normalize-native-shell.mjs'
import { nativeArticle, nativeArticleHash, nativeHash } from '../../scripts/native-shell-context.mjs'
import { recordBuild, verifyBuild } from '../../scripts/publication-provenance.mjs'
import { installAnchorNavigation } from '../public/_shell/anchors.js'
import { renderedTargets } from '../src/lib/inventory-targets'
import { headingLinkHtml } from '../src/lib/heading-link'
import { experimental_AstroContainer } from 'astro/container'
import { loadAstroTemplate, withoutScope } from './astro-templates'
import { normalizedNativePages } from './native-fixture'

/** Compose the pinned native widget and actual shell arrival callbacks. */
async function nativeLayout(coordinated = true, sharedFirst = false) {
  const directory = mkdtempSync(join(tmpdir(), 'native-layout-'))
  const win = new Window({ url: 'https://libtmux.org/py/api/#parameter' })
  let cleanup = () => {}
  try {
    mkdirSync(join(directory, '_static/js'), { recursive: true })
    const file = join(directory, '_static/js/layout.js')
    writeFileSync(file, readFileSync(new URL('./fixtures/native-layout.js', import.meta.url)))
    const contextFile = join(directory, 'context.json')
    writeFileSync(contextFile, JSON.stringify({ port: 'py', version: 'latest', root: '/', pages: [] }))
    const options = { sphinxPort: 'py', contextFile }
    await normalizeNativeShell(directory, '/', options)
    const layouts: (() => void)[] = []
    const frames = new Map<number, FrameRequestCallback>()
    const timers = new Map<number, { work: () => void; delay: number | undefined }>()
    let sequence = 0
    const scrolled: { id: string; hidden: boolean }[] = []
    if (coordinated) Object.assign(win, {
      __libtmuxAppearance: { layout: (work: () => void) => layouts.push(work) },
    })
    Object.assign(win, {
      requestAnimationFrame: (work: FrameRequestCallback) => { frames.set(++sequence, work); return sequence },
      cancelAnimationFrame: (id: number) => frames.delete(id),
      setTimeout: (work: () => void, delay?: number) => {
        // Happy DOM's history bookkeeping queues a task without a delay.
        expect([undefined, 2600]).toContain(delay)
        const id = ++sequence
        timers.set(id, { work, delay })
        return id
      },
      clearTimeout: (id: number) => timers.delete(id),
    })
    win.document.documentElement.classList.add('fonts-pending', 'link-hints-pending')
    win.document.body.innerHTML = '<div class="gp-sphinx-api-header"><div class="gp-sphinx-api-signature"><button class="gp-sphinx-api-signature-toggle" aria-controls="expanded" aria-expanded="false"></button><div id="expanded" class="gp-sphinx-api-signature-expanded" hidden><span id="parameter">Parameter</span></div></div></div><h2 id="other">Other</h2>'
    win.HTMLElement.prototype.scrollIntoView = function () {
      scrolled.push({ id: this.id, hidden: Boolean(this.closest('[hidden]')) })
    }
    win.HTMLElement.prototype.getBoundingClientRect = () => new win.DOMRect(0, 200, 100, 30)
    const shared = () => { cleanup = installAnchorNavigation(win as unknown as typeof window) }
    if (coordinated && sharedFirst) shared()
    win.eval(readFileSync(file, 'utf8'))
    if (coordinated && !sharedFirst) shared()
    const shell = readFileSync(new URL('../src/components/docs/NativeSphinxScript.astro', import.meta.url), 'utf8')
    const start = shell.lastIndexOf('  layoutBeforeAppearance(() => {')
    const end = shell.indexOf('\n</script>', start)
    expect(start).toBeGreaterThan(0)
    expect(end).toBeGreaterThan(start)
    // Run the real final automatic event, not the unrelated native picker/ToC.
    win.eval(`(function (layoutBeforeAppearance) {${shell.slice(start, end)}\n})(function (work) { if (window.__libtmuxAppearance) window.__libtmuxAppearance.layout(work); else work(); });`)
    const prepare = () => {
      for (let pass = 0; layouts.length; pass++) {
        expect(pass).toBeLessThan(4)
        layouts.splice(0).forEach((work) => work())
      }
    }
    const flush = () => { const work = [...frames.values()]; frames.clear(); work.forEach((fn) => fn(0)) }
    return { win, scrolled, prepare, flush, timers, file, directory, options,
      dispose: async () => { cleanup(); await win.happyDOM.abort(); rmSync(directory, { recursive: true, force: true }) } }
  } catch (error) {
    cleanup(); await win.happyDOM.abort(); rmSync(directory, { recursive: true, force: true }); throw error
  }
}

describe('native shell URL normalization', () => {
  it('records browser bookkeeping without allowing a delayed native scroll', async () => {
    const p = await nativeLayout()
    try {
      p.win.history.replaceState(null, '', '#other')
      const pending = [...p.timers.values()]
      expect(pending).toHaveLength(1)
      expect(pending[0]?.delay).toBeUndefined()
      expect(p.scrolled).toEqual([])
      expect(() => p.win.setTimeout(() => {}, 50)).toThrow()
      p.prepare()
      expect(p.scrolled).toEqual([])
      expect(p.win.location.hash).toBe('#other')
    } finally { await p.dispose() }
  })

  it.each([false, true])('expands native panels before shared startup arrival (shared first: %s)', async (sharedFirst) => {
    const p = await nativeLayout(true, sharedFirst)
    try {
      p.win.document.documentElement.setAttribute('data-anchor-startup', p.win.location.href)
      p.prepare()
      expect(p.win.document.querySelector('#expanded')?.hasAttribute('hidden')).toBe(false)
      expect(p.scrolled).toEqual([{ id: 'parameter', hidden: false }])
      expect(await normalizeNativeShell(p.directory, '/', p.options)).toBe(0)
    } finally { await p.dispose() }
  })

  it.each(['wheel', 'touchstart', 'pointerdown', 'PageDown', 'Tab'])('cannot recover cancelled initial scroll through either native entry: %s', async (input) => {
    const p = await nativeLayout()
    try {
      p.win.document.documentElement.setAttribute('data-anchor-startup', p.win.location.href)
      p.win.document.dispatchEvent(['PageDown', 'Tab'].includes(input)
        ? new p.win.KeyboardEvent('keydown', { key: input, bubbles: true })
        : new p.win.Event(input, { bubbles: true }))
      p.prepare()
      expect(p.win.document.querySelector('#expanded')?.hasAttribute('hidden')).toBe(false)
      expect(p.scrolled).toEqual([])
    } finally { await p.dispose() }
  })

  it.each([null, { index: 1, scrollY: 480 }])('keeps an unowned/history reading position through both native entries: %j', async (state) => {
    const p = await nativeLayout()
    try {
      p.win.history.replaceState(state, '')
      p.prepare()
      expect(p.scrolled).toEqual([])
      expect(p.win.history.state).toEqual(state)
    } finally { await p.dispose() }
  })

  it('does not turn a changed startup URL into native scroll intent', async () => {
    const p = await nativeLayout()
    try {
      p.win.document.documentElement.setAttribute('data-anchor-startup', p.win.location.href)
      p.win.history.replaceState(null, '', '#other')
      p.prepare()
      expect(p.scrolled).toEqual([])
      expect(p.win.location.hash).toBe('#other')
    } finally { await p.dispose() }
  })

  it('drops a queued native hash scroll after its URL changes again', async () => {
    const p = await nativeLayout()
    try {
      p.prepare()
      p.win.document.documentElement.classList.remove('fonts-pending', 'link-hints-pending')
      p.win.dispatchEvent(new p.win.HashChangeEvent('hashchange'))
      p.win.history.replaceState(null, '', '#other')
      p.prepare()
      expect(p.scrolled).toEqual([])
      expect(p.win.location.hash).toBe('#other')
    } finally { await p.dispose() }
  })

  it('retains later native hash, explicit navigation and signature controls', async () => {
    const p = await nativeLayout()
    try {
      p.prepare()
      p.win.document.documentElement.classList.remove('fonts-pending', 'link-hints-pending')
      const button = p.win.document.querySelector('button')!
      button.click()
      expect(p.win.document.querySelector('#expanded')?.hasAttribute('hidden')).toBe(true)
      p.win.dispatchEvent(new p.win.HashChangeEvent('hashchange'))
      p.prepare()
      expect(p.win.document.querySelector('#expanded')?.hasAttribute('hidden')).toBe(false)
      expect(p.scrolled).toEqual([{ id: 'parameter', hidden: false }])
      p.win.document.dispatchEvent(new p.win.CustomEvent('gp-sphinx:navigated', { detail: { url: p.win.location.href } }))
      p.prepare()
      expect(p.scrolled).toHaveLength(2)
      button.click()
      expect(button.getAttribute('aria-expanded')).toBe('false')
    } finally { await p.dispose() }
  })

  it('preserves standalone native startup when no coordinator exists', async () => {
    const p = await nativeLayout(false)
    try {
      const before = p.scrolled.length
      p.win.document.dispatchEvent(new p.win.Event('DOMContentLoaded'))
      expect(p.win.document.querySelector('#expanded')?.hasAttribute('hidden')).toBe(false)
      expect(p.scrolled).toHaveLength(before + 1)
      expect(p.scrolled.at(-1)).toEqual({ id: 'parameter', hidden: false })
    } finally { await p.dispose() }
  })

  it('completes pinned Sphinx highlighting during appearance layout without a timer', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'native-highlight-'))
    const win = new Window({ url: 'https://libtmux.org/pr-py-12/api/?highlight=window' })
    try {
      mkdirSync(join(directory, '_static'))
      const file = join(directory, '_static/sphinx_highlight.js')
      writeFileSync(file, readFileSync(new URL('./fixtures/sphinx_highlight.js', import.meta.url)))
      const contextFile = join(directory, 'context.json')
      writeFileSync(contextFile, JSON.stringify({ port: 'py', version: 'latest', root: '/', pages: [] }))
      const options = { sphinxPort: 'py', contextFile }
      await normalizeNativeShell(directory, '/', options)
      const layouts: (() => void)[] = []
      Object.assign(win, {
        __libtmuxAppearance: { layout: (work: () => void) => layouts.push(work) },
        DOCUMENTATION_OPTIONS: { ENABLE_SEARCH_SHORTCUTS: false },
        _ready: () => { throw Error('Startup escaped appearance layout') },
        setTimeout: () => { throw Error('Highlighting escaped into a timer') },
      })
      win.document.body.innerHTML = '<div class="body">A tmux window</div>'
      win.eval(readFileSync(file, 'utf8'))
      expect(win.document.querySelector('.highlighted')).toBeNull()
      expect(layouts).toHaveLength(1)
      layouts[0]!()
      expect(win.document.querySelector('.highlighted')?.textContent).toBe('window')
      expect(win.location.search).toBe('')
      expect(await normalizeNativeShell(directory, '/', options)).toBe(0)
      const digest = nativeHash(readFileSync(file)).slice(0, 12)
      expect(readFileSync(join(directory, `_astro/sphinx_highlight.${digest}.js`), 'utf8')).toBe(readFileSync(file, 'utf8'))
    } finally { await win.happyDOM.abort(); rmSync(directory, { recursive: true, force: true }) }
  })

  it.each(['copybutton.js', 'design-tabs.js', 'doctools.js'])('rejects an unrecognized native widget before adapting %s', async (name) => {
    const directory = mkdtempSync(join(tmpdir(), 'native-widget-'))
    try {
      mkdirSync(join(directory, '_static'))
      writeFileSync(join(directory, '_static', name), 'Changed native widget')
      const contextFile = join(directory, 'context.json')
      writeFileSync(contextFile, JSON.stringify({ port: 'py', version: 'latest', root: '/', pages: [] }))
      await expect(normalizeNativeShell(directory, '/', { sphinxPort: 'py', contextFile })).rejects.toThrow('Native widget changed')
      expect(readFileSync(join(directory, '_static', name), 'utf8')).toBe('Changed native widget')
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it.each(['0.1.0a39', '0.1.0a42'])('strips the pinned gp-furo-theme %s furo.js script while rejecting changed theme scripts', async (release) => {
    const setup = (script: Buffer | string) => {
      const directory = mkdtempSync(join(tmpdir(), 'native-furo-'))
      const native = join(directory, 'native')
      const shell = join(directory, 'shell')
      mkdirSync(join(native, '_static/scripts'), { recursive: true })
      mkdirSync(join(shell, 'api'), { recursive: true })
      writeFileSync(join(shell, 'api/tree.json'), '{"port":"py","buckets":[],"members":{}}')
      writeFileSync(join(native, '_static/scripts/furo.js'), script)
      const article = '<h1>Home</h1><p>Native page text for capture.</p>'
      const html = `<html><head><title>Home</title></head><body><aside class="sidebar-drawer">Old navigation</aside><article role="main">${article}</article><script src="_static/scripts/furo.js"></script></body></html>`
      writeFileSync(join(native, 'index.html'), html)
      writeFileSync(join(shell, 'api/index.html'), '<html data-native-shell-export><head data-native-shell-assets></head><body><template data-native-boundary="header-start"></template><header>H</header><template data-native-boundary="header-end"></template><template data-native-boundary="sidebar-start"></template><nav>S</nav><template data-native-boundary="sidebar-end"></template><template data-native-boundary="footer-start"></template><footer>F</footer><template data-native-boundary="footer-end"></template></body></html>')
      const contextFile = join(directory, 'context.json')
      writeFileSync(contextFile, JSON.stringify({
        schema: 1, port: 'py', version: 'latest', root: '/', base: '/py/api/',
        pages: [{ file: 'index.html', path: '', url: '/py/api/', htmlSha256: nativeHash(html), articleSha256: nativeArticleHash(article) }],
      }))
      return { directory, native, options: { sphinxPort: 'py', version: 'latest', contextFile, shellDirectory: shell } }
    }
    const valid = setup(readFileSync(new URL(`./fixtures/native-furo-${release}.js`, import.meta.url)))
    try {
      expect(await normalizeNativeShell(valid.native, '/', valid.options)).toBeGreaterThan(0)
      expect(readFileSync(join(valid.native, 'index.html'), 'utf8')).not.toContain('furo.js')
      expect(await normalizeNativeShell(valid.native, '/', valid.options)).toBe(0)
    } finally { rmSync(valid.directory, { recursive: true, force: true }) }

    if (release === '0.1.0a42') {
      const changed = setup('Changed theme script')
      try {
        await expect(normalizeNativeShell(changed.native, '/', changed.options)).rejects.toThrow(/Native theme script changed:/)
      } finally { rmSync(changed.directory, { recursive: true, force: true }) }
    }
  })

  it.each(['0.7.0', '0.8.0'])('adapts the pinned sphinx-design %s tabs script to appearance layout and blocked storage', async (release) => {
    const directory = mkdtempSync(join(tmpdir(), 'native-tabs-'))
    const win = new Window({ url: 'https://libtmux.org/py/api/?tab=b' })
    try {
      mkdirSync(join(directory, '_static'))
      const file = join(directory, '_static/design-tabs.js')
      writeFileSync(file, readFileSync(new URL(`./fixtures/native-design-tabs-${release}.js`, import.meta.url)))
      const contextFile = join(directory, 'context.json')
      writeFileSync(contextFile, JSON.stringify({ port: 'py', version: 'latest', root: '/', pages: [] }))
      const options = { sphinxPort: 'py', contextFile }
      expect(await normalizeNativeShell(directory, '/', options)).toBeGreaterThan(0)
      const layouts: (() => void)[] = []
      Object.assign(win, { __libtmuxAppearance: { layout: (work: () => void) => layouts.push(work) } })
      for (const name of ['localStorage', 'sessionStorage']) {
        Object.defineProperty(win, name, { get: () => { throw new win.DOMException('Blocked', 'SecurityError') } })
      }
      const tab = (id: string, key: string) => `<input id="${id}" type="radio" name="${id}"><label class="sd-tab-label" for="${id}" data-sync-group="tab" data-sync-id="${key}">${key}</label><div class="sd-tab-content"></div>`
      win.document.body.innerHTML = `<div class="sd-tab-set">${tab('one-a', 'a')}${tab('one-b', 'b')}</div>`
      win.eval(readFileSync(file, 'utf8'))
      // Startup waits for appearance layout; a later run must not throw when the browser blocks site data.
      expect(layouts).toHaveLength(1)
      expect(() => { layouts[0]!(); layouts[0]!() }).not.toThrow()
      expect(await normalizeNativeShell(directory, '/', options)).toBe(0)
      const digest = nativeHash(readFileSync(file)).slice(0, 12)
      expect(readFileSync(join(directory, `_astro/design-tabs.${digest}.js`), 'utf8')).toBe(readFileSync(file, 'utf8'))
    } finally { await win.happyDOM.abort(); rmSync(directory, { recursive: true, force: true }) }
  })

  it.each(['search.html', 'search/index.html'])('routes native %s to scoped search with the query intact', async (name) => {
    const directory = mkdtempSync(join(tmpdir(), 'native-search-'))
    try {
      mkdirSync(join(directory, 'search'), { recursive: true })
      const page = join(directory, name)
      writeFileSync(page, '<html><head><title>Search</title></head><body><script>window.location.replace("/search/")</script></body></html>')
      await normalizeNativeShell(directory, '/pr-42', { sphinxPort: 'py', version: 'pr-12' })
      const html = readFileSync(page, 'utf8')
      const target = '/pr-42/pr-py-12/search/'
      expect(html).toContain(`<meta http-equiv="refresh" content="0; url=${target}">`)
      expect(html).toContain(`<a href="${target}">Search the Python documentation</a>`)
      expect(html).not.toContain('data-pagefind-body')
      let destination = ''
      runInNewContext(html.match(/<script>(.*?)<\/script>/)![1]!, {
        window: { location: { search: '?q=Server%20panes', hash: '#results', replace: (href: string) => { destination = href } } },
      })
      expect(destination).toBe(`${target}?q=Server%20panes#results`)
      expect(await normalizeNativeShell(directory, '/pr-42', { sphinxPort: 'py', version: 'pr-12' })).toBe(0)
      writeFileSync(join(directory, 'index.html'), '<html><head></head><body>Missing article</body></html>')
      await expect(normalizeNativeShell(directory, '/pr-42', { sphinxPort: 'py' })).rejects.toThrow('no compiled context')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it.each([false, true])('splices compiled regions and handles legacy tabs references (asset present: %s)', async (tabsPresent) => {
    const directory = mkdtempSync(join(tmpdir(), 'native-sphinx-'))
    try {
      const native = join(directory, 'native')
      const shell = join(directory, 'shell')
      mkdirSync(join(native, 'api/pane'), { recursive: true })
      mkdirSync(join(native, '_static'), { recursive: true })
      mkdirSync(join(native, '_static/js'), { recursive: true })
      writeFileSync(join(native, '_static/js/layout.js'), readFileSync(new URL('./fixtures/native-layout.js', import.meta.url)))
      if (tabsPresent) writeFileSync(join(native, '_static/tabs.js'), '/* retained tabs extension */')
      mkdirSync(join(shell, 'api/api/pane'), { recursive: true })
      const page = join(native, 'api/pane/index.html')
      const article = '<h2 id="capture">Pane &amp; capture</h2>\n<pre>  $ printf &quot;ok&quot;\n</pre><a href="#capture">Capture</a>'
      const tabs = '<script src="../../_static/tabs.js?v=legacy"></script>'
      const otherScripts = '<script src="../../_static/js/layout.js?v=old"></script><script src="../../_static/design-tabs.js"></script><script src="https://other.example/_static/tabs.js"></script><script src="../../_static/missing.js"></script>'
      const prebaked = '<div class="unclosed">no close'
        + '<div data-info="a > b" class="site-header" role="banner"><div class="site-header__bar" data-html="<div></div>"><div id="nested-header">Old header</div></div></div>'
        + '<div class="documentation-context documentation-context--contents" data-documentation-context><div id="documentation-settings">Old settings</div><div id="documentation-navigation">Old nav</div></div>'
        + '<div class="announcement"><aside class="announcement-content"><p>Pin the package.</p></aside></div>'
      const baseline = `<html class="no-js"><head><title>Native title</title><link rel="canonical" href="https://native.example/pane/"><link href="../../_static/theme.css" rel="stylesheet"><link href="../../_static/libtmux-org.css?v=old" rel="stylesheet"><script src="/_shell/shell.js"></script>${tabs}${otherScripts}</head><body>${prebaked}<header class="mobile-header">Old</header><aside class="sidebar-drawer">Old navigation</aside><article role="main">${article}</article><footer><a href="../session/">Next</a><p>Native attribution</p><div class="page-source"><code>docs/pane.md</code></div></footer></body></html>`
      writeFileSync(page, baseline)
      const context = {
        schema: 1, port: 'py', version: 'pr-12', root: '/pr-42/', base: '/pr-42/pr-py-12/api/',
        pages: [{ file: 'api/pane/index.html', htmlSha256: nativeHash(baseline), articleSha256: nativeHash(article) }],
      }
      const contextFile = join(directory, 'context.json')
      writeFileSync(contextFile, JSON.stringify(context))
      const metadata = { scope: 'py', product: 'core', version: 'pr-12', identity: 'native-api:api/pane', title: 'Pane' }
      const envelope = `<html data-native-shell-export><head data-native-shell-assets><meta name="libtmux-inventory" content='${JSON.stringify(metadata)}'><link rel="stylesheet" href="/pr-42/pr-py-12/_astro/shell.css"><script type="module" src="/pr-42/pr-py-12/_astro/shell.js"></script></head><body><template data-native-boundary="header-start"></template><header class="site-header">Shared header $&amp; $$</header><template data-native-boundary="header-end"></template><template data-native-boundary="sidebar-start"></template><div class="api-nav-column">Selectable sidebar $&amp; $$</div><template data-native-boundary="sidebar-end"></template><template data-native-boundary="footer-start"></template><footer class="shared-footer">Shared footer $&amp; $$</footer><template data-native-boundary="footer-end"></template></body></html>`
      writeFileSync(join(shell, 'api/api/pane/index.html'), envelope)
      writeFileSync(join(shell, 'api/tree.json'), '{"port":"py","buckets":[],"members":{}}')
      const options = { sphinxPort: 'py', version: 'pr-12', contextFile, shellDirectory: shell }
      await normalizeNativeShell(native, '/pr-42', options)
      const html = readFileSync(page, 'utf8')
      expect(nativeArticle(html)).toBe(article)
      const targets = renderedTargets(html, `${context.base}api/pane/`)
      expect(targets.map((target) => target.category)).toEqual(['doc', 'heading'])
      expect(targets[1]).toMatchObject({ scope: 'py', version: 'pr-12', href: `${context.base}api/pane/#capture` })
      expect(html).toContain('<div class="api-nav-column">Selectable sidebar $&amp; $$</div>')
      // Replacement tokens in any compiled region are page text, never instructions to the splice.
      expect(html).toContain('<header class="site-header">Shared header $&amp; $$</header>')
      expect(html).toContain('<!-- libtmux-native-footer --><footer class="shared-footer">Shared footer $&amp; $$</footer><!-- /libtmux-native-footer -->\n</body>')
      expect(html).not.toContain('class="sidebar-drawer"')
      expect(readFileSync(join(native, 'tree.json'), 'utf8')).toBe('{"port":"py","buckets":[],"members":{}}')
      expect(html).toContain('<title>Native title</title><link rel="canonical" href="https://native.example/pane/">')
      expect(html).toContain('href="/pr-42/pr-py-12/api/_static/theme.css"')
      expect(html.includes('src="/pr-42/pr-py-12/api/_static/tabs.js?v=legacy"')).toBe(tabsPresent)
      expect(html).toContain('src="/pr-42/pr-py-12/api/_static/design-tabs.js"')
      const layoutDigest = nativeHash(readFileSync(join(native, '_static/js/layout.js'))).slice(0, 12)
      expect(html).toContain(`src="/pr-42/pr-py-12/api/_astro/js/layout.${layoutDigest}.js"`)
      expect(html).toContain('src="https://other.example/_static/tabs.js"')
      expect(html).toContain('src="/pr-42/pr-py-12/api/_static/missing.js"')
      expect(html).toContain('<a href="../session/">Next</a><p>Native attribution</p>')
      expect(html).toContain('data-pagefind-body data-pagefind-filter="port:Python"')
      expect(html).toContain('data-theme="python" data-brand="python"')
      expect(html).toContain('src="/pr-42/pr-py-12/_astro/shell.js"')
      expect(html).not.toContain('src="/pr-42/_shell/shell.js"')
      expect(html).not.toMatch(/libtmux-org|mobile-header|data-native-shell-export|data-native-boundary|docs\/pane.md|Old header|documentation-settings|documentation-navigation|announcement-content/)
      expect(html.split('class="site-header"').length).toBe(2)
      expect(html.indexOf('class="site-header"')).toBeLessThan(html.indexOf('<article'))
      expect(html.indexOf('<!-- libtmux-native-head -->')).toBeLessThan(html.indexOf('_static/theme.css'))
      expect(await normalizeNativeShell(native, '/pr-42/', options)).toBe(0)
      expect(readFileSync(page, 'utf8')).toBe(html)

      writeFileSync(page, html.replace('Pane &amp; capture', 'Changed article'))
      await expect(normalizeNativeShell(native, '/pr-42', options)).rejects.toThrow('article changed')
      writeFileSync(page, baseline)
      writeFileSync(join(shell, 'api/api/pane/index.html'), envelope.replace('footer-end', 'missing'))
      await expect(normalizeNativeShell(native, '/pr-42', options)).rejects.toThrow('one footer region')
      await expect(normalizeNativeShell(native, '/', options)).rejects.toThrow('assembly identity')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('marks each native page with the section filter the Astro layout writes, once, ahead of its article', async () => {
    const cases = { 'api/pane/': 'reference', 'quickstart/': 'guides', 'topics/architecture/': 'topics', 'internals/': 'reference', 'glossary/': 'concepts', 'migration/': 'guides' }
    const { html, changed, again } = await normalizedNativePages([...Object.keys(cases), 'project/', 'history/', ''])
    expect(changed).toBeGreaterThan(0)
    for (const [path, section] of Object.entries(cases)) {
      const marker = `<div data-pagefind-filter="section:${section}" hidden></div>`
      expect(html[path]!.split('data-pagefind-filter="section:').length, path).toBe(2)
      expect(html[path], path).toContain(`${marker}<article role="main" data-pagefind-body data-pagefind-filter="port:Python">`)
    }
    // A page that fits none of the site's sections carries no section marker at all (record 0075).
    for (const path of ['project/', 'history/', '']) {
      expect(html[path], path).not.toContain('data-pagefind-filter="section:')
      expect(html[path], path).toContain('<article role="main" data-pagefind-body data-pagefind-filter="port:Python">')
    }
    // A second pass finds the marker in place and writes nothing.
    expect(again).toBe(0)
  })

  it('leaves a page as it was after a commit that changed another page', async () => {
    const build = (commit: string, title: string) => normalizedNativePages(['api/pane/', 'api/window/'], (path) => path === 'api/pane/'
      ? `<h1>Pane</h1><a href="https://github.com/tmux-python/libtmux/blob/${commit}/src/libtmux/pane.py">source</a>` : `<h1>${title}</h1>`)
    const [before, after] = await Promise.all([build('a'.repeat(40), 'Window'), build('b'.repeat(40), 'Windows')])
    // The build cites each file at its last change once every page is written, so only the link differs here.
    expect(after.html['api/pane/']!.replace('b'.repeat(40), 'a'.repeat(40))).toBe(before.html['api/pane/'])
    expect(after.html['api/window/']).not.toBe(before.html['api/window/'])
    expect([before.again, after.again]).toEqual([0, 0])
  })

  it('points the shared skip link at the article, before any script runs', async () => {
    const { html, again } = await normalizedNativePages(['api/pane/'], undefined, {
      header: '<a class="skip-link" href="#content">Skip to content</a><header><a href="#content">Header</a></header>',
      articleId: 'furo-main-content',
    })
    const win = new Window()
    win.document.documentElement.innerHTML = html['api/pane/']!
    const link = win.document.querySelector('a.skip-link')!
    expect(link.getAttribute('href')).toBe('#furo-main-content')
    expect(win.document.querySelector(link.getAttribute('href')!)?.getAttribute('role')).toBe('main')
    // Only the skip link moves; another link in the header keeps its address.
    expect(win.document.querySelector('header a')!.getAttribute('href')).toBe('#content')
    expect(again).toBe(0)
    await win.happyDOM.abort()
  })

  it('draws Sphinx permalinks as the shared heading link and leaves the rest of the article alone', async () => {
    const reference = '<a class="reference internal" href="#pane">pane</a>'
    const nearMiss = '<a class="headerlinks" href="#x">near miss</a>'
    const article = '<section id="pane"><h1>Pane<a class="headerlink" href="#pane" title="Link to this heading">&para;</a></h1>'
      + '<dl class="py class"><dt class="sig" id="libtmux.Pane"><span class="sig-name">Pane</span><a class="headerlink gp-sphinx-api-link" href="#libtmux.Pane" title="Link to this definition">&para;</a></dt></dl>'
      + '<dt id="std::hash<libtmux::Pane>"><a title=\'Q &amp; A\' class=\'headerlink\' href=\'#std::hash<libtmux::Pane>\'>#</a></dt>'
      + `<p>${reference} ${nearMiss}</p></section>`
    const { html, changed, again } = await normalizedNativePages(['api/pane/'], () => article)
    const adapted = nativeArticle(html['api/pane/']!)
    expect(changed).toBeGreaterThan(0)
    expect(adapted).not.toMatch(/class=["'][^"']*\bheaderlink\b/)
    expect(adapted).toContain('<h1>Pane' + headingLinkHtml('#pane', 'Link to this heading') + '</h1>')
    expect(adapted).toContain(headingLinkHtml('#libtmux.Pane', 'Link to this definition') + '</dt>')
    // Quote tracking finds the tag past a `>` inside an attribute, and the label is read, decoded and escaped again.
    expect(adapted).toContain(headingLinkHtml('#std::hash<libtmux::Pane>', 'Q & A') + '</dt>')
    expect(adapted.match(/class="heading-link"/g)).toHaveLength(3)
    expect(adapted).toContain(`<p>${reference} ${nearMiss}</p></section>`)
    // The page's second pass finds nothing left to change.
    expect(again).toBe(0)

    // The same element the Astro component draws on every other page.
    const template = await loadAstroTemplate('components/HeadingLink.astro', {})
    const container = await experimental_AstroContainer.create()
    const drawn = withoutScope(await container.renderToString(template as Parameters<typeof container.renderToString>[0], { props: { href: '#pane', label: 'Link to this heading' } }))
    const win = new Window()
    const link = (markup: string) => { win.document.body.innerHTML = markup; return win.document.body.firstElementChild!.outerHTML }
    expect(link(headingLinkHtml('#pane', 'Link to this heading'))).toBe(link(drawn))
    await win.happyDOM.abort()
  })

  it('normalizes nested HTML/CSS for previews without changing other URLs', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'native-shell-'))
    try {
      mkdirSync(join(directory, '_static'))
      writeFileSync(join(directory, 'index.html'), '<script src="/_shell/shell.js"></script><a href="/unchanged/">Guide</a>')
      writeFileSync(join(directory, '_static/theme.css'), "@import url('https://libtmux.org/_shell/tokens.css'); .logo{background:url(https://other.example/_shell/logo.svg)}")
      await normalizeNativeShell(directory, '/pr-42/')
      await normalizeNativeShell(directory, '/pr-42')
      expect(readFileSync(join(directory, 'index.html'), 'utf8')).toBe('<script src="/pr-42/_shell/shell.js"></script><a href="/unchanged/">Guide</a>')
      expect(readFileSync(join(directory, '_static/theme.css'), 'utf8')).toBe("@import url('/pr-42/_shell/tokens.css'); .logo{background:url(https://other.example/_shell/logo.svg)}")
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

it('normalizes native HTML and CSS before hashing and preserves those bytes when publishing', () => {
  const directory = mkdtempSync(join(tmpdir(), 'native-publish-'))
  try {
    mkdirSync(join(directory, 'dist'))
    const html = join(directory, 'dist/index.html')
    const css = join(directory, 'dist/theme.css')
    writeFileSync(html, '<script src="/_shell/shell.js"></script>')
    writeFileSync(css, "@import url('https://libtmux.org/_shell/tokens.css');")
    const sourceSha = 'a'.repeat(40), docsSha = 'b'.repeat(40)
    recordBuild(join(directory, 'dist'), {
      schema: 1, port: 'go', version: 'latest',
      docs: { repository: 'libtmux/docs', sha: docsSha, dirty: false },
      sources: [{ product: 'core', repository: 'libtmux/libtmux-go', sha: sourceSha, dirty: false }],
    })
    expect(readFileSync(html, 'utf8')).toContain('<script src="/_shell/shell.js"></script>')
    expect(readFileSync(css, 'utf8')).toBe("@import url('/_shell/tokens.css');")
    const before = [readFileSync(html, 'utf8'), readFileSync(css, 'utf8')]
    verifyBuild(join(directory, 'dist'), {
      port: 'go', version: 'latest', prefix: 'go',
      publisherRepository: 'libtmux/docs', publisherSha: docsSha, repository: 'libtmux/libtmux-go', sourceSha,
    })
    expect([readFileSync(html, 'utf8'), readFileSync(css, 'utf8')]).toEqual(before)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
