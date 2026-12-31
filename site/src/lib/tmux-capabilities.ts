/**
 * Rows for the tmux capability tables, computed from `data/tmux-capabilities.json`.
 *
 * `scripts/gen-tmux-capabilities.mjs` writes that file from each port's own
 * `capabilities.json`, read at the revision of the port's API model. Nothing
 * here stores a cell: each state comes from an entry's `since`, `except`,
 * `releases` and `handling` against the release columns.
 */
import {
  capabilityState,
  compareTmuxVersions,
  exactReleases,
  workaroundState,
  type CapabilityEntry,
  type CellState,
  type Workaround,
} from '@libtmux/api-model/tmux-capabilities'
import data from '../data/tmux-capabilities.json'
import { PORTS, PORT_BY_SLUG, portPageUrl } from './ports'
import { withRoot } from './site-root'
import { HANDLING_WORDS, WORKAROUND_WORDS, acrossPorts, mapLabel, requirement } from './tmux-capability-cells'
import type { Cell, Column, MapRow, PortRow } from './tmux-capability-cells'

export type { Cell, Column, MapRow, PortRow, Row } from './tmux-capability-cells'

/** A gated feature or a release workaround; only a capability has `since`. */
type Gate = CapabilityEntry | Workaround

interface PortEntry {
  repo: string
  revision: string
  floor: { minimum: string }
  capabilities: CapabilityEntry[]
  workarounds: Workaround[]
}

const DATA = data as unknown as { tmux: { repo: string; releases: string[] }; ports: Record<string, PortEntry> }

/** A workaround's cell: what the library does on the releases the cell names. */
const STATE_OF = { refuse: 'refused', repair: 'workaround' } as const
/** A capability's cell in a table of ports: what the library does before the release the cell names. */
const MAP_STATE = { refuse: 'supported', fallback: 'fallback', repair: 'repaired' } as const

const isCapability = (gate: Gate): gate is CapabilityEntry => 'since' in gate
const gatesOf = (port: string): Gate[] => [...DATA.ports[port].capabilities, ...DATA.ports[port].workarounds]
const stateOf = (gate: Gate, release: string): CellState => (isCapability(gate) ? capabilityState(gate, release) : workaroundState(gate, release))
/** A workaround's anchor keeps its own namespace, because ids are unique within one port and not across ports. */
const anchorOf = (gate: Gate) => (isCapability(gate) ? gate.id : `workaround-${gate.id}`)
/**
 * Ids that take the site's label in place of a port's `name`. Each port names the program rows its own way, and a
 * row that several ports share would otherwise carry the name of whichever port is listed first.
 */
const LABELS = new Map([
  ['control-mode', 'Library-managed control clients'],
  ['program-argv', 'Literal program arguments'],
  ['program-owned', 'Library-managed programs'],
  ['pane-exit-event', 'Pane exit events'],
  // Ruby's id before `program-owned`, which a published manifest can still carry.
  ['owned-terminal-program', 'Run a program in a library-managed terminal'],
])
const labelOf = (gate: Gate) => LABELS.get(gate.id) ?? gate.name

/** Older Rust manifests inserted “Nested” where a sentence described a tmux bug. */
function summaryOf(port: string, gate: Gate): string {
  if (port !== 'rs' || !gate.summary.includes('. Nested')) return gate.summary
  switch (gate.id) {
    case 'buffer-delete-named': return 'Before tmux 3.4, delete-buffer deletes the most recent buffer if the named buffer does not exist.'
    case 'buffer-rename': return 'Before tmux 3.4, set-buffer -n renames the most recent buffer if the named buffer does not exist.'
    case 'layout-without-checksum': return 'On tmux 3.3 and 3.3a, an invalid layout string without a checksum stops the server.'
    case 'clipboard-query': return 'Before tmux 3.6a, the server exits if a client disconnects or fails to answer a clipboard request from refresh-client -l.'
    case 'break-pane-misnames-windows': return 'On tmux 3.7, break-pane can misname the new window or stop the server without -n. libtmux refuses break-pane on that release.'
    case 'split-window-percent-size': return 'On tmux 3.4, split-window -p reports an error without splitting the pane. Use -l N%.'
    case 'name-separators-rejected': return "tmux 3.7 refuses to create sessions or windows whose names contain ':' or '.'."
    default: return gate.summary
  }
}

export const portName = (slug: string): string => PORT_BY_SLUG[slug]?.name ?? slug

/** The title of the page and of its sidebar entry. */
export const CAPABILITIES_TITLE = 'tmux capabilities'

/**
 * Where the page lives. A port's is a Core Library page, beside its guides and above its API reference. The root's
 * compares the ports under the tmux section, next to the tmux support guide it extends.
 */
export const CAPABILITIES_ROUTE = { port: 'core/capabilities', root: 'tmux/capabilities' } as const

export function capabilitiesUrl(port?: string, version = 'latest'): string {
  return port ? portPageUrl(PORT_BY_SLUG[port], version, CAPABILITIES_ROUTE.port) : withRoot(`/${CAPABILITIES_ROUTE.root}/`)
}

/** Ports that publish a manifest at the revision their model is pinned to, in the site's port order. */
export function capabilityPorts(): string[] {
  return PORTS.map((port) => port.slug).filter((slug) => slug in DATA.ports)
}

/** Ports that record at least one gated feature or release workaround, which is what a map has a column for. */
export function recordingPorts(): string[] {
  return capabilityPorts().filter((slug) => gatesOf(slug).length > 0)
}

/** Ports that publish a manifest and record neither a gated feature nor a release workaround. */
export function emptyPorts(): string[] {
  return capabilityPorts().filter((slug) => gatesOf(slug).length === 0)
}

/** Ports with a manifest of their own that have none at the revision their model is pinned to. Wrapper libraries share their parent's. */
export function unrecordedPorts(): string[] {
  return PORTS.filter((port) => !port.parentLibrary && !(port.slug in DATA.ports)).map((port) => port.slug)
}

export function capabilityFloor(port: string): string | undefined {
  return DATA.ports[port]?.floor.minimum
}

/** Where the port's manifest was read: the repository, the revision and the file. */
export function capabilitySource(port: string): { repo: string; ref: string; path: string } | undefined {
  const entry = DATA.ports[port]
  return entry ? { repo: entry.repo, ref: entry.revision, path: 'capabilities.json' } : undefined
}

const releaseLabel = (version: string) => version.replace(/^next-/, 'next ')
const releaseTitle = (version: string) => (version.startsWith('next-') ? `tmux ${version}, the development build` : `tmux ${version}`)

/**
 * Release columns from a port's floor, with neighbours merged where no cell
 * changes. A column per run of identical releases ("3.5 – 3.6b") keeps every
 * column the same width and every change visible.
 */
export function releaseGroups(port: string): Column[] {
  const entry = DATA.ports[port]
  if (!entry) return []
  const signature = (release: string) => gatesOf(port).map((gate) => stateOf(gate, release)).join()
  const groups: string[][] = []
  for (const release of DATA.tmux.releases.filter((version) => compareTmuxVersions(version, entry.floor.minimum) >= 0)) {
    const last = groups.at(-1)
    if (last && signature(last[0]) === signature(release)) last.push(release)
    else groups.push([release])
  }
  return groups.map((group) => ({
    key: group[0],
    label: group.length === 1 ? releaseLabel(group[0])
      : group.at(-1)!.startsWith('next-') ? `${group[0]} and later`
      : `${releaseLabel(group[0])} – ${releaseLabel(group.at(-1)!)}`,
    title: group.length === 1 ? releaseTitle(group[0]) : `tmux ${group.join(', ')}`,
  }))
}

/** A manifest names the requested command. Only some fallbacks omit its flags. */
function onOlderRelease(port: string, gate: CapabilityEntry): string {
  if (gate.handling !== 'fallback') return HANDLING_WORDS[gate.handling]
  if (port === 'rs' && gate.id === 'control-pane-off') return 'refresh-client -A pauses the pane on this connection'
  if (port === 'go' && gate.id === 'control-no-detach-on-destroy') return 'attach-session follows the session’s detach-on-destroy setting'
  if (port === 'go' && gate.id === 'run-shell-args') return 'run-shell can omit the extra arguments'
  const [command] = gate.commands
  if ((port === 'go' || port === 'csharp') && command?.flags?.length) {
    const verb = port === 'go' ? 'can omit' : 'omits'
    return `${command.command} ${verb} ${new Intl.ListFormat('en').format(command.flags)}`
  }
  return HANDLING_WORDS.fallback
}

/** One port's capabilities and workarounds against its release columns. */
export function portRows(port: string): { capabilities: PortRow[]; workarounds: PortRow[]; defaultError?: string } {
  const entry = DATA.ports[port]
  if (!entry) return { capabilities: [], workarounds: [] }
  const columns = releaseGroups(port)
  const refusals = entry.capabilities.filter((gate) => gate.handling === 'refuse')
  const errors = Map.groupBy(refusals, (gate) => gate.error)
  const defaultError = [...errors].find(([, gates]) => gates.length > 1 && gates.length > refusals.length / 2)?.[0]
  const row = (gate: Gate): PortRow => {
    const common = isCapability(gate) && gate.handling === 'refuse' && defaultError && gate.error === defaultError && !gate.except?.length && !exactReleases(gate)
    return {
      anchor: anchorOf(gate),
      label: labelOf(gate),
      summary: summaryOf(port, gate),
      available: isCapability(gate) ? requirement(gate) : undefined,
      cells: columns.map((column) => ({ state: stateOf(gate, column.key) })),
      apis: gate.apis,
      error: common ? undefined : gate.error,
      commands: gate.commands,
      handling: common ? undefined : isCapability(gate) ? {
        range: exactReleases(gate) ? 'On other tmux releases' : `Before tmux ${gate.since}${gate.except?.length ? ` and on ${gate.except.join(', ')}` : ''}`,
        action: onOlderRelease(port, gate),
      } : {
        range: `On tmux ${gate.releases.join(', ')}`,
        // PHP changes the size before it sends the command. The other repairs correct the result.
        action: gate.id === 'split-window-percent-size' && gate.handling === 'repair' ? 'The library sends the command in a form that works' : WORKAROUND_WORDS[gate.handling],
      },
    }
  }
  return { capabilities: entry.capabilities.map(row), workarounds: entry.workarounds.map(row), defaultError }
}

/** One column per port that records something, linked to that port's page when `href` says where. */
export function portColumns(href?: (port: string) => string | undefined): Column[] {
  return recordingPorts().map((slug) => ({ key: slug, label: portName(slug), title: portName(slug), href: href?.(slug) }))
}

/** The gates of every port that share one id, with the ports that declare them. */
function byId(gates: (port: string) => Gate[], keep: (gate: Gate) => boolean = () => true): Map<string, Map<string, Gate>> {
  const slots = new Map<string, Map<string, Gate>>()
  for (const port of recordingPorts()) {
    for (const gate of gates(port).filter(keep)) slots.set(gate.id, (slots.get(gate.id) ?? new Map()).set(port, gate))
  }
  return slots
}

/**
 * Gates by port: each cell names the release a port needs, or the releases
 * it works around, so a reader can tell whether a feature works on their tmux
 * without opening a page for each port.
 */
function acrossRows(slots: Map<string, Map<string, Gate>>): MapRow[] {
  const ports = recordingPorts()
  return [...slots.values()].map((present) => {
    const [first] = present.values()
    return {
      anchor: anchorOf(first),
      label: labelOf(first),
      cells: ports.map((port): Cell => {
        const gate = present.get(port)
        if (!gate) return { state: 'absent' }
        if (!isCapability(gate)) {
          const releases = gate.releases.join(', ')
          return { state: STATE_OF[gate.handling], text: `On ${releases}`, detail: `${gate.handling === 'repair' ? 'Repaired' : 'Refused'} on tmux ${releases}` }
        }
        const partial = Boolean(gate.except?.length || exactReleases(gate))
        const detail = partial
          ? `tmux ${requirement(gate)}. ${HANDLING_WORDS[gate.handling]}.`
          : mapLabel(gate.handling, `tmux ${gate.since}`)
        const text = partial ? `Needs ${requirement(gate)}` : `Needs ${gate.since}+`
        return { state: MAP_STATE[gate.handling], text, detail }
      }),
      ports: [...present.keys()],
      requirement: acrossPorts([...present].map(([port, gate]) => [port, requirement(gate)]), portName),
    }
  })
}

const capabilitiesOf = (port: string): Gate[] => DATA.ports[port].capabilities
const workaroundsOf = (port: string): Gate[] => DATA.ports[port].workarounds

/** Capabilities by port, for the page that compares ports. */
export const mapRows = (): MapRow[] => acrossRows(byId(capabilitiesOf))

/** Release workarounds by port. */
export const workaroundMapRows = (): MapRow[] => acrossRows(byId(workaroundsOf))

/** The gates of every port that name a tmux command, by port: the shape of a compatibility table on the command's page. */
export function commandRows(command: string): MapRow[] {
  const names = (gate: Gate) => gate.commands.some((c) => c.command === command)
  return [...acrossRows(byId(capabilitiesOf, names)), ...acrossRows(byId(workaroundsOf, names))]
}
