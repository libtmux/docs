import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SOURCE_GUIDE_PORTS } from '../src/lib/port-documentation'
import { waitsForModel } from '../../scripts/stage-port-docs.mjs'
import { PORT_BY_SLUG } from '../src/lib/ports'

const root = new URL('../../', import.meta.url).pathname
const workflow = readFileSync(join(root, '.github/workflows/port-docs.yml'), 'utf8')
const doxygenCheck = join(root, 'scripts/check-doxygen.py')
const toolchainReader = join(root, 'scripts/read-elixir-toolchain.py')
function script(name: string) {
  const start = workflow.indexOf(`      - name: ${name}\n`)
  expect(start).toBeGreaterThan(-1)
  const body = workflow.slice(start).match(/        run: \|\n((?: {10}[^\n]*\n|\n)*)/)
  expect(body).not.toBeNull()
  return body![1].replace(/^ {10}/gm, '')
}

function selectedVersion(port: string, source?: string) {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-native-version-'))
  const output = join(directory, 'output')
  try {
    mkdirSync(join(directory, 'port'))
    writeFileSync(output, '')
    if (source !== undefined) writeFileSync(join(directory, 'port', port === 'rs' ? 'rust-toolchain.toml' : '.mise.toml'), source)
    const result = spawnSync('bash', ['-e', '-c', script('Read selected Rust and Swift toolchains')], {
      cwd: directory, encoding: 'utf8', timeout: 5000,
      env: { ...process.env, PORT: port, GITHUB_OUTPUT: output },
    })
    return { ...result, output: readFileSync(output, 'utf8') }
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

function documentationVersion(port: string, source: string) {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-docs-runtime-'))
  const tooling = join(directory, 'export tooling')
  const output = join(directory, 'output')
  const environment = join(directory, 'environment')
  try {
    mkdirSync(tooling)
    writeFileSync(join(tooling, '.tool-versions'), source)
    writeFileSync(output, '')
    writeFileSync(environment, '')
    const result = spawnSync('bash', ['-e', '-c', script('Read native documentation toolchain')], {
      cwd: directory, encoding: 'utf8', timeout: 5000,
      env: { ...process.env, PORT: port, GENERATOR_CHECKOUT: tooling, GITHUB_OUTPUT: output, GITHUB_ENV: environment },
    })
    return { ...result, output: readFileSync(output, 'utf8'), environment: readFileSync(environment, 'utf8'), tooling }
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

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

describe('Haskell documentation producer', () => {
  function toolchain(pins: string) {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-haskell-toolchain-'))
    const output = join(directory, 'output')
    try {
      writeFileSync(join(directory, '.tool-versions'), pins)
      writeFileSync(output, '')
      const result = spawnSync('python3', ['-I', join(root, 'scripts/read-haskell-toolchain.py'), directory], {
        encoding: 'utf8', timeout: 5000, env: { ...process.env, GITHUB_OUTPUT: output },
      })
      return { ...result, output: readFileSync(output, 'utf8') }
    } finally { rmSync(directory, { recursive: true, force: true }) }
  }

  it.each(['9.14.1', '9.14.2'])('reads the exact GHC %s and Cabal pins from the selected source', (ghc) => {
    const result = toolchain(`ghc ${ghc}\ncabal 3.18.2.0\n`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.output).toBe(`ghc-version=${ghc}\ncabal-version=3.18.2.0\n`)
  })

  it.each([
    ['ghc 9.14.3\ncabal 3.18.2.0\n', 'GHC 9.14.3 and Cabal 3.18.2.0'],
    ['ghc 9.12.2\ncabal 3.18.2.0\n', 'GHC 9.12.2 and Cabal 3.18.2.0'],
    ['ghc 9.14.2\ncabal 3.18.1.0\n', 'GHC 9.14.2 and Cabal 3.18.1.0'],
  ])('rejects pins the exporter has not reviewed and names the ones it accepts: %j', (pins, found) => {
    const result = toolchain(pins)
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain(`haskell: selected source pins ${found}, but the API exporter accepts only `
      + 'GHC 9.14.1 with Haddock 2.33.0 or GHC 9.14.2 with Haddock 2.33.1, and Cabal 3.18.2.0')
    expect(result.output).toBe('')
  })

  it.each([
    'ghc latest\ncabal 3.18.2.0\n',
    'ghc 9.14\ncabal 3.18.2.0\n',
    'ghc 9.14.1\ncabal 3.18\n',
    'ghc 9.14.1\n',
    'ghc 9.14.1\nghc 9.12.2\ncabal 3.18.2.0\n',
    'ghc 9.14.1 injected\ncabal 3.18.2.0\n',
  ])('rejects missing, moving or ambiguous pins without writing outputs: %j', (pins) => {
    const result = toolchain(pins)
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain('selected source must pin an exact, unique')
    expect(result.output).toBe('')
  })

  it('exports the selected source with the same committed docs checkout that builds the site', () => {
    const body = script('Export Haskell API from the selected source')
    expect(body).toContain('"$PORT_CHECKOUT"')
    expect(body).toContain('--source-revision "$SOURCE_SHA"')
    expect(body).toContain('--output "$PORT_CHECKOUT/.cache/docs/api.json"')
    expect(workflow).toContain('run: python3 docs/scripts/read-haskell-toolchain.py port')
    expect(workflow).toContain('ghc-version: ${{ steps.haskell-runtime.outputs.ghc-version }}')
    expect(workflow).toContain('cabal-version: ${{ steps.haskell-runtime.outputs.cabal-version }}')
    expect(workflow).toContain('EXPORTER: ${{ github.workspace }}/docs/packages/api-model/scripts/export-haskell.py')
  })

  it.each([0, 23])('passes selected source arguments intact and propagates exporter exit %s', (exitCode) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-haskell-export-'))
    try {
      const exporter = join(directory, 'export tooling.py')
      const selected = join(directory, 'selected source')
      const trace = join(directory, 'arguments.json')
      writeFileSync(exporter, `import json, pathlib, sys
pathlib.Path(${JSON.stringify(trace)}).write_text(json.dumps(sys.argv[1:]))
raise SystemExit(${exitCode})
`)
      const sha = 'a'.repeat(40)
      const result = spawnSync('bash', ['-e', '-c', script('Export Haskell API from the selected source')], {
        encoding: 'utf8', timeout: 5000,
        env: { ...process.env, EXPORTER: exporter, PORT_CHECKOUT: selected, SOURCE_SHA: sha },
      })
      expect(result.status, result.stderr).toBe(exitCode)
      expect(JSON.parse(readFileSync(trace, 'utf8'))).toEqual([
        '--checkout', selected, '--source-revision', sha, '--output', `${selected}/.cache/docs/api.json`,
      ])
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })
})

describe('native documentation producers', () => {
  it('prepares the JVM toolchain for every member of the Java library family', () => {
    const family = Object.values(PORT_BY_SLUG)
      .filter((port) => port.slug === 'java' || port.parentLibrary?.slug === 'java')
      .map((port) => port.slug).sort()
    for (const action of ['actions/setup-java', 'gradle/actions/setup-gradle']) {
      const condition = workflow.match(new RegExp(`      - if: ([^\\n]+)\\n        uses: ${action}@`))?.[1]
      expect(condition, action).toBeDefined()
      const selected = Array.from(condition!.matchAll(/matrix\.port == '([^']+)'/g), (match) => match[1]).sort()
      expect(selected, action).toEqual(family)
    }
  })

  // A generator that predates the Julia matrix script carries dev/check-matrix.py,
  // which builds the tmux floor. Without it the shared build-tmux action does.
  function juliaSystemDependencies(legacyExit?: number) {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-julia-tmux-'))
    const tooling = join(directory, 'export tooling')
    const path = join(directory, 'path')
    const output = join(directory, 'output')
    const invocations = join(directory, 'invocations')
    try {
      mkdirSync(join(tooling, 'dev'), { recursive: true })
      mkdirSync(join(directory, 'docs/scripts'), { recursive: true })
      writeFileSync(path, '')
      writeFileSync(output, '')
      writeFileSync(invocations, '')
      writeFileSync(join(directory, 'docs/scripts/apt-get.sh'), `#!${process.execPath}
require('node:fs').appendFileSync(process.env.TMUX_INVOCATIONS, JSON.stringify(process.argv.slice(2)) + '\\n')
`, { mode: 0o700 })
      writeFileSync(join(directory, 'tmux'), '#!/bin/sh\nprintf "tmux 3.4\\n"\n', { mode: 0o700 })
      if (legacyExit !== undefined) {
        writeFileSync(join(tooling, 'dev/check-matrix.py'), `import json, os, pathlib, sys
with open(os.environ['TMUX_INVOCATIONS'], 'a') as output:
    output.write(json.dumps(sys.argv[1:]) + '\\n')
if ${legacyExit}: sys.exit(${legacyExit})
binary = pathlib.Path(sys.argv[2]) / 'tmux' / sys.argv[3] / 'bin/tmux'
binary.parent.mkdir(parents=True)
binary.write_text('#!/bin/sh\\nprintf "tmux 3.7c\\\\n"\\n')
binary.chmod(0o700)
`)
      }
      const result = spawnSync('bash', ['-e', '-c', script('Install native system dependencies')], {
        cwd: directory, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PORT: 'julia', PATH: `${directory}:${process.env.PATH}`, LIBTMUX_DOCS_GENERATOR_CHECKOUT: tooling, RUNNER_TEMP: directory, GITHUB_PATH: path, GITHUB_OUTPUT: output, TMUX_INVOCATIONS: invocations },
      })
      const commands = readFileSync(invocations, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
      return { ...result, commands, path: readFileSync(path, 'utf8'), output: readFileSync(output, 'utf8'), stage: join(directory, 'libtmux-julia-docs') }
    } finally { rmSync(directory, { recursive: true, force: true }) }
  }

  it.each([0, 23])('uses Julia tooling to build its tmux floor and stops on build failure %s', (exitCode) => {
    const result = juliaSystemDependencies(exitCode)
    expect(result.status, result.stderr).toBe(exitCode)
    expect(result.commands[0]).toEqual(['update', '-qq'])
    expect(result.commands[1]).toEqual(expect.arrayContaining(['install', 'libevent-dev', 'libncurses-dev', 'bison', 'build-essential', 'pkg-config']))
    expect(result.commands[2]).toEqual(['build-tmux', result.stage, '3.7c'])
    expect(result.path).toBe(exitCode ? '' : `${result.stage}/tmux/3.7c/bin\n`)
    expect(result.output).toBe('')
    if (!exitCode) expect(result.stdout).toContain('tmux 3.7c')
  })

  it('leaves the tmux floor to setup-tmux without apt-get when the generator has no dev/check-matrix.py', () => {
    const result = juliaSystemDependencies()
    expect(result.status, result.stderr).toBe(0)
    expect(result.commands).toEqual([])
    expect(result.output).toBe('julia-tmux=shared\n')
    expect(result.path).toBe('')
  })

  it('builds the Julia tmux floor with the pinned shared action before the API export', () => {
    const deps = workflow.indexOf('      - name: Install native system dependencies\n')
    const build = workflow.indexOf('      - name: Build the Julia tmux floor\n')
    const check = workflow.indexOf('      - name: Check the Julia tmux on PATH\n')
    const exportStep = workflow.indexOf('      - name: Export Julia API from the selected source\n')
    expect(deps).toBeGreaterThan(-1)
    expect(build).toBeGreaterThan(deps)
    expect(check).toBeGreaterThan(build)
    expect(exportStep).toBeGreaterThan(check)
    const step = workflow.slice(build, check)
    expect(step).toContain("if: matrix.port == 'julia' && steps.system-dependencies.outputs.julia-tmux == 'shared'")
    expect(step).toContain('id: julia-tmux')
    expect(step).toMatch(/uses: libtmux\/setup-tmux@[0-9a-f]{40}(?: # .*)?\n/)
    expect(step).toContain('version: 3.7c')
    expect(step).toContain('prefix: ${{ runner.temp }}/libtmux-julia-docs/tmux/3.7c')
    expect(step).toContain("add-to-path: 'true'")
    expect(workflow.slice(deps, build)).toContain('id: system-dependencies')
  })

  it.each([
    ['the built tmux is first on PATH', 'built', true],
    ['another tmux shadows the built one', 'other', false],
  ])('checks that %s', (_name, onPath, accepted) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-julia-path-'))
    try {
      const built = join(directory, 'built')
      const other = join(directory, 'other')
      for (const bin of [built, other]) {
        mkdirSync(bin)
        writeFileSync(join(bin, 'tmux'), '#!/bin/sh\nprintf "tmux 3.7c\\n"\n', { mode: 0o700 })
      }
      const result = spawnSync('bash', ['-e', '-c', script('Check the Julia tmux on PATH')], {
        cwd: directory, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PATH: `${onPath === 'built' ? built : other}:${process.env.PATH}`, BINARY: join(built, 'tmux') },
      })
      expect(result.status === 0, result.stderr).toBe(accepted)
      if (accepted) expect(result.stdout).toContain('tmux 3.7c')
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it.each([
    ['powershell', 'powershell 7.4.20\ndotnet 8.0.425\n', '7.4.20'],
    ['julia', 'julia 1.13.0\n', '1.13.0'],
  ])('reads the exact %s exporter runtime separately from the API source', (port, source, version) => {
    const result = documentationVersion(port, source)
    expect(result.status, result.stderr).toBe(0)
    expect(result.output).toBe(`version=${version}\n`)
    expect(result.environment).toBe(`LIBTMUX_DOCS_GENERATOR_CHECKOUT=${result.tooling}\n`)
  })

  it.each([
    ['powershell', 'powershell latest\n'],
    ['julia', 'julia 1.13.0 injected\n'],
    ['julia', 'julia 1.13.0\njulia 1.10.0\n'],
    ['julia', 'powershell 7.4.20\n'],
    ['ruby', 'ruby 4.0.7\n'],
  ])('rejects ambiguous or unsupported %s tooling before exporting environment values', (port, source) => {
    const result = documentationVersion(port, source)
    expect(result.status).not.toBe(0)
    expect(result.output).toBe('')
    expect(result.environment).toBe('')
  })

  it.each(['7.4.20', '7.4.22'])('rejects a changed PowerShell %s archive before extraction or PATH publication', (version) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-powershell-download-'))
    try {
      const output = join(directory, 'path')
      const extracted = join(directory, 'extracted')
      writeFileSync(output, '')
      writeFileSync(join(directory, 'curl'), `#!${process.execPath}
const fs = require('node:fs')
fs.writeFileSync(process.argv[process.argv.indexOf('--output') + 1], 'changed archive')
`, { mode: 0o700 })
      writeFileSync(join(directory, 'tar'), `#!/bin/sh\ntouch '${extracted}'\n`, { mode: 0o700 })
      const result = spawnSync('bash', ['-e', '-c', script('Install tested PowerShell documentation runtime')], {
        cwd: root, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, POWERSHELL_VERSION: version, RUNNER_TEMP: directory, GITHUB_PATH: output },
      })
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('computed checksum did NOT match')
      expect(readFileSync(output, 'utf8')).toBe('')
      expect(() => readFileSync(extracted)).toThrow()
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('holds each PowerShell version to its own checksum, and downloads none without one', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-powershell-version-'))
    try {
      const calls = join(directory, 'calls')
      const stub = (name: string, body: string) => writeFileSync(join(directory, name), `#!/bin/sh\n${body}\n`, { mode: 0o700 })
      stub('curl', `for last; do :; done\necho "$last" >> '${calls}'`)
      stub('sha256sum', `cat >> '${calls}'`)
      stub('tar', `printf '#!/bin/sh\\n' > '${join(directory, 'powershell-docs/pwsh')}'`)
      const install = (version: string) => {
        writeFileSync(calls, '')
        const result = spawnSync('bash', ['-e', '-c', script('Install tested PowerShell documentation runtime')], {
          cwd: root, encoding: 'utf8', timeout: 5000,
          env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, POWERSHELL_VERSION: version, RUNNER_TEMP: directory, GITHUB_PATH: join(directory, 'path') },
        })
        return { ...result, calls: readFileSync(calls, 'utf8') }
      }
      for (const [version, checksum] of [['7.4.20', 'ed8008345c7f'], ['7.4.22', '9de443bef974']]) {
        const result = install(version!)
        expect(result.status, result.stderr).toBe(0)
        expect(result.calls).toContain(`/v${version}/powershell-${version}-linux-x64.tar.gz\n${checksum}`)
      }
      const unknown = install('7.4.99')
      expect(unknown.status).toBe(1)
      expect(unknown.stderr).toContain('Add the reviewed archive checksum for PowerShell 7.4.99.')
      expect(unknown.calls).toBe('')
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('prepares the PowerShell exporter before extracting the selected source checkout', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-powershell-export-'))
    try {
      const source = join(directory, 'selected source')
      const tooling = join(directory, 'export tooling')
      const output = join(directory, 'invocations')
      mkdirSync(source)
      mkdirSync(tooling)
      writeFileSync(join(directory, 'pwsh'), `#!${process.execPath}
require('node:fs').appendFileSync(process.env.EXPORT_INVOCATIONS, JSON.stringify(process.argv.slice(2)) + '\\n')
`, { mode: 0o700 })
      const result = spawnSync('bash', ['-e', '-c', script('Export PowerShell API from the selected source')], {
        cwd: source, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, LIBTMUX_DOCS_GENERATOR_CHECKOUT: tooling, EXPORT_INVOCATIONS: output },
      })
      expect(result.status, result.stderr).toBe(0)
      expect(readFileSync(output, 'utf8').trim().split('\n').map((line) => JSON.parse(line))).toEqual([
        ['-NoLogo', '-NoProfile', '-File', join(tooling, 'eng/Setup.ps1')],
        ['-NoLogo', '-NoProfile', '-File', join(tooling, 'eng/Export-Docs.ps1'), '-SourceRoot', source, '-Restore'],
      ])
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })
})

describe('Common Lisp documentation producer', () => {
  it('installs the selected source toolchain and exports before the shared build', () => {
    const setup = workflow.indexOf('name: Install Common Lisp documentation toolchain')
    const install = workflow.indexOf('name: Install locked Common Lisp dependencies')
    const exportStep = workflow.indexOf('name: Export Common Lisp API from the selected source')
    const build = workflow.indexOf("name: Build this port's tree")
    expect(setup).toBeGreaterThan(workflow.indexOf('name: Snapshot source inputs before native generation'))
    expect(setup).toBeLessThan(install)
    expect(install).toBeLessThan(exportStep)
    expect(exportStep).toBeLessThan(build)

    const setupStep = workflow.slice(setup, install)
    expect(setupStep).toContain("if: matrix.port == 'lisp'")
    expect(setupStep).toMatch(/uses: jdx\/mise-action@[0-9a-f]{40} # v\d+\.\d+\.\d+\n/)
    expect(setupStep).toContain('version: 2026.11.3')
    expect(setupStep).toContain('working_directory: port')
    expect(setupStep).toContain('cache: false')

    const installStep = workflow.slice(install, exportStep)
    expect(installStep).toContain("if: matrix.port == 'lisp'")
    expect(installStep).toContain('working-directory: port')
    expect(installStep).toContain('run: mise run setup')

    const exportBlock = workflow.slice(exportStep, build)
    expect(exportBlock).toContain("if: matrix.port == 'lisp'")
    expect(exportBlock).toContain('working-directory: port')
    expect(exportBlock).toContain('run: mise run docs-artifact')
  })
})

describe('Elixir documentation producer', () => {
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

  function exporter(failing = '') {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-elixir-export-'))
    try {
      const source = join(directory, 'selected source')
      const output = join(directory, 'invocations')
      mkdirSync(source)
      writeFileSync(join(directory, 'mix'), `#!${process.execPath}
const fs = require('node:fs')
fs.appendFileSync(process.env.EXPORT_INVOCATIONS, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd(), env: process.env.MIX_ENV }) + '\\n')
if (process.argv[2] === process.env.FAILING_TASK) process.exit(23)
`, { mode: 0o700 })
      const result = spawnSync('bash', ['-e', '-c', script('Export Elixir API from the selected source')], {
        cwd: source, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, MIX_ENV: 'prod', EXPORTER: join(directory, 'docs/export-elixir.exs'),
          EXPORT_INVOCATIONS: output, FAILING_TASK: failing },
      })
      const calls = readFileSync(output, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
      return { result, calls, source: realpathSync(source), exporter: join(directory, 'docs/export-elixir.exs') }
    } finally { rmSync(directory, { recursive: true, force: true }) }
  }

  it('fetches production dependencies, then exports from the source into the path the model reads', () => {
    const { result, calls, source, exporter: exportScript } = exporter()
    expect(result.status, result.stderr).toBe(0)
    expect(calls).toEqual([
      { argv: ['deps.get', '--only', 'prod'], cwd: source, env: 'prod' },
      { argv: ['run', '--no-start', exportScript, '_build/docs/api.json'], cwd: source, env: 'prod' },
    ])
  })

  it.each(['deps.get', 'run'])('stops when mix %s fails', (task) => {
    const { result, calls } = exporter(task)
    expect(result.status).toBe(23)
    expect(calls.map((call) => call.argv[0])).toEqual(task === 'deps.get' ? ['deps.get'] : ['deps.get', 'run'])
  })

  it('installs exact runtimes before exporting with this repository\'s script', () => {
    const read = workflow.indexOf('name: Read selected Elixir toolchain')
    const setup = workflow.indexOf('uses: erlef/setup-beam@')
    const exportStep = workflow.indexOf('name: Export Elixir API from the selected source')
    const build = workflow.indexOf("name: Build this port's tree")
    expect(read).toBeGreaterThan(workflow.indexOf('name: Snapshot source inputs before native generation'))
    expect(read).toBeLessThan(setup)
    expect(setup).toBeLessThan(exportStep)
    expect(exportStep).toBeLessThan(build)
    const setupStep = workflow.slice(workflow.lastIndexOf('\n      - ', setup), exportStep)
    expect(setupStep).toMatch(/uses: erlef\/setup-beam@[0-9a-f]{40} # v\d+\.\d+\.\d+\n/)
    expect(setupStep).toContain("if: matrix.port == 'elixir'")
    expect(setupStep).toContain('otp-version: ${{ steps.elixir-runtime.outputs.otp-version }}')
    expect(setupStep).toContain('elixir-version: ${{ steps.elixir-runtime.outputs.elixir-version }}')
    expect(setupStep).toContain('version-type: strict')
    expect(workflow.slice(exportStep, build)).toContain('EXPORTER: ${{ github.workspace }}/docs/packages/api-model/scripts/export-elixir.exs')
    expect(existsSync(join(root, 'packages/api-model/scripts/export-elixir.exs'))).toBe(true)
  })

  it('gives the docs test job the same pinned runtimes before its unit tests', () => {
    const tests = readFileSync(join(root, '.github/workflows/test.yml'), 'utf8')
    const pin = (text: string) => /uses: (erlef\/setup-beam@[0-9a-f]{40}) # (v\d+\.\d+\.\d+)\n/.exec(text)?.slice(1)
    expect(pin(tests)).toBeDefined()
    expect(pin(tests)).toEqual(pin(workflow))
    expect(workflow).toContain('run: python3 docs/scripts/read-elixir-toolchain.py port')
    expect(tests).toContain('run: python3 scripts/read-elixir-toolchain.py .port-sources/elixir')
    expect(tests).toContain('version-type: strict')
    const read = tests.indexOf('name: Read integrated Elixir toolchain')
    const setup = tests.indexOf('uses: erlef/setup-beam@')
    expect(tests.indexOf('path: .port-sources/elixir')).toBeLessThan(read)
    expect(read).toBeLessThan(setup)
    expect(setup).toBeLessThan(tests.indexOf('- name: test-all'))
  })

  // Check the Elixir branch independently of other ports' BEAM toolchains.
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

  it.each(['port-docs.yml', 'test.yml'])('feeds the reader outputs of %s into setup-beam', (name) => {
    const { readers, setups, inputs } = toolchainWiring(readFileSync(join(root, '.github/workflows', name), 'utf8'))
    expect(readers, `${name} reader step ids`).toHaveLength(1)
    expect(readers[0], `${name} reader step has an id`).toMatch(/^[\w-]+$/)
    expect(setups, `${name} setup-beam steps`).toBe(1)
    expect(inputs['otp-version'], name).toBe(`\${{ steps.${readers[0]}.outputs.otp-version }}`)
    expect(inputs['elixir-version'], name).toBe(`\${{ steps.${readers[0]}.outputs.elixir-version }}`)
  })

  it('notices a literal version, a decoy step and a second setup-beam step', () => {
    const real = readFileSync(join(root, '.github/workflows/test.yml'), 'utf8')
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

  it('writes the artifact the API model step reads', () => {
    const model = readFileSync(join(root, 'scripts/gen-api-model.mjs'), 'utf8')
    const artifact = /\belixir: \{[^}]*nativeArtifact: '([^']+)'/.exec(model)?.[1]
    expect(artifact).toBeDefined()
    expect(script('Export Elixir API from the selected source')).toContain(` ${artifact}\n`)
  })
})

describe('OCaml documentation producer', () => {
  // A source ref from before libtmux-ocaml moved its Python wrapper still has it under tools/.
  const wrappers = ['scripts/export_api/export_api.py', 'tools/export_api.py']
  it.each(wrappers.flatMap((wrapper) => ['', 'install', 'build', 'export'].map((failure) => [wrapper, failure] as const)))(
    'exports installed interfaces through %s and stops on task %j failure', (wrapper, failure) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-ocaml-export-'))
    try {
      const source = join(directory, 'selected source')
      const calls = join(directory, 'calls')
      mkdirSync(dirname(join(source, wrapper)), { recursive: true })
      writeFileSync(join(source, wrapper), '')
      writeFileSync(join(directory, 'opam'), `#!${process.execPath}
const fs = require('node:fs')
const argv = process.argv.slice(2)
fs.appendFileSync(process.env.EXPORT_CALLS, JSON.stringify({ argv, cwd: process.cwd(), export: process.env.LIBTMUX_API_EXPORT }) + '\\n')
if (argv.includes(process.env.FAILING_TASK)) process.exit(23)
`, { mode: 0o700 })
      const result = spawnSync('bash', ['-e', '-c', script('Export OCaml API from the selected source')], {
        cwd: source, encoding: 'utf8', timeout: 1000,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, LIBTMUX_API_EXPORT: '1',
          EXPORT_CALLS: calls, FAILING_TASK: failure === 'export' ? wrapper : failure },
      })
      const commands = readFileSync(calls, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
      const expected = [
        ['install', '.', '--deps-only', '--with-doc', '--yes'],
        ['exec', '--', 'dune', 'build', '@install', 'tools/api_export.exe'],
        ['exec', '--', 'python3', wrapper, '--output', '_build/docs/ocaml.json'],
      ]
      expect(result.status, result.stderr).toBe(failure ? 23 : 0)
      expect(commands).toEqual(expected.slice(0, failure === 'install' ? 1 : failure === 'build' ? 2 : 3)
        .map((argv) => ({ argv, cwd: realpathSync(source), export: '1' })))
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('prepares the pinned compiler and public exporter before building the port tree', () => {
    const setup = workflow.indexOf('uses: ocaml/setup-ocaml@')
    const exporter = workflow.indexOf('name: Export OCaml API from the selected source')
    const build = workflow.indexOf("name: Build this port's tree")
    expect(setup).toBeGreaterThan(workflow.indexOf('name: Snapshot source inputs before native generation'))
    expect(exporter).toBeGreaterThan(setup)
    expect(exporter).toBeLessThan(build)
    const steps = workflow.slice(workflow.lastIndexOf('\n      - ', setup), exporter)
    expect(steps).toContain("if: matrix.port == 'ocaml'")
    expect(steps).toContain('ocaml-compiler: ocaml-base-compiler.5.5.2')
    expect(steps).toContain('opam-local-packages: port/*.opam')
    expect(steps).toMatch(/uses: ocaml\/setup-ocaml@[0-9a-f]{40} # v\d+\.\d+\.\d+/)
    expect(workflow.slice(exporter, build)).toContain("LIBTMUX_API_EXPORT: '1'")
    const model = readFileSync(join(root, 'scripts/gen-api-model.mjs'), 'utf8')
    const artifact = /\bocaml: \{[^}]*nativeArtifact: '([^']+)'/.exec(model)?.[1]
    expect(artifact).toBe('_build/docs/ocaml.json')
    expect(script('Export OCaml API from the selected source')).toContain(` ${artifact}\n`)
  })
})

describe('Raku documentation producer', () => {
  // libtmux-raku moved its exporter from tools/ to scripts/export-docs/; a source ref from before that still has the old path.
  it.each(['scripts/export-docs/export-docs.raku', 'tools/export-docs.raku'])('installs dependencies and runs %s from the source root', (exporter) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-raku-export-'))
    try {
      const source = join(directory, 'selected source')
      const calls = join(directory, 'calls')
      mkdirSync(dirname(join(source, exporter)), { recursive: true })
      writeFileSync(join(source, exporter), '')
      for (const tool of ['zef', 'raku']) {
        writeFileSync(join(directory, tool), `#!${process.execPath}
require('node:fs').appendFileSync(process.env.EXPORT_CALLS, JSON.stringify({ tool: '${tool}', argv: process.argv.slice(2) }) + '\\n')
`, { mode: 0o700 })
      }
      const result = spawnSync('bash', ['-e', '-c', script('Export the selected Raku declarations and native RakuDoc')], {
        cwd: source, encoding: 'utf8', timeout: 1000,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, EXPORT_CALLS: calls },
      })
      expect(result.status, result.stderr).toBe(0)
      expect(readFileSync(calls, 'utf8').trim().split('\n').map((line) => JSON.parse(line))).toEqual([
        { tool: 'zef', argv: ['install', '--/test', '--deps-only', '.'] },
        { tool: 'raku', argv: ['-I.', exporter] },
      ])
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })
})

describe('Lua documentation producer', () => {
  it('exports with the tooling checkout after the snapshot and before assembly', () => {
    const step = (name: string) => workflow.split(/\n(?=      - )/).find((value) => value.includes(`name: ${name}\n`))!
    const at = (name: string) => workflow.indexOf(`name: ${name}\n`)
    const snapshot = at('Snapshot source inputs before native generation')
    const names = ['Install the selected Lua tooling', 'Bootstrap the pinned LuaLS exporter and its LuaJIT', 'Export Lua API from the selected source']
    expect(at('Record the documentation tooling checkout')).toBeLessThan(snapshot)
    const order = [snapshot, ...names.map(at), at("Build this port's tree")]
    expect(order).toEqual(order.toSorted((a, b) => a - b))
    expect(order[0]).toBeGreaterThan(-1)
    expect(step('Check out native documentation tooling')).toContain("matrix.port == 'lua'")
    expect(step('Check out native documentation tooling')).toContain("ref: ${{ inputs.source-repository && needs.identity.outputs.source-ref || github.sha }}")
    for (const name of names) expect(step(name)).toContain("if: matrix.port == 'lua'")
    for (const name of names.slice(1)) expect(step(name)).toContain('working-directory: docs-generator')
    expect(step(names[0])).toContain('working_directory: docs-generator')
    expect(step('Record the documentation tooling checkout')).toContain('LIBTMUX_DOCS_GENERATOR_CHECKOUT=$GITHUB_WORKSPACE/docs-generator')
    expect(script('Export Lua API from the selected source')).toContain('scripts/docs/docs.lua export')
    expect(script('Export Lua API from the selected source')).toContain('--output "$GITHUB_WORKSPACE/port/docs/_build"')
  })

  it.each([0, 23])('runs the Lua exporter with source and output paths intact and propagates exit %s', (exitCode) => {
    const workspace = mkdtempSync(join(tmpdir(), 'libtmux Lua workflow '))
    const generator = join(workspace, 'docs-generator')
    const runtime = join(generator, '.cache/toolchains/luajit-2.1/bin')
    try {
      mkdirSync(runtime, { recursive: true })
      writeFileSync(join(runtime, 'luajit'), `#!${process.execPath}
process.stdout.write(JSON.stringify(process.argv.slice(2)))
process.exitCode = ${exitCode}
`, { mode: 0o700 })
      const result = spawnSync('bash', ['-e', '-c', script('Export Lua API from the selected source')], {
        cwd: generator, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, GITHUB_WORKSPACE: workspace },
      })
      expect(result.status, result.stderr).toBe(exitCode)
      expect(JSON.parse(result.stdout)).toEqual([
        'scripts/docs/docs.lua', 'export',
        '--source', join(workspace, 'port'),
        '--luals', join(generator, '.cache/tools/luals-3.19.1/bin/lua-language-server'),
        '--output', join(workspace, 'port/docs/_build'),
      ])
    } finally { rmSync(workspace, { recursive: true, force: true }) }
  })
})

describe('Ruby documentation producer', () => {
  it('exports with the tooling checkout after the snapshot and before assembly', () => {
    const step = (name: string) => workflow.split(/\n(?=      - )/).find((value) => value.includes(`name: ${name}\n`))!
    const at = (name: string) => workflow.indexOf(`name: ${name}\n`)
    const names = ['Install the selected Ruby bundle', 'Install tmux for the Ruby MCP server', 'Export Ruby API from the selected source']
    const order = [at('Snapshot source inputs before native generation'), ...names.map(at), at("Build this port's tree")]
    expect(order[0]).toBeGreaterThan(at('Record the documentation tooling checkout'))
    expect(order).toEqual(order.toSorted((a, b) => a - b))
    for (const name of names) expect(step(name)).toContain("if: matrix.port == 'ruby'")
    for (const name of ['Check out native documentation tooling', 'Record the documentation tooling checkout']) {
      expect(step(name)).toContain("matrix.port == 'ruby'")
    }
  })

  it.each([0, 23])('runs the Ruby exporter with source and output paths intact and propagates exit %s', (exitCode) => {
    const workspace = mkdtempSync(join(tmpdir(), 'libtmux Ruby workflow '))
    try {
      const bin = join(workspace, 'bin')
      mkdirSync(bin)
      writeFileSync(join(bin, 'bundle'), `#!${process.execPath}
process.stdout.write(JSON.stringify(process.argv.slice(2)))
process.exitCode = ${exitCode}
`, { mode: 0o700 })
      const result = spawnSync('bash', ['-e', '-c', script('Export Ruby API from the selected source')], {
        cwd: workspace, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_WORKSPACE: workspace },
      })
      expect(result.status, result.stderr).toBe(exitCode)
      expect(JSON.parse(result.stdout)).toEqual([
        'exec', 'ruby', join(workspace, 'docs-generator/scripts/export-docs/export-docs'),
        '--source', join(workspace, 'port'),
        '--output', join(workspace, 'port/docs/_build'),
      ])
    } finally { rmSync(workspace, { recursive: true, force: true }) }
  })
})

describe('Erlang documentation producer', () => {
  function toolchain(source?: string) {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-erlang-toolchain-'))
    const output = join(directory, 'output')
    try {
      mkdirSync(join(directory, 'port'))
      writeFileSync(output, '')
      if (source !== undefined) writeFileSync(join(directory, 'port/.tool-versions'), source)
      const result = spawnSync('bash', ['-e', '-c', script('Read selected Erlang toolchain')], {
        cwd: directory, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, GITHUB_OUTPUT: output },
      })
      return { ...result, output: readFileSync(output, 'utf8') }
    } finally { rmSync(directory, { recursive: true, force: true }) }
  }

  it.each([
    ['29.1.2', '3.28.0'],
    ['29.2', '3.28.1'],
    ['29.2.1', '3.28.1'],
  ])('reads exact OTP %s and Rebar3 %s from the selected source', (otp, rebar) => {
    const result = toolchain(`erlang ${otp}\nrebar ${rebar}\n`)
    expect(result.status, result.stderr).toBe(0)
    expect(result.output).toBe(`otp-version=${otp}\nrebar3-version=${rebar}\n`)
  })

  it.each([
    undefined,
    'erlang 29.1.2\n',
    'rebar 3.28.0\n',
    'erlang 29.1.2\nerlang 29.1.2\nrebar 3.28.0\n',
    'erlang 29.1.2\nrebar 3.28.0\nrebar 3.28.0\n',
    'erlang 29\nrebar 3.28.0\n',
    'erlang 29.1.2\nrebar latest\n',
    'erlang 29.1.2 injected\nrebar 3.28.0\n',
    'erlang 28.3.3\nrebar 3.28.0\n',
    'erlang 29.3\nrebar 3.28.1\n',
    'erlang 29.1.2\nrebar 3.29.0\n',
    'erlang 29.2\nrebar 3.28.0\n',
    'erlang 29.2.1\nrebar 3.28.0\n',
    'erlang 29.1.2\nrebar 3.28.1\n',
  ])('rejects absent, ambiguous, unsupported or mixed source pins: %s', (source) => {
    const result = toolchain(source)
    expect(result.status).not.toBe(0)
    expect(result.output).toBe('')
  })

  it.each([
    { version: '3.28.0', asset: 664140441, checksum: '5a28b1cca082d3b023ec0f5df9d9f9d52557036c6f2a21c1ffa11b93a984dd42' },
    { version: '3.28.1', asset: 846195304, checksum: 'e4946e0906c5116dc2fabf80ea4831adab69137b43c8aa1aed719d2e91093122' },
  ].flatMap((release) => ['ok', 'download', 'checksum', 'version'].map((mode) => ({ ...release, mode })),
  ))('checks the pinned Rebar3 $version producer: $mode', ({ version, asset, checksum, mode }) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-erlang-rebar-'))
    const output = join(directory, 'path')
    const invocations = join(directory, 'invocations')
    try {
      writeFileSync(output, '')
      writeFileSync(join(directory, 'gh'), `#!${process.execPath}
const fs = require('node:fs')
fs.appendFileSync(process.env.REBAR_INVOCATIONS, JSON.stringify(process.argv.slice(2)) + '\\n')
if (process.env.REBAR_PROBE === 'download') process.exit(23)
process.stdout.write('#!/bin/sh\\nprintf "rebar ${mode === 'version' ? '3.27.0' : version} on Erlang/OTP 29\\\\n"\\n')
`, { mode: 0o700 })
      if (mode !== 'checksum') writeFileSync(join(directory, 'sha256sum'), `#!${process.execPath}
const fs = require('node:fs')
const input = fs.readFileSync(0, 'utf8')
fs.appendFileSync(process.env.REBAR_INVOCATIONS, JSON.stringify({ checksum: input }) + '\\n')
if (!input.startsWith('${checksum}  ')) process.exit(24)
`, { mode: 0o700 })
      const result = spawnSync('bash', ['-e', '-c', script('Install pinned Erlang Rebar3')], {
        cwd: directory, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, RUNNER_TEMP: directory, GITHUB_PATH: output,
          REBAR3_VERSION: version, REBAR_PROBE: mode, REBAR_INVOCATIONS: invocations },
      })
      const calls = readFileSync(invocations, 'utf8').trim().split('\n').map((line) => JSON.parse(line))
      expect(calls[0]).toEqual(['api', '-H', 'Accept: application/octet-stream', `repos/erlang/rebar3/releases/assets/${asset}`])
      if (mode === 'ok') {
        expect(result.status, result.stderr).toBe(0)
        const installed = readFileSync(output, 'utf8').trim()
        expect(installed.startsWith(`${directory}/libtmux-erlang-rebar3.`)).toBe(true)
        expect(existsSync(join(installed, 'rebar3'))).toBe(true)
        expect(calls[1].checksum).toContain(`${installed}/rebar3\n`)
      } else {
        expect(result.status).not.toBe(0)
        if (mode === 'download') expect(result.status).toBe(23)
        if (mode === 'checksum') expect(result.stderr).toContain('computed checksum did NOT match')
        if (mode === 'version') expect(result.stderr).toContain(`Expected Rebar3 ${version}`)
        expect(readFileSync(output, 'utf8')).toBe('')
        expect(readdirSync(directory).some((name) => name.startsWith('libtmux-erlang-rebar3.'))).toBe(false)
      }
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it.each([0, 23])('exports the selected core source and propagates escript status %s', (status) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-erlang-export-'))
    const source = join(directory, 'selected source')
    const output = join(directory, 'invocations')
    const exportScript = join(directory, 'docs/packages/api-model/scripts/export-erlang.escript')
    try {
      mkdirSync(source)
      writeFileSync(join(directory, 'escript'), `#!${process.execPath}
require('node:fs').appendFileSync(process.env.EXPORT_INVOCATIONS, JSON.stringify({ argv: process.argv.slice(2), cwd: process.cwd() }) + '\\n')
process.exit(${status})
`, { mode: 0o700 })
      const result = spawnSync('bash', ['-e', '-c', script('Export Erlang API from the selected source')], {
        cwd: source, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, EXPORTER: exportScript, EXPORT_INVOCATIONS: output },
      })
      expect(result.status, result.stderr).toBe(status)
      expect(JSON.parse(readFileSync(output, 'utf8'))).toEqual({
        argv: [exportScript, '.', 'libtmux_erlang', '_build/docs/api.json'], cwd: realpathSync(source),
      })
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('installs the helper compiler and make only when absent, without executing tmux', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-erlang-system-deps-'))
    const output = join(directory, 'invocations')
    const isolatedOutput = join(directory, 'invocations-isolated')
    try {
      mkdirSync(join(directory, 'docs/scripts'), { recursive: true })
      writeFileSync(join(directory, 'docs/scripts/apt-get.sh'), `#!${process.execPath}
require('node:fs').appendFileSync(process.env.DEPENDENCY_INVOCATIONS, JSON.stringify(process.argv.slice(2)) + '\\n')
`, { mode: 0o700 })
      writeFileSync(join(directory, 'tmux'), '#!/bin/sh\nexit 23\n', { mode: 0o700 })

      // When cc, c++, and make are already present on PATH, apt-get is skipped.
      for (const tool of ['cc', 'c++', 'make']) {
        writeFileSync(join(directory, tool), '#!/bin/sh\nexit 0\n', { mode: 0o700 })
      }
      const cachedResult = spawnSync('/bin/bash', ['-e', '-c', script('Install native system dependencies')], {
        cwd: directory, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PORT: 'erlang', PATH: directory, DEPENDENCY_INVOCATIONS: output },
      })
      expect(cachedResult.status, cachedResult.stderr).toBe(0)
      expect(existsSync(output)).toBe(false)

      // When any build tool is absent on PATH, apt-get installs build-essential.
      rmSync(join(directory, 'make'))
      const result = spawnSync('/bin/bash', ['-e', '-c', script('Install native system dependencies')], {
        cwd: directory, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PORT: 'erlang', PATH: directory, DEPENDENCY_INVOCATIONS: isolatedOutput },
      })
      expect(result.status, result.stderr).toBe(0)
      expect(readFileSync(isolatedOutput, 'utf8').trim().split('\n').map((line) => JSON.parse(line))).toEqual([
        ['update', '-qq'], ['install', '--no-install-recommends', '-y', '-qq', 'build-essential'],
      ])
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('wires source pins and the shared exporter before assembly without an Erlang tooling checkout', () => {
    const step = (name: string) => workflow.split(/\n(?=      - )/).find((value) => value.includes(`name: ${name}\n`))!
    const read = workflow.indexOf('name: Read selected Erlang toolchain')
    const setup = workflow.indexOf('name: Install selected Erlang runtime')
    const rebar = workflow.indexOf('name: Install pinned Erlang Rebar3')
    const exportStep = workflow.indexOf('name: Export Erlang API from the selected source')
    expect(read).toBeGreaterThan(workflow.indexOf('name: Snapshot source inputs before native generation'))
    expect(read).toBeLessThan(setup)
    expect(setup).toBeLessThan(rebar)
    expect(rebar).toBeLessThan(exportStep)
    expect(exportStep).toBeLessThan(workflow.indexOf("name: Build this port's tree"))
    expect(step('Install selected Erlang runtime')).toContain("if: matrix.port == 'erlang'")
    expect(step('Install selected Erlang runtime')).toContain('erlef/setup-beam@54075bcc5e249e4758d363f27d099f55d843f124 # v1.24.1')
    for (const input of ['otp-version: ${{ steps.erlang-runtime.outputs.otp-version }}', 'version-type: strict', 'install-hex: false', 'install-rebar: false']) {
      expect(step('Install selected Erlang runtime')).toContain(input)
    }
    expect(step('Install pinned Erlang Rebar3')).toContain('REBAR3_VERSION: ${{ steps.erlang-runtime.outputs.rebar3-version }}')
    expect(step('Export Erlang API from the selected source')).toContain('working-directory: port')
    expect(step('Export Erlang API from the selected source')).toContain('EXPORTER: ${{ github.workspace }}/docs/packages/api-model/scripts/export-erlang.escript')
    expect(step('Check out native documentation tooling')).not.toContain('erlang')
    expect(step('Install native system dependencies')).toContain("matrix.port == 'erlang'")
    expect(script('Install native system dependencies')).toContain('packages=(build-essential)')
    const model = readFileSync(join(root, 'scripts/gen-api-model.mjs'), 'utf8')
    const artifact = /\berlang: \{[^}]*nativeArtifact: '([^']+)'/.exec(model)?.[1]
    expect(artifact).toBe('_build/docs/api.json')
    expect(script('Export Erlang API from the selected source')).toContain(` ${artifact}\n`)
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

describe('C++ Doxygen producer', () => {
  it('checks the downloaded producer before exposing it to every XML generation step', () => {
    const install = workflow.indexOf('name: Install tested Doxygen producer')
    const core = workflow.indexOf('name: Generate the Doxygen XML')
    const companions = workflow.indexOf("name: Build this port's tree")
    expect(install).toBeGreaterThan(-1)
    expect(install).toBeLessThan(core)
    expect(core).toBeLessThan(companions)
    expect(workflow.slice(install, install + 150)).toContain("if: matrix.port == 'cxx'")
    expect(script('Install native system dependencies')).not.toMatch(/packages\+=\([^)]*\bdoxygen\b/)
    const body = script('Install tested Doxygen producer')
    expect(body).toContain('version=1.18.0')
    expect(body).toContain('https://github.com/doxygen/doxygen/releases/download/Release_1_18_0/')
    expect(body).toContain('14fa81bdc34171edb5f1f02b1d60e74802f0439b77fa44e592565d517d72df90')
    expect(body.indexOf('sha256sum --check --strict')).toBeLessThan(body.indexOf('tar -xzf'))
    expect(body.indexOf('python3 scripts/check-doxygen.py')).toBeLessThan(body.indexOf('>> "$GITHUB_PATH"'))
    expect(body).toContain('printf \'%s\\n\' "$bin" >> "$GITHUB_PATH"')
  })

  it('installs the Doxygen release gen-api-model requires', () => {
    const required = /^const DOXYGEN_VERSION = '([^']+)'$/m.exec(readFileSync(join(root, 'scripts/gen-api-model.mjs'), 'utf8'))?.[1]
    expect(required).toMatch(/^\d+\.\d+\.\d+$/)
    expect(script('Install tested Doxygen producer')).toContain(`version=${required}\n`)
  })

  it('rejects a changed archive before extraction or PATH publication', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-doxygen-download-'))
    try {
      const output = join(directory, 'path')
      const extracted = join(directory, 'extracted')
      writeFileSync(output, '')
      writeFileSync(join(directory, 'curl'), `#!${process.execPath}
const fs = require('node:fs')
fs.writeFileSync(process.argv[process.argv.indexOf('--output') + 1], 'changed archive')
`, { mode: 0o700 })
      writeFileSync(join(directory, 'tar'), `#!/bin/sh\ntouch '${extracted}'\n`, { mode: 0o700 })
      const result = spawnSync('bash', ['-e', '-c', script('Install tested Doxygen producer')], {
        cwd: root, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PATH: `${directory}:${process.env.PATH}`, RUNNER_TEMP: directory, GITHUB_PATH: output },
      })
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('computed checksum did NOT match')
      expect(readFileSync(output, 'utf8')).toBe('')
      expect(() => readFileSync(extracted)).toThrow()
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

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

describe('selected MCP runtime provisioning', () => {
  it.each([
    ['rs', '[toolchain]\nchannel = "1.97.1"\n', '1.97.1'],
    ['rs', '[toolchain]\nchannel = "nightly-2026-09-01"\n', 'nightly-2026-09-01'],
    ['swift', '[tools]\nswift = "6.2.4"\n', '6.2.4'],
  ])('reads %s from the selected checkout', (port, source, version) => {
    const result = selectedVersion(port, source)
    expect(result.status, result.stderr).toBe(0)
    expect(result.output).toBe(`version=${version}\n`)
  })

  it.each([
    ['rs', '[toolchain]\nchannel = "stable"\n'],
    ['rs', '[toolchain]\nchannel = "1.97.1\\nINJECTED=yes"\n'],
    ['rs', '[toolchain]\nchannel = ["1.97.1"]\n'],
    ['swift', '[tools]\nswift = "latest"\n'],
    ['swift', '[tools]\nswift = "6.2.4\\rINJECTED=yes"\n'],
    ['swift', '[tools]\nswift = 6.2\n'],
    ['rs', undefined],
    ['swift', undefined],
  ])('rejects missing or unpinned %s constraints without writing outputs', (port, source) => {
    const result = selectedVersion(port!, source)
    expect(result.status).not.toBe(0)
    expect(result.output).toBe('')
  })

  it.each([
    ['go', true], ['py', true], ['ruby', true],
    ['lua', false], ['kotlin', false], ['scala', false], ['fsharp', false], ['powershell', false], ['julia', true], ['elixir', false], ['erlang', false],
  ])('uses the product catalog for %s runtime availability', (port, required) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-mcp-availability-'))
    try {
      const output = join(directory, 'output')
      writeFileSync(output, '')
      const result = spawnSync('bash', ['-e', '-c', script('Resolve MCP availability from the port catalog')], {
        cwd: root, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PORT: String(port), GITHUB_OUTPUT: output },
      })
      expect(result.status, result.stderr).toBe(0)
      expect(readFileSync(output, 'utf8')).toBe(`required=${required}\n`)
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it.each(['6.2.4', '6.2.3', 'unrecognized'])('verifies the installed Swift compiler reports %s before adding it to PATH', (version) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-swift-version-'))
    try {
      const bin = join(directory, 'bin')
      const output = join(directory, 'path')
      mkdirSync(bin)
      writeFileSync(output, '')
      writeFileSync(join(bin, 'mise'), '#!/bin/sh\nprintf "%s\\n" "$STUB_TOOLCHAIN"\n', { mode: 0o700 })
      writeFileSync(join(bin, 'swift'), `#!/bin/sh\nprintf '%s\\n' 'Swift version ${version} (fixture)'\n`, { mode: 0o700 })
      const result = spawnSync('bash', ['-e', '-c', script('Verify selected Swift toolchain')], {
        cwd: directory, encoding: 'utf8', timeout: 5000,
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, STUB_TOOLCHAIN: directory, SWIFT_VERSION: '6.2.4', GITHUB_PATH: output },
      })
      if (version === '6.2.4') {
        expect(result.status, result.stderr).toBe(0)
        expect(readFileSync(output, 'utf8')).toBe(`${bin}\n`)
      } else {
        expect(result.status).not.toBe(0)
        expect(result.stderr).toContain('Expected Swift 6.2.4')
        expect(readFileSync(output, 'utf8')).toBe('')
      }
    } finally { rmSync(directory, { recursive: true, force: true }) }
  })

  it('installs the separate Python MCP checkout without altering the captured inputs', () => {
    const snapshot = workflow.indexOf('name: Snapshot source inputs before native generation')
    const runtime = workflow.indexOf("name: Install Python's separate MCP runtime")
    const build = workflow.indexOf("name: Build this port's tree")
    expect(snapshot).toBeLessThan(runtime)
    expect(runtime).toBeLessThan(build)
    expect(workflow.slice(runtime, runtime + 220)).toContain('working-directory: python-mcp')
    expect(workflow.slice(runtime, runtime + 220)).toContain('uv sync --frozen --no-dev')
    expect(workflow).toContain('go-version-file: port/mcp/go.mod\n          cache: false')
    expect(workflow).toContain('global-json-file: port/global.json\n          cache: false')
    expect(workflow).toContain('cache-disabled: true')
    expect(workflow).toContain('bundler-cache: false')
    expect(workflow).toContain('validate-wrappers: true')
    expect(workflow).toContain('bun-version-file: port/package.json\n          no-cache: true')
    expect(workflow).toContain('run: bun install --frozen-lockfile')
    expect(workflow).toContain("BUNDLE_FROZEN: 'true'")
  })
})
