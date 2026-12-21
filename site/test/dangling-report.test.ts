import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createMarkdownProcessor } from '@astrojs/markdown-remark'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stagedPortGuides } from '../../scripts/stage-port-docs.mjs'
import { danglingReport } from '../src/integrations/dangling-report'
import { danglingReportPath } from '../src/lib/dangling-report-path'
import { rehypeApiLinks } from '../src/plugins/rehype-api-links'
import haskellModel from '../src/data/api/haskell.json'
import haskellGuides from '../src/data/port-guides/haskell.json'

/**
 * The build's ceiling counts every line of one file, and any process that renders prose through the linker can write to
 * it. A test run beside a build once added hundreds of names the build never met and failed the build's gate. These hold
 * the build's file to the build: a test renders the site's prose, in a port's build, and the file does not move.
 */
const build = fileURLToPath(new URL('../.astro/dangling-refs.json', import.meta.url))
const processor = createMarkdownProcessor({ rehypePlugins: [rehypeApiLinks], syntaxHighlight: false })

/** What a shared guide says to the linker in a port's build: a file, a key sent by a link, a target, a name nothing defines. */
const guide = [
  'Write the options to `tmux.conf`, then send ([`Enter`](/tmux/latest/manual/send-keys/), `C-c`) to the pane.',
  '',
  'Capture `capture:0.0` or `=work:editor`, and call `Nope.thing()`.',
].join('\n')
const render = async (port = 'py') => {
  vi.stubEnv('LIBTMUX_DOCS_PORT', port)
  await (await processor).render(guide, { frontmatter: {} })
}

/** The state of a report file, to compare before and after: whether it exists and how much it holds. */
const state = (file: string) => existsSync(file) ? { size: statSync(file).size, mtime: statSync(file).mtimeMs } : undefined
const names = (file: string) => readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line).text as string)

let directory: string
beforeEach(() => { directory = mkdtempSync(join(tmpdir(), 'dangling-')) })
afterEach(() => { vi.unstubAllEnvs(); rmSync(directory, { recursive: true, force: true }) })

describe('the build\'s dangling report', () => {
  it('is not written by a test that renders the site\'s prose in a port\'s build', async () => {
    const before = state(build)
    for (const port of ['py', 'ts', 'swift']) await render(port)
    expect(state(build)).toEqual(before)
    expect(danglingReportPath()).toBeUndefined()
  })

  it('is the build\'s own file outside a test, unless a file is named', () => {
    expect(danglingReportPath({})).toBe(build)
    expect(danglingReportPath({ LIBTMUX_DOCS_PORT: 'py' })).toBe(build)
    expect(danglingReportPath({ VITEST: 'true' })).toBeUndefined()
    expect(danglingReportPath({ VITEST: 'true', LIBTMUX_DOCS_DANGLING_REPORT: '/tmp/own.jsonl' })).toBe('/tmp/own.jsonl')
    expect(danglingReportPath({ LIBTMUX_DOCS_DANGLING_REPORT: '/tmp/own.jsonl' })).toBe('/tmp/own.jsonl')
  })

  it('still records what nothing defines, in the file a test names', async () => {
    const own = join(directory, 'own.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', own)
    const before = state(build)
    await render()
    // A key sent by a link is not a reference to resolve, nor is a session target; the rest is read in the port's build.
    expect(names(own).sort()).toEqual(['Nope.thing()'])
    expect(state(build)).toEqual(before)
  })

  it('resolves Clojure dependencies and leaves fixture settings literal without concealing a missing var', async () => {
    const own = join(directory, 'clojure.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', own)
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'clojure')
    const text = 'The fixture supplies `libtmux.docs.socket` and `libtmux.docs.binary`. Failures throw `ExceptionInfo`. Add `io.github.libtmux/libtmux-clojure-core-async` for `core.async`; use `libtmux.core/snapshot!`.'
    const rendered = await (await processor).render(text, { frontmatter: { port: 'clojure' } })
    expect(names(own)).toEqual([])
    expect(rendered.code).toContain('https://github.com/clojure/clojure/blob/clojure-1.12.6/src/jvm/clojure/lang/ExceptionInfo.java')
    expect(rendered.code).toContain('https://github.com/clojure/core.async')
    expect(rendered.code).toContain('/clojure/latest/reference/libtmux-core-snapshot/')
    await (await processor).render('Use `libtmux.core/missing!`, `io.github.libtmux/missing-package` and `libtmux.docs.unknown`.', { frontmatter: { port: 'clojure' } })
    expect(names(own)).toEqual(['libtmux.core/missing!', 'io.github.libtmux/missing-package', 'libtmux.docs.unknown'])
  })

  it('links the Java type, spec namespace and datafy var that the libtmux-clojure 0.1.4 guides name', async () => {
    const own = join(directory, 'clojure-guides.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', own)
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'clojure')
    const text = [
      'For structural control notifications (`:session-renamed`, `:window-added`,\n`:layout-changed`, and other `Notification` subtypes), use\n`control/subscribe-events!` instead of `control/subscribe!`.',
      '- `libtmux.spec` — optional zero-dependency `clojure.spec.alpha`\n  specs and `instrument`/`unstrument` helpers.',
      'Every decoded `:event` map carries `:event/type` (matching each sealed Java\n`Notification` subtype) and `:event/value` (always present, `nil` when absent;\n`:window/layout-format` is `:json` or `:classic` for layout notifications). `clojure.datafy/datafy` delegates `ControlEvent`\ndirectly to `data/from-control-event`.',
    ].join('\n\n')
    const rendered = await (await processor).render(text, { frontmatter: { port: 'clojure' } })
    expect(names(own)).toEqual([])
    // The sealed interface, not the ControlProtocol record of the same name.
    expect(rendered.code).toContain('href="/java/latest/reference/io-github-libtmux-control-notification-notification/"')
    expect(rendered.code).toContain('href="https://clojure.github.io/spec.alpha/clojure.spec.alpha-api.html"')
    expect(rendered.code).toContain('href="https://clojure.github.io/clojure/clojure.datafy-api.html#clojure.datafy/datafy"')
  })

  it('keeps shared tmux prose out of a selected Clojure build report', async () => {
    const own = join(directory, 'clojure-native.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', own)
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'clojure')
    const rendered = await (await processor).render('Write `tmux.conf`; capture `=work:editor`.', {
      fileURL: new URL('../src/content/docs/topics/interaction.md', import.meta.url), frontmatter: {},
    })
    expect(names(own)).toEqual([])
    expect(rendered.code).not.toContain('api-mention')
    await (await processor).render('Use `libtmux.core/missing!`.', { frontmatter: { port: 'clojure' } })
    expect(names(own)).toEqual(['libtmux.core/missing!'])
  })

  it('requires a language claim before assigning shared site prose to a facade', async () => {
    const own = join(directory, 'clojure-shared.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', own)
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'clojure')
    await (await processor).render('Read `llms.txt` and `sphinx.ext.intersphinx`.', {
      fileURL: new URL('../src/content/docs/meta/exports.md', import.meta.url), frontmatter: {},
    })
    expect(names(own)).toEqual([])
    await (await processor).render('```clojure\n(require libtmux.core)\n```\n\nUse `libtmux.core/missing!`.', { frontmatter: {} })
    expect(names(own)).toEqual(['libtmux.core/missing!'])
  })

  it('reports unknown core and dotted-package Lisp APIs as references, not configuration keys', async () => {
    const own = join(directory, 'lisp.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', own)
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'lisp')
    await (await processor).render('Call `libtmux:missing-function` and `libtmux.query:missing-function`.', { frontmatter: { port: 'lisp' } })
    expect(names(own)).toEqual(['libtmux:missing-function', 'libtmux.query:missing-function'])
    await (await processor).render('Common Lisp calls `libtmux:missing-function`.', { frontmatter: { port: 'py' } })
    expect(names(own)).toEqual(['libtmux:missing-function', 'libtmux.query:missing-function', 'libtmux:missing-function'])
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    await (await processor).render('Common Lisp calls `libtmux:missing-function`.', { frontmatter: {} })
    expect(names(own)).toHaveLength(4)
    expect(JSON.parse(readFileSync(own, 'utf8').trim().split('\n').at(-1)!)).toMatchObject({ port: 'lisp', text: 'libtmux:missing-function' })
  })

  it('keeps the capture and terminal-input guides’ tmux key names out of the API report', async () => {
    const own = join(directory, 'keys.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', own)
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'lisp')
    await (await processor).render([
      'Without `-l`, `send-keys` reads `Enter` as the `Enter` key, so the shell runs the line.',
      'Key names such as `Enter`, `C-c`, and `Up` work this way.',
      'Tmux recognizes names such as `C-c` and `Enter`, and falls back to literal input.',
      'Typing the word `Enter` and pressing Enter are separate operations.',
      'This complete script types the word `Enter` into a pane running `cat`.',
      'The screen contains `Enter`: the terminal echoes the input.',
    ].join('\n\n'), { frontmatter: {} })
    expect(names(own)).toEqual([])
  })

  it('is caught when a render adds to the file the check watches, so the check above can fail', async () => {
    const watched = join(directory, 'watched.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', watched)
    const before = state(watched)
    await render()
    expect(state(watched)).not.toEqual(before)
  })

  it('links Haskell standard types and tracked project files without reporting them as missing API', async () => {
    const own = join(directory, 'haskell.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', own)
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'haskell')
    const { code } = await (await processor).render(
      'Use `IO`, `Either` and `Integer`. Configure `cabal.project` and `libtmux-haskell.cabal`; read `src/LibTmux/Id.hs`. Call `Nope.thing()`.',
      { frontmatter: {} },
    )
    expect(names(own)).toEqual(['Nope.thing()'])
    for (const destination of [
      'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/System-IO.html#t:IO',
      'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Data-Either.html#t:Either',
      'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Prelude.html#t:Integer',
      ...['cabal.project', 'libtmux-haskell.cabal', 'src/LibTmux/Id.hs'].map((path) =>
        `https://github.com/libtmux/libtmux-haskell/blob/${haskellModel.revision}/${path}`),
    ]) expect(code).toContain(`href="${destination}"`)
  })

  it('renders the staged Haskell guides without unresolved API names', async () => {
    const own = join(directory, 'haskell-guides.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', own)
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    const rendered: string[] = []
    for (const [file, source] of stagedPortGuides('haskell', haskellGuides)) {
      const page = await (await processor).render(source.replace(/^---\n[\s\S]*?\n---\n/, ''), {
        fileURL: new URL(`../src/content/docs/_staged/${file}`, import.meta.url),
        frontmatter: { port: 'haskell' },
      })
      rendered.push(page.code)
    }
    expect(names(own)).toEqual([])
    for (const destination of [
      'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Prelude.html#t:Show',
      'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Prelude.html#v:Nothing',
      'https://hackage-content.haskell.org/package/bytestring-0.12.2.0/docs/Data-ByteString.html#t:ByteString',
      'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Control-Exception-Context.html#t:ExceptionContext',
      'https://hackage-content.haskell.org/package/base-4.22.0.0/docs/Data-List-NonEmpty.html',
    ]) expect(rendered.join('\n')).toContain(`href="${destination}"`)
    await (await processor).render('Call `LibTmux.Version.missing` and `LibTmux.Server.missingWith`.', { frontmatter: { port: 'haskell' } })
    expect(names(own)).toEqual(['LibTmux.Version.missing', 'LibTmux.Server.missingWith'])
  })

  it('links the names the Perl, Clojure, Erlang and Lisp guides write in their own spellings, and still leaves an OCaml runtime twin plain', async () => {
    const own = join(directory, 'spellings.jsonl')
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', own)
    const html = async (port: string, text: string) => {
      vi.stubEnv('LIBTMUX_DOCS_PORT', port)
      return (await (await processor).render(text, { frontmatter: { port } })).code
    }
    const perl = await html('perl', 'Use `where({...})` to filter, then `capture_pane` and `send_text` on the server.')
    for (const page of ['libtmux-selection-where/', 'libtmux-server-capture_pane/', 'libtmux-server-send_text/']) expect(perl).toContain(page)
    const clojure = await html('clojure', '`data/same-entity?` compares identity, as `same-entity?` does; `data/windows` traverses it.')
    for (const page of ['libtmux-data-same-entity/', 'libtmux-data-windows/']) expect(clojure).toContain(page)
    const erlang = await html('erlang', 'Enable it with `tmux_query:pushdown(true, Query)`, read `to_list/1`, or call `pushdown(false, Q)`.')
    for (const page of ['tmux_query-pushdown-2/', 'tmux_select-to_list-1/']) expect(erlang).toContain(page)
    const lisp = await html('lisp', '| Accessor | Result |\n| --- | --- |\n| `sessions snapshot` | Sessions |\n| `window pane` | The window |')
    for (const page of ['libtmux-sessions/', 'libtmux-window-function/']) expect(lisp).toContain(page)
    // Controls: the Eio and Unix clients both define these, and `get/3` is two Erlang modules' name.
    expect(await html('ocaml', 'Retain the handle, then `Client.await` it and `poll` the subscription.')).not.toContain('api-mention')
    expect(await html('erlang', 'Read `get/3`.')).not.toContain('api-mention')
  })
})

/**
 * The ceiling is the build's gate, and a gate that passes without a report is no gate. These call the integration's hooks as
 * Astro does, over a report the test names, and require a root build to fail when there is nothing to count or too much.
 */
describe('the build\'s ceiling', () => {
  const entry = (index: number) => JSON.stringify({ port: 'py', text: `Name${index}`, why: 'not defined in the stated port' })
  const lines = (count: number) => Array.from({ length: count }, (_, index) => entry(index)).join('\n') + '\n'
  const logger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() })
  const done = (log = logger()) => (danglingReport().hooks['astro:build:done'] as (options: unknown) => void)({ logger: log })
  const setup = (command: 'build' | 'dev') => (danglingReport().hooks['astro:config:setup'] as (options: unknown) => void)({ command, config: { cacheDir: pathToFileURL(`${directory}/cache/`) } })
  const report = () => join(directory, 'report.jsonl')
  beforeEach(() => {
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', report())
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    vi.stubEnv('LIBTMUX_DOCS_SOURCE_SHA', undefined)
  })

  it('fails a root build that has no report, where nothing ran to write one', () => {
    expect(() => done()).toThrow(/no report at .*report\.jsonl, so the linking pass did not run/)
  })

  it('passes a root build whose report is empty, because the pass ran and found nothing', () => {
    writeFileSync(report(), '')
    const log = logger()
    expect(() => done(log)).not.toThrow()
    expect(log.info).toHaveBeenCalledWith('API links: every mention resolved')
  })

  it('fails a build over the ceiling, and passes one at it', () => {
    writeFileSync(report(), lines(325))
    expect(() => done()).toThrow(/325 unresolved mentions exceeds the ceiling of 60/)
    writeFileSync(report(), lines(60))
    expect(() => done()).not.toThrow()
    writeFileSync(report(), lines(12))
    expect(() => done()).not.toThrow()
  })

  it('leaves a port\'s build alone, which no ceiling counts', () => {
    vi.stubEnv('LIBTMUX_DOCS_PORT', 'py')
    expect(() => done()).not.toThrow()
    writeFileSync(report(), lines(325))
    expect(() => done()).not.toThrow()
  })

  it('applies the general site link ceiling only to a full build', () => {
    writeFileSync(report(), lines(325))
    vi.stubEnv('LIBTMUX_DOCS_SOURCE_SHA', 'a'.repeat(40))
    expect(() => done()).not.toThrow()
    vi.stubEnv('LIBTMUX_DOCS_SOURCE_SHA', undefined)
    expect(() => done()).toThrow(/325 unresolved mentions exceeds the ceiling of 60/)
  })

  it('refuses to start a build that inherits VITEST without a report to write', () => {
    expect(process.env.VITEST).toBeTruthy()
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', '')
    expect(() => setup('build')).toThrow(/VITEST is set in this build/)
    // A dev server writes nothing the gate reads; a build that names its report is a test's own.
    expect(() => setup('dev')).not.toThrow()
    vi.stubEnv('LIBTMUX_DOCS_DANGLING_REPORT', report())
    expect(() => setup('build')).not.toThrow()
  })

  it('clears the report a build starts from, so a stale one is not this build\'s result', () => {
    writeFileSync(report(), lines(3))
    setup('build')
    expect(existsSync(report())).toBe(false)
    expect(() => done()).toThrow(/no report/)
  })
})

