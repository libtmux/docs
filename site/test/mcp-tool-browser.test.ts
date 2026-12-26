import { readFileSync } from 'node:fs'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { Window } from 'happy-dom'
import { createComponent, render } from 'astro/compiler-runtime'
vi.mock('astro:content', () => ({ getCollection: vi.fn(async () => []) }))
/* No port ships a server without toolsets today, so a test that needs one strips a port's metadata here. */
const untiered = vi.hoisted(() => new Set<string>())
vi.mock('../src/lib/mcp-showcase', async (original) => {
  const real = await original<typeof import('../src/lib/mcp-showcase')>()
  return {
    ...real,
    mcpToolFacts: async (port: string) => {
      const facts = await real.mcpToolFacts(port)
      if (!untiered.has(port)) return facts
      const tools = (await real.protocolSnapshot(port))!.protocol.tools
      return { ...facts, capabilities: new Map(tools.map((tool) => [tool.name, real.toolCapability({ ...tool, _meta: undefined })])) }
    },
  }
})
import { loadAstroTemplate, renderAstroTemplate, withoutScope } from './astro-templates'
import { API_MODELS } from '../src/lib/api-models'
import { MCP_REFERENCE, mcpObjects, mcpWraps, type McpSection } from '../src/lib/mcp-reference'
import { TIERS, mcpToolFacts, toolCapability } from '../src/lib/mcp-showcase'

/**
 * The MCP tool browser (tools index and tool pages, `components/mcp/ProtocolReference.astro`): a tier on every
 * tool and a filter by tier, the capability row beside the annotations, and a link to the library call a tool
 * wraps. A server that names no toolset (synthesized in these tests) gets none of these, and no port's annotations are changed.
 */
const options = {
  real: [
    'layouts/DocsLayout.astro', 'components/docs/Sidebar.astro', 'components/docs/SidebarSection.astro', 'components/docs/SidebarLink.astro',
    'components/docs/DocumentationNavigationButtons.astro', 'components/PageToolbar.astro', 'components/api/ApiBadge.astro', 'components/api/BadgeTab.astro', 'components/api/SymbolName.astro',
  ],
  stubs: {
    'layouts/BaseLayout.astro': '<slot name="context" /><slot />',
    'components/docs/DocumentationContext.astro': '<slot name="navigation" />',
  },
  modules: { 'astro-expressive-code/components': { Code: createComponent(() => render`<pre></pre>`) } },
}

let template: Awaited<ReturnType<typeof loadAstroTemplate>>
beforeAll(async () => { template = await loadAstroTemplate('components/mcp/ProtocolReference.astro', options) })

async function page(port: string, section: McpSection, toolName?: string) {
  const object = toolName ? mcpObjects(port).find((entry) => entry.name === toolName)! : undefined
  const window = new Window()
  window.document.body.innerHTML = withoutScope(await renderAstroTemplate(template, { url: `https://libtmux.org/${port}/next/${object?.path ?? `mcp/${section}`}/`, props: { port, version: 'pr-12', section, itemSlug: object?.slug } }))
  return window.document as unknown as Document
}

afterEach(() => untiered.clear())

describe('the tools index', () => {
  it('shows each tool\'s tier as a square badge on its card and filters by tier with radio buttons that work without script', async () => {
    const document = await page('go', 'tools')
    const cards = [...document.querySelectorAll<HTMLElement>('.mcp-tool-card')]
    const { capabilities } = await mcpToolFacts('go')
    expect(cards).toHaveLength(mcpObjects('go').filter((entry) => entry.kind === 'tool').length)
    for (const card of cards) {
      const name = card.id.replace(/^mcp\.tool\./, '')
      const tier = capabilities.get(name)!.toolset!
      expect(card.dataset.tier, name).toBe(tier)
      expect(card.querySelector(`.mcp-tool-card__tier.mcp-tier--${tier}`)?.textContent, name).toBe(TIERS.find((entry) => entry.id === tier)!.label)
    }
    const filter = document.querySelector('[data-mcp-tier-filter]')!
    const radios = [...filter.querySelectorAll<HTMLInputElement>('input[type="radio"][name="tier"]')]
    expect(radios.map((radio) => radio.value)).toEqual(['all', ...TIERS.map((tier) => tier.id)])
    expect(radios.filter((radio) => radio.checked).map((radio) => radio.value), 'all tools until a tier is chosen').toEqual(['all'])
    const counts = radios.map((radio) => Number(radio.parentElement!.querySelector('small')!.textContent))
    expect(counts[0]).toBe(cards.length)
    expect(counts.slice(1).reduce((sum, n) => sum + n, 0), 'each tool is in one tier').toBe(cards.length)
    expect(filter.getAttribute('role')).toBe('group')
    expect(filter.closest('[data-pagefind-ignore]'), 'out of search').not.toBeNull()
  })

  it('gives each group a count for each tier it holds, so a filtered group counts its own', async () => {
    const document = await page('go', 'tools')
    for (const group of document.querySelectorAll('.mcp-group')) {
      const total = Number(group.querySelector('[data-count="all"]')!.textContent!.split(' ')[0])
      const tiers = [...group.querySelectorAll('.mcp-count:not([data-count="all"])')]
      expect(tiers.reduce((sum, count) => sum + Number(count.textContent!.split(' ')[0]), 0)).toBe(total)
      expect(group.querySelectorAll('.mcp-tool-card')).toHaveLength(total)
    }
  })

  it('opens each card on what the tool does, which the safety class its description opens with is not', async () => {
    const document = await page('go', 'tools')
    const card = [...document.querySelectorAll('.mcp-tool-card')].find((entry) => entry.querySelector('.api-index-card__link')!.textContent!.includes('capture_pane'))!
    expect(card.textContent).toContain('Returns bounded pane content and a cursor.')
    expect(card.textContent, 'the capability opener stays on the tool\'s page').not.toContain('accepts no client-supplied executable input')
  })

  it.each(['ruby'])('shows %s, whose server names no toolset, with no tier, no filter and no guessed tier', async (port) => {
    untiered.add(port)
    expect((await mcpToolFacts(port)).capabilities.size).toBeGreaterThan(0)
    const document = await page(port, 'tools')
    expect(document.querySelector('[data-mcp-tier-filter], .mcp-tool-card__tier, [data-tier]')).toBeNull()
  })

  it.each(['ruby'])('shows no tier control, label or count on the %s tools index', async (port) => {
    untiered.add(port)
    const document = await page(port, 'tools')
    expect(document.querySelectorAll('.mcp-tool-card')).toHaveLength(mcpObjects(port).filter((entry) => entry.kind === 'tool').length)
    expect(document.querySelector('[data-mcp-tier-filter], input[name="tier"], .mcp-tier, .mcp-count:not([data-count="all"])')).toBeNull()
    expect(document.body.textContent).not.toMatch(/\bTier\b|\b(?:Inspect|Manage|Execute|Teardown)\b/)
  })

  it('gives every julia tool its tier and counts each tier in the filter', async () => {
    const { capabilities } = await mcpToolFacts('julia')
    const document = await page('julia', 'tools')
    const cards = [...document.querySelectorAll<HTMLElement>('.mcp-tool-card')]
    expect(cards).toHaveLength(mcpObjects('julia').filter((entry) => entry.kind === 'tool').length)
    for (const card of cards) {
      const name = card.id.replace(/^mcp\.tool\./, '')
      expect(card.dataset.tier, name).toBe(capabilities.get(name)!.toolset)
      expect(card.dataset.tier, name).toBeTruthy()
    }
    const counts = [...document.querySelectorAll<HTMLInputElement>('[data-mcp-tier-filter] input[name="tier"]')].map((radio) => Number(radio.parentElement!.querySelector('small')!.textContent))
    expect(counts[0]).toBe(cards.length)
    expect(counts.slice(1).reduce((sum, n) => sum + n, 0), 'each tool is in one tier').toBe(cards.length)
  })

  it('has a stylesheet that filters on each tier, hides the groups left empty, and shows the chosen tier\'s counts', () => {
    const source = readFileSync(new URL('../src/components/mcp/ProtocolReference.astro', import.meta.url), 'utf8')
    const lacking = (css: string) => TIERS.filter(({ id }) => ![
      `:has(input[name='tier'][value='${id}']:checked) .mcp-tool-card:not([data-tier='${id}'])`,
      `.mcp-group:not(:has(.mcp-tool-card[data-tier='${id}']))`,
      `:has(input[name='tier'][value='${id}']:checked) .mcp-count[data-count='${id}']`,
      `:has(input[name='tier'][value='${id}']:checked) .mcp-count[data-count='all']`,
    ].every((rule) => css.includes(rule))).map(({ id }) => id)
    expect(lacking(source)).toEqual([])
    // Control: a stylesheet without one tier's rules is the one this check reports.
    expect(lacking(source.replaceAll("[value='manage']", "[value='other']"))).toEqual(['manage'])
  })
})

describe('a tool page', () => {
  it('shows the tier beside the kind and links it to the index on that tier', async () => {
    const document = await page('go', 'tools', 'capture_pane')
    const badge = document.querySelector<HTMLAnchorElement>('.gp-sphinx-api-layout-right .mcp-tier')!
    expect(badge.textContent).toBe('Inspect')
    expect(badge.getAttribute('href')).toBe('/pr-go-12/mcp/tools/?tier=inspect')
    expect(badge.classList.contains('mcp-tier--inspect')).toBe(true)
  })

  it('puts the capability row beside the annotations, with the toolset, process reach and tmux effects the server states', async () => {
    const document = await page('go', 'tools', 'send_keys')
    const capability = document.querySelector('[data-mcp-capability]')!
    expect(capability.closest('section')!.querySelector('.mcp-safety')!.children).toHaveLength(2)
    const rows = Object.fromEntries([...capability.querySelectorAll('dt')].map((term) => [term.textContent, term.nextElementSibling!.textContent!.replace(/\s+/g, ' ').trim()]))
    expect(rows['Toolset']).toMatch(/^Execute/)
    expect(rows['Process reach']).toBe('pane-input')
    expect(rows['tmux effects']).toBe('observe change')
    expect(document.querySelector('.mcp-safety__column:not([data-mcp-capability]) h3')!.textContent).toBe('Advertised by the server')
  })

  it('says the annotations cannot tell tools apart where every tool of the port advertises the same ones, and does not elsewhere', async () => {
    const same = (port: string) => new Set(mcpObjects(port).filter((entry) => entry.kind === 'tool').map((entry) => JSON.stringify(Object.entries(entry.tool!.annotations ?? {}).filter(([name]) => name !== 'title').sort(([a], [b]) => a.localeCompare(b))))).size === 1
    for (const port of ['go', 'rs']) {
      const note = (await page(port, 'tools', 'capture_pane')).querySelector('.mcp-safety__note')!.textContent!
      expect(/cannot tell tools apart/.test(note), `${port} advertises ${same(port) ? 'the same' : 'different'} annotations`).toBe(same(port))
    }
  })

  it('shows each port\'s annotations as the port advertises them', async () => {
    for (const port of ['go', 'rs', 'ts']) {
      const tool = mcpObjects(port).find((entry) => entry.name === 'capture_pane')!.tool!
      const document = await page(port, 'tools', 'capture_pane')
      const shown = Object.fromEntries([...document.querySelectorAll('.mcp-safety__column:not([data-mcp-capability]) dt')].map((term) => [term.textContent, JSON.parse(term.nextElementSibling!.textContent!)]))
      expect(shown, port).toEqual(tool.annotations)
    }
  })

  it('shows Python\'s toolset alone, because libtmux-mcp states no process reach or tmux effects for a tool', async () => {
    for (const [name, tier] of [['list_panes', 'Inspect'], ['send_keys', 'Execute']]) {
      const capability = (await page('py', 'tools', name)).querySelector('[data-mcp-capability]')!
      expect([...capability.querySelectorAll('dt')].map((term) => term.textContent), name).toEqual(['Toolset'])
      expect(capability.querySelector('dd')!.textContent, name).toMatch(new RegExp(`^${tier}`))
    }
    // Control: a server that states them gets the rows, so their absence here is the metadata's.
    const rows = [...(await page('go', 'tools', 'send_keys')).querySelectorAll('[data-mcp-capability] dt')].map((term) => term.textContent)
    expect(rows).toEqual(expect.arrayContaining(['Toolset', 'Process reach', 'tmux effects']))
  })

  it.each(['ruby'])('shows no tier, toolset or capability row on any %s tool page', async (port) => {
    untiered.add(port)
    for (const { name } of mcpObjects(port).filter((entry) => entry.kind === 'tool')) {
      const document = await page(port, 'tools', name)
      expect(document.querySelector('[data-mcp-capability], .mcp-tier, [data-tier]'), name).toBeNull()
      expect([...document.querySelectorAll('dt')].map((term) => term.textContent), name).not.toContain('Toolset')
    }
  })

  it('shows the tier and toolset on every julia tool page', async () => {
    const { capabilities } = await mcpToolFacts('julia')
    for (const { name } of mcpObjects('julia').filter((entry) => entry.kind === 'tool')) {
      const tier = capabilities.get(name)!.toolset!
      const document = await page('julia', 'tools', name)
      expect(document.querySelector('.gp-sphinx-api-layout-right .mcp-tier')?.textContent, name).toBe(TIERS.find((entry) => entry.id === tier)!.label)
      expect([...document.querySelectorAll('[data-mcp-capability] dt')].map((term) => term.textContent), name).toContain('Toolset')
    }
  })

  it('has no Wraps row for a tool with no recorded call', async () => {
    const batch = await page('go', 'tools', 'call_read_tools_batch')
    expect([...batch.querySelectorAll('dt')].map((term) => term.textContent)).not.toContain('Wraps')
  })
})

describe('the library call a tool wraps', () => {
  it('links the call and cites the line of the server that makes it', async () => {
    const document = await page('go', 'tools', 'capture_pane')
    const term = [...document.querySelectorAll('dt')].find((entry) => entry.textContent === 'Wraps')!
    const [call, source] = [...term.nextElementSibling!.querySelectorAll('a')]
    expect([call!.querySelector('.api-symbol-link__name')!.textContent, call!.getAttribute('href')]).toEqual(['tmux.Pane.Capture', '/pr-go-12/reference/tmux-pane-capture/'])
    // A linked API name leads with its kind's mark and has no chip of its own (record 0025): the markup a tool link and a declaration index row use.
    const mark = call!.querySelector(':scope > .api-link-kind')!
    expect(mark.getAttribute('data-api-kind')).toBe('method')
    expect(mark.nextElementSibling!.className).toBe('api-symbol-link__name')
    expect(call!.querySelector('.api-literal--link, .api-mention--chip')).toBeNull()
    expect(source!.getAttribute('href')).toBe('https://github.com/libtmux/libtmux-go/blob/3d8b11604468cec07c029775e6cdc8126161bd6d/mcp/capture_tools.go#L67')
  })

  it('records only calls that are in the port\'s API model, for tools the port registers', () => {
    const data = JSON.parse(readFileSync(new URL('../src/data/mcp-wraps.json', import.meta.url), 'utf8')) as Record<string, { repo: string; revision: string; tools: Record<string, { call: string; source: string }> }>
    for (const [port, entry] of Object.entries(data)) {
      expect(MCP_REFERENCE[port]!.revision, `${port}: recorded at the documented revision`).toBe(entry.revision)
      expect(MCP_REFERENCE[port]!.repo, `${port}: recorded in the documented repository`).toBe(entry.repo)
      for (const [tool, wrapped] of Object.entries(entry.tools)) {
        expect(mcpObjects(port).some((object) => object.name === tool), `${port} ${tool} is registered`).toBe(true)
        expect(API_MODELS[port]!.symbols.some((symbol) => (symbol.publicId ?? symbol.id) === wrapped.call), `${port} ${tool} wraps ${wrapped.call}`).toBe(true)
        expect(wrapped.source).toMatch(/^[\w./-]+:[1-9]\d*$/)
        expect(mcpWraps(port, tool)).toMatchObject({ call: wrapped.call })
      }
    }
  })

  it('has a control: a call the model lacks is reported', () => {
    expect(API_MODELS['go']!.symbols.some((symbol) => (symbol.publicId ?? symbol.id) === 'tmux.Pane.NoSuchCall')).toBe(false)
  })
})

describe('the source the reference configuration names', () => {
  const sourceLine = async (port: string, section: McpSection = 'tools') => {
    const document = await page(port, section)
    return [...document.querySelectorAll('details p')].find((paragraph) => paragraph.textContent!.startsWith('Source:'))!
  }
  // C#'s API model follows the release libtmux-powershell pins; its MCP catalog is read at C#'s newest release.
  const data = (path: string) => JSON.parse(readFileSync(new URL(`../src/data/${path}`, import.meta.url), 'utf8'))
  const csharp = {
    model: (data('api/csharp.json').sources as { product: string; revision: string }[]).find((source) => source.product === 'mcp')!.revision,
    catalog: data('mcp-protocol/csharp.json').revision as string,
  }

  it('is the release the C# catalog was recorded from, and says that each tool page links its source and Wraps line at the API model\'s revision', async () => {
    expect(csharp.catalog, 'C#\'s catalog and API model now name one revision: cover the second sentence with a port whose two differ, or remove it').not.toBe(csharp.model)
    expect(MCP_REFERENCE.csharp).toMatchObject({ revision: csharp.model, extractedRevision: csharp.catalog })
    const line = await sourceLine('csharp')
    const [catalog, model] = [...line.querySelectorAll('a')]
    expect(catalog!.getAttribute('href')).toBe(`https://github.com/libtmux/libtmux-dotnet/tree/${csharp.catalog}`)
    expect(line.textContent).toBe(`Source: libtmux/libtmux-dotnet@${csharp.catalog.slice(0, 12)}. Each tool page's source link and, where it has one, its Wraps line are at libtmux/libtmux-dotnet@${csharp.model.slice(0, 12)}, the revision the language API reference documents.`)
    expect(model!.getAttribute('href')).toBe(`https://github.com/libtmux/libtmux-dotnet/tree/${csharp.model}`)
    const tool = (await page('csharp', 'tools', 'list_sessions')).querySelector('a.api-source-anchor')!
    expect(tool.getAttribute('href')).toMatch(new RegExp(`^https://github\\.com/libtmux/libtmux-dotnet/blob/${csharp.model}/`))
    const call = mcpWraps('csharp', 'split_window')!
    const wraps = [...(await page('csharp', 'tools', 'split_window')).querySelectorAll('.mcp-method-description a')]
    expect(wraps.map((link) => link.getAttribute('href'))).toEqual([`https://github.com/libtmux/libtmux-dotnet/blob/${csharp.model}/${call.source.replace(/:(\d+)$/, '#L$1')}`])
  })

  it('names only the catalog\'s revision on the C# resources and prompts pages, which have no tool links', async () => {
    for (const section of ['resources', 'prompts'] as const) {
      const line = await sourceLine('csharp', section)
      expect(line.querySelectorAll('a'), section).toHaveLength(1)
      expect(line.textContent, section).toBe(`Source: libtmux/libtmux-dotnet@${csharp.catalog.slice(0, 12)}.`)
    }
  })

  it('is the one revision of a port whose catalog and registration links agree, with no second revision named', async () => {
    const reference = MCP_REFERENCE.go!
    expect(reference.extractedRevision).toBe(reference.revision)
    const line = await sourceLine('go')
    expect(line.querySelectorAll('a')).toHaveLength(1)
    expect(line.querySelector('a')!.getAttribute('href')).toBe(`https://github.com/libtmux/libtmux-go/tree/${reference.revision}`)
    expect(line.textContent).toBe(`Source: libtmux/libtmux-go@${reference.revision.slice(0, 12)}.`)
  })
})

describe('the capability a tool\'s metadata states', () => {
  it('reads the toolset from either server\'s metadata, and nothing for one that states none', () => {
    const meta = { 'com.git-pull.libtmux-mcp/capability': { toolset: 'manage', processReach: 'none', tmuxEffects: ['change'] } }
    expect(toolCapability({ _meta: meta })).toEqual({ toolset: 'manage', processReach: 'none', tmuxEffects: ['change'] })
    expect(toolCapability({ _meta: { fastmcp: { tags: ['teardown'] } } })).toEqual({ toolset: 'teardown' })
    expect(toolCapability({})).toEqual({})
  })
})

describe('one product banner', () => {
  const css = readFileSync(new URL('../src/components/ProductNotice.astro', import.meta.url), 'utf8')
  const rule = (id: string) => new RegExp(`\\.prerelease-notice\\[data-prerelease-notice\\]:has\\(~ \\.product-notice\\[data-product-notice='${id}'\\]\\)`)

  it.each(['mcp-concept', 'workspace-concept', 'mcp-in-development'])('keeps the site\'s release bar hidden for a %s notice even after dismissal', (id) => {
    expect(css).toMatch(rule(id))
    expect(css).not.toContain(`html:not([data-product-notice-dismissed~='${id}'])`)
    // Control: the rule names one status, so a note that says something else keeps the release bar above it.
    expect(css.replaceAll(id, 'mcp-unknown')).not.toMatch(rule(id))
  })
})
