import type { ApiSymbol, DocBlock } from '../model.ts'

interface ExampleFile { sourceFile: string; path: string; language?: string }
interface Program extends ExampleFile {
  id: string
  variant: string
  language: string
  description: string
  mainNamespace: string
  targets: string[]
  expectedOutput: string
  cliAliases?: string[]
  requiresControl?: boolean
  unsupportedOutput?: string
}

/**
 * Attach the native Clojure catalog without changing the JVM example schema.
 *
 * The catalog's deps.edn names the checkout's development version, which a
 * Gradle build of that checkout publishes. Readers get the same setup naming
 * the newest release tag the documented revision contains, the version the
 * release workflow publishes to Maven Central, as the JVM examples do.
 */
export function attachCompleteClojureExamples(
  symbols: ApiSymbol[],
  read: (path: string) => string | undefined,
  source: { repo: string; revision: string; releaseTag?: string },
): void {
  const raw = read('examples/api/clojure/manifest.json')
  if (!raw || source.repo !== 'libtmux/libtmux-java' || !/^[a-f0-9]{40}$/.test(source.revision)) {
    throw new Error('Clojure examples require their native catalog and source revision')
  }
  const manifest = JSON.parse(raw) as {
    schemaVersion: number; examples: Program[]; variants: { clojure: { files: ExampleFile[] } }
  }
  const files = manifest.variants?.clojure?.files
  if (manifest.schemaVersion !== 1 || !Array.isArray(manifest.examples) || !manifest.examples.length ||
      !Array.isArray(files) || ![1, 2].includes(files.length) ||
      new Set(files.map((file) => file.path)).size !== files.length ||
      !files.some((file) => file.path === 'deps.edn') ||
      !files.every((file) => ['deps.edn', 'run.sh'].includes(file.path))) {
    throw new Error('Invalid Clojure example catalog or setup')
  }
  const usesLauncher = files.some((file) => file.path === 'run.sh')
  const codeFor = (path: string): string => {
    if (!/^examples\/(?:[\w-]+\/)*[\w.-]+$/.test(path) || path.split('/').includes('..')) {
      throw new Error(`Invalid Clojure example source path: ${path}`)
    }
    const code = read(path)
    if (!code?.trim()) throw new Error(`Missing complete Clojure example file: ${path}`)
    return code
  }
  const development = /^libtmuxVersion=(\S+-SNAPSHOT)$/m.exec(read('gradle.properties') ?? '')?.[1]
  if (!development) throw new Error('Clojure examples require the development version in gradle.properties')
  const release = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?)$/.exec(source.releaseTag ?? '')?.[1]
  if (!release) throw new Error('Clojure examples require a release tag in the documented revision')
  // The setup minus the source build: every libtmux dependency names the release in place of the build's version.
  const released = (path: string, code: string): string => {
    if (path !== 'deps.edn') return code
    const dependency = /(io\.github\.libtmux\/[\w-]+\s+\{:mvn\/version\s+")([^"]+)("\})/g
    const versions = [...code.matchAll(dependency)].map((match) => match[2])
    if (!/io\.github\.libtmux\/libtmux-clojure\s/.test(code) || versions.some((version) => version !== development)) {
      throw new Error('Clojure example deps.edn must depend on the source build version')
    }
    return code.replace(dependency, `$1${release}$3`)
  }
  const urlFor = (path: string) => `https://github.com/${source.repo}/blob/${source.revision}/${path}`
  const ids = new Set<string>()
  for (const program of manifest.examples) {
    const namespace = /^libtmux\.examples\.api\.[a-z][a-z-]*$/.test(program.mainNamespace ?? '')
    if (!program.id || ids.has(program.id) || program.variant !== 'clojure' || program.language !== 'clojure' ||
        !namespace || program.path !== `src/main/clojure/${program.mainNamespace.replaceAll('.', '/').replaceAll('-', '_')}.clj` ||
        program.sourceFile !== `examples/${program.path}` || !program.description?.trim() ||
        !program.expectedOutput?.trim() || !program.expectedOutput.endsWith('\n') ||
        !Array.isArray(program.targets) || !program.targets.length ||
        new Set(program.targets).size !== program.targets.length ||
        program.cliAliases && (program.cliAliases.length !== 1 || program.cliAliases[0] !== 'core-async') ||
        program.requiresControl && (!program.unsupportedOutput?.trim() || !program.unsupportedOutput.endsWith('\n'))) {
      throw new Error(`Invalid Clojure example metadata: ${program.id}`)
    }
    ids.add(program.id)
    const adapter = program.cliAliases?.includes('core-async')
    const blocks: NonNullable<DocBlock['examples']> = [...files.map((file, index) => {
      const code = codeFor(file.sourceFile)
      const shown = released(file.path, code)
      return {
        lang: file.path === 'run.sh' ? 'sh' : 'clojure',
        intro: [
          index === 0 ? `${program.description} Use JDK 25 or newer, the Clojure CLI and tmux on Linux or macOS, with /bin/cat and /bin/sh available. In an empty directory,` : '',
          `${index === 0 ? 'save' : 'Save'} this file as \`${file.path}\`.`,
          file.path === 'run.sh'
            ? 'The launcher creates and stops a private server, including after program failure, and reports leaked servers as errors.'
            : `It depends on the ${release} release from Maven Central, which the Clojure CLI downloads into the isolated m2 directory; the core.async dependency is only enabled by its alias.`,
        ].filter(Boolean).join(' '),
        // A rewritten file is no longer the port's committed bytes, so it has no source citation.
        ...(shown === code ? { sourceUrl: urlFor(file.sourceFile) } : {}),
        code: shown,
      }
    }), {
      lang: 'clojure', intro: `Save the complete program as \`${program.path}\`, creating its parent directories. ${usesLauncher
        ? "Closing its client leaves the launcher's server running."
        : 'The program starts its own private tmux server and stops it on exit.'}`,
      code: codeFor(program.sourceFile), sourceUrl: urlFor(program.sourceFile),
    }, {
      lang: 'console', intro: usesLauncher
        ? 'Run it with the private fixture. Set TMUX_BIN to select another tmux binary:'
        : 'Run the program directly:',
      code: `$ ${usesLauncher ? 'sh run.sh ' : ''}clojure \\\n  -J-Dclojure.main.report=stderr \\\n  -M${adapter ? ':core-async' : ''} \\\n  -m ${program.mainNamespace}\n`,
    }, {
      lang: 'text', intro: program.requiresControl ? 'Expected output on tmux 3.7 or newer:' : 'Expected output:',
      code: program.expectedOutput,
    }]
    if (program.requiresControl) blocks.push({
      lang: 'text', intro: 'On an older supported tmux, the program reports the control capability refusal:',
      code: program.unsupportedOutput!,
    })
    for (const target of program.targets) {
      const matches = symbols.filter((symbol) => symbol.id === target)
      if (matches.length !== 1) throw new Error(`Clojure example target must resolve once: ${target}`)
      const symbol = matches[0]!
      symbol.doc = { summary: '', ...symbol.doc, examples: [...(symbol.doc?.examples ?? []), ...blocks] }
    }
  }
}
