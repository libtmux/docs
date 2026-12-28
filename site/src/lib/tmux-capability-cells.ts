/**
 * The shapes and words of the tmux capability tables, with no data behind them.
 *
 * A cell is a state and, where it helps, the release a port needs. Every state
 * has a word beside its mark, because colour alone does not carry it.
 */
import { exactReleases, type CapabilityCommand, type CapabilityEntry, type CellState, type Handling } from '@libtmux/api-model/tmux-capabilities'

export interface Column {
  key: string
  label: string
  /** The full name for a tooltip and a screen reader: `tmux 3.5, 3.5a` for a label that merges releases. */
  title: string
  href?: string
}

export interface Cell {
  state: CellState | 'absent'
  /** Short text under the mark, such as "Needs 3.7+" or "On 3.4". */
  text?: string
  /** The release and behavior in words, for a tooltip and a screen reader. */
  detail?: string
}

export interface Row {
  /** The row's anchor on the pages that explain it. */
  anchor: string
  label: string
  cells: Cell[]
}

export interface MapRow extends Row {
  ports: string[]
  /** The release requirement by port, for the command manual. */
  requirement: string
}

export interface PortRow extends Row {
  summary: string
  /** Releases on which the feature works without a fallback. */
  available?: string
  /** Public API names, as the port's model spells them. */
  apis: string[]
  /** The API name of the error a refusal raises. */
  error?: string
  commands: CapabilityCommand[]
  /** How the port handles the affected releases, when different from the table's default. */
  handling?: { range: string; action: string }
}

export const CELL_LABEL: Record<Cell['state'], string> = {
  supported: 'Works',
  workaround: 'Library works around a tmux defect',
  repaired: 'Library corrects the result',
  fallback: 'Fallback available',
  refused: 'Refused with an error',
  absent: 'Not recorded',
}

/**
 * The words for a table that compares ports, where a cell names the release a
 * port needs and the mark says what the library does before it.
 */
export function mapLabel(handling: Handling, release: string): string {
  const before = { refuse: 'refused', fallback: 'fallback available', repair: 'result corrected' }
  return `From ${release}, ${before[handling]} before it`
}

export const MAP_LABEL: Record<Cell['state'], string> = {
  ...CELL_LABEL,
  supported: 'Works from the minimum, refused below it',
  fallback: 'Fallback on earlier releases',
  repaired: 'Library corrects the result on earlier releases',
}

/** The words for the workarounds of a table that compares ports, where a cell names the releases a port works around. */
export const WORKAROUND_MAP_LABEL: Record<Cell['state'], string> = {
  ...CELL_LABEL,
  workaround: 'Repaired on the releases shown',
  refused: 'Refused on the releases shown',
}

/** The cell states in the order a legend lists them. */
export const CELL_STATES = ['supported', 'workaround', 'repaired', 'fallback', 'refused', 'absent'] as const

/** What the library does on a release a capability does not cover, as a phrase that follows "On other releases the call is". */
export const HANDLING_WORDS: Record<Handling, string> = {
  refuse: 'Refused with an error',
  fallback: 'Fallback available',
  repair: 'The library corrects the result after the command runs',
}

/** What the library does on a release a workaround names. */
export const WORKAROUND_WORDS = {
  refuse: HANDLING_WORDS.refuse,
  repair: HANDLING_WORDS.repair,
} as const

/** The releases an entry covers. */
export interface Needs {
  since?: string
  except?: string[]
  clientDaemonPairs?: CapabilityEntry['clientDaemonPairs']
  releases?: string[]
}

/** The releases in words: "3.7 and later", "3.3a and later, not 3.4", "3.7, 3.8" where it works on those alone, "Workaround for 3.7". */
export function requirement(entry: Needs): string {
  if (entry.releases) return `Workaround for ${entry.releases.join(', ')}`
  const exact = exactReleases(entry)
  if (exact) return exact.join(', ')
  const except = entry.except?.length ? `, not ${entry.except.join(', ')}` : ''
  return `${entry.since} and later${except}`
}

/**
 * One phrase per distinct value across ports. Ports gate a feature at
 * different releases and handle it differently, so one port's words would
 * misstate the others: the phrase stands alone when every port agrees and
 * names the ports otherwise.
 */
export function acrossPorts(values: [port: string, text: string][], name: (port: string) => string): string {
  const groups = new Map<string, string[]>()
  for (const [port, text] of values) groups.set(text, [...(groups.get(text) ?? []), name(port)])
  if (groups.size === 1) return [...groups.keys()][0]
  return [...groups].map(([text, names]) => `${text} (${names.join(', ')})`).join('; ')
}
