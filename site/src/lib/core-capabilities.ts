/**
 * The Core Library capability showcase: what the library does, each shown by
 * a complete program the port's own CI executes.
 *
 * `data/core-capabilities.json` records, per port and capability, the file, the
 * workflow command that runs it and the evidence
 * that its exit status or expected output is checked. `validateCapability`
 * refuses an entry without that evidence, and `test/core-capabilities.test.ts`
 * reads every claim back from the revision-bound example cache. A capability a
 * port has no executed example for has no entry and is not offered.
 */

// gen-example-sources.mjs imports this module with bare Node; local imports need `.ts`.
import { createHash } from 'node:crypto'
import MATRIX_PROOFS from '../data/core-example-matrices.json' with { type: 'json' }
import TMUX from '../data/tmux-capabilities.json' with { type: 'json' }
import { withoutLiterals } from './example-syntax.ts'
import { stripBuildMarkers } from './example-excerpt.ts'
import { exampleSourceKey as capabilityCacheKey, type CachedSource } from './example-source.ts'
import { workflowRuns, type LandingCi } from './port-landing.ts'

/** The showcase's capabilities, in the order a reader sees them. */
export const CAPABILITIES = [
  { id: 'typed-graph', label: 'Navigate a session' },
  { id: 'watch', label: 'Watch for changes' },
  { id: 'send-keys', label: 'Send keys' },
  { id: 'run-applications', label: 'Run applications' },
  { id: 'rename-windows', label: 'Rename windows' },
  { id: 'create-windows', label: 'Create windows' },
  { id: 'move-windows', label: 'Move windows' },
  { id: 'set-layouts', label: 'Set layouts' },
  { id: 'typed-values', label: 'Validate tmux IDs, dimensions and releases' },
] as const
export type CapabilityId = (typeof CAPABILITIES)[number]['id']

/**
 * A path or text an evidence item states once, or as a list of alternatives
 * for a repository whose layout changed. The docs repository checks its data
 * at the revision its API model pins, and a port's own docs build checks it at
 * the port's trunk, so one entry must hold at both.
 */
export type Alternatives = string | readonly string[]

export const alternatives = (value: Alternatives): readonly string[] => (typeof value === 'string' ? [value] : value)

/** One thing the port's tests assert or its runner does with the result. */
export interface ExitEvidence {
  /**
   * A file in the port repository, cached with the example sources. A list
   * names the paths one file has had, newest first. The revision holds one of
   * them, the first that exists there, and the cache keeps only that one.
   */
  file: Alternatives
  /** Text the file holds; the check that the program or test fails when the result is wrong. A list is any one of its texts. */
  contains: Alternatives
}

/** The events the showcase can claim a step runs on. */
const CLAIMABLE = ['pull_request', 'push'] as const
type ClaimedEvent = (typeof CLAIMABLE)[number]

type MatrixCell = Readonly<Record<string, string>>
/** A cell as the plan wrote it. A list value, such as a group's modules, holds one item per run. */
type MatrixRow = Readonly<Record<string, string | readonly string[]>>
type MatrixEvents = Readonly<Partial<Record<ClaimedEvent, readonly MatrixRow[]>>>

/** The cells a port's CI planned at one revision, written by gen-example-sources.mjs, which runs the plan. */
interface MatrixProof {
  revision: string
  workflow: string
  events: MatrixEvents
}

const matrixProofs: Readonly<Record<string, MatrixProof | undefined>> = MATRIX_PROOFS

export interface CapabilityEntry {
  /** Program paths, newest first; the selected source revision supplies one. */
  file: Alternatives
  lang: string
  /**
   * The only revision the entry is shown at. A port that published before its
   * plan ran with the build still names one; an entry without it is checked at
   * whatever revision the docs are built from.
   */
  revision?: string
  /** The program's setup instructions at the same revision. */
  setup?: string
  /** Excerpt anchors. A showcase entry is a whole program, so a recorded anchor is refused. */
  from?: string
  to?: string
  more?: readonly unknown[]
  ci: LandingCi & {
    /** The workflow job's key. */
    job: string
    /** The step's name, absent when the step has none. */
    step?: string
    /** The step's working directory, absent for the repository root. */
    directory?: string
    /** What the caption names instead, when the directory is a template. */
    where?: string
    /**
     * The output of a job this one needs that gates it, such as `run_cells`
     * for `needs.plan.outputs.run_cells == 'true'`, or the matrix output for
     * `needs.plan.outputs.test-groups != '[]'`. It is the only job-level
     * `if` the check accepts, and the plan job must publish it from a step.
     */
    planOutput?: string
    /**
     * The required job's planned matrix output and the cell that runs this
     * example. `axis` names the matrix key the output fills, such as `group`
     * for `group: ${{ fromJSON(needs.plan.outputs.test-groups) }}`; without it
     * the output is the whole matrix. Within an axis, a cell value matches a
     * list the plan wrote when the list holds it, and the step must then run
     * the command in that item's directory, which `where` names.
     */
    matrix?: { output: string; cell: MatrixCell; axis?: string }
    /**
     * The events the check proves the step runs on, when the job is gated on
     * what changed: `["push"]` for a job that a path filter or a plan can skip
     * on a pull request. The workflow must trigger on each with no path or
     * type filter, and the job's `if` must be true on each, read by
     * `gateHolds`. Without it, the job's only `if` may be a plan flag, and a
     * planned matrix must hold the cell on push and pull_request both.
     */
    events?: readonly ClaimedEvent[]
  }
  /** Why a wrong exit status or missing expected output fails the CI run. At least one. */
  checkedBy: readonly ExitEvidence[]
  /** The qualified tmux release (such as `3.8`) or minimum release (`3.8+`). */
  tmux?: string
  /** ID in the port's capability manifest when the program needs a gated feature. */
  requires?: string
}

export type CapabilityTable = Readonly<Record<string, Partial<Record<CapabilityId, CapabilityEntry>>>>

export { capabilityCacheKey }

/** Every file an entry relies on, as the paths it may have: the example, then what checks it. */
export function capabilityFiles(entry: CapabilityEntry): (readonly string[])[] {
  return [
    alternatives(entry.file),
    ...(entry.setup ? [[entry.setup]] : []),
    ...(entry.ci.matrix ? [[entry.ci.workflow]] : []),
    ...entry.checkedBy.map((item) => alternatives(item.file)),
  ]
}

export const capabilityApplies = (entry: CapabilityEntry, revision: string | undefined): boolean =>
  entry.revision === undefined || entry.revision === revision

/** Problems with an entry's record, empty when it states its evidence. */
export function validateCapability(entry: Partial<CapabilityEntry>): string[] {
  const problems: string[] = []
  const blank = (value: Alternatives | undefined) => value === undefined || alternatives(value).length === 0 || alternatives(value).some((text) => !text?.trim())
  if (blank(entry.file)) problems.push('names no file')
  if (entry.revision !== undefined && !/^[a-f0-9]{40}$/.test(entry.revision)) problems.push('names an invalid source revision')
  if (entry.setup !== undefined && !/^[\w.-]+(?:\/[\w.-]+)+\.md$/.test(entry.setup)) problems.push('names no setup guide')
  if (entry.ci?.matrix) {
    const { output, cell, axis } = entry.ci.matrix
    if (!/^[\w-]+$/.test(output) || (axis !== undefined && !/^[\w-]+$/.test(axis)) || !Object.keys(cell).length ||
        Object.entries(cell).some(([key, value]) => !/^[\w-]+$/.test(key) || !value.trim())) {
      problems.push('names no matrix cell')
    }
  }
  if (entry.from !== undefined || entry.to !== undefined || entry.more !== undefined) problems.push('quotes an excerpt; a showcase entry is a whole program')
  if (!/^\.github\/workflows\/[\w.-]+\.ya?ml$/.test(entry.ci?.workflow ?? '')) problems.push('names no workflow')
  if (!entry.ci?.command?.trim()) problems.push('names no CI command')
  if (!entry.ci?.job?.trim()) problems.push('names no CI job')
  if (!entry.checkedBy?.length) problems.push('records no evidence that the exit status or output is checked')
  for (const item of entry.checkedBy ?? []) if (blank(item.file) || blank(item.contains)) problems.push('records evidence with no file or text')
  if (entry.tmux !== undefined && !/^\d+\.\d+[a-z]?\+?$/.test(entry.tmux)) problems.push('expected an exact tmux release such as 3.8 or a minimum such as 3.8+')
  if (entry.ci?.planOutput !== undefined && !/^[A-Za-z_][\w-]*$/.test(entry.ci.planOutput)) problems.push('names a plan output that is not a workflow output name')
  const events = entry.ci?.events
  if (events !== undefined && (!events.includes('push') || new Set(events).size !== events.length || events.some((event) => !CLAIMABLE.includes(event)))) {
    problems.push('claims CI events other than push, or push and pull_request')
  }
  // A pull request's plan depends on the files it changes, so no plan made here speaks for it.
  if (entry.ci?.matrix && events?.join() !== 'push') problems.push('claims a planned matrix for events other than push')
  return problems
}

/** The most lines a whole program may run; the page shows the file in full. */
export const MAX_PROGRAM_LINES = 175

/** Inspect the Lua source shown on the page. Keep positions when blanking strings and comments. */
function luaProgramShape(source: string) {
  const code = withoutLiterals(source, 'lua')
  const bindings = [...source.matchAll(/^[ \t]*local[ \t]+([A-Za-z_]\w*)[ \t]*=[ \t]*require[ \t]*\(?[ \t]*["'](libtmux(?:\.[A-Za-z_]\w*)*|luv)["']/gm)]
    .filter((match) => code.slice(match.index, match.index + match[0].length).trim() !== '')
  const calls = code.matchAll(/\b([A-Za-z_]\w*)\.run\s*\(\s*(?:function\s*\(\s*[A-Za-z_]\w*\s*\)|([A-Za-z_]\w*)(?=\s*[),]))/g)
  const entry = [...calls].some((call) => {
    const before = code.slice(0, call.index)
    if (/[.:]\s*$/.test(before)) return false
    if (!bindings.some((binding) => binding[2] === 'libtmux.runtime.luv' && binding[1] === call[1] && binding.index < call.index)) return false
    const callback = call[2]
    return !callback || new RegExp(`^[ \\t]*local\\s+function\\s+${callback}\\s*\\(`, 'm').test(before)
  })
  return {
    imports: bindings.length > 0,
    entry,
    usesHelper: /\b(?:dofile|loadfile)\s*\(|\brequire\s*\(?\s*["'](?!(?:libtmux(?:\.[\w_]+)*|luv)["'])/.test(source),
    ownsServer: /\bruntime:with_server\(|\bruntime:start_server\([\s\S]*\w+:stop\(/.test(code),
  }
}

/**
 * What a reader needs to paste a program and build it: its imports and its
 * entry point, with no helper module of the repository. Empty when the file
 * qualifies. The completeness rule is per language; a language with no rule
 * here has no entry, so a new port must say what makes its program complete.
 * The hygiene rules (`hygieneProblems`) apply to every language.
 *
 * `content` is the text a reader sees. A port's own marker lines are removed
 * before display (`stripBuildMarkers`), so one that reaches this check is a
 * form that removal does not know.
 */
export function programProblems(lang: string, content: string): string[] {
  const rules: Record<string, { imports: RegExp; entry: RegExp; local?: RegExp }> = {
    elixir: {
      imports: /^[ \t]*(?:(?:alias|import|require) LibTmux\b|LibTmux\.Server\.with_owned\()/m,
      entry: /^(?:(?:LibTmux\.)?Server\.with_owned\(|[A-Z]\w*(?:\.[A-Z]\w*)*\.(?:main|run)\(|try do$)/m,
      local: /\bCode\.(?:require_file|eval_file|compile_file)\b(?:[ \t]*\(|[ \t]+\S)/,
    },
    ocaml: { imports: /^open Libtmux$/m, entry: /^let \(\) =/m, local: /open Example|#use/ },
    rust: { imports: /^use /m, entry: /^(?:async )?fn main\(|^(?:#\[[^\]]+\]\s*)+(?:async )?fn main\(/m },
    go: { imports: /^import[ (]/m, entry: /^func main\(\)/m },
    // A port may indent its require inside the begin block so excerpts of that block carry it.
    ruby: { imports: /^[ \t]*require ["']/m, entry: /^(?:begin\b|[A-Za-z_][\w:]*[.(]|[A-Za-z_]\w* = )/m, local: /require_relative|Example\./ },
    typescript: { imports: /^import /m, entry: /^(?:await |void |main\()|^(?:async )?function main\(/m },
  }
  const rule = rules[lang]
  const shape = lang === 'lua' ? luaProgramShape(content) : rule && {
    imports: rule.imports.test(content),
    entry: rule.entry.test(content),
    usesHelper: rule.local?.test(content),
    ownsServer: true,
  }
  const problems: string[] = []
  if (!shape) problems.push(`has no completeness rule for ${lang}`)
  else {
    if (!shape.imports) problems.push('has no import lines')
    if (!shape.entry) problems.push('has no entry point')
    if (shape.usesHelper) problems.push('uses a helper of the repository')
    if (!shape.ownsServer) problems.push('does not own a private server')
    if (content.trimEnd().split('\n').length > MAX_PROGRAM_LINES) problems.push(`runs past ${MAX_PROGRAM_LINES} lines`)
  }
  return [...new Set([...problems, ...hygieneProblems(content)])]
}

/**
 * Rules for text a reader copies, whatever its language: a program or setup
 * must not carry what only the port's repository has. Each rule names a form
 * that appears in a real program of this site's ports.
 */
const HYGIENE: readonly { problem: string, test: RegExp }[] = [
  {
    problem: 'shows a site-build marker',
    // The comment leaders of the ports' languages, then `docs:`, `region:`, `endregion`, `fsharp-snippet:` or `example: begin`, anywhere on a line; `#region` stands alone.
    test: /(?:\/\/|#|--|;|%|\/\*|\(\*)[ \t]*(?:docs:[\w-]+|region:[ \t]*\S|endregion\b|fsharp-snippet:|endfsharp-snippet\b|example:[ \t]*(?:begin|end)\b)|^[ \t]*#(?:end)?region\b/m,
  },
  { problem: 'reads a variable only the repository tests set', test: /\bLIBTMUX_TEST_\w+/ },
  {
    problem: 'uses a helper of the repository',
    // A repository-relative include, the helper of its tests, or the harness that runs an example.
    test: /\brequire_relative\b|\buse\s+lib\b|\bFindBin\b|\blibtmux::test(?:ing)?\b|["<]libtmux\/testing\/|\bExample\.(?:run|check|raises)\b|\b[A-Z]\w*Fixture\b/,
  },
  {
    problem: 'is test code of the repository',
    // A test server or fixture, and the declaration of a test in the ports' test frameworks.
    test: /\b(?:ScopedTmuxServer|TestServer)\b|\b(?:mcp_session|mcp_server)\b|@pytest\.|^[ \t]*(?:async )?def test_\w+|^[ \t]*@Test\b|^[ \t]*TEST(?:_F)?\(|#\[(?:tokio::)?test\]|\bfunc Test\w+\(\w+ \*testing\.T\)|^[ \t]*\[(?:Fact|Theory)\b|\bimport org\.junit\b/m,
  },
]

/** Problems with the text of a program a reader copies, empty when it carries nothing of the repository. */
export function hygieneProblems(content: string): string[] {
  return HYGIENE.filter(({ test }) => test.test(content)).map(({ problem }) => problem)
}

/**
 * Problems with the path of a file a program is quoted from. A test file of
 * the repository needs its harness, so a reader cannot run what it holds, even
 * where the quoted lines happen to name nothing of the harness.
 */
export function fileProblems(file: string): string[] {
  const test = /(?:^|\/)(?:tests?|__tests__)\/|(?:^|\/)test_[^/]+$|(?:_test|_spec|Tests?|\.test|\.spec)\.\w+$/
  return test.test(file) ? ['is a test file of the repository'] : []
}

/**
 * Problems with the setup commands shown beside a program. A published port
 * installs its library from the registry, so a command that clones or checks
 * out the library's repository is wrong there; for a port with nothing
 * published, that source install is the only one.
 */
export function setupProblems(commands: string, { published }: { published: boolean }): string[] {
  const problems = hygieneProblems(commands)
  if (published && /(?:^|&&|;|\|\||\()[ \t]*(?:\$ )?git\s+(?:-C\s+\S+\s+)?(?:clone|checkout|fetch)\b/m.test(commands)) {
    problems.push('clones or checks out the library of a published port; install it from the registry')
  }
  return problems
}

export interface ShownCapability {
  id: CapabilityId
  label: string
  /** The program a reader sees: the port's file without the comments its own tooling reads. */
  code: string
  /** The file as the port holds it at the revision. A recording is of this text, and its hash is taken over it. */
  source: string
  lang: string
  file: string
  repository: string
  revision: string
  sourceUrl: string
  setupUrl?: string
  ci: CapabilityEntry['ci']
  tmux?: string
}

type Cache = Readonly<Record<string, CachedSource | undefined>>

const manifests: Record<string, { revision: string, capabilities: { id: string, handling: string, since: string }[] }> = TMUX.ports

/** Why an evidence item fails against the example cache; empty when the file the revision has holds one of its texts. */
export function evidenceProblems(owner: string, item: ExitEvidence, cache: Cache): string[] {
  const files = alternatives(item.file)
  const found = files.map((file) => ({ file, cached: cache[capabilityCacheKey(owner, file)] })).find((candidate) => candidate.cached)
  if (!found) return [`none of ${files.join(', ')} is in the example cache; run node scripts/gen-example-sources.mjs`]
  const texts = alternatives(item.contains)
  return texts.some((text) => found.cached!.content.includes(text)) ? [] : [`${found.file} holds none of ${texts.map((text) => JSON.stringify(text)).join(' or ')}`]
}

function matrixProblems(owner: string, entry: CapabilityEntry, source: CachedSource, cache: Cache): string[] {
  const proof = matrixProofs[owner]
  if (!proof || proof.revision !== source.revision || proof.workflow !== entry.ci.workflow) {
    return [`has no plan of its CI at ${source.revision}; run node scripts/gen-example-sources.mjs with a clean checkout of it`]
  }
  const workflow = cache[capabilityCacheKey(owner, proof.workflow)]
  if (!workflow || workflow.revision !== source.revision || workflow.repository !== source.repository) return [`has no ${proof.workflow} at ${source.revision}`]
  if (!workflowStep(workflow.content, entry.ci, proof.events)) return [`names ${entry.ci.step ?? entry.ci.command}, which is not sure to run in the ${entry.ci.job} job its CI plans`]
  return entry.checkedBy.flatMap((item) => evidenceProblems(owner, item, cache))
}

/** The capabilities a port shows, in order. A missing cache or invalid example throws. */
export function portCapabilities(owner: string, table: CapabilityTable, cache: Cache, revision?: string): ShownCapability[] {
  return CAPABILITIES.flatMap(({ id, label }): ShownCapability[] => {
    const entry = table[owner]?.[id]
    if (!entry || !capabilityApplies(entry, revision)) return []
    const problems = validateCapability(entry)
    if (problems.length) throw new Error(`core-capabilities: ${owner}/${id} ${problems.join('; ')}`)
    const files = alternatives(entry.file)
    const file = files.find((candidate) => cache[capabilityCacheKey(owner, candidate)])
    if (file === undefined) throw new Error(`core-capabilities: none of ${files.join(', ')} is in the example cache; run node scripts/gen-example-sources.mjs`)
    const cached = cache[capabilityCacheKey(owner, file)]!
    const at = entry.revision ?? cached.revision
    if ((entry.revision || entry.ci.matrix) && capabilityFiles(entry).some((candidates) => {
      const input = candidates.map((candidate) => cache[capabilityCacheKey(owner, candidate)]).find(Boolean)
      return !input || input.repository !== cached.repository || input.revision !== at
    })) throw new Error(`core-capabilities: ${owner}/${id} is missing sources at ${at}`)
    if (entry.ci.matrix) {
      const problems = matrixProblems(owner, entry, cached, cache)
      if (problems.length) throw new Error(`core-capabilities: ${owner}/${id} ${problems.join('; ')}`)
    }
    const code = stripBuildMarkers(cached.content).replace(/\n$/, '')
    const incomplete = programProblems(entry.lang, code)
    if (incomplete.length) throw new Error(`core-capabilities: ${owner}/${id} ${incomplete.join('; ')}`)
    const manifest = manifests[owner]
    const gate = entry.requires && manifest?.revision === cached.revision
      ? manifest.capabilities.find((feature) => feature.id === entry.requires)
      : undefined
    const tmux = gate?.handling === 'refuse' ? `${gate.since}+` : entry.tmux
    return [{
      id, label, lang: entry.lang, file, ci: entry.ci,
      code, source: cached.content.replace(/\n$/, ''),
      repository: cached.repository, revision: cached.revision,
      sourceUrl: `https://github.com/${cached.repository}/blob/${cached.revision}/${file}`,
      ...(entry.setup ? { setupUrl: `https://github.com/${cached.repository}/blob/${cached.revision}/${entry.setup}` } : {}),
      ...(tmux ? { tmux } : {}),
    }]
  })
}

/**
 * Whether the workflow's job holds a step that matches: the step's name when it
 * has one, its working directory, and a `run` that holds the command. A command
 * that only appears in another step or job does not count.
 */
export function workflowStep(workflow: string, ci: CapabilityEntry['ci'], events?: MatrixEvents): boolean {
  const lines = workflow.replaceAll('\r', '').split('\n')
  const job = jobLines(lines, ci.job)
  if (!job) return false
  if (ci.events && !ci.events.every((event) => triggered(lines, event))) return false
  // A job that may not run, or may fail without failing the workflow, proves nothing.
  if (job.some((line) => mayNotRun(line) && !plannedRun(lines, job, line, ci) && !gateHolds(lines, job, line, ci))) return false
  // Only a condition's first line is read below.
  if (keyAt(job, 4, 'if')?.nested.some(isContent)) return false
  const planned = ci.matrix && plannedMatrixCell(lines, job, ci.job, ci.matrix, ci.events ?? CLAIMABLE, events)
  if (ci.matrix && !planned) return false
  // Each item of a planned list is a directory the step visits, which the caption names.
  if (planned && planned.each.some(({ value }) => ci.directory !== undefined || ci.where !== value)) return false
  const parsed = jobSteps(job)
  if (!parsed) return false
  const { indent, steps } = parsed
  return steps.some((step) => {
    const stepName = stepKey(indent, step, 'name')
    const directory = stepKey(indent, step, 'working-directory')
    return !mayNotRunStep(indent, step, planned ? planned.cell : undefined)
      && (ci.step === undefined || (stepName !== undefined && unquote(stepName) === ci.step))
      && (directory === undefined ? ci.directory === undefined : unquote(directory) === ci.directory)
      && runsCommand(step, ci.command)
      && (planned ? planned.each : []).every(({ axis, key }) => runsEach(step, axis, key, ci.command))
  })
}

const stripComment = (value: string) => value.replace(/\s+#.*$/, '')
const unquote = (value: string) => stripComment(value).trim().replace(/^(['"])(.*)\1$/, '$2')

/** A job-level line that lets the job skip or fail quietly: any `if`, and any `continue-on-error` but false. */
const mayNotRun = (line: string) => /^ {4}(?:if|continue-on-error):/.test(line)
  && !(/^ {4}continue-on-error:/.test(line) && unquote(line.replace(/^ {4}continue-on-error:/, '')) === 'false')

/** The lines under a top-level job's key, or undefined when the workflow has no such job. */
function jobLines(lines: string[], name: string): string[] | undefined {
  const start = lines.findIndex((line) => stripComment(line).trimEnd() === `  ${name}:`)
  if (start < 0) return undefined
  let end = lines.findIndex((line, index) => index > start && /^ {0,2}[^\s#]/.test(line))
  if (end < 0) end = lines.length
  return lines.slice(start + 1, end)
}

/** A job's steps, each as its lines, and the indent their `- ` starts at; undefined when the job has none. */
function jobSteps(job: string[]): { indent: string, steps: string[][] } | undefined {
  const first = job.findIndex((line) => /^\s*steps:\s*$/.test(line))
  if (first < 0) return undefined
  const rest = job.slice(first + 1)
  const end = rest.findIndex((line) => /^ {0,4}[^\s#-]/.test(line))
  const body = rest.slice(0, end < 0 ? undefined : end)
  const indent = /^(\s*)-\s/.exec(body.find((line) => /^\s*-\s/.test(line)) ?? '')?.[1]
  if (indent === undefined) return undefined
  const steps: string[][] = []
  for (const line of body) {
    if (line.startsWith(`${indent}- `)) steps.push([line])
    else if (steps.length) steps.at(-1)!.push(line)
  }
  return { indent, steps }
}

/** A key at a column of its lines, first in a `- ` item or not: the text on its line, and the lines nested under it. */
function keyAt(lines: string[], column: number, name: string): { text: string, nested: string[] } | undefined {
  const key = new RegExp(`^(?: {${column}}${column < 2 ? '' : `| {${column - 2}}- `})${name}:(?:\\s+(.*))?$`)
  const start = lines.findIndex((line) => key.test(line))
  if (start < 0) return undefined
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((line) => /\S/.test(line) && !/^\s*#/.test(line) && !line.startsWith(' '.repeat(column + 1)))
  return { text: key.exec(lines[start]!)![1]?.trim() ?? '', nested: rest.slice(0, end < 0 ? undefined : end) }
}

/** A key of the step itself, not one nested under `with:` or `env:`, with the lines its value continues on as one. */
function stepKey(indent: string, step: string[], name: string): string | undefined {
  const found = keyAt(step, indent.length + 2, name)
  return found && [found.text.replace(/^[|>][+-]?$/, ''), ...found.nested.filter(isContent)].map((line) => line.trim()).filter(Boolean).join(' ')
}

const isContent = (line: string) => /\S/.test(line) && !/^\s*#/.test(line)

/**
 * Whether a step may be skipped, or may fail without failing the job. It runs under a condition only when the planned
 * cell makes that true.
 */
function mayNotRunStep(indent: string, step: string[], cell?: MatrixCell): boolean {
  const tolerated = stepKey(indent, step, 'continue-on-error')
  if (tolerated !== undefined && unquote(tolerated) !== 'false') return true
  const condition = stepKey(indent, step, 'if')
  return condition !== undefined && evaluate(unquote(condition).replace(/^\$\{\{\s*|\s*\}\}$/g, ''), undefined, [], cell) !== true
}

/**
 * The jobs a job lists in `needs`: `needs: a`, a flow list `needs: [a, b]`, which may wrap onto
 * further lines up to its closing bracket, or a block list of `- a` lines. A comment names nothing.
 */
function neededJobs(job: string[]): string[] {
  const needs = job.findIndex((line) => /^ {4}needs:/.test(line))
  if (needs < 0) return []
  const first = stripComment(job[needs]!.replace(/^ {4}needs:/, ''))
  const after = job.slice(needs + 1)
  const wrapped = first.includes('[') && !first.includes(']')
  // A wrapped flow list ends with the line that closes it, a block list before its first line that is not an item.
  const stop = (found: number) => (found < 0 ? after.length : found)
  const items = wrapped
    ? after.slice(0, stop(after.findIndex((line) => stripComment(line).includes(']'))) + 1)
    : after.slice(0, stop(after.findIndex((line) => !/^ {6}- |^\s*(?:#|$)/.test(line))))
  return [first, ...items].map((line) => stripComment(line).replace(/^\s*-\s+/, '')).join(' ').split(/[\s,[\]]+/).filter(Boolean)
}

/** Whether a job runs whenever the workflow does: no `if`, no tolerated failure, and every job it needs the same. */
function alwaysRuns(lines: string[], name: string, path: ReadonlySet<string>): boolean {
  const body = path.has(name) ? undefined : jobLines(lines, name)
  return body !== undefined && !body.some(mayNotRun)
    && neededJobs(body).every((next) => alwaysRuns(lines, next, new Set([...path, name])))
}

/**
 * Whether a job-level `if` only asks the plan whether the workflow has cells
 * to run. The entry names the flag (`ci.planOutput`). The condition must be
 * `needs.<plan>.outputs.<flag> == 'true'`, where `<plan>` is a job this one
 * lists in `needs`, and that job must have no `needs`, `if` or
 * `continue-on-error` of its own and publish `<flag>` as
 * `${{ steps.<id>.outputs.<flag> }}` of a step that has no condition. A plan
 * that can be skipped, or whose flag is not read from a step, can leave the
 * job unrun. So can any other job it needs that has an `if`, is tolerated or
 * needs such a job. Any other condition proves nothing either.
 *
 * `needs.<plan>.outputs.<flag> != '[]'` is accepted only when `<flag>` is the
 * list the job's matrix reads from the same plan and the entry names it as
 * its matrix output. The matrix proof then shows a planned cell on each
 * event, so the list is not empty and the job runs.
 */
function plannedRun(lines: string[], job: string[], condition: string, ci: CapabilityEntry['ci']): boolean {
  const flag = ci.planOutput
  if (!flag || !/^[A-Za-z_][\w-]*$/.test(flag)) return false
  const match = /^ {4}if:\s*['"]?\$?\{?\{?\s*needs\.([\w-]+)\.outputs\.([\w-]+)\s*(==\s*'true'|!=\s*'\[\]')\s*\}?\}?['"]?$/.exec(stripComment(condition).trimEnd())
  if (!match || match[2] !== flag) return false
  if (match[3]!.startsWith('!=')) {
    const source = matrixSource(job, ci.matrix?.axis)
    if (ci.matrix?.output !== flag || !source || source.plan !== match[1] || source.output !== flag) return false
  }
  return publishesPlanOutput(lines, job, ci.job, match[1]!, flag)
}

const publishesPlanOutput = (lines: string[], job: string[], name: string, plan: string, flag: string): boolean =>
  planOutputStep(lines, job, name, plan, flag) !== undefined

/** The unconditional step of the plan job that writes `flag`, which that job publishes and this one waits for. */
function planOutputStep(lines: string[], job: string[], name: string, plan: string, flag: string): { planned: string[], indent: string, step: string[] } | undefined {
  const listed = neededJobs(job)
  if (!listed.includes(plan) || plan === name) return undefined
  if (!listed.filter((other) => other !== plan).every((other) => alwaysRuns(lines, other, new Set([name])))) return undefined
  const planned = jobLines(lines, plan)
  if (!planned || planned.some((line) => /^ {4}needs:/.test(line) || mayNotRun(line))) return undefined
  const outputs = planned.findIndex((line) => /^ {4}outputs:\s*$/.test(line))
  if (outputs < 0) return undefined
  const block = planned.slice(outputs + 1)
  const blockEnd = block.findIndex((line) => !/^ {6}\S/.test(line))
  const published = block.slice(0, blockEnd < 0 ? undefined : blockEnd)
    .map((line) => new RegExp(`^ {6}${flag}:\\s*(.+)$`).exec(stripComment(line))?.[1])
    .find((value) => value !== undefined)
  const stepId = published === undefined ? undefined : new RegExp(`^\\$\\{\\{\\s*steps\\.([\\w-]+)\\.outputs\\.${flag}\\s*\\}\\}$`).exec(unquote(published))?.[1]
  if (!stepId) return undefined
  const parsed = jobSteps(planned)
  const step = parsed?.steps.find((candidate) => {
    const id = stepKey(parsed.indent, candidate, 'id')
    return id !== undefined && unquote(id) === stepId && !mayNotRunStep(parsed.indent, candidate)
  })
  return step && { planned, indent: parsed!.indent, step }
}

/** Stops at a key, at a column of its lines, that is not one of these: it can change what runs, or how. */
function followOnly(lines: string[], column: number, names: readonly string[]): void {
  const keys = lines.filter((line, index) => isContent(line) && (index === 0 || /^ */.exec(line)![0].length === column))
  const other = keys.map((line) => line.slice(column)).filter((key) => !/^(?:- |---$)/.test(key)).map((key) => key.split(':')[0]!).find((name) => !names.includes(name))
  if (other !== undefined) throw new Error(`uses \`${other}\`, which this does not follow`)
}

/** A one-line YAML text whose value is as it is written; undefined for any other form. */
function scalar(text: string): string | undefined {
  const quoted = /^\s*(?:'((?:[^']|'')*)'|"([^"\\]*)")\s*(?:\s#.*)?$/.exec(text)
  if (quoted) return quoted[1]?.replaceAll("''", "'") ?? quoted[2]!
  const plain = stripComment(text).trim()
  // YAML reads 3.10 as the number 3.1, True as true and null as nothing.
  const respelled = plain !== '' && !Number.isNaN(Number(plain)) && String(Number(plain)) !== plain
    || /^(?:True|TRUE|False|FALSE|null|Null|NULL|~)$/.test(plain)
  return respelled || /^["'|>&*!%@`[{]/.test(plain) ? undefined : plain
}

/** The variables under an `env:` key at a column of its lines. */
function variables(lines: string[], column: number): Record<string, string> {
  const found = keyAt(lines, column, 'env')
  if (!found) return {}
  const written = found.nested.filter(isContent)
  const depth = /^ */.exec(written[0] ?? '')![0].length
  if (stripComment(` ${found.text}`).trim() || !written.length || written.some((line) => !new RegExp(`^ {${depth}}[A-Za-z_]\\w*:(?:\\s|$)`).test(line))) {
    throw new Error('writes `env` in a form this does not read')
  }
  return Object.fromEntries(written.map((line) => {
    const [, name, text] = /^\s*(\w+):(.*)$/.exec(line)!
    const value = scalar(text!)
    if (value === undefined) throw new Error(`writes ${name} in a form this does not read`)
    return [name!, value]
  }))
}

/** Text of a workflow on a push: nothing is dispatched and there is no pull request, so what they would give is empty. */
const onPush = (text: string, github: Readonly<Record<string, string>>) => text.replace(/\$\{\{\s*(.*?)\s*\}\}/g, (_, expression: string) => {
  const known = expression.startsWith('github.') ? github[expression.slice('github.'.length)] : undefined
  if (known !== undefined) return known
  if (/^(?:inputs|github\.event\.(?:inputs|pull_request))\.[\w.-]+$/.test(expression)) return ''
  throw new Error(`reads \${{ ${expression} }}`)
})

/**
 * The step that plans the matrix of the entry's job, as GitHub runs it on a push: its command, its environment and the
 * output the matrix reads. `github` holds the values of that context known here. What this cannot read, or cannot know, is refused by name: a plan made without it could hold
 * a job that GitHub leaves out.
 */
export function planStep(
  workflow: string, ci: CapabilityEntry['ci'], github: Readonly<Record<string, string>>,
): { run: string, env: Record<string, string>, output: string } {
  const lines = workflow.replaceAll('\r', '').split('\n')
  const job = jobLines(lines, ci.job)
  const source = job && matrixSource(job, ci.matrix?.axis)
  const found = source && planOutputStep(lines, job, ci.job, source.plan, source.output)
  if (!found) throw new Error(`no step that always runs plans the matrix of ${ci.job}`)
  try {
    const column = found.indent.length + 2
    followOnly(lines, 0, ['name', 'run-name', 'on', 'permissions', 'env', 'concurrency', 'jobs'])
    followOnly(found.planned, 4, ['name', 'runs-on', 'permissions', 'timeout-minutes', 'concurrency', 'continue-on-error', 'outputs', 'env', 'steps'])
    followOnly(found.step, column, ['name', 'id', 'if', 'continue-on-error', 'timeout-minutes', 'env', 'run'])
    if (found.planned.some((line) => isContent(line) && line.includes('GITHUB_ENV'))) throw new Error('is in a job that writes to GITHUB_ENV, which this does not follow')
    const command = keyAt(found.step, column, 'run')
    const block = command && /^\|[+-]?$/.test(stripComment(command.text))
    const depth = /^ */.exec(command?.nested.find((line) => /\S/.test(line)) ?? '')![0].length
    // A line further left than the block's first is outside it, and so a comment.
    const end = command?.nested.findIndex((line) => /\S/.test(line) && !line.startsWith(' '.repeat(depth))) ?? -1
    const run = block ? command.nested.slice(0, end < 0 ? undefined : end).map((line) => line.slice(depth).trimEnd()).join('\n').trimEnd()
      : command && !command.nested.some(isContent) ? scalar(command.text) : undefined
    if (!run) throw new Error('has no command that this reads')
    const env = { ...variables(lines, 0), ...variables(found.planned, 4), ...variables(found.step, column) }
    return {
      run: onPush(run, github), output: source.output,
      env: Object.fromEntries(Object.entries(env).map(([name, value]) => [name, onPush(value, github)])),
    }
  } catch (error) {
    throw new Error(`the step that plans the matrix of ${ci.job} ${(error as Error).message}`, { cause: error })
  }
}

/**
 * The plan output a job's matrix reads: `matrix: ${{ fromJSON(needs.<plan>.outputs.<output>) }}`,
 * or with an axis, `<axis>: ${{ fromJSON(...) }}` directly under `matrix:`. An `include` or
 * `exclude` beside an axis adds or drops cells the plan did not write, so it proves nothing.
 */
function matrixSource(job: string[], axis?: string): { plan: string, output: string } | undefined {
  const strategy = job.findIndex((line) => /^ {4}strategy:\s*$/.test(line))
  if (strategy < 0) return undefined
  const strategyBody = job.slice(strategy + 1)
  const end = strategyBody.findIndex((line) => /^ {0,4}[^\s#]/.test(line))
  let block = strategyBody.slice(0, end < 0 ? undefined : end).map(stripComment)
  if (axis !== undefined) {
    const start = block.findIndex((line) => /^ {6}matrix:\s*$/.test(line))
    if (start < 0) return undefined
    const rest = block.slice(start + 1)
    const stop = rest.findIndex((line) => line.trim() !== '' && !/^ {8}/.test(line))
    block = rest.slice(0, stop < 0 ? undefined : stop)
    if (block.some((line) => /^ {8}(?:include|exclude):/.test(line))) return undefined
  }
  const key = axis === undefined ? ' {6}matrix' : ` {8}${axis}`
  const read = new RegExp(`^${key}:\\s*\\$\\{\\{\\s*fromJSON\\(needs\\.([\\w-]+)\\.outputs\\.([\\w-]+)\\)\\s*\\}\\}\\s*$`)
  const source = block.map((line) => read.exec(line)).find(Boolean)
  return source ? { plan: source[1]!, output: source[2]! } : undefined
}

/**
 * A comparison on a matrix value is useful only with a cell the required
 * producer actually plans for every event the entry claims, push and
 * pull_request unless it names its own. `cell` is what a step condition may
 * test, absent for an axis, whose values sit under the axis key; `each` lists
 * the cell values found in a planned list.
 */
function plannedMatrixCell(
  lines: string[], job: string[], name: string, matrix: NonNullable<CapabilityEntry['ci']['matrix']>,
  claimed: readonly ClaimedEvent[], events?: MatrixEvents,
): { cell?: MatrixCell, each: { axis: string, key: string, value: string }[] } | undefined {
  const keys = Object.entries(matrix.cell)
  const source = matrixSource(job, matrix.axis)
  if (!keys.length || !source || source.output !== matrix.output || !publishesPlanOutput(lines, job, name, source.plan, source.output)) return undefined
  // Outside an axis a list is not a value a step condition can compare, so only a string matches.
  const holds = (found: string | readonly string[] | undefined, value: string) =>
    found === value || (matrix.axis !== undefined && Array.isArray(found) && found.includes(value))
  const covered = claimed.every((event) =>
    triggered(lines, event) && events?.[event]?.some((row) => keys.every(([key, value]) => holds(row[key], value))),
  )
  if (!covered) return undefined
  if (matrix.axis === undefined) return { cell: matrix.cell, each: [] }
  const axis = matrix.axis
  const listed = (key: string) => claimed.some((event) => events?.[event]?.some((row) => Array.isArray(row[key])))
  return { each: keys.filter(([key]) => listed(key)).map(([key, value]) => ({ axis, key, value })) }
}

/**
 * Whether the workflow runs on every `event` its trigger allows: the event is a key under `on:`, with no `paths`,
 * `paths-ignore`, `branches-ignore` or `types` filter that could skip one. `branches` and `tags` only say which pushes.
 */
function triggered(lines: string[], event: ClaimedEvent): boolean {
  const on = lines.findIndex((line) => /^on:\s*$/.test(line))
  if (on < 0) return false
  const eventLines = lines.slice(on + 1)
  const eventEnd = eventLines.findIndex((line) => /^[^\s#]/.test(line))
  const triggers = eventLines.slice(0, eventEnd < 0 ? undefined : eventEnd)
  const start = triggers.findIndex((line) => new RegExp(`^ {2}${event}:`).test(line))
  if (start < 0) return false
  const rest = triggers.slice(start + 1)
  const end = rest.findIndex((line) => /^ {0,2}[^\s#]/.test(line))
  return !rest.slice(0, end < 0 ? undefined : end).some((line) => /^\s+(?:paths|paths-ignore|branches-ignore|types):/.test(line))
}

type Truth = boolean | undefined

/**
 * Whether a job-level `if` is true on every event the entry claims, as GitHub
 * reads it. It may compare `github.event_name` with a string, and test
 * `needs.<job>.result == 'success'` of a job it needs, since every job it
 * needs must always run and a failure there fails the run. `&&`, `||`,
 * parentheses and `!` before a parenthesis combine them. Any other term is
 * unknown, so `needs.changes.outputs.ocaml == 'true'` proves nothing on a
 * pull request, and a condition unknown on a claimed event fails the check.
 */
function gateHolds(lines: string[], job: string[], condition: string, ci: CapabilityEntry['ci']): boolean {
  const written = /^ {4}if:\s*(.+)$/.exec(stripComment(condition).trimEnd())?.[1]
  if (!ci.events || written === undefined || /^[|>]/.test(written)) return false
  const needed = neededJobs(job)
  if (!needed.every((name) => name !== ci.job && alwaysRuns(lines, name, new Set([ci.job])))) return false
  const expression = written.trim().replace(/^\$\{\{\s*([\s\S]*?)\s*\}\}$/, '$1')
  return ci.events.every((event) => evaluate(expression, event, needed) === true)
}

/** A GitHub expression's truth on one event, undefined when a term is unknown or the text is not one the reader parses. */
function evaluate(expression: string, event: ClaimedEvent | undefined, needed: readonly string[], cell?: MatrixCell): Truth {
  const tokens = expression.match(/'(?:[^']|'')*'|&&|\|\||==|!=|[!()]|[A-Za-z_][\w.-]*|\S/g) ?? []
  let at = 0
  const fail = (): never => { throw new SyntaxError(expression) }
  const value = (token: string): string | undefined => {
    if (token.startsWith("'")) return token.slice(1, -1).replaceAll("''", "'")
    if (token === 'github.event_name') return event
    const planned = /^matrix\.([\w-]+)$/.exec(token) && cell?.[token.slice('matrix.'.length)]
    if (typeof planned === 'string') return planned
    const result = /^needs\.([\w-]+)\.result$/.exec(token)
    return result && needed.includes(result[1]!) ? 'success' : undefined
  }
  const operand = (): string => {
    const token = tokens[at++]
    return token !== undefined && /^(?:'|[A-Za-z_])/.test(token) ? token : fail()
  }
  const primary = (): Truth => {
    if (tokens[at] === '(' || (tokens[at] === '!' && tokens[at + 1] === '(')) {
      const negated = tokens[at] === '!'
      at += negated ? 2 : 1
      const inner = or()
      if (tokens[at++] !== ')') fail()
      return negated && inner !== undefined ? !inner : inner
    }
    const left = operand()
    // A function call such as always() is no term the reader knows.
    if (tokens[at] === '(') fail()
    if (tokens[at] !== '==' && tokens[at] !== '!=') return left === 'true' ? true : left === 'false' ? false : undefined
    const equal = tokens[at++] === '=='
    const [a, b] = [value(left), value(operand())]
    // GitHub compares strings without regard to case.
    return a === undefined || b === undefined ? undefined : (a.toLowerCase() === b.toLowerCase()) === equal
  }
  const and = (): Truth => {
    let truth = primary()
    while (tokens[at] === '&&') {
      at++
      const next = primary()
      truth = truth === false || next === false ? false : truth === true && next === true ? true : undefined
    }
    return truth
  }
  const or = (): Truth => {
    let truth = and()
    while (tokens[at] === '||') {
      at++
      const next = and()
      truth = truth === true || next === true ? true : truth === false && next === false ? false : undefined
    }
    return truth
  }
  try {
    const truth = or()
    return at === tokens.length ? truth : undefined
  } catch {
    return undefined
  }
}

/**
 * Whether a step's script runs the command in each item of a planned list:
 * `for <name> in ${{ join(matrix.<axis>.<key>, ' ') }}; do`, then `cd "$<name>"`
 * and the command after it, before the loop's `done`.
 */
function runsEach(step: string[], axis: string, key: string, command: string): boolean {
  const flat = (text: string) => text.replace(/\s+/g, ' ').trim()
  const head = new RegExp(`^(\\s*)for (\\w+) in \\$\\{\\{\\s*join\\(matrix\\.${axis}\\.${key},\\s*' '\\)\\s*\\}\\};\\s*do$`)
  return step.some((line, index) => {
    const loop = head.exec(stripComment(line).trimEnd())
    if (!loop) return false
    const rest = step.slice(index + 1).map((next) => stripComment(next).trimEnd())
    const end = rest.findIndex((next) => next === `${loop[1]}done`)
    const body = rest.slice(0, end < 0 ? 0 : end).map((next) => next.trim())
    const cd = body.indexOf(`cd "$${loop[2]}"`)
    return cd >= 0 && body.slice(cd + 1).some((next) => flat(next) === flat(command))
  })
}

/** Whether a step's `run` holds the command as whole commands, not as a prefix of another or inside a string. */
function runsCommand(step: string[], command: string): boolean {
  if (!workflowRuns(step.join('\n'), command)) return false
  const flat = (text: string) => text.replace(/\\\n/g, ' ').replace(/\s+/g, ' ').trim()
  const wanted = flat(command)
  const escaped = wanted.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const runs = step.join('\n').split('\n').flatMap((line, index, all) => {
    const m = /^\s*(?:-\s+)?run:[ \t]*(.*)$/.exec(line)
    if (!m) return []
    const text = /^[|>][+-]?\d*$/.test(m[1]!.trim()) ? [] : [m[1]!]
    const column = /^\s*/.exec(line)![0].length
    for (const next of all.slice(index + 1)) {
      if (next.trim() && /^\s*/.exec(next)![0].length <= column) break
      text.push(next)
    }
    const kept = text.filter((part) => !part.trim().startsWith('#')).join('\n')
    // A block scalar's lines are separate commands; a folded one is a single line.
    return [flat(kept), ...kept.replace(/\\\n/g, ' ').split('\n').map((part) => flat(part))]
  })
  return runs.some((run) => new RegExp(`(?:^|&& |; )${escaped}(?: &&|;|$| -)`).test(run) || run === wanted)
}

export { workflowRuns }
