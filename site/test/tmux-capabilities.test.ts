import { afterEach, describe, expect, it, vi } from 'vitest'
import { API_MODELS, referenceTarget } from '../src/lib/api-models'
import { capabilityPorts, commandRows, mapRows, portColumns, portRows, recordingPorts, releaseGroups, unrecordedPorts, workaroundMapRows } from '../src/lib/tmux-capabilities'
import { acrossPorts, requirement } from '../src/lib/tmux-capability-cells'
import { PORT_BY_SLUG } from '../src/lib/ports'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'
import { parseHtml } from './header-page'

async function page(port?: string) {
  const template = await loadAstroTemplate('components/tmux/CapabilitiesPage.astro', {
    real: ['components/tmux/CapabilityMatrix.astro', 'components/SectionHeading.astro'],
    modules: {
      '../../lib/api-models': { API_MODELS, referenceTarget },
      '../../lib/tmux-manual-data': { tmuxManual: () => ({ commands: [] }), tmuxManualUrl: () => '' },
    },
  })
  return parseHtml(await renderAstroTemplate(template, { props: { port } })).document
}

describe('capability pages', () => {
  it('reserves the GitHub icon on both source links in the initial HTML', async () => {
    // The shared table is generated and not kept, so it names its generator; a port names its own record.
    for (const [port, file] of [[undefined, 'scripts/gen-tmux-capabilities.mjs'], ['go', 'capabilities.json']] as const) {
      const document = await page(port)
      const source = document.querySelector(`a[href^="https://github.com/"][href$="/${file}"]`)
      expect(source?.getAttribute('data-external-link')).toBe('github.com')
    }
  })

  it('links each recorded cell to its own port and keeps the manual anchors on the map', async () => {
    const document = await page()
    expect(document.querySelector('.capability-section')).toBeNull()
    const cells = [...document.querySelectorAll('td .sr-only')].map((cell) => cell.textContent)
    expect(cells.some((text) => text?.includes('From tmux 3.4, refused before it'))).toBe(true)
    expect(cells.some((text) => text?.includes('Refused on tmux 3.4'))).toBe(true)
    expect(cells.join(' ')).not.toContain('release shown')
    const labels = [...document.querySelectorAll('.capability-text')].map((cell) => cell.textContent)
    expect(labels).toContain('Needs 3.7+')
    expect(labels).toContain('On 3.4')
    const rename = document.getElementById('buffer-rename')!
    expect(rename.querySelector('th .capability-text')?.textContent).toBe('Needs 3.4+')
    expect(rename.querySelectorAll('.capability-text')).toHaveLength(1)
    // Python's manifest records no buffer rename, and C++ files its set-buffer -n use under named
    // buffer deletion, so both rename cells are dashes; every other recording port links one.
    expect(rename.querySelectorAll('td a')).toHaveLength(recordingPorts().filter((slug) => slug !== 'py' && slug !== 'cxx').length)
    expect(rename.querySelector('td a[href*="/cxx/"]')).toBeNull()
    expect(rename.querySelector('td a[href*="/py/"]')).toBeNull()
    expect(document.body.textContent).toContain('A dash means the library lists no requirement')
    expect(cells).toContain('Not recorded')
    for (const row of [...mapRows(), ...workaroundMapRows()]) {
      expect(row).not.toHaveProperty('summary')
      const links = document.getElementById(row.anchor)?.querySelectorAll('td a')
      expect(links).toHaveLength(row.ports.length)
      row.ports.forEach((port, index) => {
        expect(links?.[index].getAttribute('href')).toContain(`/${port}/core/capabilities/#${row.anchor}`)
      })
    }
  })

  it('keeps different minimums in the columns they belong to', async () => {
    const template = await loadAstroTemplate('components/tmux/CapabilityMatrix.astro')
    const columns = portColumns().slice(0, 2)
    const cells = ['3.4', '3.7'].map((version) => ({ state: 'supported', text: `Needs ${version}+` }))
    const rows = [{ anchor: 'example', label: 'Example', ports: columns.map(({ key }) => key), cells }]
    const { document } = parseHtml(await renderAstroTemplate(template, { props: { caption: 'Releases', columns, rows } }))
    expect(document.querySelector('th .capability-text')).toBeNull()
    expect([...document.querySelectorAll('td .capability-text')].map((cell) => cell.textContent)).toEqual(['Needs 3.4+', 'Needs 3.7+'])
  })

  it('adds what a library asks of tmux beyond its oldest release', async () => {
    const lead = async (port: string) => [...(await page(port)).querySelectorAll('p')].map((p) => p.textContent).find((text) => text?.includes('requires tmux'))
    expect(await lead('php')).toBe('PHP requires tmux 3.3a or newer. It refuses development builds and release candidates.')
    expect(await lead('go')).toMatch(/or newer\.$/)
  })

  it('keeps the port’s own summaries on its detail page', async () => {
    const document = await page('go')
    expect(document.querySelectorAll('.capability-legend + .capability-matrix')).toHaveLength(2)
    for (const table of document.querySelectorAll('.capability-matrix table')) {
      const scroll = table.closest('[role="region"][tabindex="0"]')
      expect(scroll?.getAttribute('aria-label')).toBe(table.querySelector('caption')?.textContent)
    }
    expect(document.querySelector('a[href$="/capabilities.json"]')?.getAttribute('href')).toMatch(/^https:\/\/github\.com\/libtmux\/libtmux-go\/blob\/[0-9a-f]{40}\//)
    const { capabilities, workarounds } = portRows('go')
    const connection = document.querySelector('.capability-facts a[href$="/tmux-server-newsessionconnection/"] code')
    expect(connection?.textContent).toBe('tmux.Server.NewSessionConnection')
    expect(connection?.querySelectorAll('wbr')).toHaveLength(2)
    for (const row of [...capabilities, ...workarounds]) {
      const details = document.getElementById(row.anchor)?.closest('section')?.textContent
      expect(details).toContain(row.summary)
      if (row.available) expect(details).toContain(`tmux ${row.available}`)
    }
  })

  it('links every recorded method and error using the name a caller writes', async () => {
    for (const port of recordingPorts()) {
      const document = await page(port)
      const rows = portRows(port)
      const expected = [...rows.capabilities, ...rows.workarounds]
        .reduce((n, row) => n + row.apis.length + Number(Boolean(row.error)), Number(Boolean(rows.defaultError)))
      const links = [...document.querySelectorAll('.capability-facts dt')]
        .filter((term) => ['API', 'Error'].includes(term.textContent!))
        .flatMap((term) => [...term.nextElementSibling!.querySelectorAll('a[href]')])
      if (rows.defaultError) links.push(...document.querySelectorAll('#capabilities + p a[href]'))
      expect(links, port).toHaveLength(expected)
      for (const link of links) expect(link.getAttribute('href'), link.textContent!).toContain('/reference/')
      const names = links.map((link) => link.textContent)
      if (port === 'rs') {
        expect(names).toContain('libtmux::Error::UnsupportedCapability')
        expect(names.every((name) => !name?.includes('.'))).toBe(true)
      }
      if (port === 'ts') {
        expect(names).toEqual(expect.arrayContaining(['VersionTooLowError', 'Server.watch']))
        expect(names.join(' ')).not.toMatch(/\b(?:errors|server|pane)\./)
      }
    }
  })

  it('distinguishes missing manifests at the documented revision from empty ones', async () => {
    const document = await page()
    expect(document.body.textContent).toContain('Of the 21 libraries, 14 record a tmux version requirement or workaround')
    expect(document.body.textContent).toContain('Select a linked cell')
    expect(document.querySelector('a[href="#other-libraries"]')).not.toBeNull()
    expect(document.getElementById('other-libraries')?.textContent).toContain('Perl')
    expect(document.body.textContent).toMatch(/omit [^.]*Perl[^.]+documented revisions lack/)
    expect(document.body.textContent).not.toMatch(/omit [^.]*(Python|Swift|C\+\+)[^.]+documented revisions lack/)
    expect(document.body.textContent).toContain('Haskell lists no optional features')
    for (const port of ['Clojure', 'Scala', 'Kotlin', 'F#']) expect(document.body.textContent).toContain(port)
  })

  it('names the usual refusal once and keeps release-specific behavior beside its API', async () => {
    const document = await page('go')
    const text = document.body.textContent
    expect(text.match(/tmux\.VersionTooLowError/g)).toHaveLength(1)
    expect(text).not.toMatch(/Otherwise|On those/)
    const labels = [...document.querySelectorAll('dt')].map((dt) => dt.textContent)
    expect(labels).not.toContain('tmux')
    expect(labels).toContain('On tmux 3.4')
    expect(labels.some((label) => label?.startsWith('Before tmux'))).toBe(true)
    expect(document.querySelector('.capability-section')?.textContent).not.toContain('VersionTooLowError')
    expect(text).toContain('tmux.DegradeUnsupported')
    expect(text).toContain('capture-pane can omit -M')
    expect(text).toContain('run-shell can omit the extra arguments')
    expect(text).toContain('A typed call uses a library method')
    expect(releaseGroups('go').at(-1)?.label).toBe('3.8 and later')
    expect(text).toContain('Library-managed control clients')
    const floating = document.getElementById('floating-pane')?.closest('section')
    expect(floating?.textContent).toContain('tmux 3.7 and later')
    expect(document.getElementById('layout-json')?.closest('section')?.textContent).toContain('tmux 3.8 and later')
    expect(floating?.textContent).toContain('checks the version before sending new-pane')
    expect(floating?.querySelector('a[href$="/tmux-server-requireversion/"]')?.textContent).toBe('tmux.Server.RequireVersion')
  })

  it('explains the risks of a missing buffer on earlier tmux releases', () => {
    const { capabilities, workarounds } = portRows('rs')
    const rows = [...capabilities, ...workarounds]
    expect(rows.find((row) => row.anchor === 'buffer-delete-named')?.summary).toMatch(/Before (tmux )?3\.4, .*most recent buffer/)
    expect(rows.map((row) => row.summary).join(' ')).not.toMatch(/\bNested(?:,| below| without)/)
  })

  it('describes the different fallback actions in each library', () => {
    for (const port of ['go', 'rs', 'csharp']) {
      const fallbacks = portRows(port).capabilities.filter((row) => row.cells.some((cell) => cell.state === 'fallback'))
      expect(fallbacks.length).toBeGreaterThan(0)
      for (const row of fallbacks) expect(row.handling?.action).toContain(row.commands[0].command)
    }
  })

  it('keeps a different error by the feature it applies to and handles an empty manifest', async () => {
    const document = await page('ts')
    expect(document.body.textContent.match(/VersionTooLowError/g)).toHaveLength(1)
    expect(document.querySelector('.capability-section a[href$="/errors-tmuxtransporterror/"]')?.textContent).toBe('TmuxTransportError')
    expect((await page('haskell')).body.textContent).not.toContain('when it refuses a call')
  })
})

describe('a feature that works on exact releases', () => {
  it('is refused on every other release, on the port\'s page and on the map', async () => {
    const document = await page('php')
    const output = document.getElementById('pane-output')!.closest('section')!.textContent
    expect(output).toContain('tmux 3.7, 3.7a, 3.8')
    expect(output).not.toContain('and later')
    expect(output).toContain('On other tmux releases')
    const row = portRows('php').capabilities.find((entry) => entry.anchor === 'pane-output')!
    const states = Object.fromEntries(releaseGroups('php').flatMap((column, i) =>
      column.title.replace('tmux ', '').split(', ').map((release) => [release, row.cells[i].state])))
    expect([states['3.6b'], states['3.7'], states['3.7a'], states['3.7c'], states['3.8'], states['3.8a']])
      .toEqual(['refused', 'supported', 'supported', 'refused', 'supported', 'refused'])
    const column = portColumns().findIndex((entry) => entry.key === 'php')
    expect(mapRows().find((entry) => entry.anchor === 'pane-output')!.cells[column].text).toBe('Needs 3.7, 3.7a, 3.8')
  })
})

describe('a workaround', () => {
  it('says whether the library changes the command or corrects its result', () => {
    const action = (port: string, anchor: string) => portRows(port).workarounds.find((row) => row.anchor === anchor)?.handling?.action
    expect(action('php', 'workaround-split-window-percent-size')).toBe('The library sends the command in a form that works')
    expect(action('swift', 'workaround-break-pane-misnames-windows')).toBe('The library corrects the result after the command runs')
  })
})

describe('release phrases', () => {
  it('words a floor, an exception and a defective release', () => {
    expect(requirement({ since: '3.7' })).toBe('3.7 and later')
    expect(requirement({ since: '3.3a', except: ['3.4'] })).toBe('3.3a and later, not 3.4')
    expect(requirement({ since: '3.7', clientDaemonPairs: [['3.7', '3.7'], ['3.8', '3.8']] })).toBe('3.7, 3.8')
    expect(requirement({ releases: ['3.3a', '3.4'] })).toBe('Workaround for 3.3a, 3.4')
  })

  it('names the ports only where they disagree', () => {
    const name = (port: string) => port.toUpperCase()
    expect(acrossPorts([['go', 'A'], ['rs', 'A']], name)).toBe('A')
    expect(acrossPorts([['go', 'A'], ['rs', 'B'], ['ts', 'B']], name)).toBe('A (GO); B (RS, TS)')
  })
})

describe('the tables computed from the ports manifests', () => {
  it('draws every cell of a port from its columns, from the floor up', () => {
    for (const port of capabilityPorts()) {
      const columns = releaseGroups(port)
      const { capabilities, workarounds } = portRows(port)
      for (const row of [...capabilities, ...workarounds]) expect(row.cells, `${port} ${row.anchor}`).toHaveLength(columns.length)
    }
  })

  it('merges neighbouring releases only where no cell changes between them', () => {
    const port = recordingPorts()[0]
    const { capabilities, workarounds } = portRows(port)
    const rows = [...capabilities, ...workarounds]
    const columns = releaseGroups(port)
    for (let i = 1; i < columns.length; i++) {
      expect(rows.some((row) => row.cells[i].state !== row.cells[i - 1].state), `${columns[i - 1].label} and ${columns[i].label}`).toBe(true)
    }
  })

  it('compares ports in one column each, for the ports that record something', () => {
    const columns = portColumns()
    expect(columns.map((column) => column.key)).toEqual(recordingPorts())
    for (const row of mapRows()) expect(row.cells).toHaveLength(columns.length)
  })

  it('marks a workaround on the map as its port page does', () => {
    const states = (rows: { cells: { state: string }[] }[]) => new Set(rows.flatMap((row) => row.cells.map((cell) => cell.state)))
    const onPorts = states(recordingPorts().flatMap((port) => portRows(port).workarounds))
    for (const state of states(workaroundMapRows())) expect(state === 'absent' || onPorts.has(state), state).toBe(true)
  })

  it('lists a command only where a port names it', () => {
    const rows = commandRows('select-layout')
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      for (const port of row.ports) {
        const { capabilities, workarounds } = portRows(port)
        const gate = [...capabilities, ...workarounds].find((gate) => gate.anchor === row.anchor)
        expect(gate?.commands.map((command) => command.command)).toContain('select-layout')
      }
    }
    expect(commandRows('no-such-command')).toEqual([])
  })

  it('leaves out wrapper libraries and ports with a manifest of their own that is not documented', () => {
    const missing = unrecordedPorts()
    expect(missing).not.toContain('scala')
    for (const slug of missing) expect(PORT_BY_SLUG[slug].parentLibrary, slug).toBeUndefined()
    expect(missing.filter((slug) => capabilityPorts().includes(slug))).toEqual([])
  })
})

describe('a capability several ports claim under one id', () => {
  afterEach(() => {
    vi.doUnmock('../src/data/tmux-capabilities.json')
    vi.resetModules()
  })

  it('is one row with one label, and each port keeps the release its own method needs', async () => {
    const claim = (id: string, name: string, since: string, command: string) => ({
      id, name, summary: `${name}.`, since, handling: 'refuse', error: 'Error', apis: [], commands: [{ command }],
    })
    const manifest = (...capabilities: ReturnType<typeof claim>[]) => ({
      repo: 'libtmux/example', revision: '0'.repeat(40), floor: { minimum: '3.3a' }, capabilities, workarounds: [],
    })
    vi.resetModules()
    vi.doMock('../src/data/tmux-capabilities.json', () => ({ default: {
      tmux: { repo: 'tmux/tmux', releases: ['3.3a', '3.7', '3.8'] },
      ports: {
        // A published manifest can still carry the id Ruby used before the shared one.
        ruby: manifest(claim('owned-terminal-program', 'Owned terminal program', '3.7', 'new-session')),
        lua: manifest(claim('program-owned', 'Owned terminal programs', '3.3a', 'if-shell')),
        ts: manifest(
          claim('program-owned', 'Program runs', '3.8', 'wait-for'),
          claim('pane-exit-event', 'Pane waits', '3.8', 'wait-for'),
          claim('native-events', 'Native event waits', '3.8', 'wait-for'),
        ),
        go: manifest(claim('program-argv', 'Program argv', '3.3a', 'new-window'), claim('program-owned', 'Owned program lifetime', '3.8', 'wait-for')),
      },
    } }))
    const shared = await import('../src/lib/tmux-capabilities')
    expect(shared.mapRows().map((row) => [row.anchor, row.label, row.ports.join()])).toEqual([
      ['owned-terminal-program', 'Run a program in a library-managed terminal', 'ruby'],
      ['program-owned', 'Library-managed programs', 'lua,ts,go'],
      ['pane-exit-event', 'Pane exit events', 'ts'],
      ['native-events', 'Native event waits', 'ts'],
      ['program-argv', 'Literal program arguments', 'go'],
    ])
    const owned = shared.mapRows().find((row) => row.anchor === 'program-owned')!
    expect(shared.portColumns().map((column) => column.key)).toEqual(['ruby', 'lua', 'ts', 'go'])
    expect(owned.cells.map((cell) => cell.text)).toEqual([undefined, 'Needs 3.3a+', 'Needs 3.8+', 'Needs 3.8+'])
    expect(owned.requirement).toBe('3.3a and later (Lua); 3.8 and later (TypeScript, Go)')
    // A command's page lists the ports whose method sends it, so Lua's `if-shell` method is not on `wait-for`'s.
    expect(shared.commandRows('wait-for').map((row) => [row.label, row.requirement, row.ports.join()])).toEqual([
      ['Library-managed programs', '3.8 and later', 'ts,go'],
      ['Pane exit events', '3.8 and later', 'ts'],
      ['Native event waits', '3.8 and later', 'ts'],
    ])
    for (const port of owned.ports) {
      expect(shared.portRows(port).capabilities.find((row) => row.anchor === owned.anchor)?.label, port).toBe(owned.label)
    }
  })
})
