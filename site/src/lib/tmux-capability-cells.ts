/**
 * The shapes and words of the tmux capability tables, with no data behind them.
 *
 * A cell is a state and, where it helps, the release a port needs. Every state
 * has a word beside its mark, because colour alone does not carry it.
 */
import type { CapabilityCommand, CellState, Handling } from '@libtmux/api-model/tmux-capabilities'

export interface Column {
  key: string
  label: string
  /** The full name for a tooltip and a screen reader: `tmux 3.5, 3.5a` for a label that merges releases. */
  title: string
  href?: string
}

export interface Cell {
  state: CellState | 'absent'
  /** Short text under the mark, such as the release a port needs. */
  text?: string
  /** The same in words, for a tooltip and a screen reader: "3.3a and later, not 3.4". */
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
  /** Public API names, as the port's model spells them. */
  apis: string[]
  /** The API name of the error a refusal raises. */
  error?: string
  commands: CapabilityCommand[]
  /** The releases in words: "3.7 and later", "3.3a and later, not 3.4", "Workaround for 3.7". */
  requirement: string
  /** What the library does on the releases the entry does not cover (a workaround: on those it names), in words. */
  older: string
}

export const CELL_LABEL: Record<Cell['state'], string> = {
  supported: 'Works',
  workaround: 'Works with a workaround',
  repaired: 'Repaired after the command',
  fallback: 'Uses another path',
  refused: 'Refused with an error',
  absent: 'No entry in this port',
}

/**
 * The words for a table that compares ports, where a cell names the release a
 * port needs and the mark says what the library does before it.
 */
export const MAP_LABEL: Record<Cell['state'], string> = {
  ...CELL_LABEL,
  supported: 'Works from the release shown, refused with an error before it',
  fallback: 'Works from the release shown, uses another path before it',
  repaired: 'Works from the release shown, repaired after the command before it',
}

/** The words for the workarounds of a table that compares ports, where a cell names the releases a port works around. */
export const WORKAROUND_MAP_LABEL: Record<Cell['state'], string> = {
  ...CELL_LABEL,
  workaround: 'Works with a workaround on the releases shown',
  refused: 'Refused with an error on the releases shown',
}

/** The cell states in the order a legend lists them. */
export const CELL_STATES = ['supported', 'workaround', 'repaired', 'fallback', 'refused', 'absent'] as const

/** What the library does on a release a capability does not cover, as a phrase that follows "On other releases the call is". */
export const HANDLING_WORDS: Record<Handling, string> = {
  refuse: 'refused with an error',
  fallback: 'handled through another path',
  repair: 'repaired after the command',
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
  releases?: string[]
}

/** The releases in words: "3.7 and later", "3.3a and later, not 3.4", "Workaround for 3.7". */
export function requirement(entry: Needs): string {
  if (entry.releases) return `Workaround for ${entry.releases.join(', ')}`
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
