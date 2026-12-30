import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SOURCE_GUIDE_PORTS } from '../src/lib/port-documentation'
import { waitsForModel } from '../../scripts/stage-port-docs.mjs'
import { PORT_BY_SLUG } from '../src/lib/ports'

const root = new URL('../../', import.meta.url).pathname
const doxygenCheck = join(root, 'scripts/check-doxygen.py')
const toolchainReader = join(root, 'scripts/read-elixir-toolchain.py')

function elixirToolchain(files: Record<string, string | undefined>) {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-elixir-toolchain-'))
  const output = join(directory, 'output')
  try {
    mkdirSync(join(directory, 'port/priv/tmux'), { recursive: true })
    writeFileSync(output, '')
    for (const [name, content] of Object.entries(files)) {
      if (content !== undefined) writeFileSync(join(directory, 'port', name), content)
    }
    const result = spawnSync('python3', ['-I', toolchainReader, 'port'], {
      cwd: directory, encoding: 'utf8', timeout: 5000, env: { ...process.env, GITHUB_OUTPUT: output },
    })
    return { ...result, output: readFileSync(output, 'utf8') }
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

const support = (reference: unknown) => JSON.stringify({ schema_version: 1, reference })
const tracking = 'erlang 29\nelixir 1.20\n'

describe('Elixir documentation toolchain', () => {
  const tests = readFileSync(join(root, '.github/workflows/test.yml'), 'utf8')

  it('reads the exact reference runtimes that .tool-versions release lines select', () => {
    const result = elixirToolchain({ '.tool-versions': tracking, 'priv/tmux/support.json': support({ otp: '29.1.2', elixir: '1.20.4' }) })
    expect(result.status, result.stderr).toBe(0)
    expect(result.output).toBe('otp-version=29.1.2\nelixir-version=1.20.4\n')
  })

  it.each([
    ['an OTP release line', tracking, { otp: '29', elixir: '1.20.4' }],
    ['an Elixir release line', tracking, { otp: '29.1.2', elixir: '1.20' }],
    ['a range', tracking, { otp: '29.1.2', elixir: '>= 1.20.4' }],
    ['an injected output line', tracking, { otp: '29.1.2', elixir: '1.20.4\nINJECTED=yes' }],
    ['a missing OTP pin', tracking, { elixir: '1.20.4' }],
    ['a non-string pin', tracking, { otp: 29.1, elixir: '1.20.4' }],
    ['an OTP major that .tool-versions does not select', 'erlang 28\nelixir 1.20\n', { otp: '29.1.2', elixir: '1.20.4' }],
    ['an Elixir line that .tool-versions does not select', 'erlang 29\nelixir 1.19\n', { otp: '29.1.2', elixir: '1.20.4' }],
    ['a prefix that is not a version boundary', 'erlang 2\nelixir 1.20\n', { otp: '29.1.2', elixir: '1.20.4' }],
    ['a duplicated tool line', 'erlang 29\nerlang 29\nelixir 1.20\n', { otp: '29.1.2', elixir: '1.20.4' }],
    ['a missing tool line', 'elixir 1.20\n', { otp: '29.1.2', elixir: '1.20.4' }],
    ['an extra field on a tool line', 'erlang 29 injected\nelixir 1.20\n', { otp: '29.1.2', elixir: '1.20.4' }],
  ])('rejects %s without writing outputs', (_name, versions, reference) => {
    const result = elixirToolchain({ '.tool-versions': versions, 'priv/tmux/support.json': support(reference) })
    expect(result.status).not.toBe(0)
    expect(result.output).toBe('')
  })

  it.each([
    ['support policy', { '.tool-versions': tracking }],
    ['.tool-versions', { 'priv/tmux/support.json': support({ otp: '29.1.2', elixir: '1.20.4' }) }],
  ])('rejects a source without its %s', (_name, files) => {
    const result = elixirToolchain(files)
    expect(result.status).not.toBe(0)
    expect(result.output).toBe('')
  })

  it('gives the docs test job the pinned runtimes before its unit tests', () => {
    expect(tests).toMatch(/uses: erlef\/setup-beam@[0-9a-f]{40} # v\d+\.\d+\.\d+\n/)
    expect(tests).toContain('run: python3 scripts/read-elixir-toolchain.py .port-sources/elixir')
    expect(tests).toContain('version-type: strict')
    const read = tests.indexOf('name: Read integrated Elixir toolchain')
    const setup = tests.indexOf('uses: erlef/setup-beam@')
    expect(tests.indexOf('path: .port-sources/elixir')).toBeLessThan(read)
    expect(read).toBeLessThan(setup)
    expect(setup).toBeLessThan(tests.indexOf('- name: test-all'))
  })

  // Check the Elixir steps independently of other ports' BEAM toolchains.
  const toolchainWiring = (text: string) => {
    const steps = text.split(/\n(?=      - )/).map((step) => step.replace(/^\n?      - /, '        '))
    const key = (step: string, name: string) => new RegExp(`^ {8}${name}: (.+)$`, 'm').exec(step)?.[1]
    const readers = steps.filter((step) => /read-elixir-toolchain\.py/.test(key(step, 'run') ?? ''))
    const setups = steps.filter((step) => /^erlef\/setup-beam@/.test(key(step, 'uses') ?? ''))
      .filter((step) => key(step, 'if') !== "matrix.port == 'erlang'")
    const block = setups[0] ? /^ {8}with:\n((?: {10}.*\n?)*)/m.exec(setups[0])?.[1] ?? '' : ''
    const inputs = Object.fromEntries([...block.matchAll(/^ {10}([\w-]+): (.+)$/gm)].map((match) => [match[1], match[2]]))
    return { readers: readers.map((step) => key(step, 'id')), setups: setups.length, inputs }
  }

  it('feeds the reader outputs of the docs test job into setup-beam', () => {
    const { readers, setups, inputs } = toolchainWiring(tests)
    expect(readers, 'reader step ids').toHaveLength(1)
    expect(readers[0], 'the reader step has an id').toMatch(/^[\w-]+$/)
    expect(setups, 'setup-beam steps').toBe(1)
    expect(inputs['otp-version']).toBe(`\${{ steps.${readers[0]}.outputs.otp-version }}`)
    expect(inputs['elixir-version']).toBe(`\${{ steps.${readers[0]}.outputs.elixir-version }}`)
  })

  it('notices a literal version, a decoy step and a second setup-beam step', () => {
    const real = tests
    const otp = '          otp-version: ${{ steps.elixir-runtime.outputs.otp-version }}\n'
    const elixir = '          elixir-version: ${{ steps.elixir-runtime.outputs.elixir-version }}\n'
    expect(real).toContain(otp)
    expect(real).toContain(elixir)
    const wired = toolchainWiring(real).inputs
    expect(toolchainWiring(real.replace(otp, '          otp-version: "28.0"\n')).inputs['otp-version']).not.toBe(wired['otp-version'])
    const decoy = '      - name: Decoy\n        run: echo "${{ steps.elixir-runtime.outputs.elixir-version }}"\n'
    const literal = real.replace(elixir, '          elixir-version: 1.18.0\n').replace('      - name: Stage integrated source guides', `${decoy}      - name: Stage integrated source guides`)
    expect(literal).toContain('${{ steps.elixir-runtime.outputs.elixir-version }}')
    expect(toolchainWiring(literal).inputs['elixir-version']).toBe('1.18.0')
    const doubled = real.replace('      - name: Stage integrated source guides', `      - uses: erlef/setup-beam@54075bcc5e249e4758d363f27d099f55d843f124 # v1.24.1\n        with:\n${otp}${elixir}\n      - name: Stage integrated source guides`)
    expect(toolchainWiring(doubled).setups).toBe(2)
    const overlapping = doubled.replace('      - uses: erlef/setup-beam@54075bcc5e249e4758d363f27d099f55d843f124 # v1.24.1\n        with:',
      "      - uses: erlef/setup-beam@54075bcc5e249e4758d363f27d099f55d843f124 # v1.24.1\n        if: matrix.port == 'elixir' || matrix.port == 'erlang'\n        with:")
    expect(toolchainWiring(overlapping).setups).toBe(2)
  })
})

describe('source-bound guide staging', () => {
  const build = readFileSync(join(root, 'scripts/build-site.sh'), 'utf8')
  // Ruby and Lua carry their guides in the exporter artifact, wrappers stage
  // from their parent library, and the other ports stage from the checkout.
  const fromSource = (text: string) => {
    const branch = /\nelif \[ -n "\$\{LIBTMUX_DOCS_SOURCE_SHA:-\}" \] && \{([\s\S]*?)\}; then\n([\s\S]*?)\nelif/.exec(text)
    expect(branch).not.toBeNull()
    expect(branch![2]).toContain('stage-port-docs.mjs" --port "$LIBTMUX_DOCS_PORT" --from-source')
    return [...branch![1].matchAll(/= (\w+) \]/g)].map((match) => match[1])
  }
  const unstaged = (text: string) => SOURCE_GUIDE_PORTS
    .filter((slug) => !PORT_BY_SLUG[slug]?.parentLibrary && !['ruby', 'lua'].includes(slug))
    .filter((slug) => !fromSource(text).includes(slug))

  it('stages every checkout-sourced port guide from the selected source', () => {
    expect(unstaged(build)).toEqual([])
  })

  it('notices a port left on the cached guides', () => {
    expect(unstaged(build.replace('[ "$LIBTMUX_DOCS_PORT" = elixir ]', '[ "$LIBTMUX_DOCS_PORT" = julia ]'))).toEqual(['elixir'])
  })
})

describe('guides that link into an API model', () => {
  const build = readFileSync(join(root, 'scripts/build-site.sh'), 'utf8')
  const port = (slug: string) => PORT_BY_SLUG[slug]!
  const early = (slug: string, publicationPort: string | undefined, options: { cached?: boolean, fromSource?: boolean, wrappersOnly?: boolean }) => waitsForModel(port(slug), publicationPort, options)

  it('are left for the last staging step where the build has yet to make that model', () => {
    expect(early('fsharp', 'csharp', { cached: true }), 'F# guides link into the C# model').toBe(true)
    expect(early('fsharp', 'fsharp', { fromSource: true }), 'and into their own').toBe(true)
    expect(build.lastIndexOf('stage-port-docs.mjs" --wrappers')).toBeGreaterThan(build.lastIndexOf('gen-api-model.mjs" --port'))
  })

  it('are staged at once where nothing they link into is about to change', () => {
    expect(early('fsharp', 'go', { cached: true })).toBe(false)
    expect(early('fsharp', undefined, { cached: true })).toBe(false)
    expect(early('fsharp', 'fsharp', { wrappersOnly: true })).toBe(false)
    expect(early('fsharp', 'csharp', { wrappersOnly: true })).toBe(false)
    expect(early('csharp', 'csharp', { fromSource: true }), 'C# has no library beneath it').toBe(false)
  })
})

describe('source-bound source copies and behaviour facts', () => {
  const build = readFileSync(join(root, 'scripts/build-site.sh'), 'utf8')
  const sources = 'gen-api-sources.mjs" --port "$LIBTMUX_DOCS_PORT" --source-bound'
  const behavior = 'gen-api-behavior.mjs" --source-bound "$LIBTMUX_DOCS_PORT"'
  // The model is regenerated from the selected checkout; the copies and facts that cite its lines follow it,
  // before the first page is built from them.
  const followsModel = (text: string) => {
    const model = text.lastIndexOf('gen-api-model.mjs" --port "$LIBTMUX_DOCS_PORT"')
    const first = text.indexOf('rm -rf "$out_dir"')
    return [sources, behavior].every((command) => text.indexOf(command) > model && text.indexOf(command) < first) && model > -1
  }

  it('regenerates them from the selected checkout after its model and before any page is built', () => {
    expect(followsModel(build)).toBe(true)
  })

  it('notices a build left with the copies committed for another revision', () => {
    expect(followsModel(build.replace(sources, 'gen-api-sources.mjs" --check'))).toBe(false)
    expect(followsModel(build.replace(behavior, 'gen-api-behavior.mjs" --check'))).toBe(false)
  })
})

function doxygenProbe(version: string, aliases = 1, overloads = 2, protection = 'public') {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-doxygen-test-'))
  try {
    const binary = join(directory, 'doxygen')
    writeFileSync(binary, `#!${process.execPath}
const fs = require('node:fs')
if (process.argv[2] === '--version') {
  console.log(${JSON.stringify(version)})
  process.exit(0)
}
const source = fs.readFileSync('query.hpp', 'utf8')
if (!source.includes('using tmuxq::matching;')) process.exit(91)
fs.mkdirSync('xml')
const member = name => '<memberdef kind="function" prot="${protection}"><qualifiedname>' + name + '</qualifiedname></memberdef>'
fs.writeFileSync('xml/namespacelibtmux.xml', '<doxygen><compounddef>' +
  Array(${aliases}).fill(member('libtmux::matching')).join('') +
  Array(${overloads}).fill(member('libtmux::tmuxq::matching')).join('') + '</compounddef></doxygen>')
`, { mode: 0o700 })
    return spawnSync('python3', [doxygenCheck, binary, '1.18.0'], {
      encoding: 'utf8', timeout: 5000,
    })
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

describe('the Doxygen release the C++ model is read from', () => {
  it.each(['1.18.0', '1.18.0 (8e760943e5d9581a444cf327f43a0b4d20d29482)'])(
    'accepts %s with the public alias and both original overloads', (version) => {
      const result = doxygenProbe(version)
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain('public using-declaration and two original overloads verified')
    },
  )

  it.each(['1.9.8', '1.14.0', '1.18.1', '1.18.0 unexpected'])(
    'rejects an untested producer %s', (version) => {
      const result = doxygenProbe(version)
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('Expected Doxygen 1.18.0')
    },
  )

  it.each([[0, 2, 'public'], [2, 2, 'public'], [1, 1, 'public'], [1, 2, 'private']] as const)(
    'rejects %s aliases, %s original overloads, and %s visibility', (aliases, overloads, protection) => {
      const result = doxygenProbe('1.18.0', aliases, overloads, protection)
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('must emit the public libtmux::matching using-declaration')
    },
  )
})
