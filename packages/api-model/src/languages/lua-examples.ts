import type { ApiSymbol, DocBlock } from '../model.ts'

export interface LuaExampleManifest {
  schema: number
  /** `launcher` is a shell script that starts the tmux daemon; programs that start their own omit it. */
  setup: { lua: string; luv: string; launcher?: string }
  examples: { id: string; symbols: string[]; file: string; description: string; stdout: string; min_tmux?: string }[]
}

export interface LuaExampleOptions {
  releaseRock?: string
  localCheckout?: boolean
  matchesExample?: (path: string, content: string) => boolean
}

/** Preserve complete source files exported by Lua's native documentation tool. */
export function attachCompleteLuaExamples(
  symbols: ApiSymbol[],
  manifest: LuaExampleManifest | undefined,
  files: { path: string; content: string }[] | undefined,
  source: { repository: string; revision: string } & LuaExampleOptions,
): void {
  if (manifest === undefined) return
  const require = (condition: unknown, message: string): void => {
    if (!condition) throw new Error(`Invalid complete Lua examples: ${message}`)
  }
  require(source.repository === 'libtmux/libtmux-lua' && /^[a-f0-9]{40}$/.test(source.revision),
    'source must name the Lua repository and a full revision')
  require(manifest?.schema === 1 && Array.isArray(manifest.examples) && manifest.examples.length,
    'unsupported or empty manifest')
  require(/^5\.[1-5]\.\d+$/.test(manifest.setup?.lua ?? '') &&
    /^\d+\.\d+\.\d+-\d+$/.test(manifest.setup?.luv ?? ''), 'runtime versions must be pinned')
  const launcherPath = manifest.setup.launcher
  require(launcherPath === undefined || launcherPath === 'examples/api/run.sh', 'unexpected launcher path')
  const read = (path: string): string => {
    const matches = files?.filter((file) => file.path === path) ?? []
    require(matches.length === 1, `source file must resolve once: ${path}`)
    const code = matches[0].content
    require(typeof code === 'string' && code.trim() && code.endsWith('\n') && !code.includes('\r'),
      `source file must retain complete LF bytes: ${path}`)
    require(!source.matchesExample || source.matchesExample(path, code),
      `${path} differs from the selected checkout; regenerate the native Lua docs artifact with scripts/docs/docs.lua export`)
    return code
  }
  const launcher = launcherPath === undefined ? undefined : { path: launcherPath, code: read(launcherPath) }
  const rock = source.releaseRock
  require(rock === undefined || /^[0-9][0-9a-z.-]*-[1-9]\d*$/.test(rock), 'invalid numbered rock argument')
  const url = (path: string) => `https://github.com/${source.repository}/blob/${source.revision}/${path}`
  const installLuv = `$ luarocks --tree ./rocks install luv ${manifest.setup.luv} &&\n`
  let install: string
  let setup: string
  if (source.localCheckout) {
    install = installLuv + '  luarocks --tree ./rocks make rockspecs/libtmux-scm-1.rockspec\n'
    setup = 'From the root of the local Lua checkout that produced this preview, build the SCM rock.'
  } else if (rock) {
    install = installLuv + `  luarocks --tree ./rocks install libtmux ${rock} &&\n` +
      '  eval "$(luarocks --tree ./rocks path)"\n'
    setup = 'Install the numbered rock in a new directory.'
  } else {
    install = installLuv + '  rocks="$PWD/rocks" &&\n' +
      '  (cd ../libtmux-lua && luarocks --tree "$rocks" make rockspecs/libtmux-scm-1.rockspec)\n'
    const sourceTree = `https://github.com/${source.repository}/tree/${source.revision}`
    setup = `Put an empty example directory next to a copy of the [Lua source revision](${sourceTree}) named \`libtmux-lua\`. Build the SCM rock from the example directory.`
  }
  const launcherGuide = source.localCheckout ? '`examples/api/README.md` for launcher prerequisites'
    : `the [launcher prerequisites](${url('examples/api/README.md')})`
  const launcherSetup = launcher ? [`See ${launcherGuide}.`] : []
  const seen = new Set<string>()
  const ids = new Set<string>()
  for (const example of manifest.examples) {
    require(/^[a-z][a-z_]*$/.test(example.id) && !ids.has(example.id), 'invalid or duplicate example id')
    ids.add(example.id)
    require(example.file === `examples/api/${example.id}.lua`, 'unexpected program path')
    require(typeof example.description === 'string' && example.description.trim(), 'task description is missing')
    require(typeof example.stdout === 'string' && example.stdout.trim() && example.stdout.endsWith('\n'),
      'expected output is missing')
    require(example.min_tmux === undefined || (typeof example.min_tmux === 'string' && /^\d+\.\d+$/.test(example.min_tmux)),
      'invalid tmux floor')
    require(Array.isArray(example.symbols) && example.symbols.length, 'API targets are missing')
    const code = read(example.file)
    const name = source.localCheckout ? example.file : `${example.id}.lua`
    const shell = source.localCheckout ? launcherPath : 'run.sh'
    const blocks: NonNullable<DocBlock['examples']> = [
      {
        lang: 'console',
        intro: [
          example.description,
          `Use Lua 5.1 to 5.5 or LuaJIT with LuaRocks, tmux ${example.min_tmux ?? '3.3a'} or newer, and a C compiler and CMake for luv on Linux.`,
          ...launcherSetup,
          setup,
        ].join(' '),
        code: install,
      },
      ...(launcher === undefined ? [] : [{
        lang: 'sh',
        intro: source.localCheckout ? `Use \`${launcher.path}\` from the same checkout.`
          : 'Save the complete launcher as `run.sh`. It starts and stops a private tmux daemon. A failed shutdown reports and retains its socket directory.',
        sourceUrl: source.localCheckout ? undefined : url(launcher.path),
        code: launcher.code,
      }]),
      {
        lang: 'lua',
        intro: source.localCheckout ? `Use \`${name}\` from the same checkout.`
          : launcher === undefined
            ? `Save the complete program as \`${name}\`. It starts its own private tmux server and stops it before exiting, including after a failure.`
            : `Save the complete program as \`${name}\` beside \`run.sh\`. Closing the connection leaves the daemon running. The launcher owns its lifetime.`,
        sourceUrl: source.localCheckout ? undefined : url(example.file),
        code,
        sourcePath: example.file,
      },
      launcher === undefined
        ? {
            lang: 'console',
            intro: (source.localCheckout ? 'Run the program from that checkout.' : 'Run the saved program.') +
              ' Set `TMUX_BIN` to use an absolute path other than `/usr/bin/tmux`.',
            code: `$ eval "$(luarocks --tree ./rocks path)" &&\n  lua ${name}\n`,
          }
        : {
            lang: 'console',
            intro: (source.localCheckout ? 'Run the files from that checkout.' : 'Run the saved files together.') +
              ' The launcher uses tmux on `PATH` unless `TMUX_BIN` selects another binary.',
            code: `$ eval "$(luarocks --tree ./rocks path)" &&\n  sh ${shell} "${name}"\n`,
          },
      { lang: 'text', intro: 'Expected output.', code: example.stdout },
    ]
    for (const id of example.symbols) {
      require(!seen.has(id), `duplicate API target: ${id}`)
      const matches = symbols.filter((symbol) => symbol.id === id)
      require(matches.length === 1, `API target must resolve once: ${id}`)
      seen.add(id)
      const symbol = matches[0]
      symbol.doc = { summary: '', ...symbol.doc, examples: [...(symbol.doc?.examples ?? []), ...blocks] }
    }
  }
}
