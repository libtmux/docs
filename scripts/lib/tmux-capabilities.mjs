/**
 * What `gen-tmux-capabilities.mjs` reads and checks, apart from its command line.
 *
 * A port publishes `capabilities.json` at the root of its repository. The docs
 * read it at the revision the port's API model is pinned to, so the names in it
 * resolve against the model they were written for and a checkout's branch or
 * working tree does not matter.
 */
import { execFileSync } from 'node:child_process'
import { SymbolIndex } from '../../packages/api-model/src/link.ts'
import { parentInventory } from '../../packages/api-model/src/parent-inventory.ts'
import {
  TMUX_CAPABILITY_SCHEMA,
  compareTmuxVersions,
  isTmuxVersion,
  validateManifest,
} from '../../packages/api-model/src/tmux-capabilities.ts'

export const MANIFEST_PATH = 'capabilities.json'
export const TMUX_REPOSITORY = 'tmux/tmux'

/** Whether a port has a page of its own for these. A wrapper library shares its parent's repository and manifest. */
export const hasCapabilityPage = (port) => !port.parentLibrary && port.capabilityPage !== false

/** The manifest at a revision, or `undefined` when that revision has none. */
export function readManifestText(repository) {
  return repository.has(MANIFEST_PATH) ? repository.read(MANIFEST_PATH) : undefined
}

/**
 * Resolves an API name from a manifest to the public id the reference pages
 * use: the port's own model first, then the model of each `apiDependencies`
 * port through the inventory that reference navigation links its types with
 * (PowerShell raises .NET exceptions, which only the C# model holds). A short
 * name two dependency types share resolves to nothing instead of a guess.
 *
 * @param {{ slug: string, dependencies?: string[], readModel: (slug: string) => any }} options
 */
export function modelResolver({ slug, dependencies = [], readModel }) {
  const index = new SymbolIndex(readModel(slug).symbols, () => '', slug)
  const inherited = dependencies.map((dependency) =>
    new Map(parentInventory(readModel(dependency), (symbol) => symbol.publicId ?? symbol.id).map((entry) => [entry.name, entry.uri])))
  const resolve = (name) => {
    const target = index.resolve(name)
    if (target?.symbol) return target.symbol.publicId ?? target.symbol.id
    return inherited.map((names) => names.get(name)).find(Boolean)
  }
  return { resolve, scope: dependencies.length ? `the API model or the model of ${dependencies.join(', ')}` : 'the API model' }
}

/** Every API name an entry holds, with the place it is written. */
function namesOf(kind, entry) {
  return [
    ...entry.apis.map((name) => [`${kind} ${entry.id}`, name]),
    ...(entry.error ? [[`${kind} ${entry.id} error`, entry.error]] : []),
  ]
}

/** The names of a manifest or committed entry that `resolve` does not know, as sentences. */
export function unresolvedNames(slug, { capabilities, workarounds }, { resolve, scope }, prefix = '') {
  return [...capabilities.flatMap((entry) => namesOf('capability', entry)), ...workarounds.flatMap((entry) => namesOf('workaround', entry))]
    .filter(([, name]) => !resolve(name))
    .map(([where, name]) => `${slug}: ${prefix}${where} names "${name}", which is not in ${scope}`)
}

/** A validated manifest with each API name replaced by the id the reference pages use. */
export function resolveManifest(manifest, resolver) {
  const link = (name) => resolver.resolve(name) ?? name
  const entries = (list) => list.map((entry) => ({
    ...entry,
    apis: entry.apis.map(link),
    ...(entry.error ? { error: link(entry.error) } : {}),
  }))
  return { floor: manifest.floor, capabilities: entries(manifest.capabilities), workarounds: entries(manifest.workarounds) }
}

/**
 * Check a committed entry without its manifest, the way hosted CI does with
 * no port checkout: it is still a valid manifest, it was read at the revision
 * its API model is pinned to, and every name in it still resolves in the
 * committed model.
 */
export function verifyCommitted(port, entry, { revision, resolver }) {
  const held = entry && typeof entry === 'object' ? entry : {}
  const { errors } = validateManifest({
    schema: TMUX_CAPABILITY_SCHEMA, port: port.slug, floor: held.floor, capabilities: held.capabilities, workarounds: held.workarounds,
  })
  if (errors.length) return errors.map((error) => `${port.slug}: committed entry: ${error}`)
  const problems = []
  if (held.repo !== port.repo) problems.push(`${port.slug}: committed entry names repository ${held.repo}, not ${port.repo}`)
  if (held.revision !== revision) {
    problems.push(`${port.slug}: committed entry was read at ${held.revision}, but its API model is pinned to ${revision}`)
  }
  return [...problems, ...unresolvedNames(port.slug, held, resolver, 'committed ')]
}

/** The releases tmux has printed, from a tmux checkout's own refs: final tags, release branches and the development build master names. */
export function tmuxReleases(checkout) {
  const git = (...args) => execFileSync('git', ['-C', checkout, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const versions = new Set()
  for (const tag of git('tag', '-l').split('\n')) if (/^\d+\.\d+[a-z]?$/.test(tag) && isTmuxVersion(tag)) versions.add(tag)
  const refs = git('for-each-ref', '--format=%(refname:short)', 'refs/remotes').split('\n')
  const named = (ref) => /AC_INIT\(\[tmux\], ([^)]+)\)/.exec(git('show', `${ref}:configure.ac`))?.[1]
  // A release branch can name a release before the tag exists.
  for (const ref of refs.filter((name) => /\/release_[\d.]+[a-z]?$/.test(name))) {
    const version = named(ref)
    if (version && /^\d+\.\d+[a-z]?$/.test(version) && isTmuxVersion(version)) versions.add(version)
  }
  const master = refs.find((name) => name === 'upstream/master') ?? refs.find((name) => name === 'origin/master')
  const next = master && named(master)
  if (next?.startsWith('next-') && isTmuxVersion(next)) versions.add(next)
  return [...versions].sort(compareTmuxVersions)
}

/** The releases the matrix shows: those at or above the lowest floor any port declares. */
export const releasesFrom = (releases, floors) => {
  const lowest = floors.filter(isTmuxVersion).sort(compareTmuxVersions)[0]
  return lowest ? releases.filter((version) => compareTmuxVersions(version, lowest) >= 0) : []
}

/** What is wrong with a committed release list when no tmux checkout is there to compare it with. */
export function releaseListProblems(releases, floors) {
  if (!Array.isArray(releases)) return ['releases: expected an array']
  const lowest = floors.filter(isTmuxVersion).sort(compareTmuxVersions)[0]
  const problems = releases.filter((version) => !isTmuxVersion(version)).map((version) => `releases: ${JSON.stringify(version)} is not a version tmux prints`)
  const valid = releases.filter(isTmuxVersion)
  if (valid.some((version, i) => i > 0 && compareTmuxVersions(valid[i - 1], version) >= 0)) problems.push('releases are not in ascending order')
  for (const version of valid) if (lowest && compareTmuxVersions(version, lowest) < 0) problems.push(`release ${version} is below the lowest floor ${lowest}`)
  if (!lowest && releases.length) problems.push('releases: the file holds releases but no port with a floor')
  return problems
}
