import type { CachedSource } from '../src/lib/example-source'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  alternatives, CAPABILITIES, capabilityApplies, capabilityCacheKey, capabilityFiles, evidenceProblems, fileProblems, hygieneProblems, MAX_PROGRAM_LINES, planStep, portCapabilities, programProblems, setupProblems, validateCapability, workflowStep,
  type CapabilityEntry, type CapabilityId, type CapabilityTable,
} from '../src/lib/core-capabilities'
import { LANG_TO_PORT, checkoutFor, parseMeta, readFence } from '../src/plugins/remark-port-code.mjs'
import { excerptRequest, isBuildMarker, locateExcerpt, stripBuildMarkers } from '../src/lib/example-excerpt'
import { playableCapability, viewSteps } from '../src/lib/core-player'
import { isGap, landingExcerpt, type LandingTable } from '../src/lib/port-landing'
import { PORT_BY_SLUG, type DocProduct } from '../src/lib/ports'
import { registryFor } from '../src/lib/registry'
import HOME from '../src/data/home-examples.json'
import LANDING from '../src/data/landing-examples.json'
import TABLE from '../src/data/core-capabilities.json'
import MATRICES from '../src/data/core-example-matrices.json'
import SOURCES from '../src/data/example-sources.json'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { cachedExample } from '../../scripts/gen-example-sources.mjs'

const table = TABLE as CapabilityTable
const LANDING_TABLE = LANDING as LandingTable
const CONTENT = fileURLToPath(new URL('../src/content/docs', import.meta.url))
/** Every Markdown page under `dir`, with its path relative to it. */
const pagesUnder = (dir: string, base = dir): { path: string, text: string }[] => readdirSync(dir).flatMap((name) => {
  const path = join(dir, name)
  if (statSync(path).isDirectory()) return pagesUnder(path, base)
  return /\.mdx?$/.test(name) ? [{ path: path.slice(base.length + 1), text: readFileSync(path, 'utf8') }] : []
})
const cache = SOURCES as Record<string, CachedSource>
const allEntries = Object.entries(table).flatMap(([owner, items]) =>
  Object.entries(items).map(([id, entry]) => ({ owner, id: id as CapabilityId, entry: entry as CapabilityEntry })))
const model = (owner: string) => JSON.parse(readFileSync(new URL(`../src/data/api/${owner}.json`, import.meta.url), 'utf8')) as { revision: string, repo: string }
const entries = allEntries.filter(({ owner, entry }) => capabilityApplies(entry, model(owner).revision))
const ids = CAPABILITIES.map((capability) => capability.id as string)

describe('the capability showcase data', () => {
  it('names only known ports and capabilities', () => {
    for (const { owner, id } of allEntries) {
      expect(PORT_BY_SLUG[owner], owner).toBeDefined()
      expect(ids, id).toContain(id)
    }
  })

  it.each(['send-keys', 'run-applications'])('keeps the Ruby example minimum off the %s chip', (id) => {
    const shown = portCapabilities('ruby', table, cache).find((entry) => entry.id === id)
    expect(shown?.tmux).toBeUndefined()
    const manifest = JSON.parse(cache['ruby:examples/manifest.json']!.content) as {
      programs: { path: string, api?: { minimum_tmux?: string } }[]
    }
    const program = manifest.programs.find((entry) => entry.path === shown?.file)
    expect(program?.api?.minimum_tmux).toBe('3.6')
  })

  // Watching needs the control client of tmux 3.7; running a program to its end needs tmux 3.8's owned program lifetime.
  it.each([['watch', '3.7+'], ['run-applications', '3.8+']])('shows the tmux requirement on Go %s', (id, minimum) => {
    const item = portCapabilities('go', table, cache, model('go').revision).find((shown) => shown.id === id)!
    expect(item.tmux).toBe(minimum)
    const key = capabilityCacheKey('go', item.file)
    const newer = { ...cache, [key]: { ...cache[key]!, revision: 'another-revision' } }
    // The entry is bound to the model's revision; unbound, it reads the program at another one.
    const entry = table.go![id as CapabilityId]!
    const unbound = { ...entry, revision: undefined, ci: { ...entry.ci, matrix: undefined } }
    expect(portCapabilities('go', { go: { [id]: unbound } }, newer).find((shown) => shown.id === id)?.tmux).toBeUndefined()
  })

  it.each(allEntries.map((item) => [`${item.owner}/${item.id}`, item] as const))('%s records the evidence that its result is checked', (_name, { entry }) => {
    expect(validateCapability(entry)).toEqual([])
  })

  it('refuses an entry without that evidence', () => {
    const ok = table.rs!['send-keys']!
    expect(validateCapability(ok)).toEqual([])
    expect(validateCapability({ ...ok, checkedBy: [] })).toContain('records no evidence that the exit status or output is checked')
    expect(validateCapability({ ...ok, checkedBy: undefined })).toHaveLength(1)
    expect(validateCapability({ ...ok, checkedBy: [{ file: ok.file, contains: ' ' }] })).toContain('records evidence with no file or text')
    expect(validateCapability({ ...ok, ci: { workflow: 'ci.yml', command: '', job: '' } })).toEqual(['names no workflow', 'names no CI command', 'names no CI job'])
    expect(validateCapability({ ...ok, tmux: '3.8' })).toEqual([])
    expect(validateCapability({ ...ok, tmux: '3.3a+' })).toEqual([])
    expect(validateCapability({ ...ok, tmux: 'latest' })).toContain('expected an exact tmux release such as 3.8 or a minimum such as 3.8+')
    expect(() => portCapabilities('rs', { rs: { 'send-keys': { ...ok, checkedBy: [] } } }, cache)).toThrow(/records no evidence/)
  })

  describe('evidence that names every layout a file has had', () => {
    const source = { repository: 'libtmux/libtmux-rs', revision: 'a'.repeat(40) }
    const old = 'scripts/run-examples.sh'
    const next = 'scripts/run-examples/run_examples.py'
    const row = 'libtmux  | api_input | query | | | input: C-c is text'
    const item = { file: [next, old], contains: row }
    const held = (file: string, content: string) => ({ [capabilityCacheKey('rs', file)]: { ...source, content } })

    it('holds when the revision has only the new layout', () => {
      expect(evidenceProblems('rs', item, held(next, `TABLE = '''\n${row}\n'''\n`))).toEqual([])
    })

    it('holds when the revision has only the old layout', () => {
      expect(evidenceProblems('rs', item, held(old, `${row}\n`))).toEqual([])
    })

    it('fails, naming every path, when the cache holds neither', () => {
      expect(evidenceProblems('rs', item, {})).toEqual([`none of ${next}, ${old} is in the example cache; run node scripts/gen-example-sources.mjs`])
      expect(evidenceProblems('rs', item, held('scripts/other.sh', row))).toHaveLength(1)
    })

    it('fails when the file the revision has lacks the text', () => {
      expect(evidenceProblems('rs', item, held(next, "TABLE = ''\n"))).toEqual([`${next} holds none of ${JSON.stringify(row)}`])
    })

    it('takes any one of several texts, one per layout', () => {
      const recipe = { file: 'justfile', contains: ['examples:\n    uv run scripts/run-examples/run_examples.py', 'examples:\n    bash scripts/run-examples.sh'] }
      expect(evidenceProblems('rs', recipe, held('justfile', 'examples:\n    uv run scripts/run-examples/run_examples.py\n'))).toEqual([])
      expect(evidenceProblems('rs', recipe, held('justfile', 'examples:\n    bash scripts/run-examples.sh\n'))).toEqual([])
      expect(evidenceProblems('rs', recipe, held('justfile', 'examples:\n    true\n'))).toHaveLength(1)
    })

    it('still checks a plain path and text, as before', () => {
      expect(evidenceProblems('rs', { file: old, contains: row }, held(old, row))).toEqual([])
      expect(evidenceProblems('rs', { file: old, contains: row }, held(next, row))).toHaveLength(1)
    })

    it('refuses an empty list or a blank alternative', () => {
      const ok = table.rs!['send-keys']!
      expect(validateCapability({ ...ok, checkedBy: [{ file: [], contains: row }] })).toEqual(['records evidence with no file or text'])
      expect(validateCapability({ ...ok, checkedBy: [{ file: [next, ''], contains: row }] })).toEqual(['records evidence with no file or text'])
      expect(validateCapability({ ...ok, checkedBy: [{ file: old, contains: [] }] })).toEqual(['records evidence with no file or text'])
      expect(validateCapability({ ...ok, checkedBy: [{ file: old, contains: [row, ' '] }] })).toEqual(['records evidence with no file or text'])
      expect(validateCapability({ ...ok, checkedBy: [item] })).toEqual([])
    })

    // The docs repository checks this data at the revision its API model pins, and a port's own docs build checks it at the port's trunk; the two can hold different layouts.
    it('lets the rs entries name the example runner at both of its layouts', () => {
      for (const [id, entry] of Object.entries(table.rs!)) {
        const runner = entry!.checkedBy.filter((evidence) => alternatives(evidence.file).some((file) => file.startsWith('scripts/run-examples')))
        expect(runner.length, id).toBeGreaterThan(0)
        for (const evidence of runner) expect(alternatives(evidence.file), id).toEqual([next, old])
        const recipes = entry!.checkedBy.filter((evidence) => evidence.file === 'justfile')
        expect(recipes.length, id).toBeGreaterThan(0)
        for (const evidence of recipes) expect(alternatives(evidence.contains).length, id).toBeGreaterThan(1)
      }
    })
  })

  describe('programs that move between Rust crates', () => {
    const old = 'crates/libtmux/examples/api_input.rs'
    const next = 'crates/libtmux-tokio/examples/api_input.rs'
    const source = { repository: 'libtmux/libtmux-rs', revision: 'a'.repeat(40) }
    const entry = { ...table.rs!['send-keys']!, file: [next, old] } as CapabilityEntry
    const program = 'use std::error::Error;\nfn main() -> Result<(), Box<dyn Error>> { Ok(()) }\n'
    const held = (file: string, content = program) => ({ [capabilityCacheKey('rs', file)]: { ...source, content } })

    it.each([next, old])('shows and cites the source at %s', (file) => {
      const [shown] = portCapabilities('rs', { rs: { 'send-keys': entry } }, held(file))
      expect(shown?.file).toBe(file)
      expect(shown?.code).toBe(program.trimEnd())
      expect(shown?.sourceUrl).toBe(`https://github.com/${source.repository}/blob/${source.revision}/${file}`)
      expect(capabilityFiles(entry)[0]).toEqual([next, old])
    })

    it('prefers the current path when a revision contains both', () => {
      const [shown] = portCapabilities('rs', { rs: { 'send-keys': entry } }, { ...held(old), ...held(next, `${program}// current\n`) })
      expect(shown?.file).toBe(next)
      expect(shown?.code).toBe(`${program}// current`)
    })

    it('refuses absent and empty alternatives', () => {
      expect(() => portCapabilities('rs', { rs: { 'send-keys': entry } }, {})).toThrow(/api_input\.rs.*example cache/)
      expect(validateCapability({ ...entry, file: [] } as CapabilityEntry)).toContain('names no file')
      expect(validateCapability({ ...entry, file: [next, ''] } as CapabilityEntry)).toContain('names no file')
    })
  })

  it.each(entries.map((item) => [`${item.owner}/${item.id}`, item] as const))('%s shows a whole program at the revision its API model records', (_name, { owner, id, entry }) => {
    const pinned = model(owner)
    for (const files of capabilityFiles(entry)) {
      const cached = files.map((file) => cache[capabilityCacheKey(owner, file)]).find((found) => found !== undefined)
      expect(cached, `${files.join(' or ')} is in the example cache`).toBeDefined()
      expect(cached).toMatchObject({ repository: pinned.repo, revision: pinned.revision })
    }
    for (const item of entry.checkedBy) expect(evidenceProblems(owner, item, cache), `${alternatives(item.file).join(' or ')} holds the check`).toEqual([])
    // The page shows the file in full: imports, entry point and server setup, nothing defined elsewhere.
    expect(entry.from ?? entry.to ?? entry.more).toBeUndefined()
    const shown = portCapabilities(owner, { [owner]: { [id]: entry } }, cache, model(owner).revision)[0]!
    expect(programProblems(entry.lang, shown.code)).toEqual([])
  })

  it('recognizes a complete Elixir script and refuses a repository helper', () => {
    const homepage = HOME.elixir.files.find((file) => file.name === HOME.elixir.program)!
    expect(programProblems('elixir', homepage.code)).toEqual([])

    const body = 'Server.with_owned([executable: tmux], fn server -> IO.inspect(server) end)'
    const source = `alias LibTmux.Server\n${body}\n`
    expect(programProblems('elixir', source)).toEqual([])
    expect(programProblems('elixir', `LibTmux.${body}`)).toEqual([])
    expect(programProblems('elixir', body)).toContain('has no import lines')
    expect(programProblems('elixir', 'Mix.install([:libtmux])\nalias LibTmux.Server\n')).toContain('has no entry point')
    expect(programProblems('elixir', `Code.require_file("test/helper.exs")\n${source}`)).toContain('uses a helper of the repository')
    const entry = { ...table.rs!['send-keys']!, lang: 'elixir', file: 'examples/send_keys.exs' }
    for (const load of [
      'Code.require_file "test/helper.exs"',
      'Code.eval_file "examples/shared.exs"',
      'Code.compile_file("examples/support.ex")',
      'Code.compile_file "examples/support.ex"',
    ]) {
      const files = { [capabilityCacheKey('elixir', entry.file)]: { repository: 'libtmux/libtmux-elixir', revision: 'local', content: `${load}\n${source}` } }
      expect(() => portCapabilities('elixir', { elixir: { 'send-keys': entry } }, files)).toThrow(/uses a helper of the repository/)
    }
  })

  it.each([
    ['watch', 'examples/api/control.rb', '3.7+'],
    ['move-windows', 'examples/api/move_window.rb', undefined],
    ['set-layouts', 'examples/api/select_layout.rb', undefined],
    ['run-applications', 'examples/api/run_to_exit.rb', undefined],
  ] as const)('shows %s for Ruby with its declared tmux floor', (id, file, tmux) => {
    const item = portCapabilities('ruby', table, cache).find((shown) => shown.id === id)
    expect(item).toMatchObject({ file })
    expect(item?.tmux).toBe(tmux)
  })

  it('offers the Ruby control program once, under Watch for changes', () => {
    const programs = portCapabilities('ruby', table, cache)
    expect(programs.filter((item) => item.file === 'examples/api/control.rb').map((item) => item.id)).toEqual(['watch'])
  })

  it('shows each program in full, in the maintainer order', () => {
    const shown = portCapabilities('rs', table, cache)
    expect(shown.map((item) => item.id)).toEqual(ids.filter((id) => table.rs![id as CapabilityId]))
    for (const item of shown) {
      expect(item.code).toBe(cache[capabilityCacheKey('rs', item.file)]!.content.replace(/\n$/, ''))
      expect(item.sourceUrl).toContain(`/blob/${model('rs').revision}/${item.file}`)
      expect(item.code.split('\n').length).toBeLessThanOrEqual(MAX_PROGRAM_LINES)
    }
    // A port whose examples are library functions, not programs, offers none.
    expect(portCapabilities('ts', table, cache)).toEqual([])
  })

  it.each(['go', 'lua'])('shows every %s example, whose jobs its CI plans at the revision being documented', (owner) => {
    const revision = model(owner).revision
    expect(portCapabilities(owner, table, cache, revision).map((item) => item.id)).toEqual(ids.filter((id) => table[owner]![id as CapabilityId]))
    // A plan proves nothing about another commit, so sources that moved without it are refused rather than left out.
    const moved = Object.fromEntries(Object.entries(cache).map(([key, source]) => [key, key.startsWith(`${owner}:`) ? { ...source, revision: 'f'.repeat(40) } : source]))
    expect(() => portCapabilities(owner, table, moved, 'f'.repeat(40))).toThrow(/has no plan of its CI at f{40}/)
    // One file read at another commit is refused too.
    const [first] = Object.values(table[owner]!)
    const key = capabilityCacheKey(owner, first!.ci.workflow)
    expect(() => portCapabilities(owner, table, { ...cache, [key]: { ...cache[key]!, revision: 'f'.repeat(40) } }, revision)).toThrow(/is missing sources at/)
  })

  it('shows an entry that names a revision only there', () => {
    const { revision } = model('go')
    const bound = (at: string) => ({ go: { watch: { ...table.go!.watch!, revision: at } } })
    expect(portCapabilities('go', bound(revision), cache, revision)).toHaveLength(1)
    expect(portCapabilities('go', bound('f'.repeat(40)), cache, revision)).toEqual([])
  })

  it('shows a program without the comments its port\'s tooling reads, and keeps the file for the recording', () => {
    const entry = table.rs!['send-keys']!
    const key = capabilityCacheKey('rs', 'crates/libtmux/examples/api_input.rs')
    const content = cache[key]!.content
    const marked = `// region: whole\n${content}// endregion\n`
    const [item] = portCapabilities('rs', { rs: { 'send-keys': entry } }, { [key]: { ...cache[key]!, content: marked } })
    expect(item!.code).toBe(content.replace(/\n$/, ''))
    expect(item!.source).toBe(marked.replace(/\n$/, ''))
  })

  it.each(['go', 'ruby', 'ocaml'])('shows no marker line of the %s programs', (owner) => {
    for (const item of portCapabilities(owner, table, cache, model(owner).revision)) {
      expect(item.code.split('\n').filter(isBuildMarker), item.file).toEqual([])
      expect(item.code).toBe(stripBuildMarkers(cache[capabilityCacheKey(owner, item.file)]!.content).replace(/\n$/, ''))
    }
  })

  // The recorder hashed each file as the port holds it, markers included, so the player is asked about that text.
  it.each([['go', 'watch'], ['go', 'run-applications'], ['ruby', 'send-keys']] as const)('keeps the recording of %s/%s playable, its steps found in the program shown', async (owner, id) => {
    const item = portCapabilities(owner, table, cache, model(owner).revision).find((shown) => shown.id === id)!
    const played = await playableCapability(owner, id, item.source)
    expect(played, 'plays for the program the recorder hashed').toBeDefined()
    const planned = viewSteps(played!.capability, item.code, owner).map((step) => step.index)
    expect(planned, 'every step finds its line in the shown program').toEqual(played!.capability.steps.map((_step, index) => index))
  })

  it('refuses an excerpt, and a file that is not a program', () => {
    const ok = table.rs!['send-keys']!
    expect(validateCapability({ ...ok, from: 'let panes' })).toContain('quotes an excerpt; a showcase entry is a whole program')
    expect(validateCapability({ ...ok, more: [] })).toContain('quotes an excerpt; a showcase entry is a whole program')
    const listings = cache[capabilityCacheKey('rs', 'crates/libtmux/examples/api_input.rs')]!.content
    // The body of the example without its imports and main: what a pasted excerpt would be.
    const body = listings.split('\n').slice(9, 36).join('\n')
    expect(programProblems('rust', body)).toEqual(['has no import lines', 'has no entry point'])
    expect(programProblems('rust', listings)).toEqual([])
    const quickstart = stripBuildMarkers(cache[capabilityCacheKey('ruby', 'examples/api/capture.rb')]!.content)
    expect(programProblems('ruby', quickstart)).toEqual([])
    expect(programProblems('ruby', 'require_relative "support"\nExample.run("x") { }\n')).toEqual(['has no import lines', 'uses a helper of the repository'])
    expect(programProblems('go', 'package main\n\nfunc run() {}\n')).toEqual(['has no import lines', 'has no entry point'])
    expect(programProblems('typescript', 'export async function quickstart() {}\n')).toEqual(['has no import lines', 'has no entry point'])
    expect(programProblems('cobol', 'x')).toEqual(['has no completeness rule for cobol'])
    expect(programProblems('rust', `use a;\nfn main() {}\n${'x\n'.repeat(MAX_PROGRAM_LINES)}`)).toEqual([`runs past ${MAX_PROGRAM_LINES} lines`])
  })

  describe('standalone Lua programs with a named callback', () => {
    const program = [
      'local adapter = require("libtmux.runtime.luv")',
      'local function run(runtime)',
      '    return runtime:with_server({}, function() return 42 end):await()',
      'end',
    ].join('\n')

    it.each(['    must(adapter.run(run))', '    print(must(adapter.run(run)))', 'adapter.run(run, {})'])('recognizes %s', (call) => {
      expect(programProblems('lua', program + '\n' + call)).toEqual([])
    })

    it.each(['  local adapter  =  require("libtmux.runtime.luv")', 'local adapter = require "libtmux.runtime.luv"'])('uses the adapter bound by %s', (binding) => {
      const source = program.replace('local adapter = require("libtmux.runtime.luv")', binding)
      expect(programProblems('lua', source + '\nadapter.run(run)')).toEqual([])
    })

    it('allows an indented local callback', () => {
      expect(programProblems('lua', program.replace('local function run', '  local function run') + '\nadapter.run(run)')).toEqual([])
    })

    it('requires a private server call in the program', () => {
      const mention = program.replace('return runtime:with_server({}, function() return 42 end):await()', '-- runtime:with_server({})')
      expect(programProblems('lua', mention + '\nadapter.run(run)')).toContain('does not own a private server')
    })

    it.each([
      '-- adapter.run(run)',
      'other.run(run)',
      'wrapper.adapter.run(run)',
      'wrapper. adapter.run(run)',
      'adapter.run(missing)',
      'local text = [=[\n    must(adapter.run(run))\n]=]',
      '--[=[\n    must(adapter.run(run))\n]=]',
    ])('requires a call to the adapter with a defined callback in %s', (text) => {
      expect(programProblems('lua', program + '\n' + text)).toContain('has no entry point')
    })
  })

  // The fixture is examples/api/capture.rb as libtmux/libtmux-ruby master held it
  // on 2026-11-02 (commit 20744401ee9f78a131592481e251c6a09ac8f5fa, git blob
  // f070fac137b166227b34a79e5b4b0de77cf5ee95, last changed by 2156612): the
  // require sits inside the begin block, after the docs:begin marker, so README
  // excerpts carry it. The fixture stays as it was when the cache moves on, so
  // the indented form keeps its own coverage.
  describe('a Ruby program that wraps its require in a begin block', () => {
    const fixture = readFileSync(new URL('./fixtures/ruby-capture-begin-wrapped.rb', import.meta.url), 'utf8')
    // What a reader sees: the page hides the marker lines before the gate reads the program.
    const wrapped = stripBuildMarkers(fixture)

    it('keeps the shape the fixture exists to cover', () => {
      expect(fixture).toMatch(/^begin\n {2}# docs:begin main\n {2}require "libtmux"$/m)
      expect(fixture).not.toMatch(/^require /m)
      expect(wrapped).toMatch(/^begin\n {2}require "libtmux"$/m)
    })

    it('counts the indented require as the program import', () => {
      expect(programProblems('ruby', wrapped)).toEqual([])
    })

    it('still reports a program with no require', () => {
      const without = wrapped.replace(/^ {2}require "libtmux"\n\n/m, '')
      expect(without).not.toBe(wrapped)
      expect(programProblems('ruby', without)).toEqual(['has no import lines'])
      expect(programProblems('ruby', 'begin\n  # require "libtmux"\n  Foo.run\nend\n')).toEqual(['has no import lines'])
    })

    it('keeps refusing a helper of the repository, indented or not', () => {
      const helper = wrapped.replace('require "libtmux"', 'require_relative "support"')
      expect(programProblems('ruby', helper)).toEqual(['has no import lines', 'uses a helper of the repository'])
      expect(programProblems('ruby', `${wrapped}\nExample.run("x") { }\n`)).toEqual(['uses a helper of the repository'])
    })

    it('still finds the entry point in the wrapped program', () => {
      expect(programProblems('ruby', 'begin\n  require "libtmux"\nend\n')).toEqual([])
      expect(programProblems('ruby', '  require "libtmux"\n')).toEqual(['has no entry point'])
    })

    it('refuses the program a marker line was left in', () => {
      expect(programProblems('ruby', fixture)).toEqual(['shows a site-build marker'])
    })
  })

  // A checkout that is not present cannot be asked; the run says it skipped.
  for (const { owner, id, entry } of entries) {
    const checkout = checkoutFor(owner, undefined) || ''
    const local = [checkout, `${process.env.HOME}/work/libtmux/libtmux-${owner}`].find((path) => existsSync(`${path}/.git`))
    it.skipIf(!local)(`${owner}/${id} runs in that workflow step at that revision`, () => {
      const workflow = execFileSync('git', ['-C', local!, 'show', `${model(owner).revision}:${entry.ci.workflow}`], { encoding: 'utf8', maxBuffer: 1 << 24 })
      expect(workflowStep(workflow, entry.ci, MATRICES[owner as keyof typeof MATRICES]?.events), `${entry.ci.workflow} job ${entry.ci.job} step ${entry.ci.step ?? '(unnamed)'} runs ${entry.ci.command}`).toBe(true)
    })
    if (entry.ci.planOutput) {
      it.skipIf(!local)(`${owner}/${id} is not shown as run once its plan output is not recorded`, () => {
        const workflow = execFileSync('git', ['-C', local!, 'show', `${model(owner).revision}:${entry.ci.workflow}`], { encoding: 'utf8', maxBuffer: 1 << 24 })
        expect(workflowStep(workflow, { ...entry.ci, planOutput: undefined })).toBe(false)
      })
    }
  }
})

describe('a step in a matrix produced by the CI plan', () => {
  const workflow = `name: CI
on:
  pull_request:
  push:
jobs:
  plan:
    outputs:
      matrix: \${{ steps.plan.outputs.matrix }}
    steps:
      - id: plan
        run: plan-ci
  validate:
    needs: plan
    strategy:
      matrix: \${{ fromJSON(needs.plan.outputs.matrix) }}
    steps:
      - name: Check examples
        if: matrix.gate != 'unit'
        run: check-examples
`
  const selected = { name: 'Examples', gate: 'outer' }
  const ci = {
    workflow: '.github/workflows/ci.yml', job: 'validate', step: 'Check examples',
    command: 'check-examples', matrix: { output: 'matrix', cell: selected },
  }
  const plan = { push: [selected], pull_request: [selected] }
  it('accepts a condition that is true in an actual cell on both usual events', () => {
    expect(workflowStep(workflow, ci, plan)).toBe(true)
    expect(workflowStep(workflow.replace("matrix.gate != 'unit'", "${{ matrix.gate == 'outer' }}"), ci, plan)).toBe(true)
    expect(workflowStep(workflow.replace("matrix.gate != 'unit'", "matrix.gate != 'unit' && matrix.name == 'Examples'"), ci, plan)).toBe(true)
    expect(workflowStep(workflow.replace("matrix.gate != 'unit'", ">-\n          matrix.gate != 'unit'\n          && matrix.name == 'Examples'"), ci, plan)).toBe(true)
  })

  it('refuses a missing proof or a planner that no longer emits that cell', () => {
    expect(workflowStep(workflow, ci)).toBe(false)
    expect(workflowStep(workflow, ci, { ...plan, pull_request: [{ name: 'Examples', gate: 'unit' }] })).toBe(false)
    expect(workflowStep(workflow, ci, { push: [selected] })).toBe(false)
    // A step condition compares a string; a list holding the value is not equal to it.
    const listed = { name: 'Examples', gate: ['outer'] }
    expect(workflowStep(workflow, ci, { push: [listed], pull_request: [listed] })).toBe(false)
  })

  it.each([
    ["matrix.gate != 'unit'", "matrix.gate == 'unit'"],
    ["matrix.gate != 'unit'", "matrix.gate != 'unit' && false"],
    ["matrix.gate != 'unit'", "matrix.gate != 'unit' && matrix.name != 'Examples'"],
    ["matrix.gate != 'unit'", "matrix.gate != 'unit' && matrix.other == 'yes'"],
    ["matrix.gate != 'unit'", "matrix.gate == 'unit' || matrix.other == 'yes'"],
    // GitHub compares text without regard to case.
    ["matrix.gate != 'unit'", "matrix.gate != 'Outer'"],
    ["matrix.gate != 'unit'", "matrix.gate != 'unit'\n          && false"],
    ["matrix.gate != 'unit'", '\n          false'],
    ["matrix.gate != 'unit'", '|\n          false'],
    ["matrix.gate != 'unit'", 'always()'],
    ['        run: check-examples', '        continue-on-error: true\n        run: check-examples'],
    ['        run: check-examples', '        run: echo check-examples'],
    ['      - name: Check examples', '      - name: Changed'],
    ['  pull_request:', '  workflow_dispatch:'],
    ['      - id: plan', '      - id: other'],
    ['      - id: plan', '      - id: plan\n        if: false'],
    ['    needs: plan', '    needs: other'],
    ['steps.plan.outputs.matrix', 'steps.plan.outputs.missing'],
  ])('refuses a workflow with %s changed', (before, after) => {
    expect(workflowStep(workflow.replace(before, after), ci, plan)).toBe(false)
  })
})

describe('the step that plans a matrix', () => {
  const workflow = (step: string, { top = '', job = '' } = {}) => `on:
  push:
${top}jobs:
  plan:
${job}    outputs:
      cells: \${{ steps.plan.outputs.cells }}
    steps:
      - uses: actions/checkout@v7
      - name: Plan
        id: plan
${step}
  test:
    needs: plan
    env:
      SCOPE: not the plan's
    strategy:
      matrix:
        group: \${{ fromJSON(needs.plan.outputs.cells) }}
    steps:
      - run: check
`
  const ci = { workflow: '.github/workflows/ci.yml', job: 'test', command: 'check', matrix: { output: 'cells', axis: 'group', cell: { name: 'all' } } }
  const github = { event_name: 'push', ref: 'refs/heads/main', sha: 'c0de' }
  const run = '        run: python3 plan.py'

  it('is read as GitHub runs it on a push, where nothing is dispatched and there is no pull request', () => {
    expect(planStep(workflow(`        env:
          # GitHub fills these in.
          EVENT: \${{ github.event_name }}
          AT: \${{ github.ref }}@\${{ github.sha }}
          FULL: true
          SCOPE: \${{ inputs.scope }} # when dispatched
          BASE: \${{ github.event.pull_request.base.sha }}
          NOTE: 'it''s # here'
          EMPTY:
          UNSET: # nothing by default
        timeout-minutes: 2
${run}`), ci, github)).toEqual({ run: 'python3 plan.py', env: { EVENT: 'push', AT: 'refs/heads/main@c0de', FULL: 'true', SCOPE: '', BASE: '', NOTE: "it's # here", EMPTY: '', UNSET: '' }, output: 'cells' })
  })

  it('has the environment of its workflow and its job, each closer one first', () => {
    const [top, job] = ["env:\n  A: top\n# a note\n  B: top\n  C: '3.10'\n", '    env:\n      B: job\n      D: job\n']
    expect(planStep(workflow(`        env:\n          D: step\n${run}`, { top, job }), ci, github).env).toEqual({ A: 'top', B: 'job', C: '3.10', D: 'step' })
  })

  it('may write its command over several lines, with more keys after it', () => {
    expect(planStep(workflow(`        run: |
          plan --event "\${{ github.event_name }}" \\
            --out "$GITHUB_OUTPUT"

          # and
          check
        env:
          SCOPE: edges`), ci, github)).toEqual({ run: 'plan --event "push" \\\n  --out "$GITHUB_OUTPUT"\n\n# and\ncheck', env: { SCOPE: 'edges' }, output: 'cells' })
  })

  it('ends its command at a line further left, which YAML reads as a comment', () => {
    expect(planStep(workflow(`        run: |
          python3 - <<'PY'
          print('cells=[]')
          PY
      # The next job
    # reads this.`), ci, github).run).toBe("python3 - <<'PY'\nprint('cells=[]')\nPY")
  })

  it('may be in a list at the column of its key, in a file that starts with a marker', () => {
    const text = workflow(run).replace(/^ {6}- (?:.*\n {8})*.*$/gm, (step) => step.replace(/^ {2}/gm, ''))
    expect(text).toContain('\n    - name: Plan\n      id: plan\n')
    expect(planStep(`---\n${text}`, ci, github).run).toBe('python3 plan.py')
  })

  it('may have more keys of its job after the steps', () => {
    expect(planStep(workflow(run).replace('  test:\n', '    env:\n        shell: fish\n  test:\n'), ci, github)).toEqual({ run: 'python3 plan.py', env: { shell: 'fish' }, output: 'cells' })
  })

  it.each([
    ['reads another expression', `        env:\n          SCOPE: \${{ github.event_name == 'push' && 'custom' || inputs.scope }}\n${run}`, 'reads ${{ github.event_name =='],
    ['reads a secret', '        run: plan ${{ secrets.TOKEN }}', 'reads ${{ secrets.TOKEN }}'],
    ['writes its environment on one line', `        env: { SCOPE: custom }\n${run}`, 'env'],
    ['writes a variable over several lines', `        env:\n          SCOPE: |\n            custom\n${run}`, 'env'],
    ['continues a variable on the next line', `        env:\n          SCOPE: a\n            b\n${run}`, 'env'],
    ['escapes a character', `        env:\n          SCOPE: "a\\tb"\n${run}`, 'SCOPE'],
    ['writes a truth that GitHub respells', `        env:\n          FULL: True\n${run}`, 'FULL'],
    ['writes nothing as a word', `        env:\n          FULL: null\n${run}`, 'FULL'],
    ['reads a value not known here', '        run: plan ${{ github.actor }}', 'reads ${{ github.actor }}'],
    ['writes a number that YAML shortens', `        env:\n          TMUX: 3.10\n${run}`, 'TMUX'],
    ['continues its command on the next line', '        run: plan --event push\n          --scope custom', 'command'],
    ['folds its command', '        run: >-\n          plan', 'command'],
    ['runs elsewhere', `        working-directory: tools\n${run}`, 'working-directory'],
    ['runs in another shell', `        shell: python\n${run}`, 'shell'],
    ['runs an action', '        uses: ./plan', 'uses'],
    ['has no command', '        env:\n          SCOPE: edges', 'command'],
  ])('is refused when it %s', (_case, step, reason) => {
    expect(() => planStep(workflow(step), ci, github)).toThrow(reason)
  })

  it.each([
    ['defaults for the workflow', { top: 'defaults:\n  run:\n    shell: python\n' }, 'defaults'],
    ['defaults for its job', { job: '    defaults:\n      run:\n        working-directory: tools\n' }, 'defaults'],
    ['a container', { job: '    container:\n      image: alpine\n      env:\n        SCOPE: custom\n' }, 'container'],
    ['a matrix of its own', { job: '    strategy:\n      matrix:\n        scope: [custom]\n' }, 'strategy'],
    ['a quoted key', { job: '    "env":\n      SCOPE: custom\n' }, '"env"'],
  ])('is refused under %s', (_case, places, reason) => {
    expect(() => planStep(workflow(run, places), ci, github)).toThrow(`uses \`${reason}\``)
  })

  it('is refused when another step can set its variables', () => {
    const text = workflow(run).replace('      - name: Plan\n', '      - run: echo SCOPE=custom >> "$GITHUB_ENV"\n      - name: Plan\n')
    expect(() => planStep(text, ci, github)).toThrow('GITHUB_ENV')
  })

  it.each([
    ['another step writes the output', workflow(run).replace('id: plan', 'id: other')],
    ['the step may be skipped', workflow(`        if: false\n${run}`)],
    ['the condition is on the next line', workflow(`        if:\n          false\n${run}`)],
  ])('is not found when %s', (_case, text) => {
    expect(() => planStep(text, ci, github)).toThrow('no step')
  })
})

describe('a step that runs each module of a group the CI plan produces', () => {
  // The shape of libtmux-go's tests workflow: the plan writes module groups, an
  // empty list skips the job, and the step visits every module of its group.
  const workflow = `name: tests
on:
  push:
    branches: [master]
  pull_request:
jobs:
  plan:
    outputs:
      test-groups: \${{ steps.plan.outputs.test-groups }}
      go-versions: \${{ steps.plan.outputs.go-versions }}
    steps:
      - name: Plan the lanes
        id: plan
        run: python3 scripts/ci-plan/ci_plan.py
  test:
    name: test (\${{ matrix.group.name }}, \${{ matrix.go-version }})
    needs: plan
    if: \${{ needs.plan.outputs.test-groups != '[]' }}
    strategy:
      fail-fast: false
      matrix:
        group: \${{ fromJSON(needs.plan.outputs.test-groups) }}
        go-version: \${{ fromJSON(needs.plan.outputs.go-versions) }}
    steps:
      - name: Vet and test \${{ matrix.group.name }}
        run: |
          set -euo pipefail
          for mod in \${{ join(matrix.group.modules, ' ') }}; do
            (
              cd "$mod"
              go test ./...
            )
          done
`
  const ci = {
    workflow: '.github/workflows/tests.yml', job: 'test', step: 'Vet and test ${{ matrix.group.name }}',
    command: 'go test ./...', where: 'examples', planOutput: 'test-groups',
    matrix: { output: 'test-groups', axis: 'group', cell: { modules: 'examples' } },
  }
  // What libtmux-go's planner at 3d8b116 writes as test-groups for each case.
  const master = [
    { name: 'core', modules: ['.'] },
    { name: 'mcp', modules: ['mcp'] },
    { name: 'consumers', modules: ['examples', 'workspace', 'benchmarks', 'internal/tools'] },
  ]
  const examplesChanged = [{ name: 'examples', modules: ['examples'] }]
  const plan = { push: master, pull_request: examplesChanged }

  it('accepts a module that a planned group holds on both usual events', () => {
    expect(workflowStep(workflow, ci, plan)).toBe(true)
    expect(workflowStep(workflow, ci, { push: master, pull_request: master })).toBe(true)
  })

  it('refuses an event whose plan has no group with the module', () => {
    expect(workflowStep(workflow, ci)).toBe(false)
    expect(workflowStep(workflow, ci, { push: master })).toBe(false)
    // A pull request that changes only Markdown, or only the mcp module, at 3d8b116.
    expect(workflowStep(workflow, ci, { push: master, pull_request: [] })).toBe(false)
    expect(workflowStep(workflow, ci, { push: master, pull_request: [{ name: 'mcp', modules: ['mcp'] }] })).toBe(false)
  })

  it('proves only push for an entry that claims only push', () => {
    const pushed = { ...ci, events: ['push'] as const }
    expect(workflowStep(workflow, pushed, { push: master })).toBe(true)
    expect(workflowStep(workflow, pushed, { push: master, pull_request: [] })).toBe(true)
    expect(workflowStep(workflow, pushed, { push: [{ name: 'mcp', modules: ['mcp'] }], pull_request: examplesChanged })).toBe(false)
    expect(workflowStep(workflow, pushed)).toBe(false)
    expect(workflowStep(workflow.replace('    branches: [master]\n', "    branches: [master]\n    paths: ['examples/**']\n"), pushed, { push: master })).toBe(false)
    expect(workflowStep(workflow.replace('  push:\n    branches: [master]\n', ''), pushed, { push: master })).toBe(false)
  })

  it.each([
    ["test-groups != '[]'", "test-groups == '[]'"],
    ["test-groups != '[]'", "go-versions != '[]'"],
    ["test-groups != '[]'", "test-groups != '[]' || github.ref == 'x'"],
    ["test-groups != '[]'", "test-groups != ''"],
    ['        group: ${{', '        include: ${{'],
    ['        go-version:', "        exclude:\n          - go-version: '1.26'\n        go-version:"],
    ['fromJSON(needs.plan.outputs.test-groups)', 'fromJSON(needs.plan.outputs.go-versions)'],
    ["join(matrix.group.modules, ' ')", "join(matrix.group.name, ' ')"],
    ["for mod in ${{ join(matrix.group.modules, ' ') }}; do", 'for mod in .; do'],
    ['cd "$mod"', 'cd .'],
    ['              go test ./...\n            )\n          done\n', '            )\n          done\n          go test ./...\n'],
    ['      - name: Vet and test', "      - if: matrix.group.name == 'consumers'\n        name: Vet and test"],
    ['test-groups: ${{ steps.plan.outputs.test-groups }}', "test-groups: '[]'"],
    ['    needs: plan', '    needs: other'],
  ])('refuses a workflow with %s changed', (before, after) => {
    const changed = workflow.replace(before, after)
    expect(changed).not.toBe(workflow)
    expect(workflowStep(changed, ci, plan)).toBe(false)
  })

  it.each([
    ['no plan output', { ...ci, planOutput: undefined }],
    ['another plan output', { ...ci, planOutput: 'go-versions' }],
    ['the whole matrix', { ...ci, matrix: { ...ci.matrix, axis: undefined } }],
    ['another directory in the caption', { ...ci, where: 'workspace' }],
    ['a working directory', { ...ci, directory: 'examples' }],
  ])('refuses an entry with %s', (_name, changed) => {
    expect(workflowStep(workflow, changed, plan)).toBe(false)
  })

  it('refuses claimed events without push', () => {
    const ok = table.rs!['send-keys']!
    expect(validateCapability({ ...ok, ci: { ...ok.ci, events: ['push', 'pull_request'] } })).toEqual([])
    for (const events of [[], ['pull_request'], ['push', 'push'], ['push', 'schedule']]) {
      expect(validateCapability({ ...ok, ci: { ...ok.ci, events: events as never } }), events.join()).toEqual(['claims CI events other than push, or push and pull_request'])
    }
  })

  it('refuses a planned matrix on a pull request, whose plan depends on the files it changes', () => {
    const ok = table.lua!['watch']!
    for (const events of [undefined, ['push', 'pull_request']] as const) {
      expect(validateCapability({ ...ok, ci: { ...ok.ci, events } })).toEqual(['claims a planned matrix for events other than push'])
    }
  })

  it('refuses an axis that is not a matrix key', () => {
    const ok = table.lua!['watch']!
    expect(ok.ci.matrix).toBeDefined()
    expect(validateCapability({ ...ok, ci: { ...ok.ci, matrix: { ...ok.ci.matrix!, axis: 'group' } } })).toEqual([])
    expect(validateCapability({ ...ok, ci: { ...ok.ci, matrix: { ...ok.ci.matrix!, axis: 'group.name' } } })).toEqual(['names no matrix cell'])
  })
})

describe('a job a path filter can skip on a pull request', () => {
  // The shape of libtmux-ocaml's workflow at bd058a4fb: a changes job reads the paths on a pull request and says
  // 'true' on every other event, and the native job runs unless a pull request changed nothing it covers.
  const workflow = `name: OCaml
on:
  push:
    branches: [master]
  pull_request:
  workflow_dispatch:
jobs:
  changes:
    runs-on: ubuntu-slim
    outputs:
      ocaml: \${{ github.event_name == 'pull_request' && steps.filter.outputs.ocaml || 'true' }}
    steps:
      - uses: dorny/paths-filter@v4
        if: github.event_name == 'pull_request'
        id: filter
  lint:
    runs-on: ubuntu-slim
    steps:
      - run: true
  gate:
    if: github.ref == 'x'
    steps:
      - run: true
  native:
    runs-on: ubuntu-latest
    needs: [changes]
    if: needs.changes.result == 'success' && (github.event_name != 'pull_request' || needs.changes.outputs.ocaml == 'true')
    strategy:
      matrix:
        tmux: ['3.3a', '3.8']
    steps:
      - name: Execute the standalone showcase programs
        run: opam exec -- python3 test/showcase_test.py
`
  const ci = {
    workflow: '.github/workflows/ocaml.yml', job: 'native', step: 'Execute the standalone showcase programs',
    command: 'opam exec -- python3 test/showcase_test.py', events: ['push'] as const,
  }
  const gate = "needs.changes.result == 'success' && (github.event_name != 'pull_request' || needs.changes.outputs.ocaml == 'true')"

  it('proves the job runs on push, where the filter cannot skip it', () => {
    expect(workflowStep(workflow, ci)).toBe(true)
    for (const condition of [
      `\${{ ${gate} }}`, "github.event_name != 'pull_request'", "!(github.event_name == 'pull_request')",
      "github.event_name == 'PUSH'", "(github.event_name == 'push') && needs.changes.result == 'success'",
      "github.event_name == 'push' || github.event_name == 'merge_group'",
    ]) {
      expect(workflowStep(workflow.replace(gate, condition), ci), condition).toBe(true)
    }
    expect(workflowStep(workflow.replace('needs: [changes]', 'needs: [changes, lint]'), ci)).toBe(true)
  })

  it('refuses the same job for an entry that claims pull requests or names no events', () => {
    expect(workflowStep(workflow, { ...ci, events: ['push', 'pull_request'] })).toBe(false)
    expect(workflowStep(workflow, { ...ci, events: undefined })).toBe(false)
  })

  it.each([
    ['a test of the paths output alone', "needs.changes.outputs.ocaml == 'true'"],
    ['the paths output required beside the event', "github.event_name != 'pull_request' && needs.changes.outputs.ocaml == 'true'"],
    ['an event test that skips push', "github.event_name == 'pull_request' || needs.changes.outputs.ocaml == 'true'"],
    ['a push test negated', "!(github.event_name != 'pull_request')"],
    ['a negation without parentheses', "!github.event_name == 'pull_request'"],
    ['a function', "always() && github.event_name != 'pull_request'"],
    ['the result of a job it does not need', "needs.lint.result == 'success' && github.event_name != 'pull_request'"],
    ['a result other than success', "needs.changes.result == 'failure' || github.event_name == 'pull_request'"],
    ['the ref', "github.ref == 'refs/heads/master'"],
    ['an unclosed parenthesis', "(github.event_name != 'pull_request'"],
    ['a trailing operator', "github.event_name != 'pull_request' &&"],
    ['a block scalar', ">-\n      github.event_name != 'pull_request'"],
    ['a part on the next line', "github.event_name != 'pull_request'\n      && false"],
  ])('refuses %s', (_name, condition) => {
    expect(workflowStep(workflow.replace(gate, condition), ci)).toBe(false)
  })

  it.each([
    ['a needed job that is itself conditional', workflow.replace('needs: [changes]', 'needs: [changes, gate]')],
    ['a needed job that may fail', workflow.replace('  changes:\n', '  changes:\n    continue-on-error: true\n')],
    ['a job that may fail', workflow.replace('    runs-on: ubuntu-latest\n', '    runs-on: ubuntu-latest\n    continue-on-error: true\n')],
    ['a path filter on push', workflow.replace('    branches: [master]\n', "    branches: [master]\n    paths: ['lib/**']\n")],
    ['an ignored branch on push', workflow.replace('    branches: [master]\n', '    branches-ignore: [master]\n')],
    ['no push trigger', workflow.replace('  push:\n    branches: [master]\n', '')],
    ['a step condition', workflow.replace('      - name: Execute', "      - if: matrix.tmux == '3.8'\n        name: Execute")],
  ])('refuses %s', (_name, changed) => {
    expect(changed).not.toBe(workflow)
    expect(workflowStep(changed, ci)).toBe(false)
  })
})

describe('the workflow step an entry records', () => {
  const workflow = `name: ci
jobs:
  gates:
    steps:
      - uses: actions/checkout@v4
      - name: Gate the MCP server
        working-directory: packages/mcp
        run: bun run typecheck && bun run test && bun run test:package
      - name: Gate the examples
        working-directory: examples
        run: bun run typecheck && bun run test
  other:
    steps:
      - name: Gate the examples
        working-directory: examples
        run: echo none
`
  const ci = { workflow: '.github/workflows/x.yml', job: 'gates', step: 'Gate the examples', directory: 'examples', command: 'bun run typecheck && bun run test' }
  it('finds the named step in its job with its directory and command', () => {
    expect(workflowStep(workflow, ci)).toBe(true)
  })
  it('fails when the step is removed, though another step runs the same command prefix', () => {
    expect(workflowStep(workflow.replace(/ {6}- name: Gate the examples\n {8}working-directory: examples\n {8}run: bun run typecheck && bun run test\n/, ''), ci)).toBe(false)
  })
  it.each([
    ['a step guarded by if', workflow.replace('        run: bun run typecheck && bun run test\n  other', "        if: github.ref == 'x'\n        run: bun run typecheck && bun run test\n  other")],
    ['a step that may fail', workflow.replace('        run: bun run typecheck && bun run test\n  other', '        continue-on-error: true\n        run: bun run typecheck && bun run test\n  other')],
    ['a command that only prefixes another', workflow.replace('        run: bun run typecheck && bun run test\n  other', '        run: bun run typecheck && bun run test:package\n  other')],
    ['a command whose failure is swallowed', workflow.replace('        run: bun run typecheck && bun run test\n  other', '        run: bun run typecheck && bun run test || true\n  other')],
    ['a command that runs only after another fails', workflow.replace('        run: bun run typecheck && bun run test\n  other', '        run: false || bun run typecheck && bun run test\n  other')],
    ['a command inside a string', workflow.replace('        run: bun run typecheck && bun run test\n  other', '        run: echo "bun run typecheck && bun run test"\n  other')],
  ])('refuses %s', (_name, changed) => {
    expect(workflowStep(changed, ci)).toBe(false)
  })
  describe('a job that waits on its workflow\'s plan', () => {
    const planned = `name: ci
jobs:
  plan:
    runs-on: ubuntu-24.04
    outputs:
      run_cells: \${{ steps.plan.outputs.run_cells }}
      run_development: \${{ steps.plan.outputs.run_development }}
      scope: \${{ steps.plan.outputs.scope }}
    steps:
      - uses: actions/checkout@v4
      - name: Plan the run
        id: plan
        run: ruby scripts/ci-plan
  gate:
    if: github.ref == 'x'
    runs-on: ubuntu-24.04
    steps:
      - run: true
  lint:
    runs-on: ubuntu-24.04
    steps:
      - run: true
  cell:
    needs: plan
    if: needs.plan.outputs.run_cells == 'true'
    runs-on: ubuntu-24.04
    steps:
      - name: Run the complete cell
        run: >-
          bundle exec scripts/matrix
          --output build/matrix
`
    const cell = { workflow: '.github/workflows/x.yml', job: 'cell', step: 'Run the complete cell', planOutput: 'run_cells', command: 'bundle exec scripts/matrix --output build/matrix' }
    const gated = "    if: needs.plan.outputs.run_cells == 'true'\n"
    it('accepts the flag its plan job publishes', () => {
      expect(workflowStep(planned, cell)).toBe(true)
      expect(workflowStep(planned.replace('needs: plan', 'needs: [lint, plan]'), cell)).toBe(true)
      expect(workflowStep(planned.replace('    needs: plan\n', '    needs:\n      - lint\n      - plan\n'), cell)).toBe(true)
      expect(workflowStep(planned.replace('    needs: plan\n', '    needs:\n      - lint\n      # the plan decides\n      - plan # first\n'), cell)).toBe(true)
      expect(workflowStep(planned.replace('needs: plan', 'needs: [lint,\n      plan]'), cell)).toBe(true)
      expect(workflowStep(planned.replace('needs: plan', 'needs: [\n      lint, # first\n      plan,\n    ]'), cell)).toBe(true)
      expect(workflowStep(planned.replace("run_cells == 'true'", "run_cells == 'true' # the plan decides"), cell)).toBe(true)
      expect(workflowStep(planned.replace('id: plan', 'id: decide').replace('steps.plan.outputs.run_cells', 'steps.decide.outputs.run_cells'), cell)).toBe(true)
      expect(workflowStep(planned.replace('    runs-on: ubuntu-24.04\n    outputs:', '    runs-on: ubuntu-24.04\n    continue-on-error: false\n    outputs:'), cell)).toBe(true)
    })
    it.each([
      ['an event test', planned.replace(gated, "    if: github.event_name == 'workflow_dispatch'\n")],
      ['a flag the plan job does not declare', planned.replace(gated, "    if: needs.plan.outputs.run_other == 'true'\n")],
      ['a flag the entry does not name', planned.replace(gated, "    if: needs.plan.outputs.run_development == 'true'\n")],
      ['a condition with a comment that looks like a pass', planned.replace(gated, "    if: github.ref == 'x' # continue-on-error: false\n")],
      ['a flag compared with another value', planned.replace("run_cells == 'true'", "run_cells != 'true'")],
      ['a condition added to the flag', planned.replace("run_cells == 'true'", "run_cells == 'true' && github.ref == 'x'")],
      ['a plan the job does not need', planned.replace('    needs: plan\n', '')],
      ['another job in needs', planned.replace('needs: plan', 'needs: other')],
      ['a plan named only in a comment', planned.replace('needs: plan', 'needs: [other] # plan')],
      ['a plan named only in a block-list comment', planned.replace('    needs: plan\n', '    needs:\n      - other # plan\n')],
      ['a conditional job beside the plan', planned.replace('needs: plan', 'needs: [plan, gate]')],
      ['a conditional job beside the plan in a block list', planned.replace('    needs: plan\n', '    needs:\n      - plan\n      - gate\n')],
      ['a conditional job on the second line of a wrapped flow list', planned.replace('needs: plan', 'needs: [plan,\n      gate]')],
      ['a conditional job on the third line of a wrapped flow list', planned.replace('needs: plan', 'needs: [plan,\n      lint,\n      gate,\n    ]')],
      ['a job beside the plan on a wrapped line that needs a conditional job', planned.replace('needs: plan', 'needs: [plan,\n      lint]').replace('  lint:\n', '  lint:\n    needs: gate\n')],
      ['a tolerated job beside the plan', planned.replace('needs: plan', 'needs: [plan, gate]').replace("    if: github.ref == 'x'\n", '    continue-on-error: true\n')],
      ['a job beside the plan that needs a conditional job', planned.replace('needs: plan', 'needs: [plan, lint]').replace('  lint:\n', '  lint:\n    needs: gate\n')],
      ['a job beside the plan that the workflow does not define', planned.replace('needs: plan', 'needs: [plan, absent]')],
      ['a job beside the plan that needs the job', planned.replace('needs: plan', 'needs: [plan, lint]').replace('  lint:\n', '  lint:\n    needs: cell\n')],
      ['a plan job that is itself conditional', planned.replace('  plan:\n', "  plan:\n    if: github.ref == 'x'\n")],
      ['a plan job whose condition carries a comment that looks like a pass', planned.replace('  plan:\n', "  plan:\n    if: github.ref == 'x' # continue-on-error: false\n")],
      ['a plan job that may fail', planned.replace('  plan:\n', '  plan:\n    continue-on-error: true\n')],
      ['a plan job that needs a conditional job', planned.replace('  plan:\n', '  plan:\n    needs: gate\n')],
      ['a plan job that needs an unconditional job', planned.replace('  plan:\n', '  plan:\n    needs: lint\n')],
      ['a plan job that is not in the workflow', planned.replace('  plan:\n', '  planner:\n')],
      ['a plan output that is hard-wired', planned.replace('run_cells: ${{ steps.plan.outputs.run_cells }}', "run_cells: 'false'")],
      ['a plan output that reads a missing step', planned.replace('run_cells: ${{ steps.plan.outputs.run_cells }}', 'run_cells: ${{ steps.absent.outputs.run_cells }}')],
      ['a plan output that reads another flag of the step', planned.replace('run_cells: ${{ steps.plan.outputs.run_cells }}', 'run_cells: ${{ steps.plan.outputs.scope }}')],
      ['a plan that does not declare outputs', planned.replace(/ {4}outputs:\n( {6}.*\n)+/, '')],
      ['a plan whose only step is skipped', planned.replace('      - uses: actions/checkout@v4\n', '').replace('        id: plan\n', "        id: plan\n        if: false\n")],
      ['a plan step that may fail', planned.replace('        id: plan\n', '        id: plan\n        continue-on-error: true\n')],
      ['a plan step with no id', planned.replace('        id: plan\n', '')],
      ['a job that may fail', planned.replace(gated, '    continue-on-error: true\n')],
      ['a job that may fail and waits on the plan', planned.replace(gated, `${gated}    continue-on-error: true\n`)],
    ])('still refuses %s', (_name, changed) => {
      expect(changed).not.toBe(planned)
      expect(workflowStep(changed, cell)).toBe(false)
    })
    it('accepts the plan only for an entry that names its flag', () => {
      expect(workflowStep(planned, { ...cell, planOutput: undefined })).toBe(false)
      expect(workflowStep(planned, { ...cell, planOutput: 'run_development' })).toBe(false)
      expect(workflowStep(planned.replaceAll('run_cells', 'run_development'), { ...cell, planOutput: 'run_development' })).toBe(true)
    })
    it('refuses a plan output name that is not a name', () => {
      const ok = table.ruby!['send-keys']!
      expect(ok.ci.planOutput).toBe('run_cells')
      expect(validateCapability(ok)).toEqual([])
      expect(validateCapability({ ...ok, ci: { ...ok.ci, planOutput: 'run_cells.*' } })).toEqual(['names a plan output that is not a workflow output name'])
      expect(workflowStep(planned, { ...cell, planOutput: '.*' })).toBe(false)
    })
  })
  it.each([
    ['another name', { ...ci, step: 'Gate the workspace' }],
    ['another directory', { ...ci, directory: 'packages/mcp' }],
    ['no directory', { ...ci, directory: undefined }],
    ['another job', { ...ci, job: 'other' }],
    ['a missing job', { ...ci, job: 'absent' }],
    ['another command', { ...ci, command: 'bun run build' }],
  ])('refuses %s', (_name, changed) => {
    expect(workflowStep(workflow, changed)).toBe(false)
  })
})

describe('the showcase component', () => {
  it('shows the Haskell private daemon quickstart with one complete view and public API links', async () => {
    const { Window } = await import('happy-dom')
    const { createComponent, renderTemplate } = await import('astro/runtime/server/index.js')
    const { loadAstroTemplate, renderAstroTemplate } = await import('./astro-templates')
    const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre>${props.code}</pre>`)
    // The plain example, which a port shows until its recording is played: the recording is turned away.
    const corePlayer = await import('../src/lib/core-player')
    const template = await loadAstroTemplate('components/CoreShowcase.astro', {
      real: ['components/HomeExample.astro'], modules: { 'astro-expressive-code/components': { Code }, '../lib/core-player': { ...corePlayer, playableCapability: async () => undefined } },
    })
    const window = new Window()
    try {
      const source = readFileSync(new URL('../src/components/HomeExample.astro', import.meta.url), 'utf8')
      window.document.head.innerHTML = `<style>${source.match(/<style>([\s\S]*?)<\/style>/)![1]}</style>`
      window.document.body.innerHTML = await renderAstroTemplate(template, { props: { port: 'haskell' } })
      expect(window.document.querySelector('[data-capability-panel]')?.getAttribute('data-capability-panel')).toBe('typed-graph')
      const view = window.document.querySelector('[data-home-view]')!
      expect(view?.getAttribute('data-home-view')).toBe('full')
      expect(window.getComputedStyle(view).display).toBe('block')
      expect(window.document.querySelectorAll('[data-home-view]')).toHaveLength(1)
      expect(window.document.querySelector('input, [data-with-cleanup], [data-without-cleanup]')).toBeNull()
      expect(window.document.querySelector('[data-core-apis]')).not.toBeNull()
      expect(view.textContent).toContain('Tmux.withOwnedServer Tmux.defaultOwnedServerConfig')
      expect(view.textContent).toContain('Tmux.createSession')
      expect([...window.document.querySelectorAll('[data-home-command]')].map((command) => command.textContent?.trim()))
        .toEqual(['cabal update', 'cabal run --verbose=0 mutate-graph'])
    } finally { await window.happyDOM.abort() }
  })
  it('sends the reader to more files only when the program has some', async () => {
    const { createComponent, renderTemplate } = await import('astro/runtime/server/index.js')
    const { loadAstroTemplate, renderAstroTemplate } = await import('./astro-templates')
    const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre>${props.code}</pre>`)
    const corePlayer = await import('../src/lib/core-player')
    const template = await loadAstroTemplate('components/CoreShowcase.astro', {
      real: ['components/HomeExample.astro'], modules: { 'astro-expressive-code/components': { Code }, '../lib/core-player': { ...corePlayer, playableCapability: async () => undefined } },
    })
    const save = async (port: string) => /Save the program above as [\s\S]*?\.<\/p>/.exec(await renderAstroTemplate(template, { props: { port } }))![0]
    expect(await save('php')).toMatch(/in a new directory\s*\.<\/p>/)
    expect(await save('haskell')).toContain('in a new directory, along with the files below.')
  })
  // Record 0088 with 0058: frames in one column share a left edge, so a shared line in one player moves them all in together.
  it('gives sibling players the same hang when only one of them has a shared line', async () => {
    const { Window } = await import('happy-dom')
    const { createComponent, renderTemplate } = await import('astro/runtime/server/index.js')
    const { loadAstroTemplate, renderAstroTemplate } = await import('./astro-templates')
    const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre>${props.code}</pre>`)
    const template = await loadAstroTemplate('components/CoreShowcase.astro', {
      stubs: {
        'components/HomeExample.astro': '---\n---\n<div />',
        'components/core/CorePlayer.astro': '---\nconst { capabilityId = "typed-graph", hang } = Astro.props\n---\n<div data-core-player={capabilityId} data-hang={String(hang)} />',
      },
      modules: { 'astro-expressive-code/components': { Code } },
    })
    const window = new Window()
    try {
      window.document.body.innerHTML = await renderAstroTemplate(template, { url: 'https://libtmux.org/go/', props: { port: 'go', links: [] } })
      const players = [...window.document.querySelectorAll('[data-core-player]')].map((player) => [player.getAttribute('data-core-player'), player.getAttribute('data-hang')])
      expect(players.map(([id]) => id).sort()).toEqual(['run-applications', 'typed-graph', 'watch'])
      // Only run-applications and watch put two steps on one line; typed-graph has none, and still moves in with them.
      expect(players.map(([, hang]) => hang)).toEqual(['2', '2', '2'])
    } finally { await window.happyDOM.abort() }
  })
  it('leads with the quickstart, then each program once, and shows a port with only the quickstart that one panel, with no list', async () => {
    const { Window } = await import('happy-dom')
    const { createComponent, renderTemplate } = await import('astro/runtime/server/index.js')
    const { loadAstroTemplate, renderAstroTemplate } = await import('./astro-templates')
    const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre data-code>${props.code}</pre>`)
    const template = await loadAstroTemplate('components/CoreShowcase.astro', {
      stubs: {
        'components/HomeExample.astro': '---\nconst { port, heading } = Astro.props\n---\n<div data-home-example={port} data-heading={String(heading)} />',
        'components/core/CorePlayer.astro': '---\nconst { capabilityId = "typed-graph" } = Astro.props\n---\n<div data-core-player={capabilityId} />',
      },
      modules: { 'astro-expressive-code/components': { Code } },
    })
    const render = async (port: string) => {
      const window = new Window()
      window.document.body.innerHTML = await renderAstroTemplate(template, {
        url: `https://libtmux.org/${port}/`,
        props: { port, links: [{ href: '/x/core/', label: 'Core Library documentation →' }, { href: '/x/examples/', label: 'More examples →' }] },
      })
      return window.document as unknown as Document
    }
    const doc = await render('rs')
    const programs = portCapabilities('rs', table, cache).map((item) => item.id)
    const options = [...doc.querySelectorAll('[data-capability-option]')].map((a) => a.getAttribute('data-capability-option'))
    expect(options).toEqual(['typed-graph', ...programs])
    expect([...doc.querySelectorAll('[data-capability-panel]')].map((a) => a.getAttribute('data-capability-panel'))).toEqual(options)
    expect(doc.querySelector('[data-capability-panel="typed-graph"] [data-core-player]')!.getAttribute('data-core-player'), 'the quickstart plays its recording').toBe('typed-graph')
    expect(doc.querySelectorAll('[data-capability-panel][data-default]')).toHaveLength(1)
    expect(doc.querySelector('[data-capability-option]')!.getAttribute('href')).toBe('?capability=typed-graph')
    expect(doc.querySelector('input, label, [data-capability-search]'), 'no search box for a list this short').toBeNull()
    expect(doc.querySelectorAll('[data-capability-option]').length).toBeLessThanOrEqual(8)
    // The list is the site's shared picker: a closed dropdown that names the current example, with a count and one check.
    const menu = doc.querySelector('details.doc-picker[data-doc-picker]')!
    expect(menu.querySelector('summary')!.textContent!.replace(/\s+/g, ' ').trim()).toBe(`Example: Navigate a session 1 of ${options.length}`)
    expect(menu.querySelector('.doc-picker-count')!.textContent).toBe(String(options.length))
    const names = [...(await render('ocaml')).querySelectorAll('[data-capability-name]')].map((name) => name.textContent!)
    expect(names.some((name) => / tmux \d/.test(name)), 'a name and its tmux version are read as two words').toBe(true)
    expect(names.filter((name) => /\Stmux \d/.test(name))).toEqual([])
    expect(menu.querySelectorAll('[data-picker-panel] nav[aria-label="Examples"] [data-picker-option]')).toHaveLength(options.length)
    const next = menu.nextElementSibling!
    expect(next.matches('button[data-capability-next]') && next.getAttribute('aria-label')).toBe('Next example')
    expect([...menu.querySelectorAll('.doc-picker-check:not([hidden])')].map((check) => check.closest('a')!.getAttribute('data-capability-option'))).toEqual(['typed-graph'])
    // One APIs-used list per capability, each linking the reference and capped with a "+N more" link.
    const lists = [...doc.querySelectorAll('[data-apis-for]')]
    expect(lists.map((list) => list.getAttribute('data-apis-for'))).toEqual(options)
    for (const list of lists) {
      const hrefs = [...list.querySelectorAll('a')].map((a) => a.getAttribute('href'))
      expect(hrefs.length).toBeGreaterThan(1)
      expect(hrefs.every((href) => href!.startsWith('/rs/reference/')), list.getAttribute('data-apis-for')!).toBe(true)
    }
    expect(lists[0]!.textContent).toContain('Server::new_session')
    expect(lists[0]!.textContent).toMatch(/\+19 more/)
    expect(doc.querySelector('.core-showcase__apis-title')!.textContent).toBe('APIs used')
    expect(doc.body.textContent, 'the CI sentence moved to the page footer').not.toContain('The whole program')
    expect(doc.querySelector('.core-showcase__source')).toBeNull()
    expect([...doc.querySelectorAll('.core-showcase__links a')].map((a) => a.textContent)).toEqual(['Core Library documentation →', 'More examples →'])
    const ts = await render('ts')
    expect(portCapabilities('ts', table, cache), 'ts has only its quickstart').toEqual([])
    expect([...ts.querySelectorAll('[data-capability-panel]')].map((panel) => panel.getAttribute('data-capability-panel'))).toEqual(['typed-graph'])
    expect(ts.querySelector('[data-capability-panel="typed-graph"][data-default] [data-core-player]')).not.toBeNull()
    expect(ts.querySelector('.core-showcase__picker, [data-capability-option]'), 'no list of one').toBeNull()
    expect(ts.querySelector('.core-showcase__head'), 'no empty line above a demo without a heading or a list').toBeNull()
    expect(ts.querySelector('[data-apis-for="typed-graph"]'), 'no empty API list when use detection is not qualified').toBeNull()
  })

  it('draws each capability once on every port, because the script selects panels by id', async () => {
    const { Window } = await import('happy-dom')
    const { createComponent, renderTemplate } = await import('astro/runtime/server/index.js')
    const { loadAstroTemplate, renderAstroTemplate } = await import('./astro-templates')
    const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre data-code>${props.code}</pre>`)
    const template = await loadAstroTemplate('components/CoreShowcase.astro', {
      stubs: {
        'components/HomeExample.astro': '---\n---\n<div data-home-example />',
        'components/core/CorePlayer.astro': '---\n---\n<div data-core-player />',
      },
      modules: { 'astro-expressive-code/components': { Code } },
    })
    for (const port of Object.keys(PORT_BY_SLUG)) {
      const window = new Window()
      window.document.body.innerHTML = await renderAstroTemplate(template, { url: `https://libtmux.org/${port}/`, props: { port } })
      const doc = window.document as unknown as Document
      const panels = [...doc.querySelectorAll('[data-capability-panel]')].map((panel) => panel.getAttribute('data-capability-panel'))
      expect(new Set(panels).size, `${port} panels ${panels.join(', ')}`).toBe(panels.length)
      expect([...doc.querySelectorAll('[data-capability-option]')].map((a) => a.getAttribute('data-capability-option')), port).toEqual(panels.length > 1 ? panels : [])
    }
  })

  it('plays a capability whose recording is of its cached program, and keeps a plain block for one without', async () => {
    const { Window } = await import('happy-dom')
    const { createComponent, renderTemplate } = await import('astro/runtime/server/index.js')
    const { loadAstroTemplate, renderAstroTemplate } = await import('./astro-templates')
    const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre data-code>${props.code}</pre>`)
    const template = await loadAstroTemplate('components/CoreShowcase.astro', {
      real: ['components/ProseText.astro'],
      stubs: {
        'components/HomeExample.astro': '---\n---\n<div data-home-example />',
        'components/core/CorePlayer.astro': '---\nconst { capabilityId, options, run } = Astro.props\n---\n<div data-core-player={capabilityId} data-options={String(options)} data-run={String(run)} />',
      },
      modules: { 'astro-expressive-code/components': { Code } },
    })
    const render = async (port: string) => {
      const window = new Window()
      window.document.body.innerHTML = await renderAstroTemplate(template, { url: `https://libtmux.org/${port}/`, props: { port } })
      return window.document as unknown as Document
    }
    const go = await render('go')
    for (const id of ['watch', 'run-applications']) {
      const panel = go.querySelector(`[data-capability-panel="${id}"]`)!
      expect(panel.querySelector('[data-core-player]')!.getAttribute('data-core-player'), id).toBe(id)
      expect(panel.querySelector('[data-core-player]')!.getAttribute('data-options'), 'no toggles for a program with one view').toBe('false')
      expect(panel.querySelector(':scope > [data-code]'), `${id} is not also drawn as a plain block`).toBeNull()
      const run = panel.querySelector('.core-showcase__run')!
      expect(run.textContent).toContain(id === 'watch' ? 'tmux 3.7 or newer' : 'tmux 3.8 or newer')
      expect(run.textContent).toContain(`go get github.com/libtmux/libtmux-go/tmux@${model('go').revision}`)
      expect(run.textContent).toContain('TMUX_TMPDIR="$dir" go run .')
      expect(run.textContent).toContain(id === 'watch' ? 'heard the rename' : 'stdout is a terminal')
      expect(run.querySelector('a[href*="/blob/"]')?.getAttribute('href')).toContain(`/${model('go').revision}/`)
    }
    const ruby = await render('ruby')
    const items = portCapabilities('ruby', table, cache)
    expect(ruby.querySelectorAll('.core-showcase__run')).toHaveLength(items.length)
    for (const item of items) {
      const run = ruby.querySelector(`[data-capability-panel="${item.id}"] .core-showcase__run`)!
      expect([...run.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain(item.sourceUrl)
      expect(run.textContent).toContain('Ruby 3.3 or newer')
      expect(run.textContent!.indexOf('Ruby 3.3')).toBeLessThan(run.textContent!.indexOf('Save this complete program'))
      const literals = [...run.querySelectorAll('p code')].map((code) => code.textContent)
      expect(literals).toContain('Gemfile')
      expect(literals).toContain(item.file.split('/').at(-1))
      expect(run.textContent).toContain('gem "libtmux", "0.1.3"')
      expect(run.textContent).toContain(`bundle exec ruby ${item.file.split('/').at(-1)}`)
      expect(run.querySelector('pre:last-child')?.textContent?.trim()).toBeTruthy()
    }
    expect(ruby.querySelector('[data-capability-panel="watch"] .core-showcase__run')?.textContent).toContain('tmux 3.7 or newer')
    expect(ruby.querySelector('[data-capability-panel="send-keys"] .core-showcase__run')?.textContent).toContain('Hello, Ada!')
    // rs records its send-keys program, but not create-windows, whose values the recorder cannot reach.
    const rs = await render('rs')
    for (const item of portCapabilities('rs', table, cache)) {
      const run = rs.querySelector(`[data-capability-panel="${item.id}"] .core-showcase__run`)!
      expect(run.textContent).toContain('cargo init')
      expect(run.textContent).toContain('src/main.rs')
      expect(run.textContent).toContain('cargo run --quiet')
      expect(run.textContent).toContain(item.id === 'send-keys' ? 'input: C-c is text' : 'creation: 2 windows, 4 panes')
      expect([...run.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toContain(item.sourceUrl)
    }
    expect(rs.querySelector('[data-capability-panel="send-keys"] [data-core-player]')!.getAttribute('data-core-player')).toBe('send-keys')
    expect(rs.querySelector('[data-capability-panel="create-windows"] [data-core-player]'), 'no recording, no player').toBeNull()
    expect(rs.querySelector('[data-capability-panel="create-windows"] [data-code]')).not.toBeNull()
  })
})

describe('the example gate over what a reader copies', () => {
  // Each planted violation is a form that appears in a real program of one of the ports. The language
  // is one with no completeness rule, so the rule has to work without one.
  const PLANTED: [rule: string, text: string, problem: string][] = [
    ['a marker left after code', 'tmux.kill()  # docs:end main\n', 'shows a site-build marker'],
    ['a docs: marker with a given: list', '// docs:run-to-completion given:ctx context.Context\n', 'shows a site-build marker'],
    ['a region marker', 'run()\n// region: capture\n', 'shows a site-build marker'],
    ['an endregion marker', 'run()\n// endregion\n', 'shows a site-build marker'],
    ['a C# region', '#region ConnectAndBuild\nrun();\n', 'shows a site-build marker'],
    ['an OCaml marker', '(* docs:begin pane-io *)\nlet () = ()\n', 'shows a site-build marker'],
    ['an F# snippet marker', '// fsharp-snippet: Quickstart\nlet x = 1\n', 'shows a site-build marker'],
    ['a Perl example marker', '# example: begin batch\nsay "x";\n', 'shows a site-build marker'],
    ['a variable only the tests set', "executable => $ENV{LIBTMUX_TEST_TMUX} // 'tmux',\n", 'reads a variable only the repository tests set'],
    ['a Perl include of the repository', 'use FindBin;\nuse lib "$FindBin::Bin/../scripts/lib";\n', 'uses a helper of the repository'],
    ['a Ruby require of a sibling file', 'require_relative "support"\n', 'uses a helper of the repository'],
    ['a Ruby example harness', 'Example.check(output.string == "x", "unexpected output")\n', 'uses a helper of the repository'],
    ['a Rust test module', 'use libtmux::test::unique_name;\n', 'uses a helper of the repository'],
    ['a C++ test header', '#include "libtmux/testing/scoped_server.hpp"\n', 'uses a helper of the repository'],
    ['a fixture class', 'LibTmuxFixture->run(sub {});\n', 'uses a helper of the repository'],
    ['a C++ test server', 'auto fixture = ScopedTmuxServer::start();\n', 'is test code of the repository'],
    ['a Rust test server', 'let guard = TestServer::new().await?;\n', 'is test code of the repository'],
    ['pytest fixtures', 'window = mcp_session.active_window\n"socket_name": mcp_server.socket_name,\n', 'is test code of the repository'],
    ['a pytest test', 'def test_list_panes(server) -> None:\n    pass\n', 'is test code of the repository'],
    ['a gtest case', 'TEST(McpToolsTmux, ListsTheSessions) {\n}\n', 'is test code of the repository'],
    ['a JUnit test', '    @Test\n    void theSessionIsBuilt(Server server) {\n', 'is test code of the repository'],
    ['a Rust test', '#[tokio::test]\nasync fn builds() {}\n', 'is test code of the repository'],
    ['a Go test', 'func TestPaneIO(t *testing.T) {\n}\n', 'is test code of the repository'],
    ['an xUnit test', '    [Fact]\n    public void Builds() {}\n', 'is test code of the repository'],
  ]

  it.each(PLANTED)('refuses %s', (_rule, text, problem) => {
    expect(hygieneProblems(text)).toEqual([problem])
    expect(programProblems('cobol', text)).toEqual(['has no completeness rule for cobol', problem])
  })

  it('refuses a marker form that stripping leaves in a program, as the page would show it', () => {
    const shown = stripBuildMarkers('begin\n  require "libtmux"\n  server.kill # docs:end main\nend\n')
    expect(programProblems('ruby', shown)).toEqual(['shows a site-build marker'])
  })

  it('accepts a program that names nothing of the repository, and prose that only mentions one of these words', () => {
    const clean = [
      'use LibTmux;', 'my $server = LibTmux::Server->new(socket => $ENV{LIBTMUX_SOCKET});',
      '# Run docs: see the guide. A region of the pane, not a marker.', 'puts "see docs: begin"',
      'tests_passed = 3  # a test counter', 'TEST_TIMEOUT = 5', 'let test = Example.build()',
    ].join('\n')
    expect(hygieneProblems(clean)).toEqual([])
  })

  it.each([
    'tests/test_window_tools.py',
    'libtmux-workspace/src/test/java/io/github/libtmux/workspace/WorkspaceBuilderTest.java',
    'apps/mcp/tests/mcp_test.cpp',
    'src/App.test.ts',
    'spec/server_spec.rb',
  ])('refuses the test file %s as an example source', (file) => {
    expect(fileProblems(file)).toEqual(['is a test file of the repository'])
  })

  it.each(['examples/quickstart.rb', 'crates/libtmux/examples/api_input.rs', 'examples/latest/main.go', 'src/contest/run.py', 'Examples/Sources/ExampleCode/Workspaces.swift'])('accepts %s as an example source', (file) => {
    expect(fileProblems(file)).toEqual([])
  })

  describe('setup commands', () => {
    const clone = 'git clone https://github.com/libtmux/libtmux-java.git libtmux-source\ngit -C libtmux-source checkout --detach 5c181887\n'

    it('refuse a clone or checkout of the library when the port is published', () => {
      expect(setupProblems(clone, { published: true })).toEqual(['clones or checks out the library of a published port; install it from the registry'])
      expect(setupProblems('$ git -C libtmux-source fetch --depth=1 origin 5c18', { published: true })).toHaveLength(1)
      expect(setupProblems('cd app && git checkout --detach abc', { published: true })).toHaveLength(1)
      expect(setupProblems('mkdir x &&\n  git clone https://example.test/r', { published: true })).toHaveLength(1)
    })

    it('allow it when nothing is published: that source install is the only one', () => {
      expect(setupProblems(clone, { published: false })).toEqual([])
    })

    it('allow a registry install and other git commands', () => {
      expect(setupProblems('uv pip install libtmux==0.62.0\ngit status --short\n# git clone is not needed', { published: true })).toEqual([])
    })

    it('still hold the program rules', () => {
      expect(setupProblems('export LIBTMUX_TEST_TMUX=tmux', { published: false })).toEqual(['reads a variable only the repository tests set'])
    })
  })

  // The data a reader copies from. Text the ports own is listed with the rule that flags it: a port repository
  // has to change, and the entry leaves this list when its pinned revision does. A new violation fails here.
  describe('over the current data', () => {
    const PORT_OWNED: Record<string, string[]> = {}

    const flagged = (): Record<string, string[]> => {
      const found: Record<string, string[]> = {}
      const flag = (where: string, problems: string[]) => { if (problems.length) found[where] = problems }
      for (const [port, example] of Object.entries(HOME)) {
        for (const file of example.files) flag(`home program ${port} ${file.name}`, hygieneProblems(file.code))
        flag(`home setup ${port}`, setupProblems(example.commands.join('\n'), { published: registryFor(port).status !== 'unpublished' }))
      }
      for (const [owner, products] of Object.entries(LANDING_TABLE)) {
        for (const [product, entry] of Object.entries(products)) {
          if (isGap(entry!)) continue
          const shown = landingExcerpt(PORT_BY_SLUG[owner]!, product as DocProduct, LANDING_TABLE, cache)!
          flag(`landing ${owner}/${product} ${entry.file}`, [...fileProblems(entry.file), ...hygieneProblems(shown.code)])
        }
      }
      for (const page of pagesUnder(CONTENT)) {
        for (const fence of page.text.matchAll(/^```(\w+)([^\n]*)$/gm)) {
          const owner = LANG_TO_PORT[fence[1]!.toLowerCase()]
          const meta = parseMeta(fence[2])
          if (!owner || !meta.file) continue
          const request = excerptRequest(meta)
          const whole = readFence(owner, meta, page.path)
          flag(`page program ${page.path} ${meta.file}`, [...fileProblems(meta.file), ...hygieneProblems(request ? locateExcerpt(whole, request, meta.file).text : whole)])
        }
      }
      return found
    }

    it('flags what the ports still have to change, and nothing else', () => {
      expect(flagged()).toEqual(PORT_OWNED)
    })

    it('shows every capability program as complete and free of the repository', () => {
      // portCapabilities refuses a program the gate flags, so a build never shows one.
      for (const owner of Object.keys(table)) expect(() => portCapabilities(owner, table, cache, model(owner).revision), owner).not.toThrow()
    })
  })
})
