/**
 * tmux capability manifests: which tmux releases each optional feature of a
 * port's library needs, and what the library does on the others.
 *
 * A port emits its manifest from the typed registry its library refuses with,
 * and its own drift test keeps the two equal. The docs read that file at the
 * revision the port's API model is pinned to, resolve every API name in it
 * through the model, and compute each table cell from the release fields.
 * Nothing here stores a cell.
 *
 * This module imports nothing, so build scripts under bare Node and the site's
 * routes read it alike.
 */

export const TMUX_CAPABILITY_SCHEMA = 'libtmux-capabilities/1'

/** A tmux command, and the flags of it a capability depends on. */
export interface CapabilityCommand {
  command: string
  flags?: string[]
}

/**
 * What a library does where a capability is not available: `refuse` raises the
 * entry's `error`, `fallback` keeps working through another path, and `repair`
 * corrects the result after the command ran.
 */
export type Handling = 'refuse' | 'fallback' | 'repair'

/** One optional feature, as the port's registry declares it. */
export interface CapabilityEntry {
  /** Stable id shared by every port that offers the feature, such as `control-mode`. */
  id: string
  name: string
  /** One sentence: what a caller can do with it. */
  summary: string
  /** The first tmux release it works on. */
  since: string
  /** Releases at or above `since` where it does not work. */
  except?: string[]
  /** The client and server releases that work together, where it works on those alone. */
  clientDaemonPairs?: [client: string, server: string][]
  handling: Handling
  /** The API name of the error a refusal raises. Required when `handling` is `refuse`. */
  error?: string
  /** Public API names that need the capability, as the port's API model names them. */
  apis: string[]
  commands: CapabilityCommand[]
}

/** A release-specific defect the library works around. It is not a feature. */
export interface Workaround {
  id: string
  name: string
  summary: string
  /** The releases the defect is on. */
  releases: string[]
  handling: Exclude<Handling, 'fallback'>
  /** The API name of the error a refusing workaround raises, when its library names one. */
  error?: string
  apis: string[]
  commands: CapabilityCommand[]
}

export interface CapabilityManifest {
  schema: typeof TMUX_CAPABILITY_SCHEMA
  /** The site's port slug. */
  port: string
  /** The release the library as a whole requires, from its `support.versions`. */
  floor: { minimum: string }
  capabilities: CapabilityEntry[]
  workarounds: Workaround[]
}

/**
 * A version tmux prints: `X.Y`, `X.Ya`, `X.Y-rc`, `X.Y-rcN` or `next-X.Y`.
 * tmux names the first candidate `X.Y-rc` and the next `X.Y-rc2`, so N starts
 * at 2 and has no leading zero.
 */
const VERSION = /^(?:next-(0|[1-9]\d*)\.(0|[1-9]\d*)|(0|[1-9]\d*)\.(0|[1-9]\d*)([a-z]?)(-rc(?:[2-9]|[1-9]\d+)?)?)$/

/** A sortable key in tmux's own order: `next-X.Y` < `X.Y-rc` < `X.Y-rcN` < `X.Y` < `X.Ya`. */
export function tmuxVersionKey(version: string): number[] {
  const match = VERSION.exec(version)
  if (!match) throw new TypeError(`not a version tmux prints: ${JSON.stringify(version)}`)
  if (match[1] !== undefined) return [Number(match[1]), Number(match[2]), 0, 0, 0]
  const letter = match[5] ? match[5].charCodeAt(0) - 96 : 0
  if (match[6] !== undefined) {
    if (letter) throw new TypeError(`a candidate carries no patch letter: ${JSON.stringify(version)}`)
    return [Number(match[3]), Number(match[4]), 1, Number(match[6].slice(3)), 0]
  }
  return [Number(match[3]), Number(match[4]), 2, 0, letter]
}

export function isTmuxVersion(value: unknown): value is string {
  if (typeof value !== 'string') return false
  try {
    tmuxVersionKey(value)
    return true
  } catch {
    return false
  }
}

export function compareTmuxVersions(a: string, b: string): number {
  const left = tmuxVersionKey(a)
  const right = tmuxVersionKey(b)
  for (let i = 0; i < left.length; i++) if (left[i] !== right[i]) return left[i] - right[i]
  return 0
}

/** What a library does with a capability on one release. */
export type CellState = 'supported' | 'workaround' | 'fallback' | 'refused' | 'repaired'

/** The only releases a capability works on, with the client and the server on the same one. Most work on every later release. */
export function exactReleases(entry: Pick<CapabilityEntry, 'clientDaemonPairs'>): string[] | undefined {
  return entry.clientDaemonPairs?.filter(([client, server]) => client === server).map(([client]) => client)
}

export function capabilityState(entry: Pick<CapabilityEntry, 'since' | 'except' | 'clientDaemonPairs' | 'handling'>, release: string): CellState {
  const works = exactReleases(entry)?.includes(release) ?? (compareTmuxVersions(release, entry.since) >= 0 && !(entry.except ?? []).includes(release))
  if (works) return 'supported'
  if (entry.handling === 'fallback') return 'fallback'
  return entry.handling === 'repair' ? 'repaired' : 'refused'
}

export function workaroundState(entry: Pick<Workaround, 'releases' | 'handling'>, release: string): CellState {
  if (!entry.releases.includes(release)) return 'supported'
  return entry.handling === 'repair' ? 'workaround' : 'refused'
}

const ID = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

const isName = (value: unknown): value is string => typeof value === 'string' && value.length > 0

function checkVersion(errors: string[], where: string, value: unknown): void {
  if (!isName(value)) errors.push(`${where}: expected a tmux version`)
  else if (!isTmuxVersion(value)) errors.push(`${where}: not a version tmux prints: ${JSON.stringify(value)}`)
}

function checkVersions(errors: string[], where: string, value: unknown, { required }: { required: boolean }): void {
  if (Array.isArray(value)) {
    if (required && value.length === 0) errors.push(`${where}: expected at least one release`)
    value.forEach((release, i) => checkVersion(errors, `${where}[${i}]`, release))
  } else errors.push(`${where}: expected an array of releases`)
}

function checkCommands(errors: string[], where: string, value: unknown): void {
  if (!Array.isArray(value)) {
    errors.push(`${where}: expected an array of commands`)
    return
  }
  value.forEach((entry: unknown, i) => {
    const command = entry as Partial<CapabilityCommand> | null
    if (!command || typeof command !== 'object' || !isName(command.command)) {
      errors.push(`${where}[${i}]: expected { command, flags? }`)
    } else if (command.flags !== undefined && (!Array.isArray(command.flags) || !command.flags.every((flag) => /^-[A-Za-z]$/.test(flag)))) {
      errors.push(`${where}[${i}].flags: expected single-letter flags such as "-b"`)
    }
  })
}

function checkNames(errors: string[], where: string, value: unknown): void {
  if (!Array.isArray(value) || !value.every(isName)) errors.push(`${where}: expected an array of API names`)
}

/**
 * Validate a manifest without a schema library. It reports every problem, so
 * a port fixing its emitter sees the whole list at once, and it never throws
 * on the shape of a field.
 */
export function validateManifest(value: unknown): { manifest?: CapabilityManifest; errors: string[] } {
  const errors: string[] = []
  const manifest = value as Partial<CapabilityManifest> | null
  if (!manifest || typeof manifest !== 'object') return { errors: ['manifest: expected an object'] }
  if (manifest.schema !== TMUX_CAPABILITY_SCHEMA) errors.push(`schema: expected "${TMUX_CAPABILITY_SCHEMA}"`)
  if (!isName(manifest.port)) errors.push('port: expected the site port slug')
  checkVersion(errors, 'floor.minimum', manifest.floor?.minimum)
  const ids = new Set<string>()
  const entryId = (where: string, id: unknown) => {
    if (!isName(id) || !ID.test(id)) errors.push(`${where}.id: expected a kebab-case id`)
    else if (ids.has(id)) errors.push(`${where}.id: "${id}" appears twice`)
    else ids.add(id)
  }
  if (!Array.isArray(manifest.capabilities)) errors.push('capabilities: expected an array')
  else {
    manifest.capabilities.forEach((entry: Partial<CapabilityEntry> | null, i) => {
      const where = `capabilities[${i}]`
      entryId(where, entry?.id)
      if (!isName(entry?.name)) errors.push(`${where}.name: expected a name`)
      if (!isName(entry?.summary)) errors.push(`${where}.summary: expected a sentence`)
      checkVersion(errors, `${where}.since`, entry?.since)
      if (entry?.except !== undefined) checkVersions(errors, `${where}.except`, entry.except, { required: false })
      if (Array.isArray(entry?.clientDaemonPairs)) entry.clientDaemonPairs.forEach((pair, j) => checkVersions(errors, `${where}.clientDaemonPairs[${j}]`, pair, { required: true }))
      else if (entry?.clientDaemonPairs !== undefined) errors.push(`${where}.clientDaemonPairs: expected an array of [client, server] releases`)
      if (!['refuse', 'fallback', 'repair'].includes(entry?.handling as string)) errors.push(`${where}.handling: expected refuse, fallback or repair`)
      if (entry?.handling === 'refuse' && !isName(entry.error)) errors.push(`${where}.error: a refusal names its error type`)
      checkNames(errors, `${where}.apis`, entry?.apis)
      checkCommands(errors, `${where}.commands`, entry?.commands)
    })
  }
  if (!Array.isArray(manifest.workarounds)) errors.push('workarounds: expected an array')
  else {
    manifest.workarounds.forEach((entry: Partial<Workaround> | null, i) => {
      const where = `workarounds[${i}]`
      entryId(where, entry?.id)
      if (!isName(entry?.name)) errors.push(`${where}.name: expected a name`)
      if (!isName(entry?.summary)) errors.push(`${where}.summary: expected a sentence`)
      checkVersions(errors, `${where}.releases`, entry?.releases, { required: true })
      if (!['refuse', 'repair'].includes(entry?.handling as string)) errors.push(`${where}.handling: expected refuse or repair`)
      if (entry?.error !== undefined && !isName(entry.error)) errors.push(`${where}.error: expected an error type name`)
      checkNames(errors, `${where}.apis`, entry?.apis)
      checkCommands(errors, `${where}.commands`, entry?.commands)
    })
  }
  return errors.length ? { errors } : { manifest: manifest as CapabilityManifest, errors }
}
