/**
 * Typed access to the generated registry state.
 *
 * `site/src/data/registry.json` is written by `scripts/gen-registry.mjs` and
 * says what each port's package registry carries today: a final release, a
 * prerelease only, or nothing at all. `ports.ts` owns the install *spellings*
 * and stays importable by bare Node for `build-site.sh`, which is why it takes
 * a `RegistryEntry` as an argument rather than importing this.
 *
 * The cast is the reason this file exists rather than each caller importing
 * the JSON. TypeScript infers `status: string` from the literal, which does
 * not satisfy `RegistryStatus`, so every consumer would repeat the same
 * assertion and could drift on how it handles a missing port.
 */
import type { ApiModel, ApiSymbol } from '@libtmux/api-model'
import data from '../data/registry.json'
import { formTarget, installCommand, isReleaseSeries, releaseMaturity, releaseWording, type InstallCommand, type InstallForm, type Port, type RegistryData, type RegistryEntry } from './ports'
import { wrapShell } from './install-matrix'
import { comparePackageVersions, isPackageVersion, releaseTag } from './versions'
import { portParts, type PortParts, type PromptContext } from './prompts'

export const REGISTRY = data as RegistryData

/**
 * One port's registry state.
 *
 * Throws rather than returning a default. A port present in `ports.ts` and
 * absent from the generated data means the generator has not been run since
 * the port was added, and every install command and prompt for it would
 * otherwise be silently composed from a guess.
 */
export function registryFor(port: Port | string): RegistryEntry {
  const slug = typeof port === 'string' ? port : port.slug
  const entry = REGISTRY.ports[slug]
  if (!entry) {
    throw new Error(`registry.json has no entry for port "${slug}"; run node scripts/gen-registry.mjs`)
  }
  return entry
}

/**
 * What a page says about the release that first had a name. The docs follow
 * each port's default branch, which can be ahead of its newest release.
 */
export function addedText(port: Port, model: Pick<ApiModel, 'sources'>, symbol: Pick<ApiSymbol, 'added' | 'product'>): string {
  // Python's workspace and MCP packages count their own versions, in their own repositories.
  if (model.sources?.some((source) => source.product === symbol.product && source.repo !== port.repo)) return `Added in ${symbol.added}`
  const { tag, version } = registryFor(port)
  // Authors write `0.71` for 0.71.0. A suffix from another registry's grammar is dropped, so the release still compares.
  const read = (name: string) => {
    const [, major, minor = '0', patch = '0', suffix = ''] = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(.*)$/.exec(name)!
    const release = `${major}.${minor}.${patch}`
    return isPackageVersion(release + suffix, port.tagGrammar) ? release + suffix : release
  }
  const newer = (a: string, b: string) => port.slug === 'perl'
    // A Perl version is a decimal number, which no tag grammar reads.
    ? Number(a) > Number(b)
    : comparePackageVersions(read(a), read(b), port.tagGrammar) < 0
  const releases = [version, tag && releaseTag(tag, port)?.replace(/^v/, '')].filter((name) => !!name) as string[]
  return releases.every((release) => newer(symbol.added!, release)) ? 'Not released yet' : `Added in ${symbol.added}`
}

/** What a page's installs name: a version, a source revision or a release tag. */
export type InstallSelection = { version?: string; revision?: string }

/** Select an install revision without borrowing another port's build identity. */
export function installSelection(
  port: Port,
  sources: readonly { product: string; package: string; version?: string }[] = [],
  env: Record<string, string | undefined> = {},
): InstallSelection {
  if ((['julia', 'haskell'].includes(port.slug) || port.installs.some((command) => command.code.includes('{revision}'))) && env.LIBTMUX_DOCS_PORT === port.slug && env.LIBTMUX_DOCS_SOURCE_SHA) {
    const revision = env.LIBTMUX_DOCS_SOURCE_SHA
    if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error(`${port.name} installation requires the documented source SHA`)
    return { revision }
  }
  if (port.slug !== 'csharp' && port.slug !== 'fsharp') return {}
  // Only the port's own build reads its model. The committed C# model is held
  // at the release libtmux-powershell pins, so every other page installs the
  // registry's newest release.
  if (env.LIBTMUX_DOCS_PORT !== port.slug) return {}
  return { version: sources.find((source) => source.product === 'core' && source.package === port.packageName)?.version }
}

/** Resolve package snippets against the selected docs source or registry snapshot. */
export function installsFor(port: Port, selection: InstallSelection = {}): readonly InstallCommand[] {
  const revision = JSON.stringify(selection.revision ?? port.installRevision ?? port.source?.ref ?? 'HEAD')
  const entry = registryFor(port)
  // A source install that names `{tag}` fetches the newest tag the registry records.
  const { tag } = entry
  const installs = port.installs.map((command) => {
    if (!command.code.includes('{tag}')) return command
    if (!tag) throw new Error(`${port.name}'s ${command.label} install names {tag}, but the registry has no tag for it`)
    return { ...command, code: command.code.replaceAll('{tag}', tag) }
  })
  const versioned = installs.some((command) => command.code.includes('{version}') || command.additionalBlocks?.some((block) => block.code.includes('{version}')))
  if (!versioned && installs.some((command) => command.code.includes('{revision}'))) {
    return installs.map((command) => ({ ...command, code: command.code.replaceAll('{revision}', revision) }))
  }
  if (!versioned) return installs
  const version = selection.version ?? entry.version
  // A port may offer a registry release beside a source install, so one pass fills both.
  const fill = (code: string) => code.replaceAll('{version}', version!).replaceAll('{revision}', revision)
  if (!version) {
    const source = installCommand(port, entry)
    return [{ label: 'Source', target: formTarget(source), ...source, code: source.lang === 'console' ? wrapShell(source.code) : source.code }]
  }
  return installs.map((command) => ({
    ...command,
    code: fill(command.code),
    additionalBlocks: command.additionalBlocks?.map((block) => ({ ...block, code: fill(block.code) })),
  }))
}

/** The install command that resolves today, for a port. */
export function installFor(port: Port): InstallForm {
  return installCommand(port, registryFor(port))
}

/**
 * Everything `portParts` needs about a port, gathered once.
 *
 * The widget, the three prompt routes and the test suite all need the same
 * four values, and three of them are derived. Gathering them here keeps
 * `prompts.ts` free of value imports, which is what lets the browser share its
 * compose function, while giving every server-side caller one way to reach it.
 */
export function promptInputs(port: Port, ctx: PromptContext) {
  const entry = registryFor(port)
  return {
    port,
    released: isReleaseSeries(releaseMaturity(entry, port.tagGrammar)),
    install: installCommand(port, entry),
    wording: releaseWording(port, entry),
    ctx,
  }
}

/** One port's prompt parts, for a caller that has a context. */
export function promptPartsFor(port: Port, ctx: PromptContext): PortParts {
  return portParts(promptInputs(port, ctx))
}
