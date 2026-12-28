import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { ApiSymbol } from '@libtmux/api-model'
import { attachCompleteLuaExamples } from '../../packages/api-model/src/languages/lua-examples'
import { LISP_REFERENCE_FILES, artifactFromRevision, leadSentence, lispReferenceRoutes, expandDocumenter, linkSnapshotDepths, rewriteLinks, stagedPortGuides, stagedRoutesFor } from '../../scripts/stage-port-docs.mjs'
import { PORTS, portTree } from '../src/lib/ports'
import { SOURCE_GUIDE_PORTS, sourceGuidesFor, stagedSectionDescription } from '../src/lib/port-documentation'
import scalaGuides from '../src/data/port-guides/scala.json'
import fsharpGuides from '../src/data/port-guides/fsharp.json'
import csharpModel from '../src/data/api/csharp.json'
import powershellGuides from '../src/data/port-guides/powershell.json'
import juliaGuides from '../src/data/port-guides/julia.json'
import perlGuides from '../src/data/port-guides/perl.json'
import haskellModel from '../src/data/api/haskell.json'
import haskellGuides from '../src/data/port-guides/haskell.json'
import clojureGuides from '../src/data/port-guides/clojure.json'
import lispGuides from '../src/data/port-guides/lisp.json'
import lispModel from '../src/data/api/lisp.json'
import phpGuides from '../src/data/port-guides/php.json'
import luaGuides from '../src/data/port-guides/lua.json'

afterEach(() => vi.unstubAllEnvs())

describe('integrated guide inputs', () => {
  it('routes native Clojure namespace anchors to their actual API pages', () => {
    const staged = stagedPortGuides('clojure', clojureGuides)
    const readme = staged.get('clojure/guides/getting-started/index.md')!
    expect(readme).toContain('../../reference/libtmux-core/')
    expect(readme).toContain('../../reference/libtmux-data/')
    expect(readme).not.toContain('reference/#libtmux')
  })

  const port = PORTS.find((entry) => entry.slug === 'lua')!

  it.each([false, true])('reads the integrated commit with a Program guide present: %s', (includesProgram) => {
    const checkout = mkdtempSync(join(tmpdir(), 'libtmux-integrated-guides-'))
    const git = (...args: string[]) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', stdio: 'pipe' }).trim()
    try {
      git('init', '-q')
      const paths = Object.entries(stagedRoutesFor('lua'))
        .filter(([, guide]) => includesProgram || !guide.optional)
        .map(([path]) => path)
      const contents = new Map(paths.map((path, index) => [path, `# Integrated guide ${index}\n\nUTF-8: café λ\nblob 0\n\0\n`]))
      for (const path of paths) {
        mkdirSync(dirname(join(checkout, path)), { recursive: true })
        writeFileSync(join(checkout, path), contents.get(path)!)
      }
      git('add', '.')
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'integrated')
      const revision = git('rev-parse', 'HEAD')
      writeFileSync(join(checkout, 'README.md'), '# Newer guide\n')
      git('add', '.')
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'newer')
      writeFileSync(join(checkout, 'README.md'), '# Dirty guide\n')
      const artifact = artifactFromRevision(port, checkout, revision)
      expect(artifact.source).toEqual({ repository: port.repo, revision })
      expect(artifact.guides).toHaveLength(paths.length)
      for (const guide of artifact.guides) expect(guide.content).toBe(contents.get(guide.path))
    } finally {
      rmSync(checkout, { recursive: true, force: true })
    }
  })

  it.each(['missing-checkout', 'missing-commit'])('reports the exact setup requirement for %s', (mode) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-missing-guides-'))
    const checkout = mode === 'missing-checkout' ? join(directory, 'absent') : directory
    try {
      if (mode === 'missing-commit') execFileSync('git', ['-C', checkout, 'init', '-q'])
      expect(() => artifactFromRevision(port, checkout, 'a'.repeat(40)))
        .toThrow(`integrated guides need libtmux/libtmux-lua@${'a'.repeat(40)} in ${checkout}. Set LIBTMUX_DOCS_CHECKOUT_LUA to a local checkout containing that commit; this check does not fetch.`)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

describe('staged port guide links', () => {
  const luaBeforeProgramGuide = {
    ...luaGuides,
    guides: luaGuides.guides.filter((guide) => guide.path !== 'docs/programs.md'),
  }
  const programSource = { ...luaBeforeProgramGuide.source, revision: 'a'.repeat(40) }

  it('publishes a Lua program guide and links to it from the creation guide when present', () => {
    const staged = stagedPortGuides('lua', {
      ...luaBeforeProgramGuide,
      source: programSource,
      guides: [
        ...luaBeforeProgramGuide.guides.map((guide) => guide.path === 'docs/creation.md'
          ? { ...guide, content: `${guide.content}\n[Run a terminal program](programs.md)\n` }
          : guide),
        { path: 'docs/programs.md', content: '# Run a terminal program\n\nStart an executable in a pane.\n' },
      ],
    })
    expect(staged.get('lua/guides/creation/index.md')).toContain('[Run a terminal program](../programs/)')
    const page = staged.get('lua/guides/programs/index.md')
    expect(page).toContain('Start an executable in a pane.')
    expect(page).toContain(`source: {"repo":"libtmux/libtmux-lua","path":"docs/programs.md","ref":"${programSource.revision}"}`)
    expect(staged.get('lua/guides/index.md')).toContain('"href":"../guides/programs/"')
  })

  it.each([undefined, 'examples/api/run.sh'])('links a complete Lua program to its public reference with launcher %s', (launcher) => {
    const file = 'examples/api/owned_program.lua'
    const program = 'local adapter = require("libtmux.runtime.luv")\n'
    const shell = '#!/bin/sh\n'
    const start = 'libtmux.Server:start_program'
    const run = 'libtmux.Server:run_program'
    const artifact = {
      ...luaBeforeProgramGuide,
      source: programSource,
      guides: [...luaBeforeProgramGuide.guides, {
        path: 'docs/programs.md',
        content: `# Run a terminal program\n\n[Program](../${file}) [Source line](../${file}#L1) [Setup](../examples/api/README.md)\n`,
      }],
      api_examples: {
        schema: 1,
        setup: { lua: '5.5.1', luv: '1.52.1-0', launcher },
        examples: [{ id: 'owned_program', file, symbols: [start, run], description: 'Run a program.', stdout: 'done\n' }],
      },
      examples: [{ path: file, content: program }, ...(launcher ? [{ path: launcher, content: shell }] : [])],
    }
    const symbols: ApiSymbol[] = ['run_program', 'start_program'].map((name) => ({
      id: `libtmux.Server:${name}`, name, slug: `libtmux-server-${name}`, kind: 'method',
      modifiers: [], signatures: [], source: { file: '', revision: artifact.source.revision },
    }))
    attachCompleteLuaExamples(symbols, artifact.api_examples, artifact.examples, artifact.source)
    const model = {
      repo: artifact.source.repository,
      revision: artifact.source.revision,
      symbols,
    }
    const page = stagedPortGuides('lua', artifact, model).get('lua/guides/programs/index.md')
    const source = `https://github.com/${model.repo}/blob/${model.revision}`
    expect(page).toBeDefined()
    expect(page).toContain('[Program](../../reference/libtmux-server-start_program/)')
    expect(page).toContain(`[Source line](${source}/${file}#L1)`)
    expect(page).toContain(`[Setup](${source}/examples/api/README.md)`)

    const limited = { ...model, symbols: model.symbols.map((symbol) => symbol.id === start
      ? { ...symbol, apiScope: 'internal' } : symbol) }
    expect(stagedPortGuides('lua', artifact, limited).get('lua/guides/programs/index.md'))
      .toContain('[Program](../../reference/libtmux-server-run_program/)')

    const stale = { ...artifact, examples: [{ path: file, content: '-- Different source\n' }] }
    expect(stagedPortGuides('lua', stale, model).get('lua/guides/programs/index.md'))
      .toContain(`[Program](${source}/${file})`)
    expect(stagedPortGuides('lua', artifact, { ...model, revision: 'b'.repeat(40) }).get('lua/guides/programs/index.md'))
      .toContain(`[Program](${source}/${file})`)

    const differentPath = { ...model, symbols: model.symbols.map((symbol) => {
      const examples = symbol.doc!.examples!.map((block) =>
        block.lang === 'lua' ? { ...block, sourcePath: 'examples/api/another.lua' } : block)
      return { ...symbol, doc: { ...symbol.doc, examples } }
    }) }
    expect(stagedPortGuides('lua', artifact, differentPath).get('lua/guides/programs/index.md'))
      .toContain(`[Program](${source}/${file})`)
  })

  it('keeps the Lua guide routes when the native artifact predates the program guide', () => {
    const staged = stagedPortGuides('lua', luaBeforeProgramGuide)
    expect(staged.has('lua/guides/creation/index.md')).toBe(true)
    expect(staged.has('lua/guides/programs/index.md')).toBe(false)
    expect(staged.get('lua/guides/index.md')).not.toContain('guides/programs')
  })

  it('stages revision-bound Haskell capture guides and preserves source fragments', () => {
    const revision = haskellModel.revision
    const program = '```console\n$ cabal run --verbose=0 typed-values\n```'
    const guides = sourceGuidesFor('haskell').map(({ sourcePath }) => ({
      path: sourcePath,
      content: `# ${sourcePath}\n\n[Install](installation.md) [Program](../examples/typed-values/Main.hs)\n\n[LibTmux.Id](../src/LibTmux/Id.hs) [LibTmux.Server](../src/LibTmux/Server.hs)\n\n[withServer](../src/LibTmux/Server.hs) [capture](../src/LibTmux/Server.hs) [Snapshot](../src/LibTmux/Snapshot.hs) [Pane](../src/LibTmux/Snapshot.hs) [width](../src/LibTmux/Snapshot.hs)\n\n[withServer](../src/LibTmux/Server.hs#L93) [Source line](../src/LibTmux/Id.hs#L20) [Unknown anchor](../src/LibTmux/Id.hs#unknown)\n\n${program}\n`,
    }))
    const files = stagedPortGuides('haskell', { source: { repository: 'libtmux/libtmux-haskell', revision }, guides })
    const index = files.get('haskell/guides/index.md')!
    expect(index).toContain(stagedSectionDescription('haskell', 'guides'))
    expect(index).toContain('capture/')
    expect(index).toContain('creation/')
    expect(index).toContain('offline-fixtures/')
    expect(files.size).toBe(guides.length + 1)
    for (const [path, content] of files) {
      expect(path).toMatch(/^haskell\/guides\//)
      expect(content).toContain(`"ref":"${revision}"`)
    }
    const page = files.get('haskell/guides/typed-values/index.md')!
    expect(page).toContain('[Install](../installation/)')
    expect(page).toContain(`https://github.com/libtmux/libtmux-haskell/blob/${revision}/examples/typed-values/Main.hs`)
    expect(page).toContain(program)
    expect(page).toContain('[LibTmux.Id](../../reference/libtmux-id/)')
    expect(page).toContain('[LibTmux.Server](../../reference/libtmux-server/)')
    expect(page).toContain('[withServer](../../reference/libtmux-server-v-withserver/)')
    expect(page).toContain('[capture](../../reference/libtmux-server-v-capture/)')
    expect(page).toContain('[Snapshot](../../reference/libtmux-snapshot-t-snapshot/)')
    expect(page).toContain('[Pane](../../reference/libtmux-snapshot-t-pane/)')
    expect(page).toContain('[width](../../reference/libtmux-snapshot/)')
    expect(page).toContain(`[withServer](https://github.com/libtmux/libtmux-haskell/blob/${revision}/src/LibTmux/Server.hs#L93)`)
    expect(page).toContain(`https://github.com/libtmux/libtmux-haskell/blob/${revision}/src/LibTmux/Id.hs#L20`)
    expect(page).toContain(`https://github.com/libtmux/libtmux-haskell/blob/${revision}/src/LibTmux/Id.hs#unknown`)
    expect(page).not.toContain('reference/libtmux-id/#')
    expect(() => stagedPortGuides('haskell', {
      source: { repository: 'libtmux/libtmux-haskell', revision: 'd'.repeat(40) }, guides,
    })).toThrow('guide source differs from the Haskell API model')
  })
  it('describes a guide with its own first sentence instead of its title', () => {
    expect(leadSentence('# T\n\n<!-- c -->\n\n![badge](x.svg)\n\nUse [`withServer`](a.md) to adopt a server.  Then more.\n')).toBe('Use withServer to adopt a server.')
    expect(leadSentence('```sh\nmake\n```\n\nLater prose.')).toBe('')
    const pages = stagedPortGuides('haskell', haskellGuides)
    for (const [path, page] of pages) {
      const description = /^description: (.*)$/m.exec(page)![1]
      expect(description, path).not.toMatch(/documentation\.\"$|^"Guides for /)
      expect(description, path).not.toMatch(/^"Read about/)
    }
    const index = pages.get('haskell/guides/index.md')!
    expect(index).not.toContain('Read about')
  })
  it('labels a link to a staged guide with its title, not the file name in code', () => {
    const page = stagedPortGuides('clojure', clojureGuides).get('clojure/guides/captures-and-effects/index.md')!
    expect(page).toContain('[Captured values](../captured-values/) lists every captured key')
    expect(page).not.toContain('`clojure-reference.md`')
    const titles = new Map([['guides/captured-values', 'Captured values']])
    const routes = { 'docs/reference.md': ['guides/captured-values'], 'docs/other.md': ['reference/x'] }
    const link = (name: string) => rewriteLinks(`[\`${name}.md\`](${name}.md)`, 'docs/guide.md', 'guides/guide', routes as never, 'o/r', 'rev', new Set(), new Map(), titles)
    expect(link('reference')).toBe('[Captured values](../captured-values/)')
    expect(link('other')).toContain('`other.md`')
  })
  it('lists every tested Perl program on the examples index, each linking its source', () => {
    const page = stagedPortGuides('perl', perlGuides).get('perl/examples/programs/index.md')!
    const { revision } = perlGuides.source
    const programs = ['quickstart', 'selection', 'workspace', 'async', 'await', 'async-lifecycle']
    for (const name of programs) {
      expect(page).toContain(`[${name}.pl](https://github.com/libtmux/libtmux-perl/blob/${revision}/examples/${name}.pl)`)
    }
  })
  it('hides the region markers a native guide copies from its example files', () => {
    const pages = stagedPortGuides('perl', perlGuides)
    const marked = ['README.md', 'docs/filtering.md', 'docs/orchestration.md', 'docs/errors.md', 'docs/async.md']
    for (const sourcePath of marked) {
      expect(perlGuides.guides.find((guide) => guide.path === sourcePath)!.content).toMatch(/^[ \t]*# example: (?:begin|end)\b/m)
    }
    for (const [file, page] of pages) expect(page, file).not.toMatch(/^[ \t]*# example: (?:begin|end)\b/m)
    expect(pages.get('perl/examples/orchestration/index.md')).toContain('my $batch = $server->batch(')
  })
  it('keeps marker text that follows code or sits outside a code block', () => {
    const guides = { source: perlGuides.source, guides: perlGuides.guides.map((guide) => guide.path === 'docs/orchestration.md'
      ? { ...guide, content: `${guide.content}\n\nWrite \`# example: begin name\` above a region.\n\n\`\`\`perl\nsay '# example: begin kept';\n# example: begin hidden\n\`\`\`\n` }
      : guide) }
    const page = stagedPortGuides('perl', guides).get('perl/examples/orchestration/index.md')!
    expect(page).toContain('Write `# example: begin name` above a region.')
    expect(page).toContain("say '# example: begin kept';")
    expect(page).not.toContain('# example: begin hidden')
  })
  it('resolves native Lisp API anchors into core and workspace declaration pages', () => {
    const pages = stagedPortGuides('lisp', lispGuides)
    const operations = pages.get('lisp/guides/operations/index.md')!
    const owned = pages.get('lisp/workspace/source-guide/index.md')!
    const legacy = pages.get('lisp/workspace/legacy-guide/index.md')!
    expect(operations).toContain('../../reference/libtmux-kill-pane/')
    expect(operations).not.toContain('../../reference/#kill-pane-function')
    expect(owned).toContain('../reference/libtmux-workspace-fetch-workspace-state/')
    expect(owned).toContain('../../reference/libtmux-wait-for/')
    expect(legacy).toContain('../reference/libtmux-workspace-read-workspace/')
    expect(legacy).toContain('../../reference/libtmux-command-outcome/')
    for (const workspace of [owned, legacy]) {
      expect(workspace).not.toMatch(/reference\/#(?:read-workspace-function|command-outcome-type)/)
    }
  })
  it('fails staging on a Lisp package the reference table lacks (negative control)', () => {
    const known = lispModel.symbols.find((entry: { kind: string }) => entry.kind !== 'module')!
    expect(() => lispReferenceRoutes([known])).not.toThrow()
    expect(() => lispReferenceRoutes([{ ...known, namespace: 'libtmux.not-yet-mapped', id: 'libtmux.not-yet-mapped:thing' }]))
      .toThrow('Common Lisp declaration has no native reference: libtmux.not-yet-mapped:thing')
  })
  // CI checks out libtmux-lisp at the model revision; set LIBTMUX_DOCS_CHECKOUT_LISP elsewhere.
  it.skipIf(!process.env.LIBTMUX_DOCS_CHECKOUT_LISP)('maps every public Lisp package to a native reference file with its anchors', () => {
    const checkout = process.env.LIBTMUX_DOCS_CHECKOUT_LISP!
    const source = readFileSync(join(checkout, 'tools/documentation.lisp'), 'utf8')
    const list = source.match(/\(defparameter \*artifact-packages\*([\s\S]*?)\n\n/)![1]
    const packages = [...list.matchAll(/\("([^"]+)" :/g)].map((match) => match[1])
    expect(packages.length).toBeGreaterThan(0)
    for (const name of packages) {
      expect(LISP_REFERENCE_FILES[name as keyof typeof LISP_REFERENCE_FILES], name).toBeTruthy()
      const text = readFileSync(join(checkout, LISP_REFERENCE_FILES[name as keyof typeof LISP_REFERENCE_FILES]), 'utf8')
      expect(text, name).toMatch(/<a id="[^"]+-(?:function|type)"><\/a>/)
    }
    for (const symbol of lispModel.symbols.filter((entry) => entry.kind !== 'module')) {
      const file = LISP_REFERENCE_FILES[symbol.namespace as keyof typeof LISP_REFERENCE_FILES]
      const anchor = `${symbol.name}-${symbol.kind === 'function' ? 'function' : 'type'}`
      expect(readFileSync(join(checkout, file), 'utf8'), symbol.id).toContain(`<a id="${anchor}"></a>`)
    }
  })
  it('renders Julia raw HTML with revision-bound source links while preserving code examples', () => {
    const artifact = structuredClone(juliaGuides)
    const guide = artifact.guides.find((entry) => entry.path === 'docs/src/queries.md')!
    const html = '<p><a href="../source/dev/wire-interop/lua.md.html">Lua producer record</a>\n'
      + '<a href="../source/CONTRIBUTING.md.html#checks">Contributor guide</a>\n'
      + "<a href='../source/docs/capabilities.toml.html'>Capability manifest</a>\n"
      + '<a href="https://example.org/evidence.html">External evidence</a></p>'
    const example = `\`\`\`\`text\n\`\`\`@raw html\n${html}\n\`\`\`\n\`\`\`\``
    guide.content += `\n\n\`\`\`@raw html\n${html}\n\`\`\`\n\n${example}\n`
    const page = stagedPortGuides('julia', artifact).get('julia/concepts/queries/index.md')!
    const source = `https://github.com/${artifact.source.repository}/blob/${artifact.source.revision}/`
    expect(page).toContain(`<p><a href="${source}dev/wire-interop/lua.md">Lua producer record</a>`)
    expect(page).toContain(`<a href="${source}CONTRIBUTING.md#checks">Contributor guide</a>`)
    expect(page).toContain(`<a href='${source}docs/capabilities.toml'>Capability manifest</a>`)
    expect(page).toContain('<a href="https://example.org/evidence.html">External evidence</a></p>')
    expect(page).toContain(example)
    expect(page.split('```@raw html')).toHaveLength(2)
  })

  it('keeps explicit Julia API links in the selected preview', () => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'julia')
    vi.stubEnv('LIBTMUX_DOCS_VERSION', 'pr-32')
    vi.stubEnv('LIBTMUX_DOCS_VERSION_KIND', 'pr')
    const page = stagedPortGuides('julia', juliaGuides).get('julia/concepts/queries/index.md')!
    expect(page).toContain('[`snapshot`](/pr-julia-32/reference/')
    expect(page).not.toMatch(/\/julia\/(?:latest|v0\.46\.2)\/reference\//)
  })

  it.each(['selected', 'other-port'])('uses the %s Julia version for native API overview links', (selection) => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', selection === 'selected' ? 'julia' : 'ruby')
    vi.stubEnv('LIBTMUX_DOCS_VERSION', 'pr-32')
    vi.stubEnv('LIBTMUX_DOCS_VERSION_KIND', 'pr')
    const tree = portTree('julia', selection === 'selected' ? 'pr-32' : 'latest')
    for (const [module, product] of [['LibTmux', ''], ['LibTmuxMCP', 'mcp/'], ['LibTmuxWorkspace', 'workspace/']]) {
      const page = expandDocumenter(`\`\`\`@autodocs\nModules = [${module}]\n\`\`\``, 'docs/src/api.md')
      expect(page).toBe(`Browse the [${module} API reference](/${tree}${product}reference/).`)
    }
  })

  it('keeps native PowerShell command and parameter links in their actual API product', () => {
    const artifact = structuredClone(powershellGuides)
    const guide = artifact.guides.find((entry) => entry.path === 'docs/capture.md')!
    guide.content += '\n[content](reference/LibTmux/Get-TmuxPaneContent.md)\n'
      + '[join](reference/LibTmux/Get-TmuxPaneContent.md#-joinwrappedlines)\n'
      + '[confirm](reference/LibTmux/Disconnect-TmuxControl.md#-confirm)\n'
      + '[plan](reference/LibTmux.Workspace/Invoke-TmuxWorkspace.md#-plan)\n'
      + '[unknown](reference/LibTmux/Get-TmuxPaneContent.md#unknown-section)\n'
    const page = stagedPortGuides('powershell', artifact).get('powershell/guides/capture/index.md')!
    expect(page).toContain('[content](../../reference/libtmux-get-tmuxpanecontent/)')
    expect(page).toContain('[join](../../reference/libtmux-get-tmuxpanecontent/#LibTmux%5CGet-TmuxPaneContent.parameter.JoinWrappedLines)')
    expect(page).toContain('[confirm](../../reference/libtmux-disconnect-tmuxcontrol/#LibTmux%5CDisconnect-TmuxControl.parameter.Confirm)')
    expect(page).toContain('[plan](../../workspace/reference/libtmux-workspace-invoke-tmuxworkspace/#LibTmux.Workspace%5CInvoke-TmuxWorkspace.parameter.Plan)')
    expect(page).toContain(`[unknown](https://github.com/libtmux/libtmux-powershell/blob/${artifact.source.revision}/docs/reference/LibTmux/Get-TmuxPaneContent.md#unknown-section)`)
  })

  it.each(['julia', 'ruby'])('%s retains its MCP task identity without creating a redirect', (port) => {
    const artifact = JSON.parse(readFileSync(new URL(`../src/data/port-guides/${port}.json`, import.meta.url), 'utf8'))
    const page = stagedPortGuides(port, artifact).get(`${port}/mcp/source-guide/index.md`)!
    expect(page).toContain('equivalence: "mcp-client-setup"')
    expect(page).toContain('route: "mcp/source-guide"')
    expect(page).not.toMatch(/^aliases:/m)
  })
  it.each(SOURCE_GUIDE_PORTS)('%s follows shared guide naming and starts with setup', (port) => {
    const artifact = JSON.parse(readFileSync(new URL(`../src/data/port-guides/${port}.json`, import.meta.url), 'utf8'))
    const files = stagedPortGuides(port, artifact)
    const index = files.get(`${port}/guides/index.md`)!
    expect(index).toContain('title: "Guides"')
    expect(index).toContain('"label":"Overview","order":1')
    const cards = JSON.parse(/^cards: (.+)$/m.exec(index)![1])
    expect(cards[0].href).toMatch(/^\.\.\/guides\/(?:getting-started|overview)\/$/)
    const setup = files.get(`${port}/${cards[0].href.slice(3)}index.md`)!
    expect(cards[0].label).toBe(JSON.parse(/^title: (.+)$/m.exec(setup)![1]))
    if (port === 'haskell') expect(cards.map((card: { label: string }) => card.label)).toEqual([
      'Getting started', 'Installation', 'Capture and navigate', 'Typed queries', 'Create sessions, windows and panes',
      'Run terminal applications', 'Observe control notifications', 'Connect an MCP adapter', 'Change targets and observe pane text',
      'Transfer and paste buffers', 'Resize panes and windows', 'Read and change options and hooks',
      'Check daemon capabilities', 'Shared Runtime scopes',
      'Offline fixtures',
      'Typed values', 'Capture performance', 'API documentation', 'Implementation status',
    ])
    else if (port === 'clojure') expect(cards[1].label).toBe('Captures, effects and streams')
    else if (port === 'perl' || port === 'erlang') expect(cards[1].label).toBe('Installation')
    else if (port === 'lean') expect(cards.slice(0, 2).map((card: { label: string }) => card.label))
      .toEqual(['Install with Lake and run the examples', 'Handle zero, one and many matches'])
    else if (port === 'raku') expect(cards.map((card: { label: string }) => card.label)).toEqual(['Getting started'])
    else if (port === 'php') expect(cards.map((card: { label: string }) => card.label)).toEqual(['Getting started', 'Select a pane from a snapshot'])
    else if (port !== 'ocaml') expect(cards[1].label).toBe('Attaching to tmux')
    if (port === 'perl') {
      const example = files.get('perl/examples/orchestration/index.md')!
      const body = /^---\n[\s\S]*?\n---\n\n([\s\S]*)$/.exec(example)![1]
      expect(body).toMatch(/^## Start with a complete program/)
    }
    for (const section of ['examples', 'topics']) {
      const page = files.get(`${port}/${section}/index.md`)
      if (!page) continue
      expect(page).toContain(`title: "${section[0].toUpperCase()}${section.slice(1)}"`)
      expect(JSON.parse(/^cards: (.+)$/m.exec(page)![1]).length).toBeGreaterThan(0)
    }
  })
  it('keeps the OCaml setup title and source examples', () => {
    const artifact = JSON.parse(readFileSync(new URL('../src/data/port-guides/ocaml.json', import.meta.url), 'utf8'))
    const setup = artifact.guides.find((guide: { path: string }) => guide.path === 'docs/getting-started.md')
    const page = stagedPortGuides('ocaml', artifact).get('ocaml/guides/getting-started/index.md')!
    expect(page).toContain('title: "Install and run your first capture"')
    for (const [example] of setup.content.matchAll(/^```[^\n]*\n[\s\S]*?^```/gm)) expect(page).toContain(example)
  })
  const routes = {
    'docs/runtime.md': ['guides/source/runtime'],
    'docs/query.md': ['guides/source/query'],
  } as Record<string, string[]>

  it('routes selected guides and pins other source files', () => {
    const result = rewriteLinks(
      '[query](query.md#filters) [fixture](../tests/runtime.lua)',
      'docs/runtime.md',
      'guides/source/runtime',
      routes,
      'libtmux/libtmux-lua',
      'abc123',
    )
    expect(result).toContain('[query](../query/#filters)')
    expect(result).toContain('https://github.com/libtmux/libtmux-lua/blob/abc123/tests/runtime.lua')
  })

  it('keeps registered documentation links inside the mounted site, without a language or version, with their fragment', () => {
    const result = rewriteLinks(
      '[MCP](https://libtmux.org/dotnet/mcp/#install)\n\n'
        + '[server]: https://libtmux.org/en/dotnet/latest/reference/server/?view=all#parameters\n'
        + '[workspace]: https://libtmux.org/csharp/v0.1.0-alpha.2/workspace/reference/libtmux-workspace-workspacebuildexception/\n'
        + '[result]: https://libtmux.org/julia/mcp/tools/run_operations/#mcp.tool.run_operations.output/anyOf/0/properties/atomic\n'
        + '[foreign]: https://libtmux.org/not-a-port/latest/reference/\n',
      'docs/mcp.md', 'guides/mcp', {}, 'libtmux/libtmux-powershell', 'abc123',
    )
    expect(result).toContain('[MCP](/csharp/mcp/#install)')
    expect(result).toContain('[server]: /csharp/reference/server/?view=all#parameters')
    expect(result).toContain('[workspace]: /csharp/workspace/reference/libtmux-workspace-workspacebuildexception/')
    expect(result).toContain('[result]: /julia/mcp/tools/run_operations/#mcp.tool.run_operations.output/anyOf/0/properties/atomic')
    expect(result).toContain('[foreign]: https://libtmux.org/not-a-port/latest/reference/')
  })

  it('drops the language from an old address of a shared page, and keeps its tmux version', () => {
    const result = rewriteLinks(
      '[policy](https://libtmux.org/en/meta/ai-policy/)\n\n'
        + '[support](https://libtmux.org/en/tmux/guides/tmux-support/#versions)\n\n'
        + '[manual](https://libtmux.org/en/tmux/3.7c/manual/)\n\n'
        + '[pinned tmux](https://libtmux.org/en/mise-tmux/versions/)\n\n'
        + '<p align="center"><a href="https://libtmux.org/en/erlang/latest/guides/">Guides</a> <a href="https://example.com/en/meta/">other</a></p>\n',
      'README.md', 'guides/overview', {}, 'libtmux/libtmux-erlang', 'rev')
    expect(result).toContain('(/meta/ai-policy/)')
    expect(result).toContain('(/tmux/guides/tmux-support/#versions)')
    expect(result).toContain('(/tmux/3.7c/manual/)')
    expect(result).toContain('(/mise-tmux/versions/)')
    expect(result).toContain('<a href="https://libtmux.org/erlang/guides/">Guides</a> <a href="https://example.com/en/meta/">other</a>')
  })

  it('resolves a relative link in raw HTML as it resolves one in Markdown', () => {
    const result = rewriteLinks(
      '<p align="center">\n  <a href="LICENSE">MIT</a> <a href="docs/query.md#filters">query</a> <a href="#install">install</a>\n</p>\n',
      'README.md', 'guides/getting-started', { 'docs/query.md': ['guides/query'] }, 'libtmux/libtmux-php', 'rev')
    expect(result).toContain('<a href="https://github.com/libtmux/libtmux-php/blob/rev/LICENSE">MIT</a>')
    expect(result).toContain('<a href="../query/#filters">query</a>')
    expect(result).toContain('<a href="#install">install</a>')
  })

  it('preserves foreign, source, image and example URLs when correcting the old C# documentation slug', () => {
    const source = '[foreign](https://example.org/dotnet/mcp/)\n\n'
      + '[source](https://github.com/libtmux/libtmux-dotnet/blob/main/docs/mcp.md)\n\n'
      + '![image](https://libtmux.org/dotnet/image.png)\n\n'
      + '`https://libtmux.org/dotnet/mcp/`\n\n'
      + '```text\n[MCP](https://libtmux.org/dotnet/mcp/)\n```\n'
    expect(rewriteLinks(source, 'docs/mcp.md', 'guides/mcp', {}, 'libtmux/libtmux-powershell', 'abc123'))
      .toBe(source)
  })

  it('takes reader routes and aliases from the port documentation catalog', () => {
    expect(stagedRoutesFor('ruby')['gems/libtmux-async/README.md']).toMatchObject({
      route: 'guides/async',
      aliases: ['guides/source/async'],
      package: 'async',
    })
    expect(stagedRoutesFor('lua')['docs/runtime.md']).toMatchObject({
      route: 'guides/runtime',
      aliases: ['guides/source/runtime'],
      domain: 'runtime',
    })
  })

  it('rewrites source-relative links to canonical catalog routes', () => {
    const catalog = stagedRoutesFor('lua')
    const routes = Object.fromEntries(Object.entries(catalog).map(([path, guide]) => [path, [guide.route]]))
    const result = rewriteLinks(
      '[query](query.md#filters)',
      'docs/runtime.md',
      catalog['docs/runtime.md'].route,
      routes,
      'libtmux/libtmux-lua',
      'abc123',
    )
    expect(result).toContain('[query](../query/#filters)')
  })

  it('keeps known source-guide URLs in the selected documentation tree', () => {
    const own = 'https://github.com/libtmux/libtmux-lua/blob/'
    const historical = `${own}older/docs/query.md`
    const otherRepo = 'https://github.com/other/project/blob/master/docs/query.md'
    const example = `\`${own}master/docs/query.md\``
    const result = rewriteLinks(
      `[current](${own}master/docs/query.md#filters) [main](${own}main/docs/query.md) `
        + `[pinned](${own}abc123/docs/query.md) [old](${historical}) [other](${otherRepo}) ${example}`,
      'docs/runtime.md', 'guides/source/runtime', routes, 'libtmux/libtmux-lua', 'abc123',
    )
    expect(result).toContain('[current](../query/#filters)')
    expect(result).toContain('[main](../query/)')
    expect(result).toContain('[pinned](../query/)')
    expect(result).toContain(`[old](${historical})`)
    expect(result).toContain(`[other](${otherRepo})`)
    expect(result).toContain(example)
  })

  it('routes the actual F# quickstart to its staged task guides', () => {
    const staged = stagedPortGuides('fsharp', fsharpGuides).get('fsharp/guides/quickstart/index.md')!
    for (const route of ['getting-started', 'queries', 'streams', 'supported-query-fields', 'modes', 'interop']) {
      expect(staged).toContain(`](../${route}/)`)
    }
    expect(staged).toContain('](../../reference/)')
    expect(staged).not.toMatch(/https:\/\/github.com\/libtmux\/libtmux-dotnet\/blob\/master\/docs\/fsharp\//)
    expect(staged).toContain(`https://github.com/libtmux/libtmux-dotnet/blob/${fsharpGuides.source.revision}/examples/LibTmux.FSharp.Quickstart/Program.fs`)
  })

  it('keeps F# query API links in the owned reference', () => {
    const artifact = structuredClone(fsharpGuides)
    const source = artifact.guides.find((guide) => guide.path === 'docs/fsharp/queries.md')!
    source.content += '\n[Server](../fsharp-reference/reference/libtmux-fsharp-server.md)\n'
      + '[sessions](../fsharp-reference/reference/libtmux-fsharp-server.md#sessions)\n'
      + '[matching](../fsharp-reference/reference/libtmux-fsharp-query.md#matching)\n'
    const files = stagedPortGuides('fsharp', artifact)
    const queries = files.get('fsharp/guides/queries/index.md')!
    expect(queries).toContain('](../../reference/libtmux-fsharp-server/)')
    expect(queries).toContain('](../../reference/libtmux-fsharp-server-sessions/)')
    expect(queries).toContain('](../../reference/libtmux-fsharp-query-matching/)')
    expect(files.has('fsharp/guides/api-overview/index.md')).toBe(false)
    expect(queries).not.toContain('/blob/' + fsharpGuides.source.revision + '/docs/fsharp-reference/')
  })

  it('links every native descriptor depth to its exact .NET enum constant', () => {
    const original = fsharpGuides.guides.find((guide) => guide.path === 'docs/fsharp/supported-query-fields.md')!.content
    const root = '/pr-93/csharp/v0.0.0-alpha.18/reference/'
    const result = linkSnapshotDepths(original, csharpModel.symbols, root)
    const depths = [...original.matchAll(/^- Required depth: `([^`]+)`$/gm)].map((match) => match[1])
    expect(depths).toHaveLength(43)
    expect(depths.filter((value) => value === 'Windows')).toHaveLength(14)
    for (const value of new Set(depths)) {
      const symbol = csharpModel.symbols.find((entry) => entry.id === `LibTmux.SnapshotDepth.${value}`)!
      expect(result.split(`- Required depth: [\`${value}\`](${root}${symbol.slug}/)`).length - 1)
        .toBe(depths.filter((depth) => depth === value).length)
    }
    expect(result.replace(/\[(`[^`]+`)\]\([^\n)]+\)/g, '$1')).toBe(original)
    const staged = stagedPortGuides('fsharp', fsharpGuides).get('fsharp/guides/supported-query-fields/index.md')!
    expect(staged.match(/- Required depth: \[`[^`]+`\]\([^\n)]+\/reference\/libtmux-snapshotdepth-[^/]+\/\)/g))
      .toHaveLength(43)
    expect(staged).not.toContain('/libtmux-fsharp-sessionspec-windows/')
  })

  it.each(['missing', 'duplicate', 'wrong-owner', 'wrong-kind', 'wrong-product'])('rejects a %s depth declaration', (mode) => {
    const actual = csharpModel.symbols.find((entry) => entry.id === 'LibTmux.SnapshotDepth.Windows')!
    const candidate = { ...actual }
    if (mode === 'wrong-owner') candidate.parent = 'LibTmux.FSharp.SessionSpec'
    if (mode === 'wrong-kind') candidate.kind = 'property'
    if (mode === 'wrong-product') candidate.product = 'workspace'
    const symbols = mode === 'missing' ? [] : mode === 'duplicate' ? [candidate, candidate] : [candidate]
    expect(() => linkSnapshotDepths('- Required depth: `Windows`\n', symbols, '/csharp/reference/'))
      .toThrow('F# descriptor depth must resolve to one public .NET enum constant: LibTmux.SnapshotDepth.Windows')
  })

  it('keeps code, existing links and unrelated bare names out of depth linking', () => {
    const source = 'A `Windows` property.\n\n- Other property: `Windows`\n\n'
      + '```text\n- Required depth: `Windows`\n```\n\n'
      + '- Required depth: [`Windows`](https://example.org/depth)\n'
    expect(linkSnapshotDepths(source, [], '/csharp/reference/')).toBe(source)
    const artifact = structuredClone(fsharpGuides)
    const guide = artifact.guides.find((entry) => entry.path === 'docs/fsharp/queries.md')!
    guide.content += '\n- Required depth: `Windows`\n'
    expect(stagedPortGuides('fsharp', artifact).get('fsharp/guides/queries/index.md'))
      .toContain('- Required depth: `Windows`')
  })

  it('pins non-staged source links while preserving historical links and inline images', () => {
    const own = 'https://github.com/libtmux/libtmux-lua/blob/'
    const destinations = ['master', 'main', 'abc123'].map((ref) => `[source](${own}${ref}/src/main.lua#run)`)
    const image = `![source](${own}master/art/example.png)`
    const historical = `[old](${own}older/src/main.lua#run)`
    const result = rewriteLinks([...destinations, image, historical].join('\n\n'),
      'docs/runtime.md', 'guides/source/runtime', routes, 'libtmux/libtmux-lua', 'abc123')
    expect(result.match(/\[source\]\(https:\/\/github.com\/libtmux\/libtmux-lua\/blob\/abc123\/src\/main.lua#run\)/g)).toHaveLength(3)
    expect(result).toContain(image)
    expect(result).toContain(historical)
  })

  it('rewrites Scala reference links across lines without changing external links', () => {
    const result = rewriteLinks(
      '[query]: query.md#filters\n[source]:\n  ../src/Server.scala\n[external]: https://example.org/\n',
      'docs/runtime.md', 'guides/source/runtime', routes, 'libtmux/libtmux-java', 'abc123',
    )
    expect(result).toContain('[query]: ../query/#filters')
    expect(result).toContain('[source]: https://github.com/libtmux/libtmux-java/blob/abc123/src/Server.scala')
    expect(result).toContain('[external]: https://example.org/')
  })

  it('preserves code while rewriting real links beside it', () => {
    const examples = [
      '```scala\nScalaServer.fromJava[IO](java).use(identity)\n```',
      '~~~~scala\nScalaServer.resource[IO](config).use(identity)\n~~~~',
      '> ```scala\n> Control.attach[IO](session)\n> ```',
      '    Server.resource[IO](config)',
      '`Server.resource[IO](config)` and ``[query](query.md)``',
      '\\[query](query.md)',
    ]
    const content = `${examples.join('\n\n')}\n\n[query](query.md#filters "Read filters")\n`
    const result = rewriteLinks(content, 'docs/runtime.md', 'guides/source/runtime', routes,
      'libtmux/libtmux-java', 'abc123')
    for (const example of examples) expect(result).toContain(example)
    expect(result).toContain('[query](../query/#filters "Read filters")')
    expect(result).not.toContain('/docs/config')
    expect(result).not.toContain('/docs/java')
    expect(result).not.toContain('/docs/session')
  })

  it('rewrites images nested in links without damaging their labels', () => {
    const result = rewriteLinks('[![example](../art/example.png "Example")](query.md#filters)',
      'docs/runtime.md', 'guides/source/runtime', routes, 'libtmux/libtmux-java', 'abc123')
    expect(result).toContain('[![example](https://github.com/libtmux/libtmux-java/raw/abc123/art/example.png "Example")](../query/#filters)')
  })

  it('stages the actual Scala generic calls unchanged', () => {
    const files = stagedPortGuides('scala', scalaGuides)
    for (const [route, calls] of [
      ['ownership', ['ScalaServer.borrow[IO](java)']],
      ['execution', ['Server.resource[IO](config)']],
      ['streaming', ['Server.resource[IO](config)', 'ControlClient.attach[IO](session)']],
    ] as const) {
      const staged = files.get(`scala/guides/${route}/index.md`)!
      for (const call of calls) expect(staged).toContain(call)
      expect(staged).not.toContain('[IO](https://')
    }
  })

  it('extracts centered README titles without losing links or examples', () => {
    const header = [
      '<!-- libtmux-logo -->', '<p>artwork</p>', '<!-- /libtmux-logo -->', '',
      '<div align="center">', '', '# libtmux for Ruby', '',
      'Create tmux sessions from Ruby. [Guide](docs/modes.md)', '', '</div>', '',
      '## Example', '', '```ruby', 'puts "hello"', '```', '',
      '<div align="center">', '', 'A later centered block.', '', '</div>', '',
    ].join('\n')
    const guides = Object.keys(stagedRoutesFor('ruby')).map((path) => ({
      path, content: path === 'README.md' ? header : '# Guide\n\nbody\n',
    }))
    const files = stagedPortGuides('ruby', {
      source: { repository: 'libtmux/libtmux-ruby', revision: '0123456789abcdef' },
      guides,
    })
    const overview = files.get('ruby/guides/getting-started/index.md')!
    expect(files.get('ruby/examples/index.md')).toContain('../examples/recipes/')
    expect(files.get('ruby/topics/index.md')).toContain('../topics/errors-and-exceptions/')
    expect(overview).toContain('title: "Getting started"')
    expect(overview).not.toContain('# libtmux for Ruby')
    expect(overview).not.toContain('artwork')
    expect(overview).toContain('Create tmux sessions from Ruby. [Guide](../../concepts/transports/)')
    expect(overview).toContain('```ruby\nputs "hello"\n```')
    expect(overview).toContain('<div align="center">\n\nA later centered block.\n\n</div>')
  })

  it('extracts a centered title written as HTML and serves its badges locally', () => {
    const header = [
      '<div align="center">', '', '<h1>libtmux for Erlang</h1>', '',
      '<p>', '  <a href="https://libtmux.org/erlang/"><img src="https://img.shields.io/badge/docs-libtmux.org-0b7285" alt="libtmux.org"></a>', '</p>', '',
      '</div>', '', 'Drive tmux from Erlang.', '',
    ].join('\n')
    const guides = Object.keys(stagedRoutesFor('erlang')).map((path) => ({
      path, content: path === 'README.md' ? header : '# Guide\n\nbody\n',
    }))
    const files = stagedPortGuides('erlang', {
      source: { repository: 'libtmux/libtmux-erlang', revision: '0123456789abcdef' },
      guides,
    })
    const overview = files.get('erlang/guides/getting-started/index.md')!
    expect(overview).not.toContain('<h1>')
    expect(overview).toContain('Drive tmux from Erlang.')
    expect(overview).toMatch(/<img src="\/badges\/[0-9a-f]{12}\.svg" alt="libtmux\.org">/)
    expect(overview).not.toContain('img.shields.io')
  })

  it('extracts the PHP title, which is centered on its own', () => {
    expect(phpGuides.guides.find((guide) => guide.path === 'README.md')!.content).toContain('<h1 align="center">')
    const pages = [...stagedPortGuides('php', phpGuides).values()]
    expect(pages.length).toBeGreaterThan(0)
    expect(pages.filter((page) => page.includes('<h1'))).toEqual([])
  })

  it('links the PHP guides to the reference instead of the package’s API file', () => {
    const pages = [...stagedPortGuides('php', phpGuides).values()].join('\n')
    expect(pages).toContain('../../reference/libtmux-server-createprivate/')
    expect(pages).not.toContain('docs/api.md')
  })

  it('stages canonical routes with aliases and reader domain metadata', () => {
    const guides = Object.keys(stagedRoutesFor('ruby')).map((path) => ({ path, content: '# Guide\n\nbody\n' }))
    const files = stagedPortGuides('ruby', {
      source: { repository: 'libtmux/libtmux-ruby', revision: '0123456789abcdef' },
      guides,
    })
    const async = files.get('ruby/guides/async/index.md')
    expect(async).toContain('aliases: ["guides/source/async"]')
    expect(async).toContain('package: "async"')
    expect(async).toContain('domain: "async"')
  })
})
