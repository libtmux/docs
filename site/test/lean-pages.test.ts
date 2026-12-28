import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { decodeHTMLAttribute } from 'entities'
import { parse } from 'smol-toml'
import { describe, expect, it } from 'vitest'
import { sourceHistory } from '../../scripts/source-commits.mjs'
import reference from '../src/data/api/lean.json'
import examples from '../src/data/home-examples.json'
import guides from '../src/data/port-guides/lean.json'
import { sourceGuidesFor } from '../src/lib/port-documentation'
import { LEAN_REVISION } from '../src/lib/lean-revisions'
import { portTree } from '../src/lib/ports'
import { boostExactMembers } from '../src/lib/search-rank'
import { buildIndex } from './search-fixture'
import { ASSEMBLY_ROOT, ASSEMBLY_RUNNING, PREVIEW_PREFIX, SITE_BUILT } from './site-root'

// A port build has its own tree, and no site index. A preview of the whole site
// mounts the port's tree under the preview's root instead.
const selected = process.env.LIBTMUX_DOCS_PORT === 'lean' && !!process.env.LIBTMUX_DOCS_SOURCE_SHA
const tree = portTree('lean', selected ? process.env.LIBTMUX_DOCS_VERSION! : 'latest')
const read = (file: string) => readFileSync(join(ASSEMBLY_ROOT, tree, file), 'utf8')
const base = `${PREVIEW_PREFIX}/${tree}`
const address = process.env.LIBTMUX_DOCS_SITE || 'https://libtmux.org'
// A published build cites each file at the last commit that changed it, and installs the last one that changed the port.
const history = selected && existsSync(join(ASSEMBLY_ROOT, tree, 'build-provenance.json'))
  ? sourceHistory(process.env.LIBTMUX_DOCS_CHECKOUT_LEAN!) : undefined
const cited = (file: string) => history ? history.changed(LEAN_REVISION, file) : LEAN_REVISION
// The port's guides cite the manual of the compiler it builds with.
const lean = reference.nativeProvenance.exporter.compiler

/** Read the value a reader copies. The code frame encodes LF as DEL. */
function copied(file: string) {
  return Array.from(read(file).matchAll(/data-code="([^"]*)"/g),
    (match) => decodeHTMLAttribute(match[1]!).replaceAll('\x7f', '\n'))
}

describe.runIf(SITE_BUILT || (selected && !ASSEMBLY_RUNNING && process.env.LIBTMUX_DOCS_TEST_SOURCE_ONLY !== '1'))('Lean publication', () => {
  it('offers the tested Lake dependency and every file of the linked-pane program', () => {
    // The release picker otherwise offers a second copy of the same
    // dependency and describes a registry release that does not exist.
    expect(read('index.html').match(/<button\b[^>]*\bdata-pkg-channel=/g)).toBeNull()
    const landing = copied('index.html')
    const guide = copied('guides/getting-started/index.html')
    const rev = history ? landing.join('\n').match(/^rev = "([a-f0-9]{40})"$/m)?.[1] : LEAN_REVISION
    if (history) expect(history.port(rev!), 'a commit with every change to the library').toBe(history.port(LEAN_REVISION))
    const dependency = { name: 'libtmux', git: 'https://github.com/libtmux/libtmux-lean.git', rev }
    for (const blocks of [landing, guide]) {
      const snippets = blocks.filter((code) => code.includes('[[require]]'))
      expect(snippets).toHaveLength(1)
      expect(parse(snippets[0]!).require).toEqual([dependency])
      expect(snippets[0]!.match(/^rev = .+$/gm)).toEqual([`rev = "${rev}"`])
    }
    expect(read('guides/getting-started/index.md')).toContain(guide.find((code) => code.includes('[[require]]'))!)
    for (const file of examples.lean.files) expect(landing, file.name).toContain(file.code.replace(/\n$/, ''))
    expect(landing).toContain(examples.lean.expectedOutput.trimEnd())
  })

  it('offers every guide program and its own output in copy order and in Markdown', () => {
    // A syntactically valid output block can still be attached to the wrong program.
    const seen = new Set<string>()
    let copies = 0
    for (const { sourcePath, route } of sourceGuidesFor('lean')) {
      const source = guides.guides.find(({ path }) => path === sourcePath)!.content
      const blocks = copied(`${route}/index.html`)
      const markdown = read(`${route}/index.md`)
      let nextBlock = 0
      let nextFence = 0
      for (const [, name, example] of source.matchAll(/<!-- example (Examples\/\w+\.(?:lean|expected)) -->\n```(?:lean|text)\n([\s\S]*?)\n```/g)) {
        copies++
        seen.add(name!)
        const index = blocks.indexOf(example!, nextBlock)
        const fence = markdown.indexOf('\n' + example + '\n```', nextFence)
        expect.soft(index, `${name} in ${route} copy buttons`).toBeGreaterThanOrEqual(nextBlock)
        expect.soft(fence, `${name} in ${route} Markdown`).toBeGreaterThanOrEqual(nextFence)
        nextBlock = index + 1
        nextFence = fence + 1
      }
    }
    // Eleven programs have expected output files. Three appear again in the README.
    expect(seen.size).toBe(22)
    expect(copies).toBe(28)
  })

  it('links each guide to the declaration it uses, including similarly named report fields', () => {
    const cases = {
      architecture: ['ScopeReport', 'Selection.first?', 'Selection.one', 'Selection.one?', 'Selection.noneMatch', 'TooMany.count'],
      cancel: ['Failure.stage', 'Failure.uncertain', 'ScopeReport.body', 'ScopeReport.cleanup', 'ScopeReport.result'],
      commands: [
        'Percent.checked', 'Cells.checked', 'Plan.run', 'Connection.applyTo', 'PlanReport.current',
        'PlanReport.results', 'PlanReport.failure?', 'OnFailure.continueBatch', 'Connection.splitAndSend',
        'Connection.newWindow',
      ],
      'getting-started': [
        'Snapshot', 'Connection.onePaneRef', 'Plan', 'Connection.applyTo', 'Query.panes',
        'Connection.supports', 'Control.Delivery.bytes',
      ],
      control: [
        'Control.Delivery.events', 'Control.Delivery.bytes', 'Control.Delivery.snapshots', 'Control.Report.result',
        'Control.nextEvent', 'Control.nextOutput', 'Control.nextSnapshot',
      ],
      layouts: ['Connection.windowLayout'],
      projections: ['ConnectOptions.executable'],
      queries: [
        'Selection.filter', 'Query.fetch', 'Query.evaluate', 'Selection.matching', 'Query.encode', 'Query.decodePanes',
        'PanePred.sessions', 'PanePred.clients', 'Quantifier.noneMatch', 'PanePred.textPrefix', 'PanePred.natAtLeast',
        'Pred.eval_normalize', 'Selection.matching_normalize',
      ],
    }
    for (const [guide, names] of Object.entries(cases)) {
      const html = read(`guides/${guide}/index.html`)
      const md = read(`guides/${guide}/index.md`)
      for (const name of names) {
        const { slug } = reference.symbols.find((s) => s.id === `Tmux.${name}`)!
        const route = `reference/${slug}/`
        const link = html.split(`href="../../${route}"`)[1]?.split('</a>')[0]
        expect.soft(link?.replaceAll('<wbr>', '').includes(`<code>${name}</code>`), `${guide} → ${name}`).toBe(true)
        const destination = `${address}${base}${route}`
        expect.soft(md.includes('[`' + name + '`](' + destination + ')'), `${guide}.md → ${name}`).toBe(true)
        // The layout recovery step needs the connection method again.
        // Format and Control also declare a windowLayout.
        if (name === 'Connection.windowLayout') {
          expect.soft(html.split(`href="../../${route}"`).length - 1).toBeGreaterThanOrEqual(2)
          expect.soft(md.split('[`' + name + '`](' + destination + ')').length - 1).toBeGreaterThanOrEqual(2)
        }
      }
    }
  })

  it('lets narrow screens wrap a Lean link between components without splitting an identifier', () => {
    // At 320px the last letter in each of these names was left on a line by itself.
    const control = read('guides/control/index.html')
    const related = control.split('data-page-end-group="apis"')[1]?.split('</section>')[0] ?? ''
    expect(control.includes('Control<wbr>.Delivery<wbr>.snapshots')).toBe(true)
    expect(control.includes('Connection<wbr>.with<wbr>Control<wbr>Report')).toBe(true)
    expect(related.includes('Tmux<wbr>.Connection<wbr>.with<wbr>Control</code>')).toBe(true)
    // The reader can copy the name without the period at the end of the sentence.
    const start = read('guides/getting-started/index.html')
    expect(start.includes('Pin<wbr>Policy<wbr>.fallback<wbr>Direct</code></span></a>.')).toBe(true)
    const compatibility = read('guides/compatibility/index.html')
    expect(compatibility.includes('Tmux<wbr>.Connection<wbr>.create<wbr>Session')).toBe(true)
    const md = read('guides/control/index.md')
    expect(md.includes('`Control.Delivery.snapshots`')).toBe(true)
    expect(md.includes('<wbr>')).toBe(false)
  })

  it('lists compatibility calls separately so commas cannot wrap onto an empty line', () => {
    const html = read('guides/compatibility/index.html')
    const md = read('guides/compatibility/index.md')
    for (const name of ['withControl', 'withControlReport', 'createSession', 'renameWindow']) {
      const id = `Tmux.Connection.${name}`
      const { slug } = reference.symbols.find((s) => s.id === id)!
      const route = `reference/${slug}/`
      const item = html.split(`<li><a href="../../${route}"`)[1]?.split('</li>')[0]
      expect.soft(item?.trimEnd().endsWith('</a>'), id).toBe(true)
      const link = '[`' + id + '`](' + address + base + route + ')'
      expect.soft(md.split('\n').some((line) => line.trim() === '- ' + link), id).toBe(true)
    }
  })

  it('keeps Except results and downstream project files out of the library reference', () => {
    for (const ext of ['html', 'md']) {
      const architecture = read(`guides/architecture/index.${ext}`)
      const cancel = read(`guides/cancel/index.${ext}`)
      const install = read(`guides/getting-started/index.${ext}`)
      const result = ext === 'html' ? '<code>.ok (some row)</code>' : '`.ok (some row)`'
      expect.soft(architecture.includes(result)).toBe(true)
      expect.soft(architecture.includes('/reference/tmux-control-block-ok/')).toBe(false)
      for (const guide of [architecture, cancel]) expect.soft(guide.includes('/reference/tmux-control-report')).toBe(false)
      // Main.lean belongs to the reader's Lake project. Tests/Main.lean runs the library suite.
      expect.soft(install.includes(`https://github.com/leanprover/lean4/blob/v${lean}/src/lake/Lake/CLI/Init.lean#L50-L53`)).toBe(true)
      expect.soft(install.includes('/Tests/Main.lean')).toBe(false)
      const manual = `https://lean-lang.org/doc/reference/${lean}/Build-Tools-and-Distribution/`
      for (const [file, definition] of [
        ['lakefile.toml', 'Lake/#--tech-term-package-configuration'],
        ['lean-toolchain', 'Managing-Toolchains-with-Elan/#--tech-term-toolchain-file'],
        ['lake-manifest.json', 'Lake/#--tech-term-manifest'],
      ] as const) {
        expect.soft(install.match(/\/blob\/[a-f0-9]{40}\/[^"#?\s)]+/g)?.map((link) => link.slice(47)) ?? [], file).not.toContain(file)
        expect.soft(install.includes(manual + definition), file).toBe(true)
      }
    }
  })

  it('connects the proof guide, its assumptions and the command theorem in both directions', () => {
    const guide = read('guides/proofs/index.html')
    const theorem = reference.symbols.find((s) => s.id === 'Tmux.Command.argv_roundTrip')!
    const owner = read(`reference/${theorem.slug}/index.html`)
    expect(owner.includes(`href="${base}guides/proofs/"`)).toBe(true)
    expect(guide.includes(`href="../../reference/${theorem.slug}/"`)).toBe(true)
    const manual = `https://lean-lang.org/doc/reference/${lean}/`
    for (const page of ['The-Type-System/Propositions/#propext', 'Axioms/#standard-axioms', 'The-Type-System/Quotients/#Quot___sound']) {
      expect(guide.includes(`href="${manual}${page}"`), page).toBe(true)
    }
    const projection = read('guides/projections/index.html')
    expect(projection.includes(`href="${manual}Basic-Types/Tuples/#Prod___mk"`)).toBe(true)
  })

  /** Index the same HTML and route the search panel receives after publication. */
  function page(slug: string) {
    return { url: `${base}reference/${slug}/`, html: read(`reference/${slug}/index.html`) }
  }

  it('finds a nested name as written after open Tmux', async () => {
    // A guide using the short name used to be the only hit for Control.Report.result.
    const report = page('tmux-control-report-result')
    const delivery = page('tmux-control-delivery-snapshots')
    const index = await buildIndex([
      { url: `${base}guides/control/`, html: read('guides/control/index.html') },
      report, delivery, page('tmux-scopereport-result'),
    ])
    try {
      for (const [query, expected] of [
        ['Control.Report.result', report], ['Control.Delivery.snapshots', delivery],
        ['Report.result', report], ['Tmux.Control.Delivery.snapshots', delivery],
      ] as const) {
        const { results } = await index.api.search(query, { filters: { port: ['Lean'] } })
        const [first] = await boostExactMembers(query, results)
        expect.soft((await first?.data())?.url, query).toBe(expected.url)
      }
    } finally {
      await index.close()
    }
  })

  it('leads with the named type even when many operations mention it', async () => {
    // The slug carries a disambiguator when only the case differs.
    const names = [
      'Connection', 'Connection.fetch', 'Connection.paneRef', 'Pane', 'Pane.id',
      'Control.Options', 'Control.options', 'Control.Report', 'Control.Report.result',
    ]
    const pages = names.map((name) => page(reference.symbols.find((s) => s.id === `Tmux.${name}`)!.slug))
    const index = await buildIndex(pages)
    try {
      for (const [i, name] of names.entries()) {
        for (const query of [name, `Tmux.${name}`]) {
          const { results } = await index.api.search(query, { filters: { port: ['Lean'] } })
          const [first] = await boostExactMembers(query, results)
          expect.soft((await first?.data())?.url, query).toBe(pages[i]!.url)
        }
      }
    } finally {
      await index.close()
    }
  })

  it('opens the requested singleton operation first in the Lean search results', async () => {
    const required = page('tmux-selection-one')
    const optional = page('tmux-selection-one-question')
    const index = await buildIndex([required, optional])
    try {
      for (const [query, expected] of [
        ['Selection.one', required], ['Selection.one?', optional], ['Tmux.Selection.one?', optional],
      ] as const) {
        const { results } = await index.api.search(query, { filters: { port: ['Lean'] } })
        // Both titles contain the same words. Either could lead Pagefind's raw result.
        expect(results, query).toHaveLength(2)
        const [first] = await boostExactMembers(query, results)
        expect((await first!.data()).url, query).toBe(expected.url)
      }
    } finally {
      await index.close()
    }
  })

  it('publishes a distinct target, source range and Markdown page for every public name', () => {
    type Entry = { category: string; identity: string; href: string; source: { ref: string; path: string } }
    const entries: Entry[] = JSON.parse(read('targets.json')).targets
    const api = entries.filter((entry) => entry.category === 'api')
    const byName = new Map(api.map((entry) => [entry.identity, entry]))
    expect(reference.revision).toBe(LEAN_REVISION)
    expect(new Set(api.map((entry) => entry.href)).size).toBe(reference.symbols.length)
    expect(api.length).toBe(reference.symbols.length)
    const broken = []
    for (const { id, source, slug } of reference.symbols) {
      const entry = byName.get(id)
      const page = `reference/${slug}`
      const ref = cited(source.file)
      const url = `https://github.com/${reference.repo}/blob/${ref}/${source.file}#L${source.line}` +
        (source.endLine === source.line ? '' : `-L${source.endLine}`)
      const html = read(`${page}/index.html`)
      if (entry?.href !== `${base}${page}/#${encodeURIComponent(id)}` ||
        entry.source.ref !== ref || entry.source.path !== source.file ||
        !html.includes(`id="${id}"`) || !html.includes(`href="${url}"`) ||
        !read(`${page}.md`).includes(`**Source:** ${url}\n`)) broken.push(id)
    }
    expect(broken).toEqual([])
    expect(read('reference/tmux-selection-one-question/index.html')).toContain(`href="${base}reference/tmux-selection-one/"`)
  })
})
