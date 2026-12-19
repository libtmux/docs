import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseFrontmatter } from '@astrojs/markdown-remark'
import { Window } from 'happy-dom'
import { createComponent, renderTemplate } from 'astro/runtime/server/index.js'
import { afterEach, describe, expect, it } from 'vitest'
import { SOURCES, TOPICS as MANIFEST_TOPICS } from '../../scripts/lib/workspace-showcase-sources.mjs'
import { PORT_BY_SLUG, productAvailable } from '../src/lib/ports'
import { renderLayout } from '../src/lib/tmux-layout'
import { bindDisclosureLinks } from '../src/lib/open-disclosure'
import {
  citedTest, landingExample, offersPicker, paneCommands, portSupport, presetOptions, previewSize, previewWindows, revisionUrl, showcaseHeadings, showsTopic,
  supportedPorts, TMUXP, tmuxpExampleUrl, TOPICS, workspaceShowcase, type ShowcaseExample, type TopicId, type WorkspaceShowcase,
} from '../src/lib/workspace-showcase'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'

const data = JSON.parse(readFileSync(new URL('../src/data/workspace-showcase.json', import.meta.url), 'utf8')) as {
  tmuxp: { revision: string; examples: Record<string, string> }
  ports: Record<string, Pick<WorkspaceShowcase, 'repo' | 'revision' | 'support'> & { examples: ShowcaseExample[] }>
}
const model = (port: string) => JSON.parse(readFileSync(new URL(`../src/data/api/${port}.json`, import.meta.url), 'utf8')) as {
  sources: { product: string; repo: string; revision: string }[]
}
const entries = Object.entries(data.ports).flatMap(([port, block]) => block.examples.map((example) => ({ port, block, example })))
const parsed = (example: ShowcaseExample) => JSON.parse(example.json) as Record<string, unknown>

describe('the workspace showcase data source', () => {
  it('covers only ports that ship a workspace manager', () => {
    expect(Object.keys(data.ports).length).toBeGreaterThan(0)
    for (const port of Object.keys(data.ports)) {
      expect(productAvailable(PORT_BY_SLUG[port]!, 'workspace'), port).toBe(true)
      expect(model(port).sources.some((source) => source.product === 'workspace'), port).toBe(true)
    }
  })

  it('reads each port at the revision its API model records for the workspace package, or at the newer one its sources pin', () => {
    for (const [port, block] of Object.entries(data.ports)) {
      const source = model(port).sources.find((entry) => entry.product === 'workspace')!
      const pin = (SOURCES as Record<string, { revision?: string }>)[port]?.revision
      expect({ repo: block.repo, revision: block.revision }, port).toEqual({ repo: source.repo, revision: pin ?? source.revision })
      // A pin that equals the model's revision is not one: the generator refuses it, and so does this.
      if (pin) expect(pin, `${port} pin`).not.toBe(source.revision)
    }
  })

  it('reads TypeScript at its API model\'s revision, which holds the tests that load tmuxp\'s examples', () => {
    expect((SOURCES as Record<string, { revision?: string }>).ts!.revision).toBeUndefined()
    expect(data.ports.ts!.revision).toBe(model('ts').sources.find((entry) => entry.product === 'workspace')!.revision)
    expect(data.ports.ts!.examples.length).toBeGreaterThan(0)
  })

  it('keeps a pin only while the API model records the revision the pin was chosen against', () => {
    for (const [port, spec] of Object.entries(SOURCES as Record<string, { revision?: string; modelRevision?: string }>)) {
      if (!spec.revision) continue
      // A model that has moved, to the pin or past it, means the pin must be chosen again; the generator refuses it, and so does this.
      expect(spec.modelRevision, `${port} records what its pin was chosen against`).toBeDefined()
      expect(model(port).sources.find((entry) => entry.product === 'workspace')!.revision, `${port}: the API model moved since its pin was chosen`).toBe(spec.modelRevision)
    }
  })

  it('describes exactly the sources the generator is told to read', () => {
    expect(Object.keys(data.ports).sort()).toEqual(Object.keys(SOURCES).sort())
    for (const [port, spec] of Object.entries(SOURCES)) {
      const topics = data.ports[port]!.examples.map((example) => example.topic)
      expect(topics, port).toEqual([...topics].sort((a, b) => MANIFEST_TOPICS.indexOf(a) - MANIFEST_TOPICS.indexOf(b)))
      const wanted = [...(spec.examples as { topic: string; source: { path: string } }[])]
        .sort((a, b) => MANIFEST_TOPICS.indexOf(a.topic) - MANIFEST_TOPICS.indexOf(b.topic))
      expect(data.ports[port]!.examples.map((example) => [example.topic, example.source.path]), port)
        .toEqual(wanted.map((example) => [example.topic, example.source.path]))
    }
  })

  it('names the test that loads each example, at a line that exists in a pinned file', () => {
    for (const { port, example } of entries) {
      expect(example.tests.length, `${port} ${example.topic}`).toBeGreaterThan(0)
      for (const test of example.tests) {
        expect(test.path, `${port} ${example.topic}`).not.toBe('')
        expect(test.name).not.toBe('')
        expect(test.line).toBeGreaterThan(0)
        expect(['cli', 'loader', 'builder', 'library', 'scheduled']).toContain(test.via)
        expect(test.checks.endsWith('.'), `${port} ${test.name}`).toBe(true)
      }
    }
  })

  it('keeps the bytes it read: the digest, the JSON the YAML converts to and one YAML text per example', () => {
    for (const { port, example } of entries) {
      expect(createHash('sha256').update(example.yaml).digest('hex'), `${port} ${example.topic}`).toBe(example.sha256)
      expect(typeof parsed(example)).toBe('object')
      // The JSON tab says it is converted from the tested YAML, so it is what converting that YAML gives, not merely JSON.
      expect(example.json, `${port} ${example.topic}`).toBe(JSON.stringify(parseFrontmatter(`---\n${example.yaml}\n---\n`).frontmatter, null, 2))
      expect(example.yaml.endsWith('\n')).toBe(false)
    }
  })

  it('shows what each topic claims, for the topic and every other it lists', () => {
    for (const { port, example } of entries) {
      for (const topic of [example.topic, ...example.also]) {
        expect(showsTopic(parsed(example), topic), `${port} ${example.topic} claims ${topic}`).toBe(true)
      }
    }
  })

  it('refuses a claim the document does not support', () => {
    const plain = { session_name: 'x', windows: [{ window_name: 'w', panes: ['echo a'] }] }
    for (const topic of TOPICS.map((entry) => entry.id)) expect(showsTopic(plain, topic), topic).toBe(topic === 'shorthand')
    expect(showsTopic({ windows: [{ layout: 'tiled', panes: [1, 2, 3, 4] }] }, 'four-pane')).toBe(true)
    expect(showsTopic({ windows: [{ layout: 'tiled', panes: [1, 2, 3] }] }, 'four-pane')).toBe(false)
  })

  it('tells the presets apart by what a document sets', () => {
    const windowOf = (panes: unknown[], more: Record<string, unknown> = {}) => ({ session_name: 'x', windows: [{ window_name: 'w', panes, ...more }] })
    const shows = (config: Record<string, unknown>, topic: TopicId) => showsTopic(config, topic)
    expect(shows(windowOf([{ shell_command: ['a', { cmd: 'b', enter: false }] }]), 'skip-send')).toBe(true)
    expect(shows(windowOf([{ shell_command: ['a', { cmd: 'b' }] }]), 'skip-send')).toBe(false)
    expect(shows(windowOf([{ shell_command: ['a'], enter: false }]), 'skip-send')).toBe(false)
    expect(shows(windowOf([{ shell_command: ['a'], enter: false }]), 'skip-send-pane-level')).toBe(true)
    expect(shows(windowOf([{ shell_command: [{ cmd: 'a', sleep_after: 2 }] }]), 'sleep')).toBe(true)
    expect(shows(windowOf([{ sleep_before: 2, shell_command: ['a'] }]), 'sleep')).toBe(false)
    expect(shows(windowOf([{ sleep_before: 2, shell_command: ['a'] }]), 'sleep-pane-level')).toBe(true)
    expect(shows({ shell_command_before: [{ cmd: 'source .venv/bin/activate', sleep_before: 1 }], windows: [] }, 'sleep-virtualenv')).toBe(true)
    expect(shows({ shell_command_before: ['cd ~'], windows: [] }, 'sleep-virtualenv')).toBe(false)
    expect(shows(windowOf(['a'], { options: { 'main-pane-height': '67%' } }), 'main-pane-height-percentage')).toBe(true)
    expect(shows(windowOf(['a'], { options: { 'main-pane-height': 30 } }), 'main-pane-height-percentage')).toBe(false)
    expect(shows({ windows: [{ panes: [null] }] }, 'minimal')).toBe(true)
    expect(shows(windowOf([null]), 'minimal')).toBe(false)
    expect(shows(windowOf([null, 'pane']), 'blank-panes')).toBe(true)
    expect(shows(windowOf(['echo']), 'blank-panes')).toBe(false)
    expect(shows(windowOf(['echo ${HOME}']), 'env-variables')).toBe(true)
    expect(shows(windowOf(['echo $HOME']), 'env-variables')).toBe(false)
  })

  it('shows Java and Swift only documents a test loads through the command, never a copy of tmuxp\'s files', () => {
    for (const port of ['java', 'swift']) {
      expect(productAvailable(PORT_BY_SLUG[port]!, 'workspace'), port).toBe(true)
      const showcase = workspaceShowcase(port)!
      expect(showcase.examples.length, port).toBeGreaterThan(0)
      for (const example of showcase.examples) {
        expect(example.tmuxp, `${port} ${example.topic}`).toBeUndefined()
        // A document quoted from a test or a README, run through the command or the loader it calls.
        expect(example.source.lines, `${port} ${example.topic}`).toBeDefined()
        expect(example.tests.every((test) => test.via === 'cli' || test.via === 'loader'), `${port} ${example.topic}`).toBe(true)
      }
    }
    // Swift's command has a loader of its own, so the fixtures only `Workspace.decode` reads stay out.
    expect(workspaceShowcase('swift')!.examples.map((example) => example.source.path)).toEqual(['Tests/TmuxWorkspaceCLITests/WorkspaceCLITests.swift'])
    expect(workspaceShowcase('no-such-port')).toBeUndefined()
  })

  it('lists the classics in the order the generator uses', () => {
    expect(TOPICS.map((topic) => topic.id)).toEqual(MANIFEST_TOPICS)
  })
})

describe('the example a landing page opens on', () => {
  /** An example of `topic` whose file has `windows` windows and which `via` ways of reaching it test. */
  const example = (topic: TopicId, via: ShowcaseExample['tests'][number]['via'][] = ['cli'], windows = 1) => ({
    topic, tests: via.map((route) => ({ via: route })), json: JSON.stringify({ windows: Array.from({ length: windows }, () => ({ panes: ['echo'] })) }),
  }) as unknown as ShowcaseExample
  const pick = (...examples: ShowcaseExample[]) => landingExample({ examples }).topic

  it('is never the short-hand fixture where the port has a classic to show', () => {
    for (const port of supportedPorts()) {
      const showcase = workspaceShowcase(port)
      if (!showcase || !offersPicker(showcase)) continue
      expect(landingExample(showcase).topic, port).not.toBe('shorthand')
    }
  })

  it('opens each port on the file that best shows a workspace', () => {
    const topics = Object.fromEntries(supportedPorts().flatMap((port) => {
      const showcase = workspaceShowcase(port)
      return showcase ? [[port, landingExample(showcase).topic]] : []
    }))
    expect(topics).toEqual({
      py: 'main-horizontal', ts: 'three-pane', rs: 'three-pane', go: 'environment', cxx: 'three-pane',
      csharp: 'two-pane', ruby: 'tiled', julia: 'three-pane', powershell: 'main-horizontal', java: 'two-pane', swift: 'start-directory',
    })
  })

  it('prefers a file a test runs the command on to a better classic only the library loads', () => {
    expect(pick(example('three-pane', ['library']), example('tiled', ['cli']))).toBe('tiled')
    expect(pick(example('three-pane', ['library']), example('two-pane', ['library', 'cli']))).toBe('two-pane')
  })

  it('prefers a classic to a fixture that shows one key, even a tested fixture of the same route', () => {
    expect(pick(example('shorthand'), example('blank-panes'), example('main-horizontal'))).toBe('main-horizontal')
    expect(pick(example('sleep'), example('tiled'))).toBe('tiled')
  })

  it('prefers a single window among classics, then the order of the classics', () => {
    expect(pick(example('three-pane', ['cli'], 3), example('main-horizontal', ['cli'], 1))).toBe('main-horizontal')
    expect(pick(example('main-horizontal'), example('three-pane'), example('two-pane'))).toBe('three-pane')
    expect(pick(example('three-pane', ['cli'], 2), example('two-pane', ['cli'], 2), example('tiled', ['cli'], 2))).toBe('three-pane')
  })

  it('keeps the first of the presets when none is a classic', () => {
    expect(pick(example('sleep'), example('environment'), example('shorthand'))).toBe('shorthand')
    expect(pick(example('sleep', ['library']), example('minimal', ['cli']))).toBe('minimal')
  })

  it('cites a test that runs the command, else the first test', () => {
    const tests = [{ via: 'library', name: 'a' }, { via: 'cli', name: 'b' }, { via: 'cli', name: 'c' }]
    expect(citedTest({ tests } as unknown as ShowcaseExample).name).toBe('b')
    expect(citedTest({ tests: tests.slice(0, 1) } as unknown as ShowcaseExample).name).toBe('a')
  })

  it('lists the chosen preset first and the rest in the order of the classics', () => {
    const showcase = workspaceShowcase('ts')!
    const order = TOPICS.map((topic) => topic.id).filter((id) => showcase.examples.some((item) => item.topic === id))
    expect(presetOptions(showcase).map((preset) => preset.id)).toEqual(order)
    expect(presetOptions(showcase, 'three-pane').map((preset) => preset.id)).toEqual(['three-pane', ...order.filter((id) => id !== 'three-pane')])
    expect(presetOptions(showcase, 'no-such' as TopicId).map((preset) => preset.id), 'a topic the port lacks changes nothing').toEqual(order)
  })
})

/** The tmuxp examples a block shows that its own support table says the loader does not take. */
function shownButUnsupported(block: Pick<WorkspaceShowcase, 'support'> & { examples: ShowcaseExample[] }): string[] {
  return block.examples.flatMap((example) => (example.tmuxp && block.support.presets[example.tmuxp]?.supported === 'no' ? [example.tmuxp] : []))
}

describe('what each port supports of tmuxp\'s examples', () => {
  const names = Object.keys(TMUXP.examples)
  const blocks = Object.entries(data.ports)

  it('is recorded for every port that ships a workspace manager, shown or not', () => {
    expect(portSupport('not-a-port')).toBeUndefined()
    expect(supportedPorts().sort()).toEqual(Object.keys(SOURCES).sort())
    for (const [port, block] of blocks) {
      expect(Object.keys(block.support.presets), port).toEqual(names)
      // The table a port shows is the committed one, and a port with nothing to show offers no showcase.
      expect(portSupport(port), port).toEqual(block.support)
      if (block.examples.length) expect(workspaceShowcase(port)?.support, port).toEqual(block.support)
      else expect(workspaceShowcase(port), port).toBeUndefined()
    }
  })

  it('says why a preset is refused or differs, with a line of the port\'s source', () => {
    for (const [port, block] of blocks) {
      for (const [name, row] of Object.entries(block.support.presets)) {
        expect(['yes', 'caveat', 'no'], `${port} ${name}`).toContain(row.supported)
        expect(['identical', 'other', 'library-only', 'missing'], `${port} ${name}`).toContain(row.tested)
        if (row.supported === 'yes') {
          expect(row.reason, `${port} ${name}`).toBeUndefined()
          continue
        }
        expect(row.reason, `${port} ${name}`).toMatch(/\.$/)
        if (row.supported === 'no') {
          expect(row.cite, `${port} ${name}`).toBeDefined()
          expect(row.cite!.path).not.toBe('')
          expect(row.cite!.find).not.toBe('')
          expect(row.cite!.line).toBeGreaterThan(0)
          if (row.cite!.from) expect(data.ports[row.cite!.from], `${port} ${name} cites ${row.cite!.from}`).toBeDefined()
        }
      }
    }
  })

  it('marks an example identical to tmuxp\'s only when its bytes are, and no other', () => {
    expect(data.tmuxp.revision).toBe(model('py').sources.find((source) => source.product === 'workspace')!.revision)
    expect(TMUXP).toEqual(data.tmuxp)
    expect(tmuxpExampleUrl('3-pane')).toBe(`https://github.com/tmux-python/tmuxp/blob/${data.tmuxp.revision}/examples/3-pane.yaml`)
    for (const { port, example } of entries) {
      if (example.tmuxp) expect(TMUXP.examples[example.tmuxp], `${port} ${example.topic}`).toBe(example.sha256)
      else expect(Object.values(TMUXP.examples), `${port} ${example.topic}`).not.toContain(example.sha256)
    }
  })

  it('shows a tmuxp example only on a port that supports it and tests it', () => {
    for (const [port, block] of blocks) {
      expect(shownButUnsupported(block), port).toEqual([])
      for (const [name, row] of Object.entries(block.support.presets)) {
        expect(row.tested === 'identical', `${port} ${name}`).toBe(block.examples.some((example) => example.tmuxp === name))
        if (row.tested === 'identical') expect(row.supported, `${port} ${name}`).not.toBe('no')
      }
    }
  })

  it('catches a port that shows a preset its loader refuses', () => {
    const ruby = data.ports.ruby!
    const shown = { ...ruby, examples: [{ ...data.ports.rs!.examples[0]!, tmuxp: 'plugin-system' }] }
    expect(ruby.support.presets['plugin-system']!.supported).toBe('no')
    expect(shownButUnsupported(shown)).toEqual(['plugin-system'])
  })

  it('records the ports whose tests load tmuxp\'s own files', () => {
    const identical = (port: string) => Object.entries(data.ports[port]!.support.presets).filter(([, row]) => row.tested === 'identical').map(([name]) => name)
    expect(identical('rs')).toEqual(names.filter((name) => name !== 'plugin-system'))
    // PowerShell's catalog files are the ones its curated examples do not already cover for a topic.
    expect(identical('powershell')).toEqual(['2-pane-synchronized', '2-pane-vertical', '3-pane', '4-pane', 'main-pane-height-percentage', 'minimal', 'options', 'shorthands', 'skip-send-pane-level', 'skip-send', 'window-index'])
    expect(identical('py')).toEqual(['blank-panes'])
    // TypeScript's test loads every one of tmuxp's examples but the plugin one, which it asserts is refused.
    expect(identical('ts')).toEqual(names.filter((name) => name !== 'plugin-system'))
    // Go, C# and C++ keep a curated example for the topic where a test runs the command or builds on real tmux,
    // so the catalog file for that topic stays out; C++ also leaves out `env-variables`, which its parser refuses.
    // Go's catalog test reads the files with the library's parser, which refuses `env-variables` and `pane-shell`.
    expect(identical('go')).toEqual(names.filter((name) => !['plugin-system', 'session-environment', 'env-variables', 'pane-shell'].includes(name)))
    expect(identical('csharp')).toEqual(names.filter((name) => !['plugin-system', '2-pane-vertical'].includes(name)))
    expect(identical('cxx')).toEqual(names.filter((name) => !['plugin-system', 'env-variables', '2-pane-vertical', 'main-pane-height'].includes(name)))
    // Ruby shows the nine its loader reads the way tmuxp does; `start-directory` expands `~` from the HOME the caller passes, which its row says.
    expect(identical('ruby')).toEqual(['2-pane-vertical', '3-pane', '4-pane', 'focus-window-and-panes', 'main-pane-height', 'session-environment', 'shorthands', 'start-directory', 'window-index'])
    expect(identical('julia')).toEqual(names.filter((name) => ['2-pane-synchronized', '2-pane-vertical', '3-pane', '4-pane', 'blank-panes', 'env-variables', 'focus-window-and-panes', 'main-pane-height-percentage', 'main-pane-height', 'pane-shell', 'session-environment', 'shorthands', 'start-directory', 'suppress-history', 'window-index'].includes(name)))
    for (const port of ['java', 'swift']) expect(identical(port), port).toEqual([])
    expect(Object.entries(data.ports.swift!.support.presets).filter(([, row]) => row.tested === 'library-only').map(([name]) => name))
      .toEqual(['2-pane-vertical', '3-pane', 'blank-panes', 'skip-send', 'sleep'])
  })

  it('names what each loader refuses', () => {
    const refused = (port: string) => Object.entries(data.ports[port]!.support.presets).filter(([, row]) => row.supported === 'no').map(([name]) => name)
    expect(refused('swift')).toEqual(['plugin-system', 'sleep-virtualenv', 'sleep'])
    expect(refused('cxx')).toEqual(['plugin-system'])
    expect(data.ports.ruby!.support.presets.minimal!.reason).toMatch(/window_name/)
    expect(data.ports.powershell!.support.presets['sleep']!.cite).toMatchObject({ from: 'csharp', find: '["cmd", "enter"]' })
    expect(refused('rs')).toEqual([])
  })

  it('shows TypeScript\'s examples as the files its CLI test loads, with the substitutions the test makes', () => {
    const ts = workspaceShowcase('ts')!
    expect(ts.examples.length).toBeGreaterThan(1)
    for (const example of ts.examples) {
      expect(example.tmuxp, example.topic).toBeDefined()
      expect(example.source.path, example.topic).toBe(`packages/workspace-cli/tests/fixtures/tmuxp-examples/${example.tmuxp}.yaml`)
      expect(example.tests.map((test) => [test.name, test.via]), example.topic).toEqual([['every tmuxp example workspace loads through the CLI', 'cli']])
    }
    const noted = ts.examples.filter((example) => example.note).map((example) => example.tmuxp)
    expect(noted.sort()).toEqual(['env-variables', 'options'])
    expect(ts.support.presets['plugin-system']).toMatchObject({ supported: 'caveat', tested: 'missing' })
    expect(ts.examples.some((example) => example.tmuxp === 'plugin-system')).toBe(false)
  })

  it('records the layout a port gives a window that names none, where it documents one', () => {
    for (const port of ['rs', 'go', 'ts']) expect(data.ports[port]!.support.defaultLayout, port).toMatchObject({ layout: 'tiled' })
    expect(data.ports.py!.support.defaultLayout).toBeUndefined()
    const rs = workspaceShowcase('rs')!
    const shorthand = parsed(rs.examples.find((example) => example.topic === 'shorthand')!)
    const stacked = previewWindows(shorthand, 'probe')[0]!
    const tiled = previewWindows(shorthand, 'probe', rs.support.defaultLayout!.layout)[0]!
    expect(stacked.defaulted).toBeUndefined()
    expect(tiled.defaulted).toBe('tiled')
    expect(tiled.svg).not.toBe(stacked.svg)
    expect(tiled.svg).toBe(renderLayout([["echo 'did you know'", "echo 'you can inline'"], ["echo 'single commands'"], ["echo 'for panes'"]], 'tiled', previewSize('tiled', 3), { id: 'probe-w0', label: 'Window 0, long form: 3 panes, tiled' }))
  })
})

describe('the pane drawing', () => {
  it('takes the commands a pane types from every spelling of a pane', () => {
    expect(paneCommands(null)).toEqual([])
    expect(paneCommands('echo a')).toEqual(['echo a'])
    expect(paneCommands('pane')).toEqual([])
    expect(paneCommands('blank')).toEqual([])
    expect(paneCommands(['one', 'two'])).toEqual(['one', 'two'])
    expect(paneCommands({ shell_command: 'cd /' })).toEqual(['cd /'])
    expect(paneCommands({ shell_command: ['cd /var/log', { cmd: 'ls -al', enter: false }] })).toEqual(['cd /var/log', 'ls -al'])
    expect(paneCommands({ shell_command_before: 'cd ~/', focus: true })).toEqual([])
  })

  it('draws the window the layout shows best, with its layout', () => {
    const rs = workspaceShowcase('rs')!
    const four = rs.examples.find((example) => example.topic === 'four-pane')!
    const windows = previewWindows(parsed(four), 'probe')
    expect(windows).toHaveLength(1)
    const preview = windows[0]!
    expect(preview).toMatchObject({ name: 'dev window', layout: 'tiled', panes: 4, index: 0 })
    expect(preview.svg.match(/class="pane"/g)).toHaveLength(4)
    expect(preview.svg).toContain('/var/log')
    expect(preview.svg).toContain('\\.</tspan>log')
    expect(preview.svg).not.toContain('cd ~/')
    expect(preview.svg).toBe(renderLayout(
      [['cd /var/log', 'ls -al | grep \\.log'], ['echo hello'], ['echo hello'], ['echo hello']], 'tiled', previewSize('tiled', 4), { id: 'probe-w0', label: 'Window 0, dev window: 4 panes, tiled' },
    ))
  })

  it('draws a window with no layout as the stack tmux makes of two splits', () => {
    const two = workspaceShowcase('rs')!.examples.find((example) => example.topic === 'two-pane')!
    const preview = previewWindows(parsed(two), 'probe')[0]!
    expect(preview.layout).toBeUndefined()
    expect(preview.svg).toContain(`class="divider" x1="0" y1="${previewSize('even-vertical', 2)[1] * 17 / 2}"`)
  })

  it('draws no window for a saved layout string, and none for a document without windows', () => {
    expect(previewWindows({ windows: [{ layout: '5e2d,80x24,0,0{40x24,0,0,0,39x24,41,0,1}', panes: ['a', 'b'] }] }, 'x')).toEqual([])
    expect(previewWindows({}, 'x')).toEqual([])
  })

  it('draws a window that lists no panes as the one empty pane tmux opens, under its real index', () => {
    const [empty, listed] = previewWindows({ windows: [{ shell_command_before: 'window' }, { window_name: 'second', panes: ['echo a', 'echo b'] }] }, 'x')
    expect(empty).toMatchObject({ index: 0, panes: 0, caption: 'no panes listed, so tmux opens one', label: 'Window 0: no panes listed, one empty pane, even-vertical' })
    expect(empty!.svg.match(/class="pane"/g)).toHaveLength(1)
    expect(empty!.svg).not.toMatch(/class="cmd"/)
    expect(listed).toMatchObject({ index: 1, name: 'second', panes: 2 })
    // A window with an index of its own keeps it, and the empty one takes the lowest free index.
    expect(previewWindows({ windows: [{ window_index: 0, panes: ['a'] }, { window_name: 'late' }] }, 'x').map((window) => [window.index, window.panes])).toEqual([[0, 1], [1, 0]])
  })

  it('shows every window of every example, so no tab is missing, including a window with no panes', () => {
    for (const { port, example } of entries) {
      const config = parsed(example) as { windows?: unknown[] }
      const drawn = previewWindows(config, `${port}-${example.topic}`)
      expect(drawn.length, `${port} ${example.topic}`).toBe((config.windows ?? []).filter((window) => window && typeof window === 'object').length)
      for (const window of drawn) expect(window.svg.startsWith('<svg'), `${port} ${example.topic} ${window.index}`).toBe(true)
    }
    const cxx = previewWindows(parsed(workspaceShowcase('cxx')!.examples.find((example) => example.topic === 'shorthand')!), 'cxx')
    expect(cxx.map((window) => [window.index, window.panes])).toEqual([[0, 3]])
  })

  it('names every drawing for a reader who cannot see it, with the window, its panes and its layout', () => {
    const [window] = previewWindows({ windows: [{ window_name: 'should be /var/', panes: ['echo a', 'echo b'] }] }, 'x', 'tiled')
    expect(window!.label).toBe('Window 0, should be /var/: 2 panes, tiled')
    expect(window!.svg).toContain('role="img" aria-label="Window 0, should be /var/: 2 panes, tiled"')
    expect(window!.svg).toContain('<title>Window 0, should be /var/: 2 panes, tiled</title>')
    expect(previewWindows({ windows: [{ panes: ['echo a'], layout: 'main-vertical' }] }, 'x')[0]!.label).toBe('Window 0: 1 pane, main-vertical')
  })
})

describe('the overview page', () => {
  const page = readFileSync(new URL('../src/components/docs/DocPage.astro', import.meta.url), 'utf8')

  it('draws the showcase on the workspace overview directly under the picker, before install, and lists its headings where it stands', () => {
    expect(page).toContain('const workspaceExamples = isWorkspaceOverview && port ? workspaceShowcase(port) : undefined')
    // A port with one preset renders no picker, so its table of contents lists no "Try a preset" either.
    expect(page).toContain("...(workspaceExamples && offersPicker(workspaceExamples) ? [{ depth: 2, slug: 'try-a-preset', text: 'Try a preset' }] : []),")
    // The demo follows the intro and the installer follows the demo (record 0059). Behind a picker the closed gallery sits under it (record 0101); a port with one preset draws its one example there, open.
    const picker = page.indexOf('<WorkspacePicker showcase={workspaceExamples} />')
    const gallery = page.indexOf('<WorkspaceShowcase showcase={workspaceExamples} />')
    const install = page.indexOf('<h2 id="install">Install</h2>\n      <p>Install the workspace package')
    expect(picker, 'the picker leads').toBeGreaterThan(0)
    expect(gallery, 'the gallery follows the picker').toBeGreaterThan(picker)
    expect(gallery, 'the gallery comes before install').toBeLessThan(install)
    expect(page.match(/<WorkspaceShowcase /g), 'the gallery is drawn once').toHaveLength(1)
    const toc = page.slice(page.indexOf('headings={'), page.indexOf('pagePath={publicPagePath}'))
    expect(toc.indexOf("slug: 'try-a-preset'")).toBeLessThan(toc.indexOf('workspaceHeadings(workspaceExamples)'))
    expect(toc.indexOf('workspaceHeadings(workspaceExamples)'), 'the contents list names the gallery before install').toBeLessThan(toc.indexOf("slug: 'install'"))
  })
})

describe('a link into a closed disclosure', () => {
  /** A page with a closed disclosure holding a heading, and a heading outside it. */
  function page(hash: string) {
    const win = new Window({ url: `https://libtmux.org/en/ts/latest/workspace/${hash}` })
    win.document.body.innerHTML = '<details data-ws-gallery><summary><h2 id="example-workspaces">All</h2></summary><h3 id="example-sleep">Sleep</h3><details class="inner"><summary>Tests</summary><p id="inner-test">x</p></details></details><h2 id="install">Install</h2>'
    return win
  }
  const bind = (win: Window) => bindDisclosureLinks('details[data-ws-gallery]', win.document as unknown as Document, win as unknown as Parameters<typeof bindDisclosureLinks>[2])
  const gallery = (win: Window) => win.document.querySelector('details[data-ws-gallery]') as unknown as HTMLDetailsElement

  it('opens on load when the address names something inside it, the disclosure\'s own heading included', async () => {
    for (const id of ['example-sleep', 'example-workspaces']) {
      const win = page(`#${id}`)
      bind(win)
      expect(gallery(win).open, id).toBe(true)
      await win.happyDOM.close()
    }
  })

  it('stays closed for an address that names nothing in it, or nothing at all', async () => {
    for (const hash of ['', '#install', '#missing', '#%E0%A4%A']) {
      const win = page(hash)
      bind(win)
      expect(gallery(win).open, hash).toBe(false)
      await win.happyDOM.close()
    }
  })

  it('opens when the address changes on the page, and scrolls to the target once it can be drawn', async () => {
    const win = page('')
    bind(win)
    const target = win.document.getElementById('example-sleep')!
    let scrolled = 0
    target.scrollIntoView = () => { scrolled++ }
    win.location.hash = '#example-sleep'
    win.dispatchEvent(new win.Event('hashchange'))
    expect(gallery(win).open).toBe(true)
    expect(scrolled).toBe(1)
    // A target already in view is the browser's to scroll to.
    win.location.hash = '#example-sleep'
    win.dispatchEvent(new win.Event('hashchange'))
    expect(scrolled).toBe(1)
    await win.happyDOM.close()
  })

  it('opens only the disclosure the page names, and not the ones inside it', async () => {
    const win = page('#inner-test')
    bind(win)
    expect(gallery(win).open).toBe(true)
    expect((win.document.querySelector('details.inner') as unknown as HTMLDetailsElement).open).toBe(false)
    await win.happyDOM.close()
  })
})

describe('a workspace overview with no tested files', () => {
  const page = readFileSync(new URL('../src/components/docs/DocPage.astro', import.meta.url), 'utf8')

  it('keeps the overview and shows the placeholder only without examples or a native guide', () => {
    expect(page).toMatch(/isWorkspaceOverview && !workspaceExamples && !hasWorkspaceGuide && \(\s*<p[^>]*data-workspace-coming>Tested example workspace files for this port are coming\.<\/p>/)
    // Missing showcase files do not imply that a port lacks a native guide.
    const empty = Object.entries(data.ports).filter(([, block]) => block.examples.length === 0).map(([port]) => port)
    for (const port of [...empty, 'no-such-port']) expect(workspaceShowcase(port), port).toBeUndefined()
    for (const port of Object.keys(data.ports).filter((name) => !empty.includes(name))) expect(workspaceShowcase(port), port).toBeDefined()
  })
})

describe('the showcase section', () => {
  const windows: Window[] = []
  afterEach(async () => { for (const win of windows.splice(0)) await win.happyDOM.abort() })

  const component = loadAstroTemplate('components/workspace/WorkspaceShowcase.astro', {
    real: ['components/workspace/WorkspaceConfig.astro', 'components/workspace/WorkspaceWindows.astro'],
    modules: {
      'astro-expressive-code/components': {
        Code: createComponent((_result: unknown, props: { code: string; lang: string }) => renderTemplate`<pre data-lang="${props.lang}">${props.code}</pre>`),
      },
    },
  })
  async function section(port: string) {
    const win = new Window({ url: 'https://libtmux.org/en/' })
    windows.push(win)
    win.document.body.innerHTML = await renderAstroTemplate(await component, { props: { showcase: workspaceShowcase(port) } })
    return win.document as unknown as Document
  }

  it('shows one article per example, in the order of the classics', async () => {
    const document = await section('rs')
    const showcase = workspaceShowcase('rs')!
    expect([...document.querySelectorAll('h3')].map((heading) => heading.textContent))
      .toEqual(showcase.examples.map((example) => TOPICS.find((topic) => topic.id === example.topic)!.title))
    expect(document.querySelector('h2')?.id).toBe('example-workspaces')
    // Every window of an example is drawn, so a reader without script sees the whole file.
    const drawn = showcase.examples.reduce((sum, example) => sum + previewWindows(parsed(example), 'probe', showcase.support.defaultLayout?.layout).length, 0)
    expect(document.querySelectorAll('svg.gp-tmux-layout').length).toBe(drawn)
    expect(drawn).toBeGreaterThan(showcase.examples.length)
  })

  it('folds the examples under a closed disclosure that names the count, with every example still in the page text', async () => {
    const document = await section('rs')
    const gallery = document.querySelector('details[data-ws-gallery]')!
    const count = workspaceShowcase('rs')!.examples.length
    expect(gallery.hasAttribute('open')).toBe(false)
    expect(gallery.querySelector(':scope > summary h2#example-workspaces')?.textContent).toBe(`All ${count} example workspaces`)
    expect(gallery.querySelectorAll('article.ws-example')).toHaveLength(count)
    // Search indexes this copy; the picker above it is excluded.
    expect(document.querySelector('[data-pagefind-ignore]')).toBeNull()
    // The opener sits after the disclosure, so it is open before the first paint.
    expect(gallery.nextElementSibling?.tagName).toBe('SCRIPT')
    expect(gallery.nextElementSibling?.textContent).toContain('bindDisclosureLinks')
  })

  it('shows the one example of a port with one preset open, with no disclosure', async () => {
    const single = Object.keys(data.ports).filter((name) => workspaceShowcase(name) && !offersPicker(workspaceShowcase(name)!))
    expect(single, 'a port with one preset').toContain('swift')
    for (const port of single) {
      const document = await section(port)
      expect(document.querySelector('details[data-ws-gallery], summary.ws-gallery__summary, script'), port).toBeNull()
      expect(document.querySelector('h2#example-workspaces')?.textContent, port).toBe('Example workspaces')
      expect(document.querySelectorAll('article.ws-example'), port).toHaveLength(1)
    }
  })

  it('gives every heading the table of contents lists an id on the page', async () => {
    for (const port of Object.keys(data.ports).filter((name) => workspaceShowcase(name))) {
      const document = await section(port)
      for (const heading of showcaseHeadings(workspaceShowcase(port)!)) {
        expect(document.getElementById(heading.slug)?.tagName, `${port} ${heading.slug}`).toBe(`H${heading.depth}`)
      }
    }
  })

  it('offers the YAML tested and the JSON converted from it, in one joined panel', async () => {
    const document = await section('rs')
    const first = document.querySelector('.ws-config')!
    expect([...first.querySelectorAll('input[type="radio"]')].map((input) => input.getAttribute('aria-label'))).toEqual(['YAML', 'JSON'])
    expect(first.querySelector('.ws-config__tabs')?.nextElementSibling).toBe(first.querySelector('.ws-config__panel--yaml'))
    expect(first.querySelector('.ws-config__panel--yaml pre')?.getAttribute('data-lang')).toBe('yaml')
    expect(first.querySelector('.ws-config__panel--yaml pre')?.textContent).toBe(workspaceShowcase('rs')!.examples[0]!.yaml)
    expect(first.querySelector('.ws-config__panel--json pre')?.getAttribute('data-lang')).toBe('json')
    expect(JSON.parse(first.querySelector('.ws-config__panel--json pre')!.textContent!)).toEqual(parsed(workspaceShowcase('rs')!.examples[0]!))
    expect(first.querySelector('.ws-config__note')?.textContent).toContain('Converted from the YAML')
  })

  it('links the source and each test at the revision it was read at', async () => {
    const document = await section('rs')
    const showcase = workspaceShowcase('rs')!
    const hrefs = [...document.querySelectorAll('.ws-source:not(.ws-same) a, .ws-tests a')].map((link) => link.getAttribute('href')!)
    expect(hrefs.length).toBeGreaterThan(0)
    for (const href of hrefs) expect(href.startsWith(`https://github.com/${showcase.repo}/blob/${showcase.revision}/`), href).toBe(true)
    const start = showcase.examples.find((example) => example.topic === 'start-directory')!
    expect(hrefs).toContain(revisionUrl(showcase, start.tests[0]!.path, start.tests[0]!.line))
    const article = [...document.querySelectorAll('.ws-example')].find((entry) => entry.querySelector('h3')?.id === 'example-start-directory')!
    for (const test of start.tests) expect(article.querySelector('.ws-tests')?.textContent).toContain(test.name)
  })

  it('says how each test reaches its file, and never claims the command ran when the library did', async () => {
    const lines = (document: Document) => [...document.querySelectorAll('.ws-tests li')].map((item) => item.textContent!.replace(/\s+/g, ' '))
    const py = lines(await section('py')).filter((line) => line.includes('test_load_workspace'))
    expect(py.length).toBeGreaterThan(0)
    for (const line of py) {
      expect(line).toContain('loaded by the library in a test; the command is not run')
      expect(line).not.toContain('a test runs the command')
    }
    // Go's catalog is read by the library's parser; no test loads it through the loader the load command calls.
    const go = lines(await section('go'))
    expect(go.find((line) => line.includes('TestEveryTmuxpExampleParses'))).toContain('parsed by the library in a test')
    expect(go.filter((line) => line.includes('loaded by the library in a test'))).toEqual([])
    // Rust's integration tests read the catalog through the library; none of them runs the command.
    const rs = lines(await section('rs'))
    expect(rs.filter((line) => line.includes('every_tmuxp_example_parses')).length).toBeGreaterThan(0)
    expect(rs.filter((line) => line.includes('every_tmuxp_example_parses')).every((line) => line.includes('parsed by the library in a test'))).toBe(true)
    expect(rs.some((line) => line.includes('a test runs the command'))).toBe(false)
    // Every way the data reaches a file has words of its own, on the line of the test that does.
    const phrase = { cli: 'a test runs the command', loader: 'loaded by the library in a test', builder: 'built by the library in a test', library: 'parsed by the library in a test', scheduled: 'a scheduled parity run loads it' }
    for (const port of Object.keys(data.ports).filter((name) => workspaceShowcase(name))) {
      const document = await section(port)
      for (const example of workspaceShowcase(port)!.examples) {
        const article = [...document.querySelectorAll('.ws-example')].find((entry) => entry.querySelector('h3')?.id === `example-${example.topic}`)!
        const items = [...article.querySelectorAll('.ws-tests li')].map((item) => item.textContent!.replace(/\s+/g, ' '))
        expect(items, `${port} ${example.topic}`).toHaveLength(example.tests.length)
        example.tests.forEach((test, index) => {
          expect(items[index], `${port} ${example.topic} ${test.name}`).toContain(test.name)
          expect(items[index], `${port} ${example.topic} ${test.name}`).toContain(phrase[test.via])
        })
      }
    }
  })

  it('says which tmuxp example a file is, and links tmuxp at its pinned revision', async () => {
    const document = await section('rs')
    const same = [...document.querySelectorAll('.ws-same a')].map((link) => link.getAttribute('href'))
    expect(same).toEqual(workspaceShowcase('rs')!.examples.map((example) => tmuxpExampleUrl(example.tmuxp!)))
    expect((await section('py')).querySelectorAll('.ws-same')).toHaveLength(1)
  })

  it('tells a window with no layout from one the port tiles', async () => {
    const caption = (document: Document, id: string) => [...document.querySelectorAll('.ws-example')].find((article) => article.querySelector('h3')?.id === id)!
      .querySelector('.ws-win figcaption:not(.ws-win__name)')!.textContent
    const rs = await section('rs')
    expect(caption(rs, 'example-shorthand')).toBe('no layout set, so the port tiles the panes')
    expect(caption(rs, 'example-three-pane')).toBe('layout main-vertical')
    const py = await section('py')
    expect([...py.querySelectorAll('.ws-win figcaption')].every((node) => !node.textContent!.includes('tiles the panes'))).toBe(true)
  })

  it('links an "also shows" topic only when the port has a section for it', async () => {
    const document = await section('rs')
    const three = [...document.querySelectorAll('.ws-example')].find((article) => article.querySelector('h3')?.id === 'example-three-pane')!
    expect(three.querySelector('.ws-also')?.textContent).toBe('Also shows: setup before each pane')
    expect(three.querySelector('.ws-also a')).toBeNull()
    const main = [...(await section('rs')).querySelectorAll('.ws-example')].find((article) => article.querySelector('h3')?.id === 'example-main-horizontal')!
    expect(main.querySelector('.ws-also a')?.getAttribute('href')).toBe('#example-three-pane')
  })
})
