import type { Bucket, Match, PortNav } from './nav.ts'

/**
 * The reference sidebar, curated once for all ten ports.
 *
 * THE BUCKETS ARE SHARED, and that is a finding rather than a convenience:
 * every port declares Server, Session, Window, Pane and
 * Client. The domain is tmux's, so the vocabulary is tmux's, and a reader
 * moving between languages meets the same shape. Only the *rules* differ,
 * because the ports name their supporting types differently and four of them
 * have no real modules at all — Java, C++ and Swift report one module per
 * type, so module rules are useless there and name rules are not.
 *
 * The order is tmux's own containment, the same order gp-sphinx's hand-written
 * toctree uses: Server → Session → Window → Pane → Client, then the things
 * that hang off them, then the machinery, then the auxiliary trees.
 */


const nameRe = (re: string): Match => ({ kind: 'name', re })

/**
 * A symbol that owns no members: a function, a value or a type alias.
 *
 * The `name` patterns below were written for the types that do. A free
 * symbol is `has_version`, `paneStartDirectory` or `TMUX_MIN_VERSION`, so each
 * rule also matches the words of its name, or the last segment of its module,
 * for these kinds only: no type with members can move because of a word. A
 * word is the weakest clause and decides only where no other clause of any
 * rule claims the symbol; see `compileNav`.
 */
const FREE: Match = {
  kind: 'symbol',
  kinds: ['function', 'method', 'constant', 'attribute', 'property', 'typealias'],
}

/** Declared in one of these files, for a free symbol only. */
const freePath = (re: string): Match => ({ kind: 'allOf', of: [FREE, { kind: 'path', re }] })

const words = (...is: string[]): Match => ({
  kind: 'allOf',
  of: [
    FREE,
    {
      kind: 'anyOf',
      // `libtmux::pane::id` is a pane field whose own name says nothing.
      of: [{ kind: 'word', is }, { kind: 'module', re: `(^|[.:/])(${is.join('|')})$` }],
    },
  ],
})

/**
 * Matched by name or by where it is declared.
 *
 * The path is the tiebreaker where the name lies, and it lies often. Swift's
 * `ToolDefinition` reads as a generic tool type and lives in
 * `Sources/LibTmuxMCP/`; Rust's `WireVersion` reads as versioning and lives in
 * `query/serde_v1.rs`; Go's `AllowPassthrough` and `StatusJustify` carry no
 * hint at all and sit together in `tmux/option_generated.go`.
 *
 * This is the same idea Starlight and Docusaurus get from autogenerating a
 * sidebar out of a directory tree. Our routes are flat by design, so the
 * directory that means something is the source one.
 */
const nameOrPath = (re: string, pathRe: string, ...vocabulary: string[]): Match => ({
  kind: 'anyOf',
  of: [nameRe(re), { kind: 'path', re: pathRe }, ...(vocabulary.length ? [words(...vocabulary)] : [])],
})

/**
 * A tmux object's own bucket: its name, or its file when no later bucket names it.
 *
 * A file groups what an object's implementation needs, not only the object.
 * Lua declares `CommandOutcome` in `server.lua` and TypeScript the same type
 * in `common.ts`; by path alone the Lua one sat under Server while its twin
 * sat under Commands. A name says what a type is, so a name rule further down
 * the chain outranks this path. The name clauses here stay as strong as
 * before: `PaneCommand` is still a Pane type.
 */
const hierarchy = (re: string, pathRe: string, ...vocabulary: string[]): Match => ({
  kind: 'anyOf',
  of: [
    nameRe(re),
    {
      kind: 'allOf',
      of: [{ kind: 'path', re: pathRe }, { kind: 'not', of: nameRe(Object.values(ATTACHED_NAMES).join('|')) }],
    },
    words(...vocabulary),
  ],
})

/** The name rules of the buckets that hang off the hierarchy, which its paths yield to. */
const ATTACHED_NAMES = {
  options: '^Option|Option$',
  keys: 'Key|Binding',
  buffers: 'Buffer',
  layout: 'Layout|Split|Resize|Direction|Dimension|Rotation',
  environment: 'Environment',
  capabilities: 'Capabilit|Terminal',
  version: 'Version|Release',
  commands:
    'Command|Cmd|cmd|Dispatch|Transport|Connection|Process|Receipt|^Running$|^TmuxArg$|^TmuxWait$|^ReadyStatus$|^WaitPath$',
}

/**
 * What counts as an error.
 *
 * The path clause carries this one. Python and TypeScript declare their
 * exceptions in `exc.py` / `exc.ts` as plain classes, so neither the `Error`
 * suffix nor the `exception` symbol kind sees them.
 */
const ERRORS: Match = {
  kind: 'anyOf',
  of: [
    { kind: 'name', suffix: 'Error' },
    { kind: 'name', suffix: 'Exception' },
    // `TmuxSessionExists` and `BadSessionName` carry no telltale suffix, but
    // an exception is machinery whatever it is called.
    { kind: 'symbol', kinds: ['exception'] },
    { kind: 'path', re: '(^|/)exc[./]|(^|/)(errors?|exceptions?)\\.' },
    // The estate's own idiom, and the one exception name shared by all eight.
    // Java declares it as a plain class in a file of its own, so neither the
    // path nor the kind sees it.
    nameRe('DoesNotExist|MultipleObjectsReturned'),
    // Go's sentinel values, `ErrNoServer` and `ErrUnknownOption`: an error
    // whatever it is about and wherever it is declared, as an error type is.
    { kind: 'allOf', of: [FREE, nameRe('^Err[A-Z]')] },
    words('error', 'errors', 'exception', 'raise'),
  ],
}

/**
 * Every bucket, in the order that decides who wins a contested symbol.
 *
 * ONE chain, and that is the point. Precedence is generated into the rules
 * below rather than left to whichever bucket the evaluator reaches first, so
 * the buckets are disjoint by construction — and a symbol claimed by two
 * buckets is one of the four things the lint fails on. A config that leaned on
 * declaration order would be manufacturing the ambiguity it exists to report.
 *
 * Earlier wins. The order runs auxiliary, then machinery, then the
 * cross-cutting subsystems, then tmux's own hierarchy, then what hangs off it.
 * That is upside down from how it reads, and deliberately: `PaneCaptureRequest`
 * must land in Requests rather than under Pane, and `SessionHookValues` in
 * Hooks rather than under Session. Machinery outranks the domain *when
 * matching* precisely so the domain is clean *when read*. `ORDER` below is
 * what a person sees.
 *
 * Keeping the machinery buckets in this chain rather than beside it is a fix,
 * not a tidy-up: while `requests` and `errors` sat outside it they were not
 * subtracted from anything, and `ErrorKind` was claimed by both Errors and
 * Constants on two ports.
 */
const CHAIN: { id: string; label: string; match: Match }[] = [
  // The auxiliary trees outrank everything: `TestServer` is a fixture before
  // it is a Server, and `TmuxTestOptions` is one before it is a constant.
  { id: 'mcp', label: 'MCP', match: nameOrPath('Mcp|MCP', 'mcp', 'mcp') },
  { id: 'async', label: 'Async', match: nameOrPath('Async', '(^|/)libtmux-async/', 'async') },
  {
    id: 'runtime',
    label: 'Runtime adapters',
    match: {
      kind: 'allOf',
      of: [
        { kind: 'symbol', kinds: ['module'] },
        { kind: 'path', re: '(^|/)runtime/' },
      ],
    },
  },
  {
    id: 'testing',
    label: 'Testing utilities',
    // Less the module logger, which goes to Internal with the others even when
    // its module is `pytest_plugin.py`.
    match: {
      kind: 'allOf',
      of: [
        nameOrPath('Test|Fixture|Mock|Fake', 'test|fixture|mock|junit', 'test', 'tests', 'testing', 'fixture', 'mock', 'fake'),
        { kind: 'not', of: { kind: 'allOf', of: [FREE, nameRe('^logger$')] } },
      ],
    },
  },
  {
    id: 'internal',
    label: 'Internal',
    match: {
      kind: 'anyOf',
      of: [
        nameRe('Internal|Generated|^__fuzz_'),
        // A public API can live in a private implementation directory. Lua
        // exposes Server, Session, Window, Pane and Client from `_internal/`;
        // their public contract outranks that layout detail while retained
        // internal declarations still stay here.
        {
          kind: 'allOf',
          of: [
            { kind: 'not', of: { kind: 'apiScope', is: 'exported' } },
            { kind: 'path', re: '(^|/)_?internal' },
          ],
        },
        // .NET says so in the namespace and nowhere else: `Materializer` sits
        // in `Materialization/` and is declared in `LibTmux.Internal`.
        { kind: 'module', re: '(^|\\.)_?[Ii]nternal(\\.|$)' },
        // A module's logger, in whichever module: plumbing, not Server's API
        // because `server.py` declares one.
        { kind: 'allOf', of: [FREE, nameRe('^logger$')] },
        // C++'s `detail` namespace and ABI macros, and its `expected` polyfill.
        words('internal', 'detail', 'abi', 'namespace'),
        freePath('(^|/)expected\\.hpp$'),
        // Package metadata: `__author__` and `__license__` are not versions,
        // though `__version__` beside them is, and goes to Versions.
        { kind: 'allOf', of: [freePath('(^|/)__about__\\.'), { kind: 'not', of: nameRe('^__version__$') }] },
      ],
    },
  },
  // Machinery. Most of Go's types are one of these three, and they are why
  // the old sidebar was unreadable: `BindKeyRequest` sorted next to `Server`
  // and looked equally important.
  { id: 'requests', label: 'Requests', match: nameOrPath('Request$', '(^|/)requests?[./]') },
  { id: 'errors', label: 'Errors', match: ERRORS },
  {
    id: 'constants',
    label: 'Constants and enums',
    match: {
      kind: 'allOf',
      of: [
        {
          kind: 'anyOf',
          of: ['Kind', 'Mode', 'Style', 'Action', 'Options', 'Result', 'Event'].map(
            (suffix): Match => ({ kind: 'name', suffix }),
          ),
        },
        // Suffixes that name a type. `normalizePlanWorkspaceOptions` is a
        // function that takes one.
        { kind: 'not', of: { kind: 'symbol', kinds: ['function', 'method'] } },
      ],
    },
  },
  // Cross-cutting subsystems: these words appear inside domain type names.
  { id: 'hooks', label: 'Hooks', match: nameOrPath('Hook', '(^|/)hooks?[./]', 'hook', 'hooks') },
  {
    id: 'control',
    label: 'Control mode',
    match: {
      kind: 'anyOf',
      of: [
        nameOrPath(
          'Control|Notification|Subscribe',
          '(^|/)control',
          'control', 'notification', 'notifications', 'subscribe', 'subscription',
        ),
        freePath('(^|/)notification\\.hpp$'),
      ],
    },
  },
  {
    id: 'formats',
    label: 'Formats',
    match: {
      kind: 'anyOf',
      of: [
        nameOrPath('Format', '(^|/)formats?[./]', 'format', 'formats'),
        // Python's `neo` builds a format string per object and parses the
        // rows it asks for; `libtmux.neo.Obj` itself stays unsettled.
        freePath('(^|/)neo\\.py$'),
        // Lua's `libtmux.Fields.Session` and its siblings are the format
        // fields a record of each kind carries. Named after the object, they
        // otherwise took its bucket, and Session opened on a field list
        // instead of the handle that has the methods.
        // Java's `query.Fields` is the query builder's own class, and stays.
        {
          kind: 'allOf',
          of: [
            { kind: 'module', re: '(^|[.:])Fields$' },
            nameRe('^(Server|Session|Window|WindowLink|Pane|Client|Buffer)$'),
          ],
        },
      ],
    },
  },
  {
    id: 'queries',
    label: 'Queries',
    match: {
      kind: 'anyOf',
      of: [
        nameOrPath(
          'Query|Filter|Predicate|Matcher|Criteria|Operator|Quantifier|Expr|Node$|Field$|^(Server|Session|Window|Pane|Client)Fields$',
          '(^|/)quer(y|ies)[./]|(^|/)matching|(^|/)filter',
          'query', 'queries', 'filter', 'predicate', 'matcher', 'criteria', 'where', 'relation', 'field', 'fields',
        ),
        // The query language's own files, whose helpers are `any_of`,
        // `children_of` and `WhereOf`.
        freePath('(^|/)(selection\\.ts|relations\\.hpp|cardinality\\.hpp|lowering\\.hpp|legacy_lookup\\.hpp)$'),
        // Julia's predicate types, inert criteria wire format and scalar
        // projection share this query surface, including its Tables adapter.
        { kind: 'path', re: '(^|/)(criteria|wire|sibling_wire|projection)\\.jl$|(^|/)LibTmuxTablesExt\\.jl$' },
      ],
    },
  },
  {
    id: 'snapshots',
    label: 'Snapshots',
    match: {
      kind: 'anyOf',
      of: [
        nameOrPath('Snapshot|Capture|^TextOutcome$|^TypedText$', '(^|/)snapshots?[./]', 'snapshot', 'capture'),
        { kind: 'path', re: '(^|/)libtmux/selection\\.rb$' },
        freePath('(^|/)capture\\.hpp$'),
      ],
    },
  },
  {
    id: 'workspace',
    label: 'Workspaces',
    match: {
      kind: 'anyOf',
      of: [
        nameOrPath('Workspace|Plan', '(^|/)plan[./]|(^|/)tmuxp/', 'workspace', 'plan'),
        // A workspace package's own functions, whatever they are named:
        // TypeScript's `paneStartDirectory` reads a workspace file's pane.
        {
          kind: 'allOf',
          of: [FREE, { kind: 'path', re: '(^|/)(packages/|crates/tmux-)?workspace/|libtmux_consumers/|(^|/)packages/LibTmuxWorkspace/' }],
        },
      ],
    },
  },
  // tmux's own object hierarchy, in tmux's order.
  {
    id: 'server',
    label: 'Server',
    match: hierarchy('^Server|Server$', '(^|/)server[./]', 'server', 'socket', 'daemon'),
  },
  { id: 'session', label: 'Session', match: hierarchy('Session', '(^|/)session[./]', 'session', 'sessions') },
  { id: 'window', label: 'Window', match: hierarchy('Window', '(^|/)window[./]', 'window', 'windows') },
  { id: 'pane', label: 'Pane', match: hierarchy('Pane', '(^|/)pane[./]', 'pane', 'panes') },
  { id: 'client', label: 'Client', match: hierarchy('Client', '(^|/)client[./]', 'client', 'clients') },
  // What hangs off the hierarchy.
  { id: 'options', label: 'Options', match: nameOrPath(ATTACHED_NAMES.options, '(^|/)options?', 'option', 'options') },
  {
    id: 'keys',
    label: 'Keys and bindings',
    match: nameOrPath(ATTACHED_NAMES.keys, '(^|/)(keys?|binding)', 'key', 'keys', 'binding'),
  },
  { id: 'buffers', label: 'Buffers', match: nameOrPath(ATTACHED_NAMES.buffers, '(^|/)buffers?[./]', 'buffer', 'buffers') },
  {
    id: 'layout',
    label: 'Layout and geometry',
    match: nameOrPath(
      ATTACHED_NAMES.layout,
      '(^|/)layouts?[./]',
      'layout', 'split', 'resize', 'direction', 'dimension', 'rotation',
    ),
  },
  {
    id: 'environment',
    label: 'Environment',
    match: nameOrPath(ATTACHED_NAMES.environment, '(^|/)environment', 'environment', 'env'),
  },
  {
    id: 'capabilities',
    label: 'Terminal capabilities',
    match: nameOrPath(ATTACHED_NAMES.capabilities, '(^|/)capabilit', 'capability', 'capabilities', 'terminal'),
  },
  {
    id: 'version',
    label: 'Versions',
    match: nameOrPath(ATTACHED_NAMES.version, '(^|/)versions?[./]|(^|/)__about__\\.|(^|/)build_info\\.go$', 'version', 'release'),
  },
  {
    id: 'commands',
    label: 'Commands',
    match: nameOrPath(
      ATTACHED_NAMES.commands,
      '(^|/)(commands?|dispatch|transport|connection|process)|(^|/)libtmux/endpoint\\.rb$',
      'command', 'commands', 'cmd', 'dispatch', 'transport', 'connection', 'process', 'engine',
    ),
  },
]

/**
 * The order a reader sees, which is not the order the rules are applied in.
 *
 * Patterns demote; curation ranks. `CHAIN` above is machinery-first because
 * that is what makes the domain clean; this is tmux's own containment, the
 * same order gp-sphinx's hand-written toctree uses, with the machinery and the
 * auxiliary trees collapsed underneath it.
 *
 * A bucket missing from this list is a build error rather than a silent
 * omission — see `SHARED`.
 */
const ORDER = [
  'server',
  'session',
  'window',
  'pane',
  'client',
  'hooks',
  'options',
  'keys',
  'buffers',
  'layout',
  'environment',
  'capabilities',
  'version',
  'commands',
  'control',
  'formats',
  'queries',
  'snapshots',
  'workspace',
  'requests',
  'errors',
  'constants',
  'runtime',
  'async',
  'mcp',
  'testing',
  'internal',
]

/**
 * Machinery, marked as such.
 *
 * This is curation, not rendering: the sidebar shows the entries of the
 * bucket being read and one line for every other, so nothing here decides
 * what is open on a page. It travels in the sidecar for the port index, which
 * still groups by module and should not.
 */
const COLLAPSED = new Set(['requests', 'errors', 'constants', 'mcp', 'testing', 'internal'])

/** "Matches mine, and none of the rules that outrank mine." */
function disjoint(index: number): Match {
  const above = CHAIN.slice(0, index).map((c): Match => ({ kind: 'not', of: c.match }))
  return above.length === 0
    ? CHAIN[index]!.match
    : { kind: 'allOf', of: [CHAIN[index]!.match, ...above] }
}

/**
 * How a bucket splits when it is too big to scan.
 *
 * A bucket of 55 is a list, not a grouping. These divide the ones that grow —
 * measured, not guessed: Requests reached 60 on Go, Queries 55 on Rust,
 * Internal 54 on .NET, Constants 46 on TypeScript.
 *
 * The machinery buckets split by the tmux object they act on, reusing the
 * hierarchy the sidebar already teaches: `SplitPaneRequest` sits under Pane
 * inside Requests, where a reader looking for it would think to look. The two
 * that have no such object — Queries and Internal — split by their own
 * vocabulary instead.
 *
 * A child's rule is intersected with its parent's, so a child can only ever
 * take symbols the parent already had. Without that a broad child pattern
 * would reach outside its own bucket and `compileNav` would report it as a
 * symbol two buckets claim, which is exactly right and exactly not what was
 * meant.
 */
/** tmux's own objects, as a reusable split. */
const BY_OBJECT = [
  { id: 'server', label: 'Server', re: 'Server' },
  { id: 'session', label: 'Session', re: 'Session' },
  { id: 'window', label: 'Window', re: 'Window' },
  { id: 'pane', label: 'Pane', re: 'Pane' },
  { id: 'client', label: 'Client', re: 'Client' },
]

/**
 * A split by what a symbol is rather than by its name.
 *
 * For the buckets that free symbols made long: Rust's Options holds 218
 * generated constants beside its 3 types, Python's Workspaces 120 tmuxp
 * functions, and its MCP bucket 94. Types never match either child, so a
 * bucket still opens on its types.
 */
const BY_KIND: Split[] = [
  { id: 'functions', label: 'Functions', match: { kind: 'symbol', kinds: ['function', 'method'] } },
  {
    id: 'constants',
    label: 'Constants and variables',
    match: { kind: 'symbol', kinds: ['constant', 'attribute', 'property'] },
  },
]

/** A child of a split bucket: a name pattern, or any rule. */
type Split = { id: string; label: string; re?: string; match?: Match }
const splitMatch = (c: Split): Match => c.match ?? nameRe(c.re ?? '')

const SPLITS: Record<string, Split[]> = {
  options: BY_KIND,
  mcp: BY_KIND,
  requests: BY_OBJECT,
  // No Client entry: not one of the eight ports declares a client-related
  // error, and the dead-rule check said so the first time this ran.
  errors: BY_OBJECT.filter((c) => c.id !== 'client'),
  constants: BY_OBJECT,
  queries: [
    { id: 'fields', label: 'Fields', re: 'Field' },
    { id: 'operators', label: 'Operators', re: 'Operator|Op$|Quantifier|Combine|Negation' },
    { id: 'expressions', label: 'Expressions', re: 'Expr|Node|Constant|Predicate' },
    // No Serialisation entry. Rust's wire types are `pub(crate)` and .NET's
    // are `internal`, so once the reference stopped publishing what the ports
    // do not export, this claimed nothing anywhere.
  ],
  // What is left of Internal is Python's `_internal` and Java's internal
  // packages. Materialisation, Compatibility, Diagnostics, Formats,
  // Environment, Capabilities and Server all went with .NET's 504 internal
  // symbols and Rust's 528 crate-private ones, and the dead-rule check said so.
  internal: [
    { id: 'commands', label: 'Commands', re: 'Command|Dispatch|Transport|Connection|Process|Endpoint' },
    { id: 'options', label: 'Options', re: 'Option' },
  ],
  workspace: [
    { id: 'plan', label: 'Plans', re: 'Plan|Workspace' },
    { id: 'steps', label: 'Steps', re: 'Step|Operation|Outcome|Attribution|Executor|Chainable' },
    { id: 'targets', label: 'Targets and slots', re: 'Slot|Target|Part|Scope|Identity' },
    // A workspace plan addresses sessions, windows and panes; it never names
    // a server or a client, and the dead-rule check said so.
    ...BY_OBJECT.filter((c) => c.id !== 'server' && c.id !== 'client'),
    ...BY_KIND,
  ],
}

const SHARED: Bucket[] = ORDER.map((id) => {
  const index = CHAIN.findIndex((c) => c.id === id)
  if (index === -1) throw new Error(`nav-config: ORDER names '${id}', which no rule in CHAIN defines`)
  const match = disjoint(index)
  const splits = SPLITS[id]
  return {
    id,
    label: CHAIN[index]!.label,
    collapsed: COLLAPSED.has(id),
    match,
    ...(splits
      ? {
          children: splits.map((c, i): Bucket => ({
            id: `${id}-${c.id}`,
            label: c.label,
            // Intersected with the parent, and with every sibling above it, so
            // `PaneCaptureRequest` lands in one child rather than two.
            match: {
              kind: 'allOf',
              of: [
                match,
                splitMatch(c),
                ...splits.slice(0, i).map((prev): Match => ({ kind: 'not', of: splitMatch(prev) })),
              ],
            },
          })),
        }
      : {}),
  }
})

if (SHARED.length !== CHAIN.length) {
  const missing = CHAIN.filter((c) => !ORDER.includes(c.id)).map((c) => c.id)
  throw new Error(`nav-config: CHAIN defines ${missing.join(', ')}, which ORDER never places`)
}

/**
 * Per-port exemptions.
 *
 * A port adds `unsettled` entries rather than renaming buckets: the shared
 * vocabulary is the point, and a port with its own bucket names would break
 * the promise that the same shape appears in every language.
 */
const OVERRIDES: Record<string, { unsettled?: Record<string, string> }> = {
  powershell: {
    unsettled: {
      LibTmux: 'package module spanning all task buckets; its exported cmdlets have their own placements',
    },
  },
  julia: {
    unsettled: {
      LibTmux: 'package module spanning all task buckets; its exported declarations have their own placements',
      'LibTmux.EntityRef': 'target identity shared by every entity, owned by none; concrete references sit with their entity',
      'LibTmux.TmuxID': 'typed tmux IDs shared by every entity; concrete ID aliases sit with their entity',
      'LibTmux.EntityID': 'supertype of the typed tmux IDs and client IDs, shared by every entity; concrete IDs sit with their entity',
      'LibTmux.entitykey': 'identity keys shared by references, captured entities, window links and pane occurrences',
      'LibTmux.Base.==': 'one equality extension page for server identities and several entity ID and reference types',
      'LibTmux.Base.hash': 'one hashing extension page for server identities and several entity ID and reference types',
      'LibTmux.Base.isequal': 'one equality extension page for server identities and several entity ID and reference types',
      'LibTmux.Base.string': 'one string conversion extension page for several entity ID types',
      'LibTmux.Base.show': 'one display extension page shared by IDs, servers, snapshots, control connections and observation streams',
    },
  },
  lisp: {
    unsettled: {
      libtmux: 'public package spanning the task buckets; its exported declarations have their own placements',
      'libtmux.json': 'optional interchange package; its exported declarations sit under Formats and Errors',
      'libtmux.workspace': 'workspace package spanning plans, steps, errors and operations',
      'libtmux.workspace.cli': 'workspace command package; MAIN has its own placement',
    },
  },
  lua: {
    unsettled: {
      'libtmux.Configurable': 'options and hooks shared by sessions, windows and panes; the concrete handle is the subclass',
      'libtmux.Creation': 'creation receipt shared by several tmux objects',
      'libtmux.Entity': 'base of the tmux entity hierarchy; the concrete entity is the subclass',
      'libtmux.LinkDestination': 'window-link target shared by sessions and windows',
      'libtmux.Observation': 'observation record shared by several tmux objects',
      'libtmux.ObservationCoverage': 'observation coverage metadata shared by several tmux objects',
      'libtmux.Reference': 'target reference shared by every tmux entity',
      'libtmux.Runtime': 'runtime protocol shared by host integrations',
      'libtmux.Watch': 'watch handle shared by several tmux objects',
      'libtmux.LineWatch': 'line watch handle shared by several tmux objects',
      'libtmux.Program': 'a program started by Server:start_program; its pane sits with Pane, and the handle has no bucket of its own',
      'libtmux.ProgramCleanup': 'owned by the Program that reports it',
      'libtmux.ProgramOutput': 'owned by the Program that reports it',
      'libtmux.ProgramReference': 'owned by the Program that reports it',
      'libtmux.ProgramScreen': 'owned by the Program that reports it',
      'libtmux.ProgramTiming': 'owned by the Program that reports it',
    },
  },
  raku: {
    unsettled: {
      LibTmux: 'public module spanning the task buckets; its exported declarations have their own placements',
      'LibTmux::Configuration': 'namespace of the options, hooks, environment, buffer and key-binding facades; each facade has its own placement',
      'LibTmux::Engine': 'module holding connection and daemon identity values placed under Server',
      'LibTmux::Model': 'module of the captured objects and their references; each object has its own placement',
      'LibTmux::Types': 'module of value types shared by every object; the outcome and state enums sit with their tasks',
      'LibTmux::Types::Count': 'nonnegative count shared by every object, owned by none',
      'LibTmux::Types::Positive': 'positive dimension shared by every object, owned by none',
    },
  },
  perl: {
    unsettled: {
      LibTmux: 'distribution namespace and version; concrete packages have their own placements',
      'LibTmux::Entity': 'shared captured-handle base; concrete entity packages own the tmux objects',
    },
  },
  haskell: {
    unsettled: {
      LibTmux: 'umbrella module that re-exports every other module; its exported declarations have their own placements',
      'LibTmux.Id': 'identity module shared by sessions, windows and panes; each ID type sits with its object',
      'LibTmux.Value': 'checked values shared by windows, panes and layout; each type sits with its object',
    },
  },
  elixir: {
    unsettled: {
      LibTmux: 'facade module spanning the task buckets; the functions it delegates to have their own placements',
      'LibTmux.Program': 'a terminal program on a private server of its own; its functions and result types are listed on its page, and the struct has no bucket of its own',
    },
  },
  erlang: {
    unsettled: {
      tmux_program: 'a terminal program on a private server of its own; its functions and result types are listed on its page, and the module has no bucket of its own',
    },
  },
  ruby: {
    unsettled: {
      'LibTmux::Entity': 'base of the tmux entity hierarchy; the concrete entity is the subclass',
      'LibTmux::EntityRef': 'target identity shared by every entity, owned by none',
      'LibTmux::Program': 'a terminal program on a daemon of its own; its members and result types are listed on its page, and the handle has no bucket of its own',
      'LibTmux::TextWait': 'namespace of the result Pane#wait_for_text returns; the method sits with Pane',
      'LibTmux.run_program': 'runs one terminal program to its exit on a private server; its result types sit with Program',
      'LibTmux.start_program': 'starts one terminal program on a private or supplied server; its handle is Program',
      'LibTmux::Support': 'namespace of the tmux release check; its module and functions have their own placements',
    },
  },
  py: {
    unsettled: {
      'libtmux._vendor._structures.InfinityType': 'vendored from packaging; version comparison, not tmux',
      'libtmux._vendor._structures.NegativeInfinityType':
        'vendored from packaging; version comparison, not tmux',
      'libtmux.constants._DefaultOptionScope': 'private sentinel for an option scope left unset',
      'libtmux.neo.Obj': 'base of the neo object layer; the tmux entity is the subclass',
      'libtmux.__all__': 'the package export list, not an API of its own',
    },
  },
  ts: {
    unsettled: {
      'common.TmuxLogger': 'diagnostics plumbing; no tmux object of its own',
      'common.TmuxWarning': 'diagnostics plumbing; no tmux object of its own',
      'common.TmuxWarningSink': 'diagnostics plumbing; no tmux object of its own',
      'common.LogicalRefBase': 'base of the entity reference types; the tmux entity is the subclass',
      'selection.Selection': 'copy-mode selection; belongs with Buffers once TypeScript grows them',
      'types.AbortLike': 'structural type for a host-provided abort signal',
      'types.TmuxEventStream': 'structural type for a host-provided stream',
      'common.assertSupportedTmux': 'tmux release check for a version string; no tmux object of its own',
      'program.Program': 'a program started by Server.spawn; its pane sits with Pane, and the handle has no bucket of its own',
      'types.ProgramPlacement': 'where Server.spawn puts a program; an option of that one method',
      'types.ProgramExit': 'how a spawned program ended; owned by the Program that reports it',
      'types.ProgramOutput': 'what a spawned program showed; owned by the Program that reports it',
      'lifecycle.Owned': 'ownership of a remote tmux resource; used by every entity, owned by none',
      'lifecycle.ResourceOwner': 'ownership of a remote tmux resource; used by every entity, owned by none',
      'lifecycle.CleanupState': 'ownership of a remote tmux resource; used by every entity, owned by none',
      'lifecycle.withOwned': 'ownership of a remote tmux resource; used by every entity, owned by none',
      'types.MenuEntry': 'display-menu entry; see the Menus note below',
      'types.MenuItem': 'display-menu entry; see the Menus note below',
      'common.TmuxId': 'tmux object ids; used by every entity, owned by none',
      'common.TmuxIdInput': 'tmux object ids; used by every entity, owned by none',
      'common.LogicalRef': 'union of the entity reference types; the tmux entity is the member',
      'common.SafeInteger': 'integer validation for numbers tmux reports; plumbing',
      'common.isSafeInteger': 'integer validation for numbers tmux reports; plumbing',
      'common.safeInteger': 'integer validation for numbers tmux reports; plumbing',
      'common.DeliveryStatus': 'notification delivery status; plumbing',
      'common.OperationStatus': 'operation outcome status; no tmux object of its own',
      'common.TmuxLogContext': 'diagnostics plumbing; no tmux object of its own',
      'common.TmuxInvocationReport': 'invocation diagnostics shared by every entity',
      'common.TmuxInvocationObserver': 'invocation diagnostics shared by every entity',
      'field_types.RowWithIdentities': 'row typing shared by every entity, owned by none',
      'types.Digit': 'numeric literal types for tmux indices',
      'types.NonZeroDigit': 'numeric literal types for tmux indices',
      'types.ZeroToNinetyNine': 'numeric literal types for tmux indices',
      'types.isTmuxName': 'tmux name validation; used by every entity, owned by none',
      'types.TmuxName': 'tmux name validation; used by every entity, owned by none',
      'lifecycle.DistributiveOmit': 'unexported type helper in the findOrCreateWindow signature; no tmux object of its own',
    },
  },
  rs: {
    unsettled: {
      'blocking.Runtime': 'the blocking facade’s runtime handle; async plumbing',
      'limits.OutputLimits': 'output byte and line caps; plumbing',
      'src.SandboxCanary': 'doctest sandbox marker; test support, not tmux API',
      'config.Entry': 'workspace config entry; Workspaces covers the plan, not the file it parses',
      'target.EndpointInputs': 'socket endpoint resolution; sits below Server rather than inside it',
      'target.ResolvedEndpoint': 'socket endpoint resolution; sits below Server rather than inside it',
      'target.ResolvedSocketSelector':
        'socket endpoint resolution; sits below Server rather than inside it',
      'target.OsString': 'extractor leak: std::ffi::OsString is not declared by this crate',
      'src.DesignNotes': 'extractor leak: a doc-only module surfaced as a struct',
      'src.Findings': 'extractor leak: a doc-only module surfaced as a struct',
      'src.MacrosReadme': 'extractor leak: a doc-only module surfaced as a struct',
      'src.MigrationGuide': 'extractor leak: a doc-only module surfaced as a struct',
      'src.Readme': 'extractor leak: a doc-only module surfaced as a struct',
      // The ids the model gives each crate's items at 0.4.7 and after.
      'libtmux_core.OutputLimits': 'output byte and line caps; plumbing',
      'libtmux_core.Operand': 'one argument as the library passes it to tmux; command plumbing',
      'libtmux_core.argv_operand': 'one argument as the library passes it to tmux; command plumbing',
      'libtmux_core.TmuxText': 'the bytes tmux stores for a value; read by every entity, owned by none',
      'libtmux_core.DisplayLossy': 'a display wrapper of TmuxText; read by every entity, owned by none',
      'libtmux_core.DebugUnredacted': 'a debug wrapper of TmuxText; read by every entity, owned by none',
      'libtmux_core.CreationNonce': 'the marker that confirms a creation; command plumbing',
      'libtmux_core.OrdinaryGenerationProbe': 'the probe that identifies a running daemon; sits below Server rather than inside it',
      'libtmux_core.server_types.Principal': 'server access list; no port has enough of it to earn a bucket',
      'libtmux_core.server_types.AccessRule': 'server access list; no port has enough of it to earn a bucket',
      'libtmux_core.server_types.parse_access_rule': 'server access list; no port has enough of it to earn a bucket',
      'libtmux_core.server_types.Chooser': 'choose-tree and the other interactive choosers; no port has enough of them to earn a bucket',
      'libtmux_core.ChannelWait': 'wait-for channel plumbing',
      'libtmux_core.supervision.CleanupErrors': 'what a cleanup that failed left behind; supervision plumbing',
      'libtmux_core.Respawn': 'respawn-pane and respawn-window share it; owned by neither',
      'libtmux.blocking.CancellationToken': 'the blocking client’s request cancellation; runtime plumbing',
      'libtmux.blocking.RequestTimeout': 'the blocking client’s request deadline; runtime plumbing',
      'tmux_workspace.Readme': 'extractor leak: a doc-only module surfaced as a struct',
    },
  },
  go: {
    unsettled: {
      'tmux.Warning': 'version-gating diagnostics; plumbing',
      'tmux.WarningHandler': 'version-gating diagnostics; plumbing',
      'tmux.UnsupportedPolicy': 'version-gating diagnostics; plumbing',
      'tmux.SparseArray': 'generic sparse container used by the format parser',
      'tmux.SparseEntry': 'generic sparse container used by the format parser',
      'tmux.SocketSelection': 'socket endpoint resolution; sits below Server rather than inside it',
      'tmux.SocketSource': 'socket endpoint resolution; sits below Server rather than inside it',
      'tmux.MenuItem': 'display-menu entry; see the Menus note below',
      'tmux.PromptType': 'command-prompt UI; see the Menus note below',
      'tmux.TreeSortOrder': 'choose-tree UI; see the Menus note below',
      'workspace.Bool': 'extractor leak: a generic helper surfaced as a struct',
      'tmux.Poll': 'wait and watch plumbing',
    },
  },
  java: {
    unsettled: {
      'io.github.libtmux.catalog.Advanced.Advanced': 'public annotation describing facade catalog scope',
      'io.github.libtmux.catalog.Operation.Operation': 'public annotation classifying facade catalog operations',
      'io.github.libtmux.Channel.Channel': 'async channel plumbing for control mode',
      'io.github.libtmux.WakeReason.WakeReason': 'async channel plumbing for control mode',
      'io.github.libtmux.FindSpec.FindSpec': 'target addressing; used by every entity, owned by none',
      'io.github.libtmux.TargetIds.TargetIds': 'target addressing; used by every entity, owned by none',
      'io.github.libtmux.batch.Batch.Batch': 'batch execution; no tmux object of its own',
      'io.github.libtmux.batch.OperationOutcome.OperationOutcome':
        'batch execution; no tmux object of its own',
      'io.github.libtmux.jackson.LibTmuxModels.LibTmuxModels':
        'Jackson serialisation registration, not tmux API',
    },
  },
  csharp: {
    unsettled: {
      'LibTmux.LibTmuxInfo': 'assembly metadata',
      'LibTmux.TmuxDiagnostics': 'diagnostic source names shared by every entity',
      'LibTmux.TmuxChain': 'command chaining builder; sits beside Commands rather than inside it',
      'LibTmux.TmuxChaining': 'command chaining builder; sits beside Commands rather than inside it',
      'LibTmux.TmuxWaitChannel': 'wait-for channel plumbing',
      'LibTmux.TmuxMenuItem': 'display-menu entry; see the Menus note below',
    },
  },
  cxx: {
    unsettled: {
      'libtmux::Chain': 'command chaining builder; sits beside Commands rather than inside it',
      'libtmux::DeliveryStatus': 'notification delivery status; plumbing',
      'libtmux::NodeCollector': 'query lowering helper; below Queries rather than inside it',
      'libtmux::detail::Row': 'extractor leak: a detail:: implementation type',
      'libtmux::detail::CommandSender::Operation': 'extractor leak: a detail:: implementation type',
      'libtmux::detail::CommandSender::Operation::Delivery': 'extractor leak: a detail:: implementation type',
      'libtmux::detail::CancellationCallbackBase': 'extractor leak: a detail:: implementation type',
      'libtmux::detail::CancellationCallbackModel': 'extractor leak: a detail:: implementation type',
      'libtmux::detail::EntityFieldAccess': 'extractor leak: a detail:: implementation type',
      'libtmux::path_component': 'target addressing; used by every entity, owned by none',
      'libtmux::EntityId': 'tmux object ids; used by every entity, owned by none',
      'std::formatter<libtmux::EntityId<Kind>>': 'formats an EntityId, which every entity uses and none owns',
      'std::hash<libtmux::EntityId<Kind>>': 'hashes an EntityId, which every entity uses and none owns',
    },
  },
  swift: {
    unsettled: {
      Endpoint: 'socket endpoint resolution; sits below Server rather than inside it',
      TmuxServers: 'server discovery namespace',
      TmuxContext: 'ambient context threaded through every call',
      TmuxReply: 'raw command reply; sits beside Commands rather than inside it',
      OutputWait: 'wait and watch plumbing',
      SubscriptionChange: 'wait and watch plumbing',
      RegexPattern: 'regex translation for query matching; below Queries rather than inside it',
      RegexUnsupportedConstruct:
        'regex translation for query matching; below Queries rather than inside it',
    },
  },
}

/*
 * The Menus note.
 *
 * Four ports expose the display-menu, command-prompt and choose-tree UI as
 * types — `MenuEntry`, `MenuItem`, `TmuxMenuItem`, `PromptType`,
 * `TreeSortOrder` — and no port has enough of them to earn a bucket. They are
 * left unplaced deliberately rather than filed under Client, which is where a
 * substring rule would have put them. If a fifth port grows the same family,
 * add a `menus` entry to CHAIN and delete these five exemptions; the stale
 * check will fail until they are.
 */

/**
 * The same names in Scala's direct, Cats Effect and Ox packages, which alias most of the direct ones.
 */
const scalaFacades = (...names: string[]) => ['', 'catseffect.', 'oxdirect.'].flatMap((facade) =>
  names.map((name) => `io.github.libtmux.scaladsl.${facade}${name}`))

/** Place language-specific public helpers with the task they support. */
const LANGUAGE_PLACEMENTS: Record<string, Record<string, string[]>> = {
  // Protocol is the byte-level FORMAT decoder. Connection and ScopeReport
  // describe ownership of a daemon even when the code runs offline.
  lean: {
    server: ['Tmux.Daemon', 'Tmux.Endpoint', 'Tmux.Connection', 'Tmux.ScopeReport', 'Tmux.withConnection',
      'Tmux.withConnectionReport', 'Tmux.ConnectOptions', 'Tmux.PinPolicy', 'Tmux.PrivateOptions',
      // The class a Connection and a Control attachment both implement, not an attached client.
      'Tmux.TmuxClient', 'Tmux.instTmuxClientConnectionId'],
    snapshots: ['Tmux.Acquisition', 'Tmux.Listings', 'Tmux.Id', 'Tmux.Kind', 'Tmux.instToStringId', 'Tmux.Ref'],
    session: ['Tmux.SessionOptions'],
    window: ['Tmux.LinkRef', 'Tmux.WindowOptions'],
    pane: ['Tmux.CaptureOptions', 'Tmux.RespawnOptions', 'Tmux.SplitOptions'],
    // tmux draws a popup on a client, which these options name.
    client: ['Tmux.PopupOptions'],
    // A Plan is a serial list of pane commands in the core library.
    commands: ['Tmux.NativeOutput', 'Tmux.Plan', 'Tmux.OnFailure', 'Tmux.PlanReport', 'Tmux.PaneStep',
      'Tmux.RequestOptions', 'Tmux.StepResult'],
    queries: ['Tmux.Selection'],
    options: ['Tmux.StatusMode'],
    capabilities: ['Tmux.Capability', 'Tmux.NativeFeature'],
    formats: [
      'Tmux.decimal_bytes', 'Tmux.decimal?', 'Tmux.decimal?_toString',
      ...['Bounds', 'Cell', 'Cursor', 'Reader', 'advance', 'argument', 'decode', 'decodeUntil', 'decodeUntil_encodeRows',
        'decode_encodeRow', 'encodeField', 'encodeRow', 'expectedCell', 'expectedCells', 'expectedRows', 'feed', 'feed_append',
        'feed_chunks', 'finish', 'octal?', 'problem', 'stepSectionAt', 'stripPrefixAt']
        .map((name) => `Tmux.Protocol.${name}`),
    ],
  },
  ocaml: {
    server: ['Libtmux_unix.Client', 'Libtmux_eio.Client', 'Libtmux.Endpoint', 'Libtmux.Generation', 'Libtmux.Source'],
    snapshots: ['Libtmux.Snapshot', 'Libtmux.Captured_text', 'Libtmux_unix.Rendered', 'Libtmux_eio.Rendered'],
    queries: ['Libtmux.Field', 'Libtmux.Relation', 'Libtmux.Expr', 'Libtmux.Query', 'Libtmux.Model', 'Libtmux.Cardinality', 'Libtmux.Plan', 'Libtmux_json.Expr'],
    commands: ['Libtmux', 'Libtmux.ID', 'Libtmux.Created', 'Libtmux.Operations', 'Libtmux.Spawn'],
    layout: ['Libtmux.Geometry'],
    options: ['Libtmux.Options'],
    errors: ['Libtmux_json.Decode_error', 'Libtmux_unix.Cleanup', 'Libtmux_eio.Cleanup'],
    workspace: ['Libtmux_workspace', 'Libtmux_workspace.Config', 'Libtmux_workspace.Execution'],
    runtime: ['Libtmux_unix', 'Libtmux_eio', 'Libtmux_json'],
    control: ['Libtmux.Output', 'Libtmux_unix.Cancellation', 'Libtmux_unix.Operation', 'Libtmux_eio.Operation', 'Libtmux_unix.Subscription', 'Libtmux_eio.Subscription'],
  },
  perl: {
    queries: ['Schema', 'Selection', 'Selection::Iterator', 'PaneSelection', 'WindowSelection',
      'WindowLinkSelection', 'SessionSelection', 'ClientSelection'].map((name) => `LibTmux::${name}`),
    commands: ['LibTmux::Operation'],
    async: ['LibTmux::Async::Server', 'LibTmux::Async::Transport'],
    errors: ['LibTmux::X', 'LibTmux::Async::X', 'LibTmux::Workspace::X'],
  },
  powershell: {
    commands: ['LibTmux\\Invoke-TmuxChain'],
    pane: ['LibTmux\\Send-TmuxText'],
    control: ['LibTmux\\Wait-TmuxChannel', 'LibTmux\\Watch-TmuxEvent'],
  },
  julia: {
    queries: ['LibTmux.Selection'],
    // These operations expose captured coverage and provenance, without I/O.
    snapshots: ['hascoverage', 'snapshotof', 'Base.getproperty', 'Base.propertynames', 'Base.get', 'Base.setproperty!']
      .map((name) => `LibTmux.${name}`),
    // Generic Base methods here belong only to ObservationStream. Keep its
    // pane and format event payloads in their existing domain buckets.
    // The output waits consume an ObservationStream; wait_for_text also reads a ScreenWatch, which sits with its pane.
    control: ['ObservationCursor', 'ObservationStream', 'observation_cursor', 'observe_output',
      'Base.IteratorSize', 'Base.eltype', 'Base.iterate', 'Base.take!', 'wait_for', 'wait_for_text', 'wait_for_quiet']
      .map((name) => `LibTmux.${name}`),
    pane: ['paneoccurrences', 'occurrencekey', 'paste_bytes', 'paste_text', 'TextDecoder', 'decode!', 'decode_text',
      'clear_history', 'set_title', 'set_zoom', 'watch_screen', 'ScreenWatch'].map((name) => `LibTmux.${name}`),
    window: ['LibTmux.windowlinks'],
    commands: ['run_batch', 'run_group'].map((name) => `LibTmux.${name}`),
    workspace: ['LibTmuxWorkspace.ConfigLimits'],
    // Native subtyping establishes these exceptions despite their names.
    errors: ['CrossServerReference', 'StaleReference', 'ObservationLost', 'OutputWaitEnded', 'ScreenWaitEnded', 'UnsupportedCriterion', 'Base.showerror']
      .map((name) => `LibTmux.${name}`).concat('LibTmuxWorkspace.Base.showerror'),
  },
  erlang: {
    server: ['tmux_server'],
    session: ['tmux_session'],
    window: ['tmux_window', 'tmux_window_link'],
    pane: ['tmux_pane', 'tmux_pane_text'],
    buffers: ['tmux_buffer'],
    capabilities: ['tmux_capability'],
    commands: ['tmux_command', 'tmux_operation', 'tmux_scope'],
    control: ['tmux_control', 'tmux_stream'],
    queries: ['tmux_filter', 'tmux_matcher', 'tmux_schema', 'tmux_select', 'tmux_query', 'tmux_json'],
    snapshots: ['tmux_model', 'tmux_identity', 'tmux_snapshot'],
    hooks: ['tmux_hook'],
    keys: ['tmux_key'],
    options: ['tmux_option'],
    version: ['tmux_version'],
    errors: ['tmux_error'],
  },
  // Session, Window and Pane are the detached records of `LibTmux.Snapshot`, and
  // `LibTmux.Server` is the owned handle. The name rules would split that
  // module's cleanup and recovery family by the words in each name.
  haskell: {
    server: [
      ...['CaptureRecovery', 'CleanupRecovery', 'CleanupStatus', 'CreationRecovery', 'MutationOptions', 'MutationRecovery', 'Operation',
        'Outcome', 'ReadRecovery', 'Stage', 'Status'].map((name) => `LibTmux.Server#t:${name}`),
      ...['awaitCleanup', 'cleanupFailure', 'cleanupObservation', 'creationReceipt', 'detachCaptureRecovery', 'inspectCaptureRecovery',
        'inspectCleanup', 'resumeCaptureRecovery', 'resumeCleanup'].map((name) => `LibTmux.Server#v:${name}`),
      'LibTmux.Program',
      'LibTmux.Recovery',
      ...['CleanupRecovery', 'CleanupStatus', 'CaptureRecovery', 'ReadRecovery', 'CreationRecovery', 'MutationRecovery',
        'RelocationRecovery', 'Operation', 'Status', 'Stage', 'Outcome'].map((name) => `LibTmux.Recovery#t:${name}`),
      ...['cleanupRecoveries', 'cleanupFailure', 'cleanupObservation', 'inspectCleanup', 'resumeCleanup', 'awaitCleanup',
        'detachUnresolved', 'captureRecoveries', 'recoveryOperation', 'recoveryGeneration', 'inspectCaptureRecovery',
        'resumeCaptureRecovery', 'detachCaptureRecovery', 'creationRecoveries', 'creationOperation', 'creationGeneration',
        'creationReceipt', 'inspectCreationRecovery', 'resumeCreationRecovery', 'awaitCreationRecovery', 'detachCreationRecovery',
        'mutationRecoveries', 'mutationOperation', 'mutationGeneration', 'inspectMutationRecovery', 'resumeMutationRecovery',
        'awaitMutationRecovery', 'detachMutationRecovery', 'operationStatus', 'relocationRecoveries', 'relocationReceipt',
        'inspectRelocationRecovery', 'resumeRelocationRecovery', 'awaitRelocationRecovery', 'detachRelocationRecovery']
        .map((name) => `LibTmux.Recovery#v:${name}`),
      'LibTmux.Creation#t:CreatedEntities', 'LibTmux.Creation#v:createdSlot',
      ...['Program', 'ProgramOptions', 'ProgramExit', 'StartFailure', 'StartPhase', 'ProgramScreen', 'ProgramResult',
        'ProgramRecovery', 'ProgramCleanupStatus'].map((name) => `LibTmux.Program#t:${name}`),
      ...['programOptions', 'sendProgramInput', 'readProgramScreen', 'waitProgram', 'waitProgramFor', 'terminateProgram',
        'programRecoveries', 'programCleanupFailure', 'inspectProgramCleanup', 'resumeProgramCleanup']
        .map((name) => `LibTmux.Program#v:${name}`),
      // `serverGeneration` reports it, and a reference is valid for one.
      'LibTmux.Snapshot#t:Generation',
    ],
    session: [
      'LibTmux.Creation',
      ...['InitialProcess', 'SessionOptions'].map((name) => `LibTmux.Creation#t:${name}`),
      // They encode the paths, environment and argv these options carry.
      'LibTmux.Creation#v:posixFromText', 'LibTmux.Creation#v:posixPathFromText',
      ...['createSession', 'createSessionWith', 'killSession', 'killSessionWith'].map((name) => `LibTmux.Server#v:${name}`),
    ],
    window: [
      ...['WindowSlot', 'WindowPlacement', 'WindowCollision', 'WindowOptions', 'CreatedWindow']
        .map((name) => `LibTmux.Creation#t:${name}`),
      ...['createWindow', 'createWindowWith', 'killWindow', 'killWindowWith', 'linkWindow', 'linkWindowWith',
        'unlinkWindow', 'unlinkWindowWith', 'selectWindowLink', 'selectWindowLinkWith', 'resizeWindow', 'resizeWindowWith',
        'selectLink', 'selectLinkWith', 'swapWindow', 'swapWindowWith']
        .map((name) => `LibTmux.Server#v:${name}`),
    ],
    pane: ['LibTmux.Pane', 'LibTmux.Server#t:PaneInput', 'LibTmux.Server#t:PaneText',
      ...['SplitDirection', 'SplitSize', 'SplitOptions', 'CreatedPane', 'PaneMoveOptions', 'PaneRelocationReceipt']
        .map((name) => `LibTmux.Creation#t:${name}`),
      'LibTmux.Creation#v:defaultSplitOptions', 'LibTmux.Creation#v:defaultPaneMoveOptions',
      'LibTmux.Snapshot#v:lookupPaneOccurrence',
      ...['PaneCaptureOptions', 'PaneRows', 'PaneRendering'].map((name) => `LibTmux.Pane#t:${name}`),
      'LibTmux.Pane#v:defaultPaneCapture',
      ...['PaneWaitOptions', 'PaneWaitResult', 'PaneMatch', 'PaneState', 'PaneStateWaitOptions', 'PaneStateWaitResult']
        .map((name) => `LibTmux.Server#t:${name}`),
      ...['splitPane', 'splitPaneWith', 'sendKeys', 'sendKeysWith', 'killPane', 'killPaneWith', 'capturePane', 'paneText',
        'selectExactPane', 'selectExactPaneWith', 'defaultPaneWait', 'waitForText', 'resizePane', 'resizePaneWith',
        'movePane', 'movePaneWith', 'joinPane', 'joinPaneWith', 'breakPane', 'breakPaneWith',
        'defaultPaneStateWait', 'waitForPaneState', 'waitForPane', 'selectOccurrence', 'selectOccurrenceWith',
        'splitOccurrence', 'splitOccurrenceWith', 'swapPane', 'swapPaneWith', 'resizePaneRelative', 'resizePaneRelativeWith',
        'togglePaneZoom', 'togglePaneZoomWith']
        .map((name) => `LibTmux.Server#v:${name}`)],
    options: ['LibTmux.Options', ...['setOptionWith', 'unsetOptionWith', 'setTypedOptionWith', 'unsetTypedOptionWith',
      'readOptionArray', 'setOptionArrayIndex', 'setOptionArrayIndexWith', 'appendOptionArray', 'appendOptionArrayWith',
      'unsetOptionArrayIndex', 'unsetOptionArrayIndexWith'].map((name) => `LibTmux.Server#v:${name}`)],
    // The raw command runners' options record, not a constant.
    commands: ['LibTmux.Server#t:RawCommandOptions'],
    errors: ['ConfigurationProblem', 'ObservationProblem', 'TimeoutKind', 'ArgumentError'].map((name) => `LibTmux.Server#t:${name}`),
    snapshots: ['LibTmux.Snapshot#t:TmuxText'],
  },
  // Elixir's modules are named for what they do rather than for a tmux object.
  elixir: {
    // Settings lists the option and hook tables of each tmux release.
    options: ['LibTmux.Settings'],
    queries: ['Selection', 'Schema', 'Wire'].map((name) => `LibTmux.${name}`),
    formats: ['LibTmux.Codec'],
    commands: ['Operation', 'Deadline'].map((name) => `LibTmux.${name}`),
    // Observation is a read-only control client that streams notifications
    // and pane output; Tracker keeps the latest Snapshot.
    control: ['LibTmux.Protocol', 'LibTmux.Observation'],
    snapshots: ['LibTmux.Ref', 'LibTmux.Tracker'],
  },
  lisp: {
    server: ['libtmux:client', 'libtmux:daemon'],
    session: ['libtmux:session/type'],
    window: ['libtmux:window/type', 'libtmux:window-link'],
    pane: ['libtmux:pane', 'libtmux:clear-history', 'libtmux:copy-mode', 'libtmux:current-path',
      'libtmux:dead-p'],
    client: ['libtmux:attached-client'],
    keys: ['libtmux:send-prefix', 'libtmux:send-text'],
    layout: ['libtmux:height', 'libtmux:width'],
    formats: ['libtmux.json:document-limit', 'libtmux.json:document-path', 'libtmux:display-message'],
    control: ['libtmux:wait-for'],
    snapshots: ['libtmux:active-p', 'libtmux:entity', 'libtmux:entity-data', 'libtmux:entity-model',
      'libtmux:id', 'libtmux:index', 'libtmux:name', 'libtmux:provenance', 'libtmux:refresh',
      'libtmux:same-entity-p', 'libtmux:snapshot', 'libtmux:title'],
    errors: ['libtmux:configuration-partial-records', 'libtmux:configuration-read-outcomes'],
    workspace: ['libtmux.workspace:workspace', 'libtmux.workspace:workspace-plan',
      'libtmux.workspace:workspace-result', 'libtmux.workspace:workspace-step',
      'libtmux.workspace:workspace-state', 'libtmux.workspace:workspace-inspection',
      'libtmux.workspace.cli:main'],
  },
  java: {
    commands: ['MessageLog', 'PrintedText', 'Prompt', 'Shell'].map((name) => `io.github.libtmux.${name}.${name}`),
    server: ['io.github.libtmux.IncarnationFence.IncarnationFence', 'io.github.libtmux.PrivateDaemon.PrivateDaemon'],
    pane: ['io.github.libtmux.TextWait.TextWait'],
    // What each tmux release does with a session or window name.
    version: ['io.github.libtmux.Names.Names'],
  },
  clojure: {
    server: ['libtmux.core'],
    snapshots: ['libtmux.data'],
    async: ['libtmux.async', 'libtmux.core-async'],
    // Specs that a program requires in development or tests to check shapes and instrument calls.
    testing: ['libtmux.spec'],
  },
  kotlin: {
    commands: ['Batch', 'ExecutionPolicy', 'MessageLog', 'Prompt', 'Shell', 'retryIfSafe'].map((name) => `io.github.libtmux.kotlin.${name}`),
    server: ['io.github.libtmux.kotlin.LibTmuxDsl'],
    control: ['io.github.libtmux.Channel.await', 'io.github.libtmux.Channel.awaitReservingCapacity'],
  },
  scala: {
    server: ['openInScope', 'startInScope', 'adoptInScope'].map((name) => `io.github.libtmux.scaladsl.oxdirect.${name}`),
    snapshots: [
      'io.github.libtmux.scaladsl.live.LiveView',
      'io.github.libtmux.scaladsl.streaming.Observation',
      'io.github.libtmux.scaladsl.oxdirect.liveViewInScope',
      // Which trailing spaces a CaptureSpec keeps.
      ...scalaFacades('Instances', 'LiveView', 'Observation', 'TrailingSpace'),
    ],
    pane: scalaFacades('TextWait'),
    // What a SplitSpec's pane does when its command exits.
    layout: scalaFacades('ExitBehavior'),
    commands: scalaFacades('Batch', 'Shell', 'MessageLog', 'Prompt', 'OperationReport', 'OperationOutcome', 'Idempotence',
      'generated.MessageLogOps', 'generated.PromptOps', 'generated.ShellOps'),
    control: [
      ...['Flows', 'outputInScope', 'eventsInScope'].map((name) => `io.github.libtmux.scaladsl.oxdirect.${name}`),
      ...scalaFacades('Channel', 'ControlClient', 'Delivery', 'EndReason', 'PaneOutput', 'PaneOutputDecoder', 'Termination',
        'WakeReason'),
      // The deliveries of an observation: an Iterator in direct style, a Stream in Cats, a Flow in Ox.
      ...['io.github.libtmux.scaladsl.streaming.Iterator', 'fs2.Stream', 'ox.flow.Flow']
        .flatMap((type) => ['values', 'failOnGap', 'decodeUtf8'].map((name) => `${type}.${name}`)),
    ],
    queries: scalaFacades('IterableOnce.matching'),
  },
  // What a split or a resize asks for, in cells or percent.
  csharp: { pane: ['LibTmux.TmuxSize'] },
  fsharp: {
    queries: ['LibTmux.FSharp.Selection'],
    commands: ['LibTmux.FSharp.Chain', 'LibTmux.FSharp.Retry'],
    errors: ['LibTmux.FSharp.TmuxFailure'],
  },
  cxx: {
    workspace: ['BuildEvent', 'BuildPhase', 'BuildStop'].map((name) => `libtmux::workspace::${name}`),
    server: ['libtmux::SocketSource'],
    // A token cancels a CommandOperation's wait or a WaitOptions wait.
    commands: ['CancellationCallback', 'CancellationSource', 'CancellationToken'].map((name) => `libtmux::${name}`),
    // How a wait ended, read from WaitResult::outcome beside it.
    constants: ['libtmux::WaitOutcome'],
    // ABI macros, beside LIBTMUX_ABI_NAMESPACE.
    internal: ['abi.hpp::LIBTMUX_DELETED', 'abi.hpp::LIBTMUX_LIFETIMEBOUND'],
  },
  // Private helpers of `common.py` that the model still lists.
  py: {
    internal: ['_UNUSABLE_TMUX_ERRNOS', '_COMMUNICATE_SLICE_SECONDS', '_literal', '_validate_timeout', '_resolve_timeout']
      .map((name) => `libtmux.common.${name}`),
    commands: ['libtmux.common.escape_trailing_separator'],
    keys: ['libtmux.constants.Forward'],
  },
  // The package table documents the built-in settings catalog its functions read.
  lua: {
    options: ['libtmux', 'libtmux.SettingIndex'],
  },
  ts: {
    // A journal records what a Server's observer or an event subscription reports.
    server: ['activity_journal.ActivityJournal', 'activity_journal.Activity', 'activity_journal.JournalEntry'],
    pane: ['pane_tail.ParsedCursor', 'shell_command.ShellDialect', 'shell_command.FramedSettlement',
      'shell_command.TranscriptRead', 'shell_command.ShellStop', 'types.TextLocation', 'types.TextLocatorObservation',
      'types.TextLocatorResultBase'],
    capabilities: ['types.WorkaroundId', 'types.WorkaroundRecord', 'types.WorkaroundAvailability'],
    hooks: ['types.UserEventName', 'types.ArmedEventWait'],
    formats: ['types.ArmedMonitorWait'],
    commands: ['types.BatchResults'],
  },
  raku: {
    client: ['LibTmux::Attachment'],
    commands: ['LibTmux::Batch', 'LibTmux::Batch::Batch', 'LibTmux::Batch::Evidence', 'LibTmux::Batch::Operation', 'LibTmux::Batch::Report', 'LibTmux::Types::Outcome'],
    version: ['LibTmux::Catalogue', 'LibTmux::Catalogue.catalogue', 'LibTmux::Catalogue.parse-tmux-version', 'LibTmux::Catalogue.support-policy',
      'LibTmux::Catalogue::CatalogueData', 'LibTmux::Catalogue::SupportPolicy', 'LibTmux::Types::SupportState'],
    server: ['LibTmux::Engine::Endpoint', 'LibTmux::Engine::Incarnation', 'LibTmux::Engine::Observation'],
    queries: ['LibTmux::Selection', 'LibTmux::Selection::Selection'],
    snapshots: ['LibTmux::Model::View', 'LibTmux::Types::ValueState'],
  },
  php: {
    server: ['LibTmux\\ProgramJob', 'LibTmux\\ProgramResult'],
    control: ['LibTmux\\OutputChunk', 'LibTmux\\OutputSubscription'],
    commands: ['LibTmux\\BatchItem', 'LibTmux\\BatchState', 'LibTmux\\Transport\\CommandResult'],
    layout: ['LibTmux\\Model\\FloatingPlacement', 'LibTmux\\Model\\Geometry', 'LibTmux\\Model\\PlacementKind', 'LibTmux\\Model\\TiledPlacement'],
    snapshots: ['LibTmux\\Model\\Id', 'LibTmux\\Model\\Observation'],
  },
}

/** Free functions and cmdlets need the same discovery-first order as object members. */
const LANGUAGE_ORDER: Record<string, Record<string, string[]>> = {
  // Server opens on its module, whose page holds the handle's operations.
  haskell: {
    server: ['LibTmux.Server', 'LibTmux.Server#t:Server', 'LibTmux.Server#t:ServerConfig', 'LibTmux.Server#v:serverConfig',
      'LibTmux.Server#v:withServer', 'LibTmux.Server#t:OwnedServerConfig', 'LibTmux.Server#v:defaultOwnedServerConfig',
      'LibTmux.Server#v:withOwnedServer', 'LibTmux.Server#v:killServer', 'LibTmux.Server#v:capture', 'LibTmux.Server#v:serverGeneration'],
    session: ['LibTmux.Snapshot#t:Session', 'LibTmux.Snapshot#t:SessionRef', 'LibTmux.Id#t:SessionId'],
    window: ['LibTmux.Snapshot#t:Window', 'LibTmux.Snapshot#t:WindowLink', 'LibTmux.Snapshot#t:WindowRef', 'LibTmux.Id#t:WindowId'],
    pane: ['LibTmux.Snapshot#t:Pane', 'LibTmux.Snapshot#t:PaneOccurrence', 'LibTmux.Snapshot#t:PaneRef', 'LibTmux.Id#t:PaneId'],
    client: ['LibTmux.Snapshot#t:Client', 'LibTmux.Snapshot#t:ClientAttachment'],
  },
  lean: { server: ['Tmux.Connection', 'Tmux.withConnection', 'Tmux.withConnectionReport', 'Tmux.Endpoint', 'Tmux.Daemon'] },
  ocaml: { server: ['Libtmux_unix.Client', 'Libtmux_eio.Client', 'Libtmux.Endpoint', 'Libtmux.Source', 'Libtmux.Generation'] },
  php: {
    server: ['LibTmux\\Server'],
    session: ['LibTmux\\Model\\Session', 'LibTmux\\SessionTarget'],
    window: ['LibTmux\\Model\\Window', 'LibTmux\\Model\\WindowLink'],
    pane: ['LibTmux\\Model\\Pane', 'LibTmux\\PaneTarget', 'LibTmux\\Model\\PaneRow'],
  },
  julia: Object.fromEntries(Object.entries({
    server: ['Server', 'open_server', 'with_server', 'from_env', 'OwnedServer', 'ServerIdentity'],
    session: ['sessions', 'session', 'new_session', 'rename_session', 'kill_session', 'SessionRef', 'SessionID', 'SessionWhere'],
    window: ['windows', 'window', 'new_window', 'split_window', 'select_window', 'rename_window', 'resize_window', 'link_window', 'unlink_window', 'move_window', 'swap_window', 'respawn_window', 'kill_window', 'WindowRef', 'WindowLinkRef', 'WindowID', 'WindowLink', 'WindowWhere', 'WindowLinkWhere'],
    pane: ['panes', 'select_pane', 'resize_pane', 'move_pane', 'swap_pane', 'respawn_pane', 'kill_pane', 'PaneRef', 'PaneID', 'PaneOccurrence', 'PaneOutput', 'PaneWhere'],
    client: ['clients', 'switch_client', 'detach_client', 'ClientRef', 'ClientID', 'ClientWhere'],
    hooks: ['get_hook', 'set_hook', 'unset_hook', 'HookCommand'],
    'options-functions': ['get_option', 'set_option', 'unset_option'],
    buffers: ['load_buffer', 'save_buffer', 'delete_buffer', 'BufferRef', 'BufferID'],
    environment: ['get_environment', 'set_environment', 'unset_environment', 'remove_environment', 'EnvironmentValue'],
    snapshots: ['snapshot', 'Snapshot', 'capture_pane', 'capture_bytes', 'SessionSnapshot', 'WindowSnapshot', 'PaneSnapshot', 'ClientSnapshot', 'InconsistentSnapshot'],
    control: ['open_control', 'ControlConnection', 'notifications', 'capture_baseline', 'subscribe_format', 'control_signal', 'Base.isopen', 'Base.wait', 'Base.notify', 'ObservationBaseline', 'ControlSignal'],
    commands: ['TmuxCommand', 'run_command', 'CancellationToken', 'cancel!', 'iscancelled', 'on_cancel', 'Base.close', 'CancellationSubscription', 'RequestCancelled', 'DeadlineExceeded', 'OutputLimitExceeded', 'TmuxNotFound'],
  }).map(([bucket, names]) => [bucket, names.map((name) => `LibTmux.${name}`)])),
  powershell: Object.fromEntries(Object.entries({
    server: ['New-TmuxServer', 'Get-TmuxServer', 'Connect-TmuxServer', 'Stop-TmuxServer'],
    session: ['Get-TmuxSession', 'Select-TmuxSession', 'New-TmuxSession', 'Enter-TmuxSession', 'Rename-TmuxSession', 'Remove-TmuxSession'],
    window: ['Get-TmuxWindow', 'Select-TmuxWindow', 'New-TmuxWindow', 'New-TmuxWindowLink', 'Set-TmuxWindowSize', 'Move-TmuxWindow', 'Rename-TmuxWindow', 'Remove-TmuxWindowLink', 'Remove-TmuxWindow'],
    pane: ['Get-TmuxPane', 'Select-TmuxPane', 'Get-TmuxPaneContent', 'Split-TmuxPane', 'Send-TmuxText', 'Invoke-TmuxPaneCommand', 'Wait-TmuxPaneText', 'Update-TmuxPane', 'Set-TmuxPaneSize', 'Remove-TmuxPane'],
    client: ['Get-TmuxClient', 'Get-TmuxClientAttachment', 'Update-TmuxClient'],
    hooks: ['Get-TmuxHook', 'Set-TmuxHook', 'Invoke-TmuxHook', 'Remove-TmuxHook'],
    'options-functions': ['Get-TmuxOption', 'Set-TmuxOption', 'Remove-TmuxOption'],
    environment: ['Get-TmuxEnvironment', 'Set-TmuxEnvironment', 'Remove-TmuxEnvironment'],
    commands: ['New-TmuxCommand', 'Invoke-TmuxCommand'],
    control: ['Connect-TmuxControl', 'Watch-TmuxEvent', 'Wait-TmuxChannel', 'Invoke-TmuxControlCommand', 'Disconnect-TmuxControl'],
    queries: ['New-TmuxQuery', 'Get-TmuxQueryPlan', 'Invoke-TmuxQuery', 'ConvertTo-TmuxQueryJson'],
  }).map(([bucket, names]) => [bucket, names.map((name) => `LibTmux\\${name}`)])),
}

/** Julia reads collections from an explicit snapshot, not from Server methods. */
const LANGUAGE_SHORTCUTS: Record<string, Record<string, string[]>> = {
  julia: { server: ['snapshot', 'sessions', 'windows', 'panes', 'clients'].map((name) => `LibTmux.${name}`) },
}

/** Exact editorial placements exclude rules in unrelated bucket trees. */
function languageBucket(bucket: Bucket, port: string, root = bucket.id): Bucket {
  const placements = LANGUAGE_PLACEMENTS[port] ?? {}
  const ids = bucket.id === root ? placements[root]
    : port === 'haskell' && bucket.id === 'options-functions'
      ? placements.options?.filter((id) => id.startsWith('LibTmux.Server#v:')) : undefined
  const elsewhere = Object.entries(placements)
    .flatMap(([id, symbols]) => id === root ? [] : symbols)
  const match: Match = elsewhere.length
    ? { kind: 'allOf', of: [bucket.match, { kind: 'not', of: { kind: 'id', is: elsewhere } }] }
    : bucket.match
  return {
    ...bucket,
    ...(LANGUAGE_ORDER[port]?.[bucket.id] ? { order: LANGUAGE_ORDER[port][bucket.id] } : {}),
    ...(LANGUAGE_SHORTCUTS[port]?.[bucket.id] ? { shortcuts: LANGUAGE_SHORTCUTS[port][bucket.id] } : {}),
    match: ids ? { kind: 'anyOf', of: [match, { kind: 'id', is: ids }] } : match,
    ...(bucket.children ? { children: bucket.children.map((child) => languageBucket(child, port, root)) } : {}),
  }
}

export const NAV: Record<string, PortNav> = Object.fromEntries(
  ['perl', 'powershell', 'julia', 'elixir', 'lisp', 'erlang', 'py', 'ruby', 'lua', 'ts', 'rs', 'go', 'java', 'clojure', 'kotlin', 'scala', 'fsharp', 'csharp', 'cxx', 'swift', 'ocaml', 'haskell', 'lean', 'raku', 'php'].map((port) => [
    port,
    {
      port,
      buckets: SHARED.map((bucket) => languageBucket(bucket, port)),
      unsettled: OVERRIDES[port]?.unsettled,
    },
  ]),
)
