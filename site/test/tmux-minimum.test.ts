import { readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

/**
 * Every statement of a tmux minimum names the floor of the port it is about.
 *
 * A requirement phrased "tmux X or newer", "tmux X and later", "tmux >= X",
 * "at least tmux X", "also supports tmux X", "tmux X+" or "tmux X through Y"
 * is a support promise, as is the first version in a cell of a Markdown
 * table's "Minimum tmux" column.
 * These pages, example prerequisites and install notes must agree with the
 * floor in the core tmux support contract, which is 3.3a unless the port
 * declares another. Facts about tmux itself, such as the release that added a
 * format field, are not promises and are not matched when the version follows
 * a word that dates the fact. Staged port guides come from pinned port
 * revisions and carry their own floor.
 */
const FLOOR = '3.3a'

/**
 * Ports whose own documented floor is not the core one. Every statement below
 * the path names that floor, so a page for the port cannot quietly claim the
 * core one. A path ending in "/" covers every file below it.
 */
export const PORT_FLOORS = [
  {
    path: 'site/src/content/docs/ports/elixir/',
    version: '3.3',
    why: 'priv/tmux/support.json declares tmux_minimum 3.3, and 3.3 is a required CI release',
  },
]

/**
 * Single statements elsewhere that name another floor on purpose, usually in
 * a file that speaks for several ports. `near` selects the statement by its
 * paragraph (its line, outside Markdown), so a wrong floor elsewhere in the
 * same file still fails. `at` selects it by the words just before it, for a
 * sentence that shares a paragraph. `within` selects a statement by the
 * top-level key of the JSON object that holds it, for text that several
 * objects share. An entry that matches no statement fails, so an exemption
 * cannot outlive the text it covers.
 */
export const OTHER_FLOORS = [
  {
    path: 'site/src/content/docs/ports/py/',
    version: '3.2a',
    at: /`libtmux`\s+0\.62\.0,\s+which\s+$/,
    why: 'the Python 3.10 sentence of the MCP and workspace pages; there uv installs libtmux 0.62.0, whose TMUX_MIN_VERSION is 3.2a, for libtmux-mcp 0.1.0a22 and with tmuxp 1.76.0',
  },
  {
    path: 'site/src/content/docs/ports/py/topics/options-and-hooks.md',
    version: '3.5',
    at: /`pane-title-changed` hook \|\s*$/,
    why: 'the pane-title-changed row of the compatibility table; libtmux 0.70.0 lists the hook under tmux 3.5 in hooks.py and tests it only from 3.5, although tmux defines it in 3.2a',
  },
  {
    path: 'packages/api-model/src/languages/lean-concepts.ts',
    version: '3.7',
    near: /scoped control attachment/,
    why: 'Tmux.Support gates the optional control-mode capability on 3.7',
  },
  {
    path: 'packages/api-model/src/languages/lean-concepts.ts',
    version: '3.4',
    near: /Deleting a named buffer/,
    why: 'buffer-delete-named requires delete-buffer -b in 3.4',
  },
  {
    path: 'packages/api-model/src/languages/lean-concepts.ts',
    version: '3.7',
    near: /Lists key names/,
    why: 'list-keys-format requires list-keys -F in 3.7',
  },
  {
    path: 'site/src/content/docs/ports/clojure/examples.md',
    version: '3.7',
    near: /stream examples/,
    why: 'the control stream examples use the Java engine\'s tmux 3.7 capability gate; core acquisition supports 3.3a',
  },
  {
    path: 'packages/api-model/src/languages/clojure-examples.ts',
    version: '3.7',
    near: /requiresControl/,
    why: 'the expected output conditional applies only to control programs; older supported tmux prints the documented refusal',
  },
  {
    path: 'site/src/content/_workspace-shared/workspace/guides/installation.md',
    version: '3.2a',
    at: /`libtmux`\s+0\.62\.0,\s+which\s+$/,
    why: 'the Python 3.10 sentence of the tmuxp section; there uv installs tmuxp 1.76.0 with libtmux 0.62.0, whose TMUX_MIN_VERSION is 3.2a',
  },
  {
    path: 'site/src/data/home-examples.json',
    version: '3.3',
    near: /Elixir \d/,
    why: 'the Elixir quickstart prerequisites; priv/tmux/support.json declares tmux_minimum 3.3',
  },
  {
    path: 'site/src/content/docs/ports/csharp/mcp/examples/run-command.md',
    version: '3.4',
    near: /run_shell_command/,
    why: 'the run_shell_command example; the tool stages its command in a named tmux buffer, which LibTmux.Mcp 0.5.1 refuses to use below tmux 3.4',
  },
  {
    path: 'site/src/lib/registered-ports.ts',
    version: '3.3',
    near: /Elixir \d/,
    why: 'the Elixir install notes; priv/tmux/support.json declares tmux_minimum 3.3',
  },
  {
    path: 'site/src/content/docs/ports/rs/concepts/standard-library-core.md',
    version: '3.2a',
    why: 'documents a prototype pinned at an older libtmux-rs revision whose own README says 3.2a',
  },
  {
    path: 'site/src/content/docs/ports/rs/mcp/topics/tool-selection.md',
    version: '3.7',
    near: /history limit/,
    why: 'a tmux behaviour of the history-limit option from tmux 3.7, not a library minimum',
  },
  {
    path: 'site/src/content/docs/ports/kotlin/examples.md',
    version: '3.7',
    near: /managed control connection/,
    why: 'the Flow program opens a managed control connection; libtmux-kotlin 0.1.5 refuses managed control below tmux 3.7',
  },
  {
    path: 'site/src/content/docs/ports/kotlin/concepts/transports.md',
    version: '3.7',
    near: /Managed control/,
    why: 'the managed control program; libtmux 0.1.5 refuses managed control below tmux 3.7 (UnsupportedFeatureException: managed control acquisition requires tmux 3.7 or newer)',
  },
  {
    path: 'site/src/content/docs/ports/scala/concepts/transports.md',
    version: '3.7',
    near: /Managed control/,
    why: 'the managed control program; libtmux 0.1.5 refuses managed control below tmux 3.7 (UnsupportedFeatureException: managed control acquisition requires tmux 3.7 or newer)',
  },
  {
    path: 'site/src/content/docs/ports/rs/guides/control-mode.md',
    version: '3.7',
    near: /Control mode needs tmux 3\.7/,
    why: 'the control-mode program; libtmux 0.4.8 ControlMode::attach refuses a tmux server below 3.7 final',
  },
  {
    path: 'site/src/content/docs/ports/csharp/concepts/transports.md',
    version: '3.7',
    near: /control client that LibTmux manages needs tmux 3\.7/,
    why: 'EnterControlModeAsync; LibTmux 0.1.2 and 0.5.1 throw TmuxVersionTooLowException for a library-managed control client below tmux 3.7',
  },
  {
    path: 'site/src/content/docs/ports/csharp/concepts/transports.md',
    version: '3.7',
    near: /still identifying itself to the server/,
    why: 'a control client attached by hand; before tmux 3.7 a notification that fires while a control client identifies itself crashes the server (tmux e5a2a25fa, issue 4980), which is why LibTmux 0.5.1 keeps its own control clients off older servers',
  },
  {
    path: 'site/src/content/docs/ports/fsharp/concepts/transports.md',
    version: '3.7',
    near: /control connection program/,
    why: 'the control connection program; LibTmux 0.5.1 throws TmuxVersionTooLowException for a library-managed control client below tmux 3.7',
  },
  {
    path: 'site/src/content/docs/ports/powershell/examples/command-completion.md',
    version: '3.4',
    near: /Invoke-TmuxPaneCommand/,
    why: 'the Invoke-TmuxPaneCommand program; the LibTmux 0.1.2 module refuses it below tmux 3.4 because it deletes its staged buffer by name',
  },
]

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const RANGES = [
  'site/src/content',
  'site/src/data/home-examples.json',
  'site/src/lib/registered-ports.ts',
  'packages/api-model/src/languages',
]

function files(path: string): string[] {
  const absolute = join(ROOT, path)
  let entries
  try { entries = readdirSync(absolute, { withFileTypes: true }) } catch { return [path] }
  return entries.flatMap((entry) => files(join(path, entry.name)))
}

/**
 * "tmux" and a version, followed by a floor phrase ("or newer", "and later",
 * "+", "through Y") or led by one (">=", "at least", "also supports").
 * Emphasis marks may sit between the words.
 */
const MINIMUM = new RegExp(
  String.raw`(?:(?<least>\bat\s+least\s+)|(?<also>\balso\s+supports\s+))?\btmux\s+[*_\x60]*(?:version\s+)?(?<ge>(?:>=|≥)\s*)?` +
  String.raw`(?<version>\d+\.\d+[a-z]?)[*_\x60]*` +
  String.raw`(?<tail>\s+(?:or|and)\s+(?:newer|later|higher|greater|above)\b|\+|\s+through\s+\d)?`,
  'gi',
)

/**
 * The words before a version that make it a fact about tmux: what a release
 * added or dated ("added on", "present in", "since"), or a format field
 * ("`pane_dead_signal` on"). "runs on" and "works on" are promises.
 */
const FACT_LEAD = /(?:\b(?:added|introduced|present|arrived|appears?|appeared|exists?)\s+(?:on|in|with|since)|\bsince|\x60[a-z]+(?:_[a-z]+)+\x60\s+on)\s+$/i

function scan(text: string): { version: string, index: number }[] {
  const found = []
  for (const match of text.matchAll(MINIMUM)) {
    const { least, also, ge, version, tail } = match.groups!
    if (!(least || also || ge || tail)) continue
    if (FACT_LEAD.test(text.slice(Math.max(0, match.index - 40), match.index))) continue
    found.push({ version, index: match.index })
  }
  return [...found, ...tableMinimums(text)].sort((a, b) => a.index - b.index)
}

/** The first version in each cell below a Markdown table header cell that reads "Minimum tmux". */
function tableMinimums(text: string): { version: string, index: number }[] {
  const found = []
  let column = -1
  let offset = 0
  for (const line of text.split('\n')) {
    const cells = /^\s*\|/.test(line) ? line.split('|').slice(1, -1) : undefined
    if (!cells) column = -1
    else if (column < 0) column = cells.findIndex((cell) => /^\s*minimum tmux\s*$/i.test(cell))
    else if (cells[column] !== undefined) {
      const version = /\d+\.\d+[a-z]?/.exec(cells[column])?.[0]
      const start = cells.slice(0, column).reduce((at, cell) => at + cell.length + 1, line.indexOf('|') + 1)
      if (version) found.push({ version, index: offset + start + cells[column].indexOf(version) })
    }
    offset += line.length + 1
  }
  return found
}

/** A minimum promise: the versions that pass the phrasing and fact rules above. */
export function minimums(text: string): string[] {
  return scan(text).map((found) => found.version)
}

/**
 * What uv installs on Python 3.10, where no libtmux after 0.62.0 resolves:
 * libtmux 0.62.0, whose TMUX_MIN_VERSION is 3.2a, for libtmux-mcp 0.1.0a22
 * and with tmuxp 1.76.0.
 */
const PYTHON_310 = { tmux: '3.2a', libtmux: '`libtmux` 0.62.0', tmuxp: 'tmuxp 1.76.0' }

/**
 * The floor each row of the support guide's "Minimum by port" list states,
 * and for a row with a Python 3.10 alternative, that floor and what uv
 * installs there.
 */
const GUIDE_FLOORS: GuideFloor[] = [
  { row: 'Python (`libtmux`)', floor: FLOOR },
  { row: '`libtmux-mcp`', floor: FLOOR, python310: PYTHON_310.tmux, installs: PYTHON_310.libtmux },
  { row: 'tmuxp', floor: FLOOR, python310: PYTHON_310.tmux, installs: `${PYTHON_310.tmuxp} with ${PYTHON_310.libtmux}` },
  { row: 'Elixir', floor: '3.3' },
  { row: 'Every other port, with its MCP server and workspace builder', floor: FLOOR },
]

interface GuideFloor { row: string, floor: string, python310?: string, installs?: string }

/** Each bullet of a "Minimum by port" list: its label, its floors and what uv installs on Python 3.10. */
function guideFloors(section: string): GuideFloor[] {
  return section.split('\n- ').slice(1).map((bullet) => {
    const text = bullet.replace(/\s+/g, ' ')
    const found = /^(.+?): tmux (\d+\.\d+[a-z]?)(?:, or tmux (\d+\.\d+[a-z]?) on Python 3\.10(?:, where uv installs (.+?)(?=\.(?: |$)))?)?[.,]/.exec(text)
    if (!found) return { row: text, floor: '' }
    return { row: found[1], floor: found[2], python310: found[3], installs: found[4] }
  })
}

const GUIDE = 'site/src/content/docs/guides/tmux-support.md'
const EXCEPTIONS = ['no exceptions', 'one exception', 'two exceptions', 'three exceptions']
/** The libtmux revision the Python Core example installs, which the guide's libtmux links name. */
const PY_REVISION: string = JSON.parse(readFileSync(join(ROOT, 'site/src/data/home-examples.json'), 'utf8')).py.sourceRevision

/**
 * What a support guide's text gets wrong about floors. Its list must give
 * each row's expected floors and Python 3.10 install. Its opening paragraph
 * states no version but the core floor, apart from Python releases, and
 * names each exception the list gives. `has_minimum_version` compares with
 * Python's floor, and each libtmux source link names the revision the
 * Python pages install.
 */
function guideProblems(guide: string): string[] {
  const problems: string[] = []
  const rows = guideFloors(guide.slice(guide.indexOf('## Minimum by port'), guide.indexOf('## The core minimum')))
  if (rows.length !== GUIDE_FLOORS.length) problems.push(`list: ${rows.length} rows, expected ${GUIDE_FLOORS.length}`)
  GUIDE_FLOORS.forEach((expected, index) => {
    for (const key of ['row', 'floor', 'python310', 'installs'] as const) {
      const found = rows[index]?.[key]
      if (found !== expected[key]) problems.push(`list: ${expected.row} ${key} is ${found ?? 'missing'}, expected ${expected[key] ?? 'none'}`)
    }
  })

  const body = guide.slice(guide.indexOf('\n---\n', 3) + 5).trim()
  const opening = body.slice(0, body.indexOf('\n\n')).replace(/\s+/g, ' ')
  const stated = [...opening.matchAll(/(?<!Python )\b\d+\.\d+[a-z]?\b/g)].map((found) => found[0])
  if (!stated.includes(FLOOR)) problems.push(`opening: does not state ${FLOOR}`)
  for (const version of stated.filter((found) => found !== FLOOR)) problems.push(`opening: states ${version}`)
  const other = GUIDE_FLOORS.filter((entry) => entry.floor !== FLOOR).map((entry) => entry.row)
  const python310 = GUIDE_FLOORS.filter((entry) => entry.python310).map((entry) => entry.row)
  const count = EXCEPTIONS[other.length + (python310.length ? 1 : 0)]
  if (!opening.includes(count)) problems.push(`opening: does not say "${count}"`)
  for (const row of [...other, ...python310]) if (!opening.includes(row)) problems.push(`opening: does not name ${row}`)
  if (python310.length && !opening.includes('on Python 3.10')) problems.push('opening: does not name Python 3.10')

  const python = GUIDE_FLOORS.find((entry) => entry.row === 'Python (`libtmux`)')?.floor
  const helper = /`has_minimum_version`[\s\S]*?reports with (\d+\.\d+[a-z]?)/.exec(guide)?.[1]
  if (helper !== python) problems.push(`has_minimum_version: compares with ${helper ?? 'nothing'}, expected ${python}`)
  const links = [...guide.matchAll(/github\.com\/tmux-python\/libtmux\/blob\/([^/]+)\//g)].map((found) => found[1])
  if (!links.length) problems.push('links: no libtmux source link')
  for (const revision of links.filter((found) => found !== PY_REVISION)) {
    problems.push(`links: libtmux at ${revision}, expected ${PY_REVISION}`)
  }
  return problems
}

interface Floor { path: string, version: string, near?: RegExp, at?: RegExp, within?: string }
interface Statement { path: string, version: string, context: string, before?: string, owner?: string }

/** The paragraph around an index in Markdown, otherwise its line. */
function around(path: string, text: string, index: number): string {
  const separator = /\.mdx?$/.test(path) ? '\n\n' : '\n'
  const before = text.lastIndexOf(separator, index)
  const after = text.indexOf(separator, index)
  return text.slice(before < 0 ? 0 : before + separator.length, after < 0 ? text.length : after)
}

/** The top-level key of the JSON object around an index, such as "fsharp". */
function ownerOf(path: string, text: string, index: number): string | undefined {
  if (!path.endsWith('.json')) return undefined
  return [...text.slice(0, index).matchAll(/^ {2}"([^"]+)": \{$/gm)].at(-1)?.[1]
}

export function statementsIn(path: string, text: string): Statement[] {
  return scan(text).map(({ version, index }) => ({
    path, version, context: around(path, text, index),
    before: text.slice(Math.max(0, index - 60), index), owner: ownerOf(path, text, index),
  }))
}

/** Statements that disagree with their floor, then entries that excuse or require nothing. */
export function mismatches(statements: Statement[], ports: Floor[], others: Floor[]): string[] {
  const covers = (entry: Floor, statement: Statement) =>
    statement.version === entry.version && statement.path.startsWith(entry.path) &&
    (entry.near?.test(statement.context) ?? true) &&
    (entry.at?.test(statement.before ?? '') ?? true) &&
    (entry.within === undefined || entry.within === statement.owner)
  const expected = (statement: Statement) =>
    ports.find((port) => statement.path.startsWith(port.path))?.version ?? FLOOR
  const wrong = statements
    .filter((statement) => statement.version !== expected(statement) && !others.some((entry) => covers(entry, statement)))
    .map((statement) => `${statement.path}: tmux ${statement.version}, expected ${expected(statement)}`)
  const unused = [...ports, ...others]
    .filter((entry) => !statements.some((statement) => covers(entry, statement)))
    .map((entry) => `stale entry: ${entry.path} names tmux ${entry.version}${entry.near ? ` near ${entry.near}` : ''}${entry.at ? ` at ${entry.at}` : ''}${entry.within ? ` within ${entry.within}` : ''}, which no statement there states`)
  return [...wrong, ...unused]
}

const statement = (path: string, version: string, context = ''): Statement => ({ path, version, context })

describe('tmux minimum statements', () => {
  it('recognizes each phrasing of a minimum', () => {
    expect(minimums('Use tmux 3.2a or newer.')).toEqual(['3.2a'])
    expect(minimums('Use tmux 3.2\nor newer.')).toEqual(['3.2'])
    expect(minimums('Use tmux 3.2a through 3.7c.')).toEqual(['3.2a'])
    expect(minimums('tmux 3.2a+ is a target')).toEqual(['3.2a'])
    expect(minimums('The example ran on tmux 3.2a and 3.7c.')).toEqual([])
    expect(minimums('Use **tmux 3.2a** or later.')).toEqual(['3.2a'])
    expect(minimums('Needs tmux version 3.2a or newer.')).toEqual(['3.2a'])
  })

  it('recognizes a minimum that "on" or a comparison would hide', () => {
    expect(minimums('It runs on tmux 3.2a or newer.')).toEqual(['3.2a'])
    expect(minimums('It works on tmux 3.2a and later.')).toEqual(['3.2a'])
    expect(minimums('It supports tmux 3.2a and newer.')).toEqual(['3.2a'])
    expect(minimums('It supports tmux 3.2a or later.')).toEqual(['3.2a'])
    expect(minimums('It needs tmux >= 3.2a.')).toEqual(['3.2a'])
    expect(minimums('Ensure you have tmux **>= 3.2**.')).toEqual(['3.2'])
    expect(minimums('It needs at least tmux 3.2a.')).toEqual(['3.2a'])
    expect(minimums('It needs at least tmux 3.2a or newer.')).toEqual(['3.2a'])
    expect(minimums('libtmux 0.62.0, which also\nsupports tmux 3.2a.')).toEqual(['3.2a'])
  })

  it('leaves facts about tmux alone', () => {
    expect(minimums('A field present on tmux 3.3 or\nnewer is optional.')).toEqual([])
    expect(minimums('Hooks were added on tmux 3.4 or newer.')).toEqual([])
    expect(minimums('Available since tmux 3.2a and later, the hook fires.')).toEqual([])
    expect(minimums('Read `pane_dead_signal` on tmux 3.3 or\nnewer.')).toEqual([])
    expect(minimums('The flag appears in tmux 3.2a and newer.')).toEqual([])
    expect(minimums('Use tmux 3.2a for the manual.')).toEqual([])
  })

  it('names the floor of its port everywhere a minimum is stated', () => {
    const statements: Statement[] = []
    for (const path of RANGES.flatMap(files)) {
      if (!/\.(md|mdx|json|ts)$/.test(path) || path.includes('/_staged/')) continue
      statements.push(...statementsIn(path, readFileSync(join(ROOT, path), 'utf8')))
    }
    expect(statements.length).toBeGreaterThan(50)
    expect(statements.some((found) => found.path.endsWith('guides/tmux-support.md'))).toBe(true)
    expect(mismatches(statements, PORT_FLOORS, OTHER_FLOORS)).toEqual([])
  })

  it('states each floor in the support guide where it belongs', () => {
    expect(guideProblems(readFileSync(join(ROOT, GUIDE), 'utf8'))).toEqual([])
    const listed = GUIDE_FLOORS.flatMap((entry) => [entry.floor, entry.python310 ?? FLOOR])
    for (const port of PORT_FLOORS) expect(listed).toContain(port.version)
  })

  it('fails a support guide that states another floor', () => {
    const link = `https://github.com/tmux-python/libtmux/blob/${PY_REVISION}/src/libtmux/common.py`
    const sample = [
      '---', 'title: tmux support', '---', '',
      'No port requires a tmux newer than 3.3a. They need 3.3a or newer. The list',
      'gives two exceptions: Elixir, and on Python 3.10, `libtmux-mcp` and tmuxp.', '',
      '## Minimum by port', '',
      `- Python (\`libtmux\`): tmux 3.3a, its [\`TMUX_MIN_VERSION\`](${link}#L43).`,
      '- `libtmux-mcp`: tmux 3.3a, or tmux 3.2a on Python 3.10, where uv installs',
      '  `libtmux` 0.62.0. Its own README says 3.2a.',
      '- tmuxp: tmux 3.3a, or tmux 3.2a on Python 3.10, where uv installs tmuxp',
      '  1.76.0 with `libtmux` 0.62.0.',
      '- Elixir: tmux 3.3.',
      '- Every other port, with its MCP server and workspace builder: tmux 3.3a.', '',
      '## The core minimum', '',
      `Its [\`has_minimum_version\`](${link}#L871) helper compares the version that`,
      'the `tmux` executable reports with 3.3a.', '',
    ].join('\n')
    expect(guideProblems(sample)).toEqual([])
    const other = 'Every other port, with its MCP server and workspace builder'
    const old = '9fdd083a8181a827889337b63cd4e6daea661a8c'
    const wrong: [string, string, string[]][] = [
      ['builder: tmux 3.3a.', 'builder: tmux 3.2a.', [`list: ${other} floor is 3.2a, expected 3.3a`]],
      ['Elixir: tmux 3.3.', 'Elixir: tmux 3.3a.', ['list: Elixir floor is 3.3a, expected 3.3']],
      ['(`libtmux`): tmux 3.3a,', '(`libtmux`): tmux 3.3,', ['list: Python (`libtmux`) floor is 3.3, expected 3.3a']],
      ['tmuxp: tmux 3.3a, or tmux 3.2a', 'tmuxp: tmux 3.2a, or tmux 3.3a', [
        'list: tmuxp floor is 3.2a, expected 3.3a', 'list: tmuxp python310 is 3.3a, expected 3.2a',
      ]],
      ['need 3.3a or newer', 'need 3.2a or newer', ['opening: states 3.2a']],
      ['newer than 3.3a.', 'newer than 3.3a. Elixir accepts 3.2a.', ['opening: states 3.2a']],
      ['on Python 3.10, `libtmux-mcp`', 'on Python 3.10, which floors at 3.3, `libtmux-mcp`', ['opening: states 3.3']],
      ['uv installs\n  `libtmux` 0.62.0.', 'uv installs\n  `libtmux` 0.70.0.', [
        'list: `libtmux-mcp` installs is `libtmux` 0.70.0, expected `libtmux` 0.62.0',
      ]],
      ['tmuxp\n  1.76.0 with', 'tmuxp\n  1.84.0 with', [
        'list: tmuxp installs is tmuxp 1.84.0 with `libtmux` 0.62.0, expected tmuxp 1.76.0 with `libtmux` 0.62.0',
      ]],
      [`${PY_REVISION}/src/libtmux/common.py#L43`, `${old}/src/libtmux/common.py#L29`, [
        `links: libtmux at ${old}, expected ${PY_REVISION}`,
      ]],
      ['reports with 3.3a.', 'reports with 3.2a.', ['has_minimum_version: compares with 3.2a, expected 3.3a']],
      ['(`libtmux`): tmux 3.3a, its', '(`libtmux`): tmux 3.3a, or tmux 3.2a on Python 3.10, its', [
        'list: Python (`libtmux`) python310 is 3.2a, expected none',
      ]],
      [', where uv installs\n  `libtmux` 0.62.0.', '.', [
        'list: `libtmux-mcp` installs is missing, expected `libtmux` 0.62.0',
      ]],
      ['gives two exceptions', 'gives exceptions', ['opening: does not say "two exceptions"']],
    ]
    for (const [from, to, problems] of wrong) {
      expect(sample.split(from)).toHaveLength(2)
      expect(guideProblems(sample.replace(from, to)), to).toEqual(problems)
    }
  })

  it('states what uv installs on Python 3.10 on each page that names it', () => {
    const pages = {
      'site/src/content/docs/ports/py/mcp/index.md': `the server with ${PYTHON_310.libtmux}`,
      'site/src/content/docs/ports/py/mcp/guides.md': `the server with ${PYTHON_310.libtmux}`,
      'site/src/content/docs/ports/py/workspace/guides.md': `${PYTHON_310.tmuxp} with ${PYTHON_310.libtmux}`,
      'site/src/content/docs/ports/py/workspace/reference/compatibility.md': `${PYTHON_310.tmuxp} with ${PYTHON_310.libtmux}`,
      'site/src/content/_workspace-shared/workspace/guides/installation.md': `${PYTHON_310.tmuxp} with ${PYTHON_310.libtmux}`,
    }
    const naming = RANGES.flatMap(files)
      .filter((path) => path.endsWith('.md') && /On Python 3\.10, uv installs/.test(readFileSync(join(ROOT, path), 'utf8').replace(/\s+/g, ' ')))
    expect(naming.sort()).toEqual(Object.keys(pages).sort())
    for (const [path, installs] of Object.entries(pages)) {
      const text = readFileSync(join(ROOT, path), 'utf8').replace(/\s+/g, ' ')
      expect(text.split('On Python 3.10,'), path).toHaveLength(2)
      expect(text, path).toContain(`On Python 3.10, uv installs ${installs}, which also supports tmux ${PYTHON_310.tmux}.`)
    }
  })

  it('fails a wrong floor, a port page on the core floor and an entry that matches nothing', () => {
    const ports = [{ path: 'a/', version: '3.2a' }]
    const others = [{ path: 'm.md', version: '3.3' }]
    const clean = [
      statement('a/b.md', '3.2a'),
      statement('c.md', FLOOR),
      statement('m.md', '3.3'),
    ]
    expect(mismatches(clean, ports, others)).toEqual([])
    expect(mismatches([...clean, statement('c.md', '3.2a')], ports, others)).toEqual([
      'c.md: tmux 3.2a, expected 3.3a',
    ])
    expect(mismatches([...clean, statement('a/d.md', FLOOR)], ports, others)).toEqual([
      'a/d.md: tmux 3.3a, expected 3.2a',
    ])
    expect(mismatches(clean.slice(1), ports, others)).toEqual([
      'stale entry: a/ names tmux 3.2a, which no statement there states',
    ])
    expect(mismatches(clean.slice(0, 2), ports, others)).toEqual([
      'stale entry: m.md names tmux 3.3, which no statement there states',
    ])
  })

  it.each([
    'tmux {v} or newer',
    'tmux {v} or later',
    'tmux {v} and newer',
    'tmux {v} and later',
    'tmux {v}+',
    'tmux {v} through 3.7c',
    'tmux >= {v}',
    'at least tmux {v}',
    'also supports tmux {v}',
    'runs on tmux {v} or newer',
    'works on tmux {v} and later',
  ])('fails a wrong floor phrased "%s" beside a clean control', (phrase) => {
    const page = (version: string) => statementsIn('c.md', `Note: ${phrase.replace('{v}', version)}.`)
    expect(mismatches(page(FLOOR), [], [])).toEqual([])
    expect(mismatches(page('3.2a'), [], [])).toEqual(['c.md: tmux 3.2a, expected 3.3a'])
  })

  it('passes a version in a fact about tmux whatever its value', () => {
    const facts = [
      'A field present on tmux 3.2a or newer is optional.',
      'Hooks were added on tmux 3.2a or newer.',
      'Since tmux 3.2a and later, the hook fires.',
    ]
    for (const fact of facts) expect(mismatches(statementsIn('c.md', fact), [], [])).toEqual([])
  })

  it('limits an exemption to the statement it names', () => {
    const others = [{ path: 'm.json', version: '3.3', near: /Elixir/ }]
    const elixir = '{ "elixir": "Elixir 1.20 and tmux 3.3 or newer" }'
    const go = '{ "go": "Go 1.26 and tmux 3.3 or newer" }'
    expect(mismatches(statementsIn('m.json', elixir), [], others)).toEqual([])
    expect(mismatches(statementsIn('m.json', `${elixir}\n${go}`), [], others)).toEqual([
      'm.json: tmux 3.3, expected 3.3a',
    ])
    expect(mismatches(statementsIn('m.json', go), [], others)).toEqual([
      'm.json: tmux 3.3, expected 3.3a',
      'stale entry: m.json names tmux 3.3 near /Elixir/, which no statement there states',
    ])
    const paragraphs = 'The Elixir port needs tmux 3.3 or newer.\n\nThe Go port needs tmux 3.3 or newer.'
    expect(mismatches(statementsIn('m.md', paragraphs), [], [{ path: 'm.md', version: '3.3', near: /Elixir/ }])).toEqual([
      'm.md: tmux 3.3, expected 3.3a',
    ])
  })

  it('limits an "at" exemption to the sentence it names', () => {
    const others = [{ path: 'm.md', version: '3.2a', at: /`libtmux`\s+0\.62\.0,\s+which\s+$/ }]
    const sentence = 'On Python 3.10, uv installs `libtmux` 0.62.0, which also\nsupports tmux 3.2a.'
    expect(mismatches(statementsIn('m.md', sentence), [], others)).toEqual([])
    expect(mismatches(statementsIn('m.md', `It needs tmux 3.2a or newer. ${sentence}`), [], others)).toEqual([
      'm.md: tmux 3.2a, expected 3.3a',
    ])
    expect(mismatches(statementsIn('m.md', `${sentence} tmuxp 1.84.0 runs on tmux 3.2a or newer too.`), [], others)).toEqual([
      'm.md: tmux 3.2a, expected 3.3a',
    ])
  })

  it('reads the "Minimum tmux" column of a Markdown table', () => {
    const table = (cells: string[]) => [
      '| Feature | Minimum tmux | Notes |', '|---|---|---|', ...cells.map((cell) => `| Row | ${cell} | n |`),
    ].join('\n')
    expect(minimums(table(['3.3a+', '3.5+', '3.2a or later', '>= 3.2a', 'see above']))).toEqual(['3.3a', '3.5', '3.2a', '3.2a'])
    expect(mismatches(statementsIn('m.md', table(['3.2a or later', '>= 3.2a'])), [], [])).toEqual([
      'm.md: tmux 3.2a, expected 3.3a', 'm.md: tmux 3.2a, expected 3.3a',
    ])
    expect(minimums('| Feature | Added in |\n|---|---|\n| Row | 3.5+ |')).toEqual([])
    const others = [{ path: 'm.md', version: '3.5', at: /`pane-title-changed` hook \|\s*$/ }]
    const page = (hook: string) => `| Feature | Minimum tmux |\n|---|---|\n| All features | 3.3a+ |\n| ${hook} | 3.5+ |\n`
    expect(mismatches(statementsIn('m.md', page('`pane-title-changed` hook')), [], others)).toEqual([])
    expect(mismatches(statementsIn('m.md', page('`command-error` hook')), [], others)).toEqual([
      'm.md: tmux 3.5, expected 3.3a',
      'stale entry: m.md names tmux 3.5 at /`pane-title-changed` hook \\|\\s*$/, which no statement there states',
    ])
  })

  it('limits a JSON exemption to the object that holds the statement', () => {
    const others = [{ path: 'm.json', version: '3.4', within: 'fsharp' }]
    const object = (port: string) => `  "${port}": {\n    "prerequisites": "tmux 3.4 or newer on Linux/macOS"\n  }`
    const document = (...ports: string[]) => `{\n${ports.map(object).join(',\n')}\n}\n`
    expect(mismatches(statementsIn('m.json', document('fsharp')), [], others)).toEqual([])
    expect(mismatches(statementsIn('m.json', document('csharp', 'fsharp')), [], others)).toEqual([
      'm.json: tmux 3.4, expected 3.3a',
    ])
    expect(mismatches(statementsIn('m.json', document('csharp')), [], others)).toEqual([
      'm.json: tmux 3.4, expected 3.3a',
      'stale entry: m.json names tmux 3.4 within fsharp, which no statement there states',
    ])
  })

  /** One file against the floors that cover it, so other files' entries are not stale. */
  const checkFile = (path: string, text: string) => mismatches(
    statementsIn(path, text),
    PORT_FLOORS.filter((port) => path.startsWith(port.path)),
    OTHER_FLOORS.filter((entry) => path.startsWith(entry.path)),
  )

  it('flags a raised floor in either .NET homepage entry', () => {
    const path = 'site/src/data/home-examples.json'
    const text = readFileSync(join(ROOT, path), 'utf8')
    expect(checkFile(path, text)).toEqual([])
    // Both entries read the same, so each probe edits one entry by its key.
    const examples = JSON.parse(text) as Record<string, { prerequisites: string }>
    expect(`${JSON.stringify(examples, null, 2)}\n`, 'each probe re-serializes home-examples.json, so the file must round-trip unchanged for the probe to differ only in the floor').toBe(text)
    for (const port of ['csharp', 'fsharp']) {
      expect(examples[port]!.prerequisites, port).toContain('tmux 3.3a or newer on Linux/macOS')
      const raised = structuredClone(examples)
      raised[port]!.prerequisites = raised[port]!.prerequisites.replace('tmux 3.3a', 'tmux 3.4')
      expect(checkFile(path, `${JSON.stringify(raised, null, 2)}\n`), port).toEqual([
        `${path}: tmux 3.4, expected 3.3a`,
      ])
    }
  })

  it('limits the C# run-command exemption to its run_shell_command paragraph', () => {
    const path = 'site/src/content/docs/ports/csharp/mcp/examples/run-command.md'
    const text = readFileSync(join(ROOT, path), 'utf8')
    expect(checkFile(path, text)).toEqual([])
    const elsewhere = `${text}\nThe server must be tmux 3.4 or newer.\n`
    expect(checkFile(path, elsewhere)).toEqual([
      `${path}: tmux 3.4, expected 3.3a`,
    ])
    const wrong = text.replace('tmux 3.4 or newer', 'tmux 3.3a or newer')
    expect(checkFile(path, wrong)).toEqual([
      `stale entry: ${path} names tmux 3.4 near /run_shell_command/, which no statement there states`,
    ])
  })
})
