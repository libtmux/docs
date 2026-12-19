import { parse } from 'smol-toml'
import type { ApiSymbol, DocBlock } from '../model.ts'
import { rustWorkspaceLayout, type RustCrate } from './rust-workspace.ts'

interface Program {
  id: string
  title: string
  description: string
  sourceFile: string
  cargoExample: string
  targets: string[]
  expectedOutput: string
}
interface Manifest {
  schemaVersion: number
  language: string
  nativeInventory: string
  setupFiles: { sourceFile: string; name: string }[]
  programFileName: string
  runCommand: string
  examples: Program[]
}

const socketCommand = `(
  set -eu
  mkdir -p /tmp/libtmux-rs-dev
  directory=$(mktemp -d /tmp/libtmux-rs-dev/mixed.XXXXXX)
  socket="$directory/socket"
  cleanup() {
    tmux -S "$socket" kill-server >/dev/null 2>&1 || return
    attempts=0
    while tmux -N -S "$socket" list-sessions >/dev/null 2>&1; do
      attempts=$((attempts + 1))
      [ "$attempts" -lt 100 ] || return 1
      sleep 0.01
    done
    rm -f "$socket"
    rmdir "$directory"
  }
  trap cleanup EXIT
  tmux -S "$socket" -f /dev/null new-session -d -s fixture
  cargo run --quiet -- "$socket"
  [ "$(tmux -S "$socket" list-sessions -F '#{session_name}')" = fixture ]
)`

const nativeFixtureCommand = `(
  set -eu
  reader=$(cargo build --quiet --message-format=json | python3 -c 'import json, sys; print(next(a["executable"] for a in map(json.loads, sys.stdin) if a.get("executable")))')
  fixture=$(cargo metadata --format-version 1 | python3 -c 'import json, sys; print(next(p["manifest_path"] for p in json.load(sys.stdin)["packages"] if p["name"] == "libtmux-blocking"))')
  cargo run --quiet --manifest-path "$fixture" --features test-support --example reader_fixture -- "$reader"
)`

const publicSocketCommand = socketCommand
  .replace('  trap cleanup EXIT', '  trap \'status=$?; cleanup || { echo "cleanup failed: $directory" >&2; exit 1; }; exit "$status"\' EXIT')
  .replace('  tmux -S "$socket" -f /dev/null new-session -d -s fixture\n',
    '  tmux -S "$socket" -f /dev/null new-session -d -s fixture\n' +
    '  before=$(tmux -S "$socket" list-sessions -F \'#{pid} #{start_time} #{session_id}\')\n')
  .replace('  [ "$(tmux -S "$socket" list-sessions -F \'#{session_name}\')" = fixture ]',
    '  [ "$(tmux -S "$socket" list-sessions -F \'#{pid} #{start_time} #{session_id}\')" = "$before" ]')

const table = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)

/** The Tokio guide has its own recipe even when both clients share a Cargo package. */
export function rustExampleSources(layout: RustCrate[] | undefined) {
  const mixed = { name: 'libtmux', directory: 'crates/libtmux/examples/api' }
  if (!layout) return [mixed]
  const split = layout.some((entry) => entry.name === 'libtmux-tokio')
  return [split
    ? { name: 'libtmux-tokio', directory: 'crates/libtmux-tokio/examples/api' }
    : { name: 'libtmux', directory: 'crates/libtmux/examples/api-tokio' }, mixed]
}

/** Attach complete programs from the selected source, preserving historical release recipes. */
export function attachCompleteRustExamples(
  symbols: ApiSymbol[],
  read: (path: string) => string | undefined,
  source: { repo: string; revision: string },
): void {
  const layout = rustWorkspaceLayout(read)
  const sources = rustExampleSources(layout)
  if (!layout && read(`${sources[0].directory}/manifest.json`) === undefined) return
  const require = (condition: unknown, message: string): void => {
    if (!condition) throw new Error(`Invalid complete Rust examples: ${message}`)
  }
  require(source.repo === 'libtmux/libtmux-rs' && /^[a-f0-9]{40}$/.test(source.revision),
    'source must name the Rust repository and a full revision')
  const codeFor = (file: string): string => {
    const code = read(file)
    if (!code?.trim() || !code.endsWith('\n') || code.includes('\r')) {
      throw new Error(`Invalid complete Rust examples: missing complete LF source: ${file}`)
    }
    return code
  }
  const urlFor = (file: string) => `https://github.com/${source.repo}/blob/${source.revision}/${file}`
  const workspace = parse(codeFor('Cargo.toml')).workspace
  const release = table(workspace) && table(workspace.package) ? workspace.package : {}
  const version = typeof release.version === 'string' ? release.version : ''
  const rustFloor = typeof release['rust-version'] === 'string' ? release['rust-version'] : ''
  require(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(version), 'workspace must declare a release version')
  require(/^\d+\.\d+(?:\.\d+)?$/.test(rustFloor), 'workspace must declare its minimum Rust version')
  type Declaration = { kind: string; definition?: string }
  const inventories = new Map<string, Map<string, Declaration[]>>()
  const nativeDeclarations = (target: string): Declaration[] => {
    const namespace = target.split('::')[0]
    let native = inventories.get(namespace)
    if (!native) {
      const owner = layout?.find((entry) => entry.namespace === namespace)
      require(layout ? owner : namespace === 'libtmux', `unknown native crate: ${namespace}`)
      const file = owner?.inventory ?? 'crates/libtmux/docs/public-api.txt'
      native = new Map()
      for (const match of codeFor(file).matchAll(/^(\w+) ([\w]+::[\w:]+)(?: = ([\w:]+))?(?=: |$)/gm)) {
        native.set(match[2], [...(native.get(match[2]) ?? []), { kind: match[1], definition: match[3] }])
      }
      inventories.set(namespace, native)
    }
    return native.get(target) ?? []
  }
  const isCore = (symbol: ApiSymbol) =>
    (layout ? /(?:^|\/)crates\/libtmux(?:-core|-blocking|-tokio)?\/src\// : /(?:^|\/)crates\/libtmux\/src\//)
      .test(symbol.source.file) && (!symbol.product || symbol.product === 'core')
  const resolve = (target: string): ApiSymbol => {
    const declarations = nativeDeclarations(target)
    require(declarations.length === 1, `native target must resolve once: ${target}`)
    const declaration = declarations[0]
    const kind = declaration.kind === 'function' ? 'method' : declaration.kind
    require(['struct', 'enum', 'trait', 'method'].includes(kind), `unsupported native kind: ${target}`)
    if (declaration.definition) {
      const definition = declaration.definition.replaceAll('::', '.')
      const matches = symbols.filter((symbol) => isCore(symbol) && symbol.kind === kind &&
        (symbol.id === definition || symbol.publicId === definition))
      require(matches.length === 1, `API target must resolve once with its native kind: ${target}`)
      return matches[0]
    }
    const canonical = target.replaceAll('::', '.')
    const suffix = target.split('::').slice(1).join('.')
    let matches = symbols.filter((symbol) => isCore(symbol) && symbol.kind === kind && symbol.publicId === canonical)
    if (kind === 'method') {
      const owner = resolve(target.slice(0, target.lastIndexOf('::')))
      if (!matches.length) matches = symbols.filter((symbol) => isCore(symbol) && symbol.kind === kind &&
        symbol.name === target.split('::').at(-1) && symbol.parent === owner.id)
      require(matches.length === 1, `API target must resolve once with its native kind: ${target}`)
      require(matches[0].parent === owner.id, `API target has the wrong native owner: ${target}`)
      return matches[0]
    }
    if (!matches.length) {
      matches = symbols.filter((symbol) => isCore(symbol) && symbol.kind === kind &&
        [symbol.publicId ?? symbol.id, symbol.id].some((id) => id === suffix || id.endsWith(`.${suffix}`)))
      if (layout) {
        const owner = layout.find((entry) => entry.namespace === target.split('::')[0])!
        const own = matches.filter((symbol) => symbol.source.file.includes(`${owner.root}/`))
        if (own.length) matches = own
      }
    }
    require(matches.length === 1, `API target must resolve once with its native kind: ${target}`)
    return matches[0]
  }
  const ids = new Set<string>()
  const targets = new Set<string>()
  const pending: { symbol: ApiSymbol; blocks: NonNullable<DocBlock['examples']> }[] = []
  for (const { name, directory } of sources) {
    const path = `${directory}/manifest.json`
    const raw = read(path)
    require(raw !== undefined, `missing current manifest: ${path}`)
    const manifest = JSON.parse(raw!) as Manifest
    const setup = [
      { sourceFile: `${directory}/consumer.toml`, name: 'Cargo.toml' },
      { sourceFile: 'rust-toolchain.toml', name: 'rust-toolchain.toml' },
    ]
    require(manifest?.schemaVersion === 1 && manifest.language === 'rust' &&
      Array.isArray(manifest.examples) && manifest.examples.length, 'unsupported or empty manifest')
    const externalSocket = layout && name === 'libtmux' && manifest.examples.length === 1 &&
      manifest.examples[0].id === 'rust-mixed' && [socketCommand, nativeFixtureCommand, publicSocketCommand].includes(manifest.runCommand)
    require(manifest.nativeInventory === `crates/${name}/docs/public-api.txt` &&
      manifest.programFileName === 'src/main.rs' && (manifest.runCommand === 'cargo run --quiet' || externalSocket) &&
      JSON.stringify(manifest.setupFiles) === JSON.stringify(setup), 'unexpected consumer setup')
    const cargo = parse(codeFor(setup[0].sourceFile))
    const dependencies = cargo.dependencies
    require(!externalSocket || table(dependencies) && table(dependencies.libtmux) &&
      Array.isArray(dependencies.libtmux.features) && !dependencies.libtmux.features.includes('test-support'),
    'borrowed-socket reader must use public clients without test support')
    const runtime = table(dependencies) && table(dependencies.tokio) ? dependencies.tokio : undefined
    const features = runtime?.features
    const packageName = table(cargo.package) && typeof cargo.package.name === 'string' ? cargo.package.name : ''
    require(table(cargo.package) && (layout ? /^libtmux-[a-z-]+-example$/.test(packageName) : packageName === 'libtmux-api-example') &&
      cargo.package.edition === '2024' && cargo.package.publish === false && table(cargo.workspace) &&
      JSON.stringify(cargo.workspace.exclude) === JSON.stringify(['libtmux-source']) &&
      table(dependencies) && table(dependencies[name]) &&
      dependencies[name].path === `libtmux-source/crates/${name}` &&
      (layout ? dependencies.tempfile === undefined || typeof dependencies.tempfile === 'string' && dependencies.tempfile.trim()
        : typeof dependencies.tempfile === 'string' && dependencies.tempfile.trim()) &&
      runtime && typeof runtime.version === 'string' && Array.isArray(features) &&
      (layout ? ['rt', 'time'] : ['macros', 'rt', 'time']).every((feature) => features.includes(feature)),
    'consumer dependencies or workspace boundary are missing')
    const entries = Object.entries(dependencies as Record<string, unknown>)
    const local = entries.filter(([, spec]) => table(spec) && typeof spec.path === 'string')
    for (const [dependency, spec] of local) {
      require(table(spec) && spec.path === `libtmux-source/crates/${dependency}` &&
        (layout ? layout.some((entry) => entry.name === dependency) : dependency === 'libtmux'), 'wrong dependency path')
    }
    const plain = entries.filter(([dependency, spec]) => dependency !== name && typeof spec === 'string')
    const featured = entries.filter(([, spec]) => table(spec) && !spec.path && Array.isArray(spec.features))
    const addCommands = layout ? [
      ...local.map(([dependency, spec]) => {
        const item = spec as Record<string, unknown>
        return `cargo add --git https://github.com/${source.repo} --rev ${source.revision} ${dependency}` +
          (item['default-features'] === false ? ' --no-default-features' : '') +
          (Array.isArray(item.features) && item.features.length ? ` --features ${item.features.join(',')}` : '')
      }),
      ...(plain.length ? [`cargo add ${plain.map(([dependency, spec]) => `${dependency}@${spec as string}`).join(' ')}`] : []),
    ] : [`cargo add ${[`libtmux@${version}`, ...plain.map(([dependency, spec]) => `${dependency}@${spec as string}`)].join(' ')}`]
    addCommands.push(...featured.map(([dependency, spec]) => {
      const item = spec as { version: string; features: string[] }
      return `cargo add ${dependency}@${item.version} --features ${item.features.join(',')}`
    }))
    for (const program of manifest.examples) {
      require(typeof program.id === 'string' && /^rust-[a-z]+$/.test(program.id) && !ids.has(program.id), 'invalid or duplicate program ID')
      ids.add(program.id)
      const task = program.id.slice('rust-'.length)
      require(program.cargoExample === `api_${task}` &&
        program.sourceFile === `crates/${name}/examples/api_${task}.rs`, 'unexpected program path')
      require([program.title, program.description, program.expectedOutput].every(
        (value) => typeof value === 'string' && value.trim() && !/[\r\n]/.test(value)), 'task description or expected output is missing')
      require(Array.isArray(program.targets) && program.targets.length, 'API targets are missing')
      const code = codeFor(program.sourceFile)
      require(!externalSocket || !/\bTestServer\b|::test::/.test(code),
        'borrowed-socket application programs must use ordinary clients')
      require(layout ? /^\s*(?:async\s+)?fn main\(\)/m.test(code)
        : code.includes('#[tokio::main') && code.includes('async fn main()'), 'program entry point is missing')
      if (layout && code.includes('#[tokio::main')) {
        require(Array.isArray(features) && features.includes('macros'), 'runtime entry point requires the macros feature')
      }
      require(!/\binclude(?:_str|_bytes)?!|^\s*mod\s+\w+\s*;|use\s+(?:crate|super)::/m.test(code), 'program depends on a hidden source helper')
      const blocks: NonNullable<DocBlock['examples']> = [{
        lang: 'console',
        intro: `${program.title}. ${program.description} Use Rust ${rustFloor} or newer with Cargo, and tmux 3.3a or newer, on a Unix system. In an empty directory, create a project and add ${layout ? 'the crates from this exact source revision' : 'the published crates'}:`,
        code: `$ cargo init --name ${packageName} &&\n${addCommands.map((command) => `  ${command}`).join(' &&\n')}\n`,
      }, {
        lang: 'rust',
        intro: layout ? 'Replace `src/main.rs` with this complete program. Keep its setup and cleanup together.'
          : 'Replace `src/main.rs` with this complete program. It owns a private tmux socket, applies a ten-second task deadline, and reports both task and cleanup errors. `Server::kill` stops its daemon; `Server::shutdown` closes its client executor. Successful cleanup removes the temporary directory even when the task fails.',
        sourceUrl: urlFor(program.sourceFile), code,
      }, {
        lang: 'console',
        intro: manifest.runCommand === publicSocketCommand
          ? 'Run the consumer against a caller-owned private tmux server. The recipe checks that its server identity and existing session survive, then stops the daemon and removes its directory. Operation or cleanup failures exit unsuccessfully and print diagnostics to stderr:'
          : externalSocket
          ? 'Run the consumer against a caller-owned private fixture. This recipe supplies its socket, checks that only the fixture session remains, then stops the fixture and removes its directory. Failures exit unsuccessfully and print diagnostics to stderr:'
          : 'Run the consumer. Success exits with status 0; setup, operation, deadline or cleanup failures exit unsuccessfully and print diagnostics to stderr:',
        code: `$ ${manifest.runCommand}\n`,
      }, { lang: 'text', intro: 'Expected output:', code: `${program.expectedOutput}\n` }]
      for (const target of program.targets) {
        require(typeof target === 'string' && /^libtmux(?:_core|_blocking|_tokio)?::[\w:]+$/.test(target), 'invalid native target')
        require(!targets.has(target), `duplicate API target: ${target}`)
        targets.add(target)
        const call = target === 'libtmux::tokio::Pane::capture'
          ? code.match(/^\s*(let \w+ = pane\.capture\(\)\.await\?;)$/m)?.[1] : undefined
        pending.push({ symbol: resolve(target), blocks: call
          ? [{ ...blocks[0], intro: `Read the visible lines with \`${call}\` ${blocks[0].intro}` }, ...blocks.slice(1)]
          : blocks })
      }
    }
  }
  // The unified crate ships its blocking capture example outside the Tokio manifest.
  const capture = 'libtmux::blocking::Pane::capture'
  const script = 'crates/libtmux/examples/first_script.rs'
  if (!targets.has(capture) && read(script) !== undefined && nativeDeclarations(capture).length) {
    const code = codeFor(script)
    const call = code.match(/\bpane\.capture\(\)\??/)?.[0]
    require(/^fn main\(\)/m.test(code) && call, 'missing blocking pane capture')
    // Earlier scripts read a caller's socket; later ones start and stop their own server.
    const borrowed = code.includes('std::env::args_os()')
    require(borrowed || /\bServer::(?:with_)?temporary\(/.test(code), 'blocking pane capture names no tmux server')
    pending.push({ symbol: resolve(capture), blocks: [{
      lang: 'console',
      intro: `Read the visible lines with \`${call}\` after the pane prints \`ready\`. Use Rust ${rustFloor} or newer with Cargo and tmux 3.3a or newer on Unix. Start in an empty directory.`,
      code: `$ cargo init --name libtmux-capture &&\n  cargo add --git https://github.com/${source.repo} --rev ${source.revision} libtmux\n`,
    }, {
      lang: 'rust', sourceUrl: urlFor(script), code,
      intro: 'Replace `src/main.rs` with this program. The blocking client needs no async runtime.',
    }, borrowed ? {
      lang: 'console', code: `$ ${publicSocketCommand}\n`,
      intro: 'Run on a private tmux server. The script checks that the original session survives, then stops the server.',
    } : {
      lang: 'console', code: '$ cargo run --quiet\n',
      intro: 'Run the program. It starts a temporary private tmux server and stops it before it returns.',
    }, {
      lang: 'text', intro: 'Expected output', code: `${borrowed ? 'existing: fixture\n' : ''}pane printed: ready\n`,
    }] })
  }
  for (const { symbol, blocks } of pending) {
    symbol.doc = { summary: '', ...symbol.doc, examples: [...(symbol.doc?.examples ?? []), ...blocks] }
  }
}
