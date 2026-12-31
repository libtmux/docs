/**
 * The Lean library records operation gates in capabilities.json. Check each
 * meaning here before displaying it. The release list controls column order.
 * A cell describes what the library permits, never the result of a test run.
 */
export const leanReleases = [
  '3.3a', '3.4', '3.5', '3.5a', '3.6', '3.6a', '3.6b', '3.7', '3.7a', '3.7b', '3.7c', '3.8', '3.8a',
] as const

/** Each ID has one meaning even when a command has several independent checks. */
const capabilities = {
  'control-mode': ['3.3a', 'attach-session'],
  'control-pane-off': ['3.7', 'refresh-client -A'],
  'buffer-delete-named': ['3.4', 'delete-buffer -b'],
  'buffer-rename': ['3.4', 'set-buffer -b -n'],
  'layout-without-checksum': ['3.4', 'select-layout'],
  'layout-mirrored-main': ['3.5', 'select-layout'],
  'layout-json': ['3.8', 'select-layout'],
  'capture-trim-blank-cells': ['3.4', 'capture-pane -T'],
  'capture-line-flags': ['3.7', 'capture-pane -F'],
  'list-keys-format': ['3.7', 'list-keys -F'],
  'pane-border-style-per-pane': ['3.7', 'set-option -p'],
  'program-argv': ['3.3a', 'respawn-pane -k'],
  'program-owned': [
    '3.3a', 'new-window -d', 'set-option -p', 'pipe-pane', 'respawn-pane -k', 'list-panes -f', 'capture-pane -S',
    'kill-pane',
  ],
}

/**
 * IDs a manifest may leave out. The library's last publication predates them,
 * and every build that lays that publication reads its manifest here.
 */
const optional = new Set(['program-argv', 'program-owned'])

/** Isolated defects use an exact set, including patch letters. */
const workarounds = {
  'run-shell-output-in-copy-mode': ['3.3a 3.4', 'run-shell'],
  'break-pane-misnames-windows': ['3.7', 'break-pane'],
  'split-window-percent-size': ['3.4', 'split-window -p'],
  'name-separators-rejected': ['3.7', 'new-session -n -s', 'new-window -n', 'rename-window', 'rename-session'],
}

interface Claim {
  id: string
  name: string
  summary: string
  handling: string
  apis: string[]
  commands: { command: string; flags?: string[] }[]
  since?: string
  releases?: string[]
  error?: string
}

/** One source claim with an explicit decision for each supported daemon. */
export interface LeanRule extends Claim {
  cells: ('allowed' | 'refused' | 'unaffected')[]
}

function uniqueStrings(xs: unknown): xs is string[] {
  return Array.isArray(xs) && xs.length > 0 && new Set(xs).size === xs.length &&
    xs.every((s) => typeof s === 'string' && s.trim() !== '')
}

/**
 * Report all invalid rules in one pass. In particular, the refusal constructor
 * and every operation must resolve to a public name from this very extraction.
 */
export function leanRules(input: unknown, names: ReadonlySet<string>): LeanRule[] {
  const manifest = input as { schema: string; port: string; floor: { minimum: string }; capabilities: Claim[]; workarounds: Claim[] }
  const errors: string[] = []
  const result: LeanRule[] = []
  if (manifest?.schema !== 'libtmux-capabilities/1' || manifest.port !== 'lean' || manifest.floor?.minimum !== leanReleases[0]) {
    throw new Error('Expected libtmux-capabilities/1 for Lean with a stable 3.3a floor')
  }
  for (const family of ['capabilities', 'workarounds'] as const) {
    const meanings: Record<string, string[]> = family === 'capabilities' ? capabilities : workarounds
    const seen = new Set<string>()
    const rows = manifest[family]
    if (!Array.isArray(rows)) throw new Error(`Missing Lean ${family}`)
    for (const row of rows) {
      if (!Object.hasOwn(meanings, row?.id)) {
        errors.push(`unknown ${family} id ${row?.id}`)
        continue
      }
      const id = row.id
      const bad = (issue: string) => { errors.push(`${id}: ${issue}`) }
      if (seen.has(id)) bad('duplicate ID')
      seen.add(id)
      const [boundary, ...commands] = meanings[id]!
      if (!row.name?.trim() || !row.summary?.trim() || row.handling !== 'refuse') bad('missing text or incorrect handling')
      if (!uniqueStrings(row.apis)) bad('expected unique public API names')
      else for (const api of row.apis) if (!names.has(api)) bad(`unresolved API ${api}`)
      if (!Array.isArray(row.commands) || commands.length !== row.commands.length ||
        row.commands.some((op, i) => !op || typeof op.command !== 'string' || /\s/.test(op.command) ||
          (op.flags !== undefined && (!uniqueStrings(op.flags) || op.flags.some((arg) => !/^-[a-zA-Z]$/.test(arg)))) ||
          [op.command, ...op.flags ?? []].join(' ') !== commands[i])) bad('different commands or flags')
      if (family === 'capabilities') {
        if (row.since !== boundary || row.releases !== undefined) bad('wrong minimum release')
        if (row.error !== 'Tmux.Error.unsupported' || !names.has(row.error)) bad(`unresolved refusal ${row.error}`)
      } else if (!uniqueStrings(row.releases) || row.releases.join(' ') !== boundary || row.since !== undefined || row.error !== undefined) {
        bad('wrong exact releases or refusal')
      }
      const first = leanReleases.findIndex((value) => value === row.since)
      result.push({ ...row, cells: leanReleases.map((value, i) => first >= 0
        ? i >= first ? 'allowed' : 'refused'
        : Array.isArray(row.releases) && row.releases.includes(value) ? 'refused' : 'unaffected') })
    }
    for (const id of Object.keys(meanings)) if (!seen.has(id) && !optional.has(id)) errors.push(`missing ${id}`)
  }
  if (errors.length) throw new Error(`Invalid Lean claims\n${errors.join('\n')}`)
  return result
}
