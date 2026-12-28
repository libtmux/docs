import { readFileSync, realpathSync } from 'node:fs'
import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { experimental_AstroContainer } from 'astro/container'
import { pagePortLinks, type PagePortLink } from '../src/lib/page-port-links'
import { API_MODELS } from '../src/lib/api-models'
import { TOPICS } from '../src/lib/prompts'
import { PORTS, productAvailable, portTree } from '../src/lib/ports'
import { PORT_FAMILIES } from '../src/lib/port-families'
import ts from 'typescript'
import { Window, type HTMLAnchorElement, type HTMLElement } from 'happy-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { initDocumentationNavigation } from '../src/components/docs/documentation-navigation'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'

let win: Window
beforeEach(() => {
  win = new Window({ url: 'https://libtmux.org/cxx/mcp/reference/arguments/' })
  for (const name of ['window', 'document', 'location', 'HTMLElement', 'HTMLAnchorElement', 'HTMLDetailsElement', 'Element', 'Node', 'AbortController', 'Event']) {
    vi.stubGlobal(name, name === 'window' ? win : name === 'document' ? win.document : name === 'location' ? win.location : win[name as keyof Window])
  }
  vi.spyOn(win.HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new win.DOMRect(20, 10, 160, 30))
  vi.spyOn(win.HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return (this.closest('[hidden]') ? [] : [this.getBoundingClientRect()]) as ReturnType<HTMLElement['getClientRects']>
  })
  win.document.body.innerHTML = `<details data-doc-picker data-page-port-switcher>
    <summary>Choose a port</summary><div data-picker-panel>
      <label data-picker-search-label hidden><input data-picker-search type="search"></label>
      <section data-picker-group><a id="matched" data-picker-option data-port="cxx" data-port-name="C++" data-match="cxx C++" href="/cxx/mcp/reference/arguments/"><span>C++</span></a>
      <div data-picker-option data-port="rs" data-port-name="Rust" data-home-href="/rs/mcp/" data-home-label="Go to Rust MCP home" data-match="rs Rust">
        <span>Rust<small>No matching page</small></span><a id="home" data-picker-home href="/rs/mcp/" aria-label="Go to Rust MCP home">Home</a>
      </div></section><p data-picker-empty hidden></p><p data-picker-status></p>
    </div></details>`
})
afterEach(async () => {
  await win.happyDOM.abort()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('includes unmatched home exits in keyboard search without inventing an equivalent', () => {
  initDocumentationNavigation()
  const picker = win.document.querySelector('details')!
  picker.open = true
  picker.dispatchEvent(new win.Event('toggle'))
  const input = win.document.querySelector('input')!
  input.value = 'rust'
  input.dispatchEvent(new win.Event('input'))
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  expect(win.document.activeElement?.id).toBe('home')
  expect(win.document.getElementById('home')!.closest('[aria-disabled]')).toBeNull()
  expect(win.document.querySelector<HTMLElement>('#matched')!.hidden).toBe(true)
  expect(win.document.querySelector('[data-picker-status]')!.textContent).toBe('1 matching entries')
  let clicked = false
  win.document.getElementById('home')!.addEventListener('click', (event) => { event.preventDefault(); clicked = true })
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  expect(clicked).toBe(true)
  // happy-dom does not give summary its browser-native focusability.
  const focus = vi.spyOn(picker.querySelector('summary')!, 'focus')
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  expect(picker.open).toBe(false)
  expect(focus).toHaveBeenCalledWith({ preventScroll: true })
})

it('keeps the glossary term on ordinary and modified picker activation', () => {
  const link = win.document.getElementById('matched')!
  link.setAttribute('data-preserve-fragment', '')
  link.setAttribute('href', '/julia/mcp/reference/glossary/')
  win.location.hash = '#attribute'
  initDocumentationNavigation()
  link.addEventListener('click', (event) => event.preventDefault())
  link.dispatchEvent(new win.MouseEvent('click', { ctrlKey: true, bubbles: true, cancelable: true }))
  expect(link.getAttribute('href')).toBe('https://libtmux.org/julia/mcp/reference/glossary/#attribute')
})

/** Run the native page's script against the picker in the document, with the page's equivalents as its context. */
function runNativePageScript(context: unknown) {
  win.document.body.insertAdjacentHTML('beforeend', `<script type="application/json" data-native-page-ports>${JSON.stringify(context)}</script>`)
  const source = readFileSync(new URL('../src/components/docs/NativeSphinxScript.astro', import.meta.url), 'utf8').match(/<script>([\s\S]*?)<\/script>/)![1]
  Object.assign(win, { layoutBeforeAppearance: (work: () => void) => work() })
  win.eval(ts.transpileModule(source.replace(/^  import .*$/gm, ''), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText)
}

it('retains separate native-page home exits when fragment equivalents change', () => {
  const stale = win.document.querySelector('[data-picker-option][data-port="rs"]')!
  stale.setAttribute('title', 'Old destination')
  stale.setAttribute('aria-label', 'Old destination')
  const context = { port: 'cxx', primary: 'native-one', symbols: {
    'native-one': [], 'native-two': [{ port: 'rs', href: '/rs/reference/server/', label: 'Server' }],
  } }
  runNativePageScript(context)
  const option = () => win.document.querySelector('[data-picker-option][data-port="rs"]')!
  expect(option().tagName).toBe('DIV')
  expect(option().hasAttribute('title')).toBe(false)
  expect(option().hasAttribute('aria-label')).toBe(false)
  expect(option().querySelector('[data-picker-home]')?.getAttribute('href')).toBe('/rs/mcp/')
  expect(option().querySelector('[aria-disabled] a')).toBeNull()
  win.location.hash = '#native-two'
  win.dispatchEvent(new win.Event('hashchange'))
  expect(option().tagName).toBe('A')
  expect(option().getAttribute('href')).toBe('/rs/reference/server/')
  expect(option().querySelector('a')).toBeNull()
  expect(option().querySelector('small')).toBeNull()
  expect(option().getAttribute('title')).toBe('Rust: Server')
  expect(option().getAttribute('aria-label')).toBe('Rust: Server')
  win.location.hash = '#native-one'
  win.dispatchEvent(new win.Event('hashchange'))
  expect(option().querySelectorAll('[data-picker-home]')).toHaveLength(1)
  expect(option().textContent).toContain('No matching page')
  expect(option().hasAttribute('title')).toBe(false)
  expect(option().hasAttribute('aria-label')).toBe(false)
})


const astroRequire = createRequire(realpathSync(new URL('../node_modules/astro/package.json', import.meta.url)))
let pickerComponent: Promise<Parameters<Awaited<ReturnType<typeof experimental_AstroContainer.create>>['renderToString']>[0]> | undefined

async function renderPicker(entries: PagePortLink[], portSlug = 'julia') {
  pickerComponent ??= (async () => {
    const { transform } = await import(astroRequire.resolve('@astrojs/compiler-rs'))
    async function compile(relative: string, imports: Record<string, string>) {
      const file = new URL(relative, import.meta.url)
      const source = readFileSync(file, 'utf8').replace(/<style[\s\S]*?<\/style>/g, '')
        .replace(/^import ['"][^'"]+\.css['"]\s*$/gm, '')
      const result = await transform(source, { filename: file.pathname, internalURL: 'astro/compiler-runtime',
        resultScopedSlot: true, resolvePath: (specifier: string) => specifier })
      expect(result.diagnostics.filter((item: { severity: string }) => item.severity === 'error')).toEqual([])
      let code = result.code.replaceAll('"astro/compiler-runtime"', JSON.stringify(pathToFileURL(astroRequire.resolve('astro/compiler-runtime')).href))
      for (const [specifier, href] of Object.entries(imports)) code = code.replaceAll(JSON.stringify(specifier), JSON.stringify(href))
      return `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`
    }
    const root = new URL('../src/lib/site-root.ts', import.meta.url).href
    const logo = await compile('../src/components/tmux/Logo.astro', { '../../lib/site-root': root })
    const component = await compile('../src/components/PagePortSwitcher.astro', {
      '../lib/ports': new URL('../src/lib/ports.ts', import.meta.url).href,
      '../lib/branding': new URL('../src/lib/branding.ts', import.meta.url).href,
      '../lib/port-families': new URL('../src/lib/port-families.ts', import.meta.url).href,
      '../lib/tools': new URL('../src/lib/tools.ts', import.meta.url).href,
      '../lib/site-root': root, './tmux/Logo.astro': logo,
    })
    return (await import(/* @vite-ignore */ component)).default
  })()
  const container = await experimental_AstroContainer.create()
  win.document.body.innerHTML = await container.renderToString(await pickerComponent, { props: { entries, portSlug } })
}

it('draws each port once, under its family, with Erlang and Elixir under BEAM', async () => {
  await renderPicker(pagePortLinks({ pagePath: 'reference/glossary', portSlug: 'elixir', version: 'latest', docs: [] }), 'elixir')
  const drawn = Array.from(win.document.querySelectorAll('.port-family')).map((section) => ({
    label: section.querySelector('h3')!.textContent,
    ports: [...new Set(Array.from(section.querySelectorAll('[data-port]')).map((row) => row.getAttribute('data-port')))],
  }))
  expect(drawn.map((family) => family.label)).toEqual(PORT_FAMILIES.map((family) => family.label))
  expect(drawn.find((family) => family.label === 'BEAM')?.ports).toEqual(['erlang', 'elixir'])
  expect(drawn.filter((family) => family.ports.includes('elixir'))).toHaveLength(1)
  expect(drawn.flatMap((family) => family.ports).sort()).toEqual(PORTS.map((port) => port.slug).sort())
})

it('renders safe native glossary destinations without JavaScript', async () => {
  const entries = pagePortLinks({ pagePath: 'reference/glossary', portSlug: 'scala', version: 'latest', docs: [] })
  await renderPicker(entries, 'scala')
  for (const port of ['powershell', 'java']) {
    const link = win.document.querySelector<HTMLAnchorElement>(`a[data-port="${port}"]`)!
    expect(link).not.toBeNull()
    expect(link.hash).toBe('')
    expect(link.getAttribute('href')).toBe(entries.find((entry) => entry.port === port)!.links[0].href)
    expect(link.hasAttribute('aria-disabled')).toBe(false)
    expect(link.hasAttribute('data-fragment-ids')).toBe(true)
    expect(link.getAttribute('data-fragment-ids')?.split(' ')).toContain('symbol-kinds')
  }
  expect(win.document.querySelector('a[data-port="powershell"]')!.getAttribute('data-fragment-ids')?.split(' ')).not.toContain('method')
  expect(win.document.querySelector('a[data-port="java"]')!.getAttribute('data-fragment-ids')?.split(' ')).toContain('method')
})

it('offers only the language home for an excluded MCP overview', async () => {
  await renderPicker(pagePortLinks({ pagePath: 'mcp', portSlug: 'ts', version: 'pr-12', docs: [] }), 'ts')
  const row = win.document.querySelector('[data-picker-option][data-port="lisp"]')!
  expect(row.tagName).toBe('DIV')
  expect(row.textContent).toContain('No matching page')
  const links = row.querySelectorAll('a')
  expect(links).toHaveLength(1)
  expect(links[0].getAttribute('href')).toBe('/lisp/')
  expect(links[0].getAttribute('aria-label')).toBe('Go to Common Lisp home')
})

it('keeps matching native glossary fragments and drops absent terms during keyboard activation', async () => {
  win.history.replaceState(null, '', '/scala/reference/glossary/#method')
  const entries = pagePortLinks({ pagePath: 'reference/glossary', portSlug: 'scala', version: 'latest', docs: [] })
  await renderPicker(entries, 'scala')
  initDocumentationNavigation()
  const picker = win.document.querySelector('details')!
  picker.open = true
  picker.dispatchEvent(new win.Event('toggle'))
  const input = win.document.querySelector('input')!
  for (const link of win.document.querySelectorAll('a')) link.addEventListener('click', (event) => event.preventDefault())
  for (const [port, source, expected] of [
    ['powershell', '#method', ''], ['java', '#method', '#method'],
    ['powershell', '#function', '#function'], ['powershell', '#symbol-kinds', '#symbol-kinds'],
    ['powershell', '#%66unction', '#%66unction'], ['powershell', '#%', ''], ['powershell', '', ''],
  ]) {
    win.location.hash = source
    input.value = port
    input.dispatchEvent(new win.Event('input'))
    input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    const link = win.document.querySelector<HTMLAnchorElement>(`a[data-port="${port}"]`)!
    expect(win.document.activeElement).toBe(link)
    input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    expect(link.hash, `${port}:${source}`).toBe(expected)
  }
})

/** Type a query with the site's own script: what the picker lists, and what Enter opens. */
function search(query: string) {
  initDocumentationNavigation()
  const picker = win.document.querySelector('details')!
  picker.open = true
  picker.dispatchEvent(new win.Event('toggle'))
  const input = win.document.querySelector('input')!
  input.value = query
  input.dispatchEvent(new win.Event('input'))
  const options = Array.from(win.document.querySelectorAll<HTMLAnchorElement>('a[data-picker-option]'))
  const listed = options.filter((option) => !option.hidden).map((option) => option.getAttribute('href'))
  const clicked: (string | null)[] = []
  for (const option of options) option.addEventListener('click', (event) => { event.preventDefault(); clicked.push(option.getAttribute('href')) })
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  return { listed, clicked }
}

it.each([
  // Both tools have tmux in their names, and tmux is still the one that is called tmux.
  ['tmux', ['/mise-tmux/', '/setup-tmux/', '/tmux/'], '/tmux/'],
  ['tm', ['/mise-tmux/', '/setup-tmux/', '/tmux/'], '/tmux/'],
  ['tools', ['/mise-tmux/', '/setup-tmux/'], '/mise-tmux/'],
  ['mise-tmux', ['/mise-tmux/'], '/mise-tmux/'],
  ['mise', ['/mise-tmux/'], '/mise-tmux/'],
  ['setup-tmux', ['/setup-tmux/'], '/setup-tmux/'],
  ['github action', ['/setup-tmux/'], '/setup-tmux/'],
  ['rs', ['/powershell/', '/rs/'], '/rs/'],
])('lists what matches "%s", and Enter opens the entry of that name', async (query, listed, opened) => {
  await renderPicker(pagePortLinks({ pagePath: '', version: 'latest', docs: [] }), '')
  const result = search(query)
  expect(result.listed.sort()).toEqual(listed)
  expect(result.clicked).toEqual([opened])
})

// Each task's sentence is searched too, and "tmux server." ends one.
it('opens the first task that has the word, whatever punctuation follows it', async () => {
  win.document.body.innerHTML = await renderAstroTemplate(await loadAstroTemplate('components/widgets/TaskPicker.astro'), { props: { defaultTopic: TOPICS[1]!.id } })
  win.document.querySelector('[data-task-enhanced]')!.removeAttribute('hidden')
  const { listed, clicked } = search('server')
  expect(listed.length).toBeGreaterThan(1)
  expect(clicked).toEqual(['?prompt=setup'])
})

it('renders section fallbacks as truthful overview exits without repeated destination titles', async () => {
  const entries: PagePortLink[] = [
    { port: 'julia', name: 'Julia', links: [{ href: '/pr-42/pr-julia-12/topics/ownership/' }] },
    { port: 'py', name: 'Python', links: [{ href: '/pr-42/pr-py-12/topics/', label: 'Topics overview', fallback: 'section' }],
      home: { href: '/pr-42/pr-py-12/', label: 'Go to Python home' } },
    { port: 'lua', name: 'Lua', links: [], home: { href: '/pr-42/lua/', label: 'Go to Lua home' } },
  ]
  await renderPicker(entries)
  const current = win.document.querySelector('[data-picker-option][data-port="julia"]')!
  expect(current.tagName).toBe('A')
  expect(current.getAttribute('href')).toBe(entries[0].links[0].href)
  expect(current.getAttribute('aria-current')).toBe('page')
  const overview = win.document.querySelector('[data-picker-option][data-port="py"]')!
  expect(overview.tagName).toBe('DIV')
  expect(overview.textContent.trim()).toBe('PythonNo matching page')
  expect(overview.textContent).not.toContain('Topics overview')
  const exit = overview.querySelector('[data-picker-home]')!
  expect(exit.getAttribute('href')).toBe(entries[1].links[0].href)
  expect(exit.getAttribute('aria-label')).toBe('Go to Python Topics overview')
  expect(exit.getAttribute('title')).toBe('Go to Python Topics overview')
  expect(exit.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  expect(overview.querySelector('[aria-disabled]')).toBeNull()
  expect(overview.hasAttribute('aria-current')).toBe(false)
  const home = win.document.querySelector('[data-port="lua"] [data-picker-home]')!
  expect(home.getAttribute('href')).toBe(entries[2].home!.href)
  expect(home.getAttribute('aria-label')).toBe('Go to Lua home')

  // These ordinary anchors also work without the shared client initializer.
  expect(win.document.querySelectorAll('[data-port="py"] a')).toHaveLength(1)
  initDocumentationNavigation()
  const picker = win.document.querySelector('details')!
  picker.open = true
  picker.dispatchEvent(new win.Event('toggle'))
  const input = win.document.querySelector('input')!
  input.value = 'python topics'
  input.dispatchEvent(new win.Event('input'))
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  expect(win.document.activeElement).toBe(exit)
  let clicked = false
  exit.addEventListener('click', (event) => { event.preventDefault(); clicked = true })
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  expect(clicked).toBe(true)
})

it('keeps single native distinctions accessible and genuine multiple choices visible', async () => {
  const entries: PagePortLink[] = [
    { port: 'julia', name: 'Julia', links: [{ href: '/julia/reference/libtmux-sessions/', label: 'sessions (function)' }] },
    { port: 'powershell', name: 'PowerShell', links: [{ href: '/powershell/reference/libtmux-get-tmuxsession/', label: 'Get-TmuxSession (cmdlet)' }] },
    { port: 'ruby', name: 'Ruby', links: [
      { href: '/ruby/mcp/guides/connect-client/', label: 'Connect a client' },
      { href: '/ruby/mcp/source-guide/', label: 'MCP server guide' },
    ] },
  ]
  await renderPicker(entries)
  for (const entry of entries.slice(0, 2)) {
    const link = win.document.querySelector(`[data-picker-option][data-port="${entry.port}"]`)!
    expect(link.querySelector('small')).toBeNull()
    expect(link.getAttribute('href')).toBe(entry.links[0].href)
    expect(link.getAttribute('aria-label')).toBe(`${entry.name}: ${entry.links[0].label}`)
    expect(link.getAttribute('title')).toBe(`${entry.name}: ${entry.links[0].label}`)
  }
  const choices = [...win.document.querySelectorAll('[data-picker-option][data-port="ruby"]')]
  expect(choices.map((choice) => choice.querySelector('small')?.textContent)).toEqual(['Connect a client', 'MCP server guide'])
  expect(choices.map((choice) => choice.getAttribute('href'))).toEqual(entries[2].links.map((link) => link.href))
})


it('draws a row\'s matched API and its differences as one muted line each, and no differences line where there are none', async () => {
  await renderPicker(pagePortLinks({ pagePath: 'reference/tmux-pane-capture', portSlug: 'go', version: 'latest', docs: [] }), 'go')
  const row = (port: string) => win.document.querySelector(`[data-picker-option][data-port="${port}"]`)!
  // The line's text follows a lead-in only a screen reader hears.
  const line = (port: string) => row(port).querySelector('[data-picker-differences]')
  expect(line('swift')!.lastChild!.textContent).toBe('async · on Server')
  expect(line('clojure')!.lastChild!.textContent).toBe('free function · 2 overloads')
  expect(line('rs')!.lastChild!.textContent).toBe('async')
  expect(line('swift')!.tagName).toBe('SMALL')
  expect(line('swift')!.firstElementChild!.className).toBe('sr-only')
  expect(line('swift')!.firstElementChild!.textContent).toBe('Differs: ')
  // The matched API comes first, its full qualified name kept for fitQualifiedNames (record 0069).
  expect([...row('swift').querySelectorAll('small')].map((small) => small.className.split(' ')[0])).toEqual(['doc-picker-api', 'doc-picker-differences'])
  expect(row('swift').querySelector<HTMLElement>('[data-qn]')!.dataset.qn).toBe(row('swift').querySelector('[data-qn-show]')!.textContent)
  expect(row('swift').getAttribute('aria-label')).toContain(row('swift').querySelector<HTMLElement>('[data-qn]')!.dataset.qn!)
  // Maps with nothing recorded, the page's own row and a recorded absence carry no line.
  for (const port of ['ts', 'go', 'haskell']) expect(line(port), port).toBeNull()
})

it('puts a labelled row\'s differences in its accessible name, which replaces the row\'s text', async () => {
  await renderPicker([{ port: 'swift', name: 'Swift', links: [
    { href: '/swift/reference/a/', label: 'capture (method)', differences: ['async', 'on Server'] },
    { href: '/swift/reference/b/', label: 'captureAll (method)' },
  ] }], 'go')
  const [first, second] = [...win.document.querySelectorAll('[data-picker-option][data-port="swift"]')]
  expect([...first!.querySelectorAll('small')].map((small) => small.textContent)).toEqual(['capture (method)', 'Differs: async · on Server'])
  expect(first!.getAttribute('aria-label')).toBe('Swift: capture (method). Differs: async, on Server')
  expect(first!.getAttribute('title')).toBe('Swift: capture (method). Differs: async, on Server')
  expect(second!.getAttribute('aria-label')).toBe('Swift: captureAll (method)')
  expect(second!.querySelector('[data-picker-differences]')).toBeNull()
})

it('lists a native page\'s differences under its row, and drops them when the fragment names a declaration with none', () => {
  runNativePageScript({ port: 'cxx', primary: 'native-one', symbols: {
    'native-one': [{ port: 'rs', href: '/rs/reference/server/', label: 'Server', differences: ['async', 'on Server'] }],
    'native-two': [{ port: 'rs', href: '/rs/reference/other/', label: 'Other' }],
  } })
  const option = () => win.document.querySelector('[data-picker-option][data-port="rs"]')!
  const line = () => option().querySelector('[data-picker-differences]')
  expect(option().tagName).toBe('A')
  expect(line()!.tagName).toBe('SMALL')
  expect(line()!.lastChild!.textContent).toBe('async · on Server')
  expect(line()!.firstElementChild!.textContent).toBe('Differs: ')
  expect(option().querySelectorAll('small')).toHaveLength(1)
  expect(option().getAttribute('aria-label')).toBe('Rust: Server. Differs: async, on Server')
  win.location.hash = '#native-two'
  win.dispatchEvent(new win.Event('hashchange'))
  expect(option().getAttribute('href')).toBe('/rs/reference/other/')
  expect(line()).toBeNull()
})


it.each([
  ['ts', 'builder.applyWorkspace'],
  ['powershell', 'LibTmux.Workspace\\Invoke-TmuxWorkspace'],
  ['julia', 'LibTmuxWorkspace.apply'],
])('renders source-verified workspace construction equivalents from %s', async (port, id) => {
  const symbol = API_MODELS[port].symbols.find((entry) => entry.id === id)!
  const entries = pagePortLinks({ pagePath: `workspace/reference/${symbol.slug}`, portSlug: port,
    version: 'latest', docs: [] })
  await renderPicker(entries, port)
  const links = Array.from(win.document.querySelectorAll('a[data-port]'))
  const published = PORTS.filter((target) => productAvailable(target, 'workspace'))
  expect(links.map((link) => link.getAttribute('data-port')).sort()).toEqual(published.map((target) => target.slug).sort())
  for (const [target, slug, kind] of [
    ['powershell', 'libtmux-workspace-invoke-tmuxworkspace', 'Invoke-TmuxWorkspace (cmdlet)'],
    ['julia', 'libtmuxworkspace-apply', 'apply (function)'],
  ]) {
    const link = win.document.querySelector(`a[data-port="${target}"]`)!
    expect(link.getAttribute('href')).toBe(`/${target}/workspace/reference/${slug}/`)
    if (target !== port) expect(link.getAttribute('aria-label')).toContain(kind)
  }
  expect(win.document.querySelector('a[data-port="py"]')!.getAttribute('href'))
    .toBe('/py/workspace/reference/tmuxp-workspace-builder-classicworkspacebuilder-build/')
  expect(win.document.querySelectorAll('a[data-port][aria-current="page"]')).toHaveLength(1)
  expect(win.document.querySelector('a[data-port][aria-current="page"]')!.getAttribute('data-port')).toBe(port)
  const unmatched = Array.from(win.document.querySelectorAll('.doc-picker-option--unmatched'))
  expect(unmatched).toHaveLength(PORTS.length - published.length)
  for (const row of unmatched) {
    expect(row.tagName).toBe('DIV')
    expect(row.querySelector('a[data-port]')).toBeNull()
    expect(row.querySelector('[data-picker-home]')?.getAttribute('href')).toBe(`/${row.getAttribute('data-port')}/`)
    expect(row.hasAttribute('aria-disabled')).toBe(false)
  }
})


it.each(['workspace/guides', 'workspace/internals/guides'])('keeps %s counterparts separate from detailed native source articles', async (pagePath) => {
  const guidePorts = ['py', 'ruby', 'ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift']
  const builderPorts = ['ts', 'rs', 'go', 'java', 'csharp', 'cxx', 'swift']
  const docs = [
    ...guidePorts.map((port) => ({ id: `ports/${port}/workspace/guides`, data: { port, product: 'workspace' } })),
    ...builderPorts.map((port) => ({ id: `ports/${port}/workspace/internals/guides`, data: { port, product: 'workspace' } })),
    ...['powershell', 'julia'].map((port) => ({ id: `_staged/${port}/workspace/source-guide`,
      data: { port, product: 'workspace', route: 'workspace/source-guide', aliases: [] } })),
  ]
  const portSlug = pagePath === 'workspace/guides' ? 'py' : 'ts'
  const entries = pagePortLinks({ pagePath, portSlug, version: portSlug === 'py' ? 'pr-12' : 'latest', docs })
  await renderPicker(entries, portSlug)
  const matched = pagePath === 'workspace/guides' ? guidePorts : builderPorts
  expect(Array.from(win.document.querySelectorAll('a[data-port]')).map((link) => link.getAttribute('data-port')).sort())
    .toEqual([...matched].sort())
  const unmatched = Array.from(win.document.querySelectorAll('.doc-picker-option--unmatched'))
  expect(unmatched).toHaveLength(PORTS.length - matched.length)
  for (const row of unmatched) {
    const port = PORTS.find((target) => target.slug === row.getAttribute('data-port'))!
    const workspace = productAvailable(port, 'workspace')
    const version = port.slug === portSlug && portSlug === 'py' ? 'pr-12' : 'latest'
    expect(row.tagName).toBe('DIV')
    expect(row.hasAttribute('aria-disabled')).toBe(false)
    expect(row.querySelector('a[data-port]')).toBeNull()
    expect(row.textContent).toContain('No matching page')
    expect(row.querySelector('[data-picker-home]')?.getAttribute('href'))
      .toBe(`/${portTree(port.slug, version)}${workspace ? 'workspace/' : ''}`)
    expect(row.querySelector('[data-picker-home]')?.getAttribute('aria-label'))
      .toBe(`Go to ${port.name}${workspace ? ' Workspace Manager' : ''} home`)
  }
})

it('closes from the Close button a side sheet pins beside its title, and returns focus to the trigger', () => {
  initDocumentationNavigation()
  const picker = win.document.querySelector('details')!
  picker.open = true
  picker.dispatchEvent(new win.Event('toggle'))
  const close = picker.querySelector<HTMLElement>('[data-picker-panel] > .doc-picker-title > button[data-panel-close]')!
  expect(close.getAttribute('aria-label')).toBe('Close picker')
  const focus = vi.spyOn(picker.querySelector('summary')!, 'focus')
  close.click()
  expect(picker.open).toBe(false)
  expect(focus).toHaveBeenCalledWith({ preventScroll: true })
})

it('opens a list without a search at its current entry, which has the focus', () => {
  win.document.body.innerHTML = `<details data-doc-picker><summary>Example</summary><div data-picker-panel>
    <a data-picker-option href="?a">A</a><a data-picker-option href="?b" aria-current="true">B</a></div></details>`
  const picker = win.document.querySelector('details')!
  const panel = picker.querySelector<HTMLElement>('[data-picker-panel]')!
  const current = picker.querySelector<HTMLElement>('[aria-current]')!
  Object.defineProperty(panel, 'clientHeight', { value: 240 })
  Object.defineProperties(current, { offsetTop: { value: 300 }, offsetHeight: { value: 40 } })
  initDocumentationNavigation()
  picker.open = true
  picker.dispatchEvent(new win.Event('toggle'))
  expect(win.document.activeElement).toBe(current)
  expect(panel.scrollTop, 'the entry stands in the middle of the panel').toBe(200)
})

it('lines a wide menu up with the side of the page its trigger is on', () => {
  Object.defineProperty(win.document.documentElement, 'clientWidth', { value: 1280 })
  initDocumentationNavigation()
  const picker = win.document.querySelector('details')!
  const panel = picker.querySelector<HTMLElement>('[data-picker-panel]')!
  const at = (left: number, width: number) => () => new win.DOMRect(left, 10, width, 30)
  panel.getBoundingClientRect = at(0, 416)
  for (const [trigger, left] of [[100, '100px'], [908, '780px'], [1100, '856px']] as const) {
    picker.querySelector('summary')!.getBoundingClientRect = at(trigger, trigger === 1100 ? 172 : 288)
    picker.open = true
    picker.dispatchEvent(new win.Event('toggle'))
    expect(panel.style.left, `a trigger at ${trigger}px`).toBe(left)
    picker.open = false
    picker.dispatchEvent(new win.Event('toggle'))
  }
})

it('opens as a bottom sheet on a phone in portrait and as a popover under its trigger otherwise', () => {
  const portraitPhone = (query: string) => query.includes('max-width: 29.999rem')
  let sheet = true
  vi.spyOn(win, 'matchMedia').mockImplementation((query: string) => ({ matches: sheet && portraitPhone(query), media: query } as unknown as ReturnType<typeof win.matchMedia>))
  initDocumentationNavigation()
  const picker = win.document.querySelector('details')!
  const panel = picker.querySelector<HTMLElement>('[data-picker-panel]')!
  picker.open = true
  picker.dispatchEvent(new win.Event('toggle'))
  expect(picker.dataset.panelMode).toBe('sheet')
  expect(win.document.documentElement.hasAttribute('data-sheet-open')).toBe(true)
  expect(panel.style.top).toBe('')
  picker.open = false
  picker.dispatchEvent(new win.Event('toggle'))
  expect(win.document.documentElement.hasAttribute('data-sheet-open')).toBe(false)
  sheet = false
  picker.open = true
  picker.dispatchEvent(new win.Event('toggle'))
  expect(picker.dataset.panelMode).toBe('popover')
  expect(win.document.documentElement.hasAttribute('data-sheet-open')).toBe(false)
  expect(panel.style.top).not.toBe('')
})
