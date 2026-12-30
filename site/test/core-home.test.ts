import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { parseFrontmatter } from '@astrojs/markdown-remark'
import { REGISTRY } from '../src/lib/registry'
import { CAPABILITIES, CORE_HOME, CORE_ROLES, coreDescription, coreLead, coreHomeHeadings, coreTitle, coreHomeMarkdown, resolveCoreHome } from '../src/lib/core-home'
import { API_MODELS } from '../src/lib/api-models'
import { PORTS } from '../src/lib/ports'
import { cardRoute, routesOf } from './core-routes'
import { stagedSectionsFor } from '../src/lib/port-documentation'
import type { ApiModel } from '@libtmux/api-model/reference'
import RUST_NATIVE from './fixtures/rust-native-core-apis.json'

const RUST_MODELS = { native: RUST_NATIVE, release: RUST_NATIVE.release }

const page = (port: string) => new URL(`../src/content/docs/ports/${port}/core/index.md`, import.meta.url)
const graph = (port: string) => {
  const entry = CORE_HOME[port]!
  if (!entry.objects) throw new Error(`${port} has no object graph`)
  return entry
}

describe('Core Library home data', () => {
  it.each(['native', 'release'] as const)('resolves every Rust home and LLM link against the extracted %s model', (source) => {
    const previous = API_MODELS.rs!
    const model = RUST_MODELS[source]
    const version = source === 'release' ? '0.4.8' : 'latest'
    try {
      API_MODELS.rs = { port: 'rs', revision: model.revision, symbols: model.symbols } as unknown as ApiModel
      const home = resolveCoreHome('rs', version)
      // The release shares the native layout, so both link the default (blocking) client's objects.
      expect(home.objects.map((object) => object.id))
        .toEqual(['libtmux.blocking.Server', 'libtmux.blocking.Session', 'libtmux.blocking.Window', 'libtmux.blocking.Pane'])
      const rows = [...home.objects, ...Object.values(home.capabilities).flat()]
      expect(rows).toHaveLength(CORE_ROLES.length + Object.keys(graph('rs').capabilities).length)
      const markdown = coreHomeMarkdown('rs', version, 'https://libtmux.org')
      for (const row of rows) {
        expect(row.href).toBe(`/rs/reference/${row.id.replaceAll('.', '-').toLowerCase()}/`)
        expect(markdown).toContain(`https://libtmux.org${row.href}`)
      }
    } finally { API_MODELS.rs = previous }
  })

  it('refuses a missing native Rust home owner while its Tokio namesake exists', () => {
    const previous = API_MODELS.rs!
    try {
      API_MODELS.rs = {
        port: 'rs', revision: RUST_MODELS.native.revision,
        symbols: RUST_MODELS.native.symbols.filter((symbol) => symbol.publicId !== 'libtmux.blocking.Server'),
      } as unknown as ApiModel
      expect(() => resolveCoreHome('rs', 'latest')).toThrow(/server.*not in its API model/)
    } finally { API_MODELS.rs = previous }
  })

  it('has an entry and a page for every port', () => {
    expect(Object.keys(CORE_HOME).sort()).toEqual(PORTS.map((port) => port.slug).sort())
    for (const port of PORTS) expect(existsSync(page(port.slug)), port.slug).toBe(true)
  })

  it.each(PORTS.map((port) => port.slug))('resolves every %s symbol to a reference page', (slug) => {
    const home = resolveCoreHome(slug, 'latest')
    expect(home.objects.map((object) => object.role)).toEqual(slug === 'haskell' ? [] : [...CORE_ROLES])
    const slugs = new Set(API_MODELS[slug].symbols.map((symbol) => symbol.slug))
    const prefix = `/${slug}/reference/`
    for (const row of [...home.objects, ...home.modules, ...Object.values(home.capabilities).flat()]) {
      expect(row.href, row.id).toContain(prefix)
      expect(slugs.has(row.href.slice(row.href.indexOf(prefix) + prefix.length).replace(/\/$/, '')), row.id).toBe(true)
    }
    expect(coreHomeMarkdown(slug, 'latest', 'https://libtmux.org')).toContain('## At a glance')
    expect(coreHomeHeadings(slug, 'latest').map((heading) => heading.slug)).toContain('at-a-glance')
    expect(coreHomeHeadings(slug, 'latest').map((heading) => heading.slug).slice(0, 3), `${slug} lists the headings in the order the page draws`).toEqual(['what-it-does', 'install', 'at-a-glance'])
  })

  it('lists a capability only for the ports that have one', () => {
    expect(CORE_HOME.py!.capabilities).not.toHaveProperty('async')
    expect(CORE_HOME.go!.capabilities).not.toHaveProperty('async')
    expect(resolveCoreHome('py', 'latest').capabilities.cli.map((row) => row.key)).not.toContain('async')
    for (const entry of Object.values(CORE_HOME)) for (const key of Object.keys(entry.capabilities)) expect(CAPABILITIES).toHaveProperty(key)
  })

  it('keeps Perl physical windows separate from session-window associations', () => {
    const home = resolveCoreHome('perl', 'latest')
    expect(home.association?.id).toBe('LibTmux::WindowLink')
    expect(home.objects.find((object) => object.role === 'window')?.wraps).toContain('physical')
    expect(home.capabilities.cli.map((row) => row.key)).toContain('async')
    expect(home.capabilities.cli.map((row) => row.key)).not.toContain('control-mode')
    expect(coreHomeMarkdown('perl', 'latest', 'https://libtmux.org')).toContain('LibTmux::WindowLink')
  })

  it('fails on a missing symbol, a missing type and an unknown capability', () => {
    const rs = graph('rs')
    expect(() => resolveCoreHome('rs', 'latest', { ...rs, objects: { ...rs.objects, pane: 'pane.NoSuchPane' } }))
      .toThrow(/pane.NoSuchPane, which is not in its API model/)
    expect(() => resolveCoreHome('rs', 'latest', { ...rs, objects: { ...rs.objects, window: '' } })).toThrow(/names no window type/)
    expect(() => resolveCoreHome('rs', 'latest', { ...rs, capabilities: { ...rs.capabilities, queries: 'query.Gone' } }))
      .toThrow(/query.Gone/)
    expect(() => resolveCoreHome('rs', 'latest', { ...rs, capabilities: { telepathy: 'pane.Pane' } as never }))
      .toThrow(/unknown capability telepathy/)
    expect(() => resolveCoreHome('rs', 'latest', { ...rs, objects: { ...rs.objects, server: 'libtmux.server.Server' } }))
      .toThrow(/not in its API model/)
  })

  it('links authored task guides and validates optional source-owned guide cards', () => {
    for (const port of PORTS) {
      const { frontmatter } = parseFrontmatter(readFileSync(page(port.slug), 'utf8'), { frontmatter: 'remove' })
      const hrefs = ((frontmatter.cards ?? []) as { href: string }[]).map((card) => card.href)
      expect(frontmatter).toMatchObject({ port: port.slug, route: 'core', title: coreTitle(port.slug), description: coreDescription(port.slug) })
      if (port.slug === 'ruby') expect(hrefs, 'Ruby reaches all four sections through the sidebar').toEqual([])
      else expect(hrefs, port.slug).toContain('../reference/')
      for (const name of ['getting-started', 'testing-with-libtmux']) {
        const file = new URL(`../src/content/docs/ports/${port.slug}/guides/${name}.md`, import.meta.url)
        const href = `../guides/${name}/`
        if (existsSync(file)) expect(hrefs, `${port.slug} ${name}`).toContain(href)
        if (hrefs.includes(href)) expect(routesOf(port.slug).has(`guides/${name}`), `${port.slug} ${name}`).toBe(true)
      }
    }
  })
})

describe('Core Library home page', () => {
  it.each(['native', 'release'] as const)('renders the Rust showcase and home links against the %s source model', async (source) => {
    const { Window } = await import('happy-dom')
    const { createComponent, renderTemplate } = await import('astro/runtime/server/index.js')
    const { loadAstroTemplate, renderAstroTemplate } = await import('./astro-templates')
    const corePlayer = await import('../src/lib/core-player')
    const previous = API_MODELS.rs!
    const model = RUST_MODELS[source]
    const version = source === 'release' ? '0.4.8' : 'latest'
    const cache = Object.fromEntries(Object.values(model.programs).map((program) => [
      `rs:${program.file}`, { repository: model.repository, revision: model.revision, sha256: program.sha256, content: program.code },
    ]))
    const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre>${props.code}</pre>`)
    const window = new Window()
    try {
      API_MODELS.rs = { port: 'rs', revision: model.revision, symbols: model.symbols } as unknown as ApiModel
      const template = await loadAstroTemplate('components/CoreHome.astro', {
        real: ['components/CoreShowcase.astro', 'components/HomeExample.astro'],
        modules: {
          'astro-expressive-code/components': { Code },
          '../data/example-sources.json': { default: cache },
          '../lib/core-player': { ...corePlayer, playableCapability: async () => undefined },
        },
      })
      window.document.body.innerHTML = await renderAstroTemplate(template, { props: { port: 'rs', version, cards: [] } })
      expect(window.document.querySelectorAll('[data-core-home-objects] [data-role]')).toHaveLength(4)
      expect(window.document.querySelectorAll('[data-capability-panel]')).toHaveLength(3)
      const home = resolveCoreHome('rs', version)
      for (const row of [...home.objects, ...Object.values(home.capabilities).flat()]) {
        expect(window.document.querySelector(`a[href="${row.href}"]`), row.id).not.toBeNull()
      }
      expect(window.document.querySelector('[data-apis-for="create-windows"]')?.textContent)
        .toContain('NewWindow')
      expect(window.document.querySelector('[data-apis-for="create-windows"]')?.textContent)
        .toContain('SplitPane')
    } finally { API_MODELS.rs = previous; await window.happyDOM.abort() }
  })

  it('links the shipped Haskell creation, application, observation and fixture modules', async () => {
    const { Window } = await import('happy-dom')
    const { createComponent, renderTemplate } = await import('astro/runtime/server/index.js')
    const { loadAstroTemplate, renderAstroTemplate } = await import('./astro-templates')
    const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre>${props.code}</pre>`)
    const template = await loadAstroTemplate('components/CoreHome.astro', {
      real: ['components/widgets/PackageInstall.astro', 'components/widgets/InstallCode.astro'],
      stubs: { 'components/CoreShowcase.astro': '<slot name="heading" /><slot />' },
      modules: { 'astro-expressive-code/components': { Code } },
    })
    const window = new Window()
    const sourceSha = API_MODELS.haskell.revision!
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'haskell')
    vi.stubEnv('LIBTMUX_DOCS_SOURCE_SHA', sourceSha)
    try {
      window.document.body.innerHTML = await renderAstroTemplate(template, {
        props: { port: 'haskell', version: 'latest', cards: [] },
      })
      const rows = [...window.document.querySelectorAll('[data-core-home-modules] tbody a')]
      expect(rows.map((row) => row.textContent)).toEqual(['LibTmux.Server', 'LibTmux.Creation', 'LibTmux.Pane',
        'LibTmux.Program', 'LibTmux.Control', 'LibTmux.Recovery', 'LibTmux.Capabilities', 'LibTmux.Environment', 'LibTmux.Options', 'LibTmux.Snapshot', 'LibTmux.Query', 'LibTmux.Query.Fields', 'LibTmux.Snapshot.Fixture'])
      const markdown = coreHomeMarkdown('haskell', 'latest', 'https://libtmux.org')
      for (const row of rows) expect(markdown).toContain(`https://libtmux.org${row.getAttribute('href')}`)
      expect(window.document.querySelector('[data-core-home-objects]')).toBeNull()
      expect(window.document.body.textContent).toContain('not published on Hackage')
      expect(window.document.body.textContent).toContain(`tag: "${sourceSha}"`)
      expect(window.document.body.textContent).not.toMatch(/Control tmux|Server →|connect to|Traversal from/)
      expect(markdown).not.toMatch(/\| Type \| Wraps|Control tmux/)
      expect(markdown).toContain(coreLead('haskell'))
      expect([...window.document.querySelectorAll('h2')].map((heading) => heading.id))
        .toEqual(coreHomeHeadings('haskell', 'latest').map((heading) => heading.slug))
    } finally { await window.happyDOM.abort(); vi.unstubAllEnvs() }
  })
  it.each(['rs', 'py', 'kotlin', 'csharp'])('renders the %s page in the Python front page order', async (slug) => {
    const { Window } = await import('happy-dom')
    const { createComponent, renderTemplate } = await import('astro/runtime/server/index.js')
    const { loadAstroTemplate, renderAstroTemplate } = await import('./astro-templates')
    const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre data-code>${props.code}</pre>`)
    const template = await loadAstroTemplate('components/CoreHome.astro', {
      stubs: {
        'components/HomeExample.astro': '---\nconst { fixed } = Astro.props\n---\n<div data-example data-fixed={String(Boolean(fixed))} />',
        'components/CoreShowcase.astro': '---\n---\n<div data-showcase><slot name="heading" /></div>',
        'components/DocCard.astro': '---\nconst { label } = Astro.props\n---\n<a data-card>{label}</a>',
        'components/widgets/PackageInstall.astro': '---\nconst { ports } = Astro.props\n---\n<div data-package-install={ports.join()} />',
      },
      modules: { 'astro-expressive-code/components': { Code } },
    })
    const window = new Window()
    // A Core page renders in its port's own build, which is where C# reads its model.
    if (slug === 'csharp') vi.stubEnv('LIBTMUX_DOCS_PORT', 'csharp')
    try {
      window.document.body.innerHTML = await renderAstroTemplate(template, {
        url: `https://libtmux.org/${slug}/core/`,
        props: { port: slug, version: 'latest', cards: [{ label: 'Guides', href: '../guides/', body: 'Guides.' }] },
      })
    } finally { vi.unstubAllEnvs() }
    const doc = window.document as unknown as Document
    const home = resolveCoreHome(slug, 'latest')
    // The sentence under the title is the shared product hero's (`DocPage.astro`), so the body opens with its first section.
    expect(doc.body.textContent).not.toContain(coreLead(slug))
    expect(doc.body.textContent).not.toContain(coreTitle(slug))
    expect(coreLead(slug).startsWith('Control tmux, ')).toBe(true)
    expect(coreLead(slug).endsWith('.')).toBe(true)
    if (slug === 'rs') {
      const registryVersion = REGISTRY.ports.rs!.version
      expect(doc.body.textContent).toContain(`libtmux ${registryVersion} is pre-1.0`)
      const series = registryVersion?.split('.').slice(0, 2).join('.')
      expect([...doc.querySelectorAll('[data-code]')].map((node) => node.textContent)).toContain(`libtmux = "${series}"`)
    }
    if (slug === 'py') expect(doc.body.textContent).not.toContain('is pre-1.0')
    if (slug === 'csharp') {
      // In the C# build the install box fills in the model's release, so the pin advice under it names that release, whatever NuGet's newest is.
      const installed = API_MODELS.csharp!.sources!.find((source) => source.product === 'core' && source.package === 'LibTmux')!.version!
      const [major, minor] = installed.split('.')
      expect(doc.body.textContent).toContain(`LibTmux ${installed} is pre-1.0`)
      expect([...doc.querySelectorAll('[data-code]')].map((node) => node.textContent)).toContain(`<PackageReference Include="LibTmux" Version="[${installed},${major}.${Number(minor) + 1})" />`)
    }
    expect(doc.querySelector('[data-card]')).not.toBeNull()
    expect(doc.body.textContent).not.toMatch(/Documentation version/)
    expect(doc.querySelector('[data-example]')?.getAttribute('data-fixed') ?? 'true').toBe('true')
    const order = [...doc.querySelectorAll('h2')].map((heading) => heading.id)
    expect(order.slice(0, 3), 'the player, then the install, then the sections to go on to (record 0059)').toEqual(['what-it-does', 'install', 'at-a-glance'])
    // The installer is the product installer (InstallPicker), not a bare code block: one, in the install section, for this port.
    const installer = [...doc.querySelectorAll('[data-package-install]')]
    expect(installer.map((node) => node.getAttribute('data-package-install')), 'one installer, for this port').toEqual([slug])
    expect(doc.getElementById('install')!.compareDocumentPosition(installer[0]!) & 4, 'under the Install heading').toBeTruthy()
    expect(installer[0]!.compareDocumentPosition(doc.getElementById('at-a-glance')!) & 4, 'before the sections that follow').toBeTruthy()
    const first = doc.getElementById('install')!.nextElementSibling!
    expect(first.querySelector('[data-package-install]'), 'the installer is the first thing under the heading').not.toBeNull()
    expect(first.querySelector('[data-code]'), 'no plain code block stands in for it').toBeNull()
    expect([...doc.querySelectorAll('[data-core-home-objects] tr[data-role]')].map((row) => row.getAttribute('data-role'))).toEqual([...CORE_ROLES])
    const hrefs = [...doc.querySelectorAll('[data-core-home-objects] a, [data-core-home-capabilities] a')].map((a) => a.getAttribute('href'))
    const listed = [...home.capabilities.typed, ...home.capabilities.cli].filter((row) => row.key !== 'current-pane' && row.key !== 'test-fixtures')
    expect(hrefs).toEqual([...home.objects, ...listed].map((row) => row.href))
  })
})

describe('the one-sentence definition', () => {
  it('opens like the maintainer wrote it and lists only what the port backs', () => {
    const haskell = CORE_HOME.haskell!
    if (haskell.modules === undefined) throw new Error('Expected Haskell module home')
    expect(coreLead('haskell', { ...haskell, title: 'Another title' })).toBe(`${haskell.lead}.`)
    expect(coreDescription('cxx')).toMatch(/^tmux client library for C\+\+\. Control tmux, connect to and create servers, navigate sessions, windows, and panes, send keys, watch for changes via control mode, capture pane contents$/)
    for (const port of PORTS) {
      const entry = CORE_HOME[port.slug]!
      const sentence = coreDescription(port.slug)
      expect(sentence.startsWith(`${coreTitle(port.slug)}. ${entry.modules !== undefined ? entry.lead : 'Control tmux, '}`), port.slug).toBe(true)
      expect(sentence.includes('connect to and create servers'), `${port.slug} servers`).toBe('servers' in entry.capabilities)
      expect(sentence.includes('send keys'), `${port.slug} send keys`).toBe('send-keys' in entry.capabilities)
      expect(sentence.includes('via control mode'), `${port.slug} control mode`).toBe('control-mode' in entry.capabilities)
      expect(sentence.includes('capture pane contents'), `${port.slug} capture`).toBe('capture' in entry.capabilities)
    }
    const rs = graph('rs')
    const { servers: _a, 'control-mode': _b, ...rest } = rs.capabilities
    const trimmed = coreDescription('rs', { ...rs, capabilities: rest })
    expect(trimmed).not.toMatch(/servers\b.*navigate|control mode/)
    expect(trimmed).toBe('tmux client library for Rust. Control tmux, navigate sessions, windows, and panes, send keys, capture pane contents')
  })
})

describe('capability evidence', () => {
  it('rejects missing, non-module, duplicate, empty or mixed module entries', () => {
    const entry = CORE_HOME.haskell!
    for (const modules of [[], ['Missing'], ['LibTmux.Id#t:PaneId'], ['LibTmux.Id', 'LibTmux.Id']]) {
      expect(() => resolveCoreHome('haskell', 'latest', { ...entry, modules } as never)).toThrow(/module/)
    }
    expect(() => resolveCoreHome('haskell', 'latest', { ...entry, objects: graph('rs').objects } as never)).toThrow(/mix/)
    expect(() => resolveCoreHome('haskell', 'latest', { ...entry, capabilities: { capture: 'LibTmux.Id' } } as never)).toThrow(/capabilit/)
  })
  it('rejects a real symbol that does not back the capability', () => {
    const rs = graph('rs')
    const wrong = (key: string, id: string) => resolveCoreHome('rs', 'latest', { ...rs, capabilities: { ...rs.capabilities, [key]: id } as never })
    expect(() => wrong('ids', 'server.Server.panes')).toThrow(/not an ID type or accessor/)
    expect(() => wrong('version-gate', 'server.Server.panes')).toThrow(/not a version or unsupported-feature error/)
    expect(() => wrong('current-pane', 'server.Server.panes')).toThrow(/not an environment constructor/)
    expect(() => wrong('async', 'target.PaneId')).toThrow(/not an async signature, a documented Eio capture operation or an operation lifecycle/)
    expect(() => wrong('errors', 'pane.Pane')).toThrow(/not an error, exception or failure type/)
    expect(() => wrong('objects', 'server.Server.panes')).toThrow(/not a type or cmdlet/)
    expect(() => wrong('queries', 'pane.Pane')).toThrow(/not a filter, query or selection/)
    expect(() => wrong('traversal', 'pane.Pane')).toThrow(/not a panes, windows, sessions or snapshot accessor/)
    expect(() => wrong('argv', 'pane.Pane')).toThrow(/not a command or run symbol/)
    expect(() => wrong('test-fixtures', 'pane.Pane')).toThrow(/not a fixture or owned-server lifecycle/)
  })
})


describe('the cards of the Core Library page', () => {
  it.each(PORTS.map((port) => port.slug))('open pages that exist for %s', (slug) => {
    const { frontmatter } = parseFrontmatter(readFileSync(page(slug), 'utf8'), { frontmatter: 'remove' })
    const routes = routesOf(slug)
    for (const card of (frontmatter.cards ?? []) as { label: string; href: string }[]) {
      expect(routes.has(cardRoute(card.href)), `${slug}: ${card.label} -> ${card.href}`).toBe(true)
    }
  })

  it('counts the section overviews that staging writes for source-guide ports, and only those', () => {
    // Staged from the port repository at build time: guides, examples, topics and concepts, or guides alone for a wrapper.
    expect(stagedSectionsFor('ruby')).toEqual(['guides', 'examples', 'topics', 'concepts'])
    expect(stagedSectionsFor('kotlin')).toEqual(['guides'])
    expect(stagedSectionsFor('rs')).toEqual([])
    for (const slug of ['ruby', 'lua', 'elixir', 'powershell', 'julia']) {
      for (const section of stagedSectionsFor(slug)) expect(routesOf(slug).has(section), `${slug} ${section}`).toBe(true)
    }
    // A wrapper stages guides only; its other sections exist only if the port authors them.
    expect(routesOf('scala').has('guides')).toBe(true)
  })

  it('finds a card whose page does not exist', () => {
    for (const slug of ['elixir', 'ruby', 'cxx', 'kotlin']) {
      const routes = routesOf(slug)
      expect(routes.has('reference'), slug).toBe(true)
      expect(routes.has(cardRoute('../no-such-page/')), slug).toBe(false)
      expect(routes.has(cardRoute('../guides/no-such-guide/')), slug).toBe(false)
    }
    // Not a staged port, and no authored workspace section: nothing writes this route.
    expect(routesOf('swift').has('topics-and-notes')).toBe(false)
  })
})

describe('Clojure connection claim', () => {
  // `libtmux.core/open!` opens a client on an explicit socket; it never starts a server.
  it('says the port connects to servers and does not claim it starts one', () => {
    const entry = CORE_HOME.clojure!
    expect(entry.capabilities).not.toHaveProperty('servers')
    expect(entry.capabilities).toHaveProperty('connect', 'libtmux.core/open!')
    const labels = Object.values(resolveCoreHome('clojure', 'latest').capabilities).flat().map((row) => row.label)
    expect(labels).toContain(CAPABILITIES.connect.label)
    expect(labels.join('\n')).not.toMatch(/start|create/i)
    expect(coreDescription('clojure')).not.toMatch(/create servers/)
  })

  // Captures are plain data and failures are `ex-info` maps, not typed objects or exceptions.
  it('labels captures and errors as what Clojure offers', () => {
    const labels = Object.values(resolveCoreHome('clojure', 'latest').capabilities).flat().map((row) => row.label).join('\n')
    expect(labels).toContain('plain maps')
    expect(labels).toContain('ex-info')
    expect(labels).not.toMatch(/Typed (objects|errors)/)
  })
})
