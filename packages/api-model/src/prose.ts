import type { ApiModel, ApiProduct, ApiSymbol } from './model.ts'
import type { Resolution, Resolver } from './resolver.ts'
import { TYPE_KINDS } from './link.ts'
import { PLATFORM_REACH, builtinHref } from './builtins.ts'
import { neverLinks } from './never-links.ts'
import { isLeanName } from './languages/lean.ts'

/**
 * Whether a code span in prose is a reference to the API, and to what.
 *
 * The linker and the lint both ask this, which is the point: a lint that
 * decides separately from the thing it lints will disagree with it, and the
 * disagreement is what a reader sees. One function, two callers — the same
 * arrangement `pageSlug` already has for the route and the resolver.
 *
 * Nothing here reads a file or a JSON import, so the lint can run it in plain
 * node without Vite.
 */

export const PORT_NAME: Record<string, string> = {
  ocaml: 'OCaml',
  py: 'Python',
  perl: 'Perl',
  raku: 'Raku',
  php: 'PHP',
  ts: 'TypeScript',
  rs: 'Rust',
  go: 'Go',
  java: 'Java',
  clojure: 'Clojure',
  csharp: 'C#',
  cxx: 'C++',
  swift: 'Swift',
  ruby: 'Ruby',
  lua: 'Lua',
  kotlin: 'Kotlin',
  scala: 'Scala',
  fsharp: 'F#',
  powershell: 'PowerShell',
  julia: 'Julia',
  elixir: 'Elixir',
  haskell: 'Haskell',
  lean: 'Lean',
  lisp: 'Common Lisp',
}

/** Declarations that own a page of members. */
export const OWNER_KINDS: ReadonlySet<string> = new Set([
  'class',
  'exception',
  'interface',
  'struct', 'union',
  'trait',
  'enum',
  'module',
  'typealias',
])

/** Declarations whose children the reference tree and member pages expose. */
export function isMemberOwner(symbol: ApiSymbol): boolean {
  return Boolean(symbol.variant && symbol.variant !== 'unit') || OWNER_KINDS.has(symbol.kind) || (symbol.kind === 'constant' &&
    Boolean(symbol.declarations?.some((declaration) => declaration.kind === 'constant')))
}

/** The types that get their own page: the ones with members to put on it. */
export function ownersOf(model: ApiModel): ApiSymbol[] {
  const hasMembers = new Set(model.symbols.flatMap((s) => (s.parent ? [s.parent] : [])))
  return model.symbols.filter((s) => OWNER_KINDS.has(s.kind) && hasMembers.has(s.id))
}

/**
 * The URL segment for a symbol's page.
 *
 * `:` is not among the characters kept, and that is deliberate rather than
 * cosmetic. C++ ids look like `libtmux::AttachCommand`, and while a
 * *directory* named that is fine, a *file* named `libtmux::attachcommand.md`
 * is not: Node reads `libtmux:` as a URL scheme and the build dies with "The
 * URL must be of scheme file". The `.md` endpoint writes files, so the colon
 * has to go before it reaches a filename.
 */
export function pageSlug(id: string): string {
  return id
    .toLowerCase()
    .replaceAll('.', '-')
    .replace(/[^a-z0-9_()[\]-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
}

/** Keep an authored declaration's route when an implicit Java accessor collides. */
export function recordAccessorSlugOwner(model: ApiModel, group: ApiSymbol[]): ApiSymbol | undefined {
  if (model.port !== 'java') return undefined
  const inferred = group.filter((symbol) => {
    if (symbol.kind !== 'method' || symbol.source.line !== undefined || symbol.signatures.length !== 1) return false
    const signature = symbol.signatures[0]
    if (signature.params.length !== 0) return false
    const owner = model.symbols.find((candidate) => candidate.id === symbol.parent)
    return owner?.signatures.some((record) => /\brecord\b/.test(record.raw ?? '') &&
      record.params.some((component) => component.name === symbol.name && component.type === signature.returns))
  })
  const declared = group.filter((symbol) => !inferred.includes(symbol))
  return inferred.length > 0 && declared.length === 1 ? declared[0] : undefined
}

/**
 * Where a symbol's page is.
 *
 * Every symbol has one. This used to send members to an anchor on their
 * owner's page — `/reference/csharp/libtmux-pane/#LibTmux.Pane.CaptureAsync`
 * — which meant 10,511 of 11,592 symbols had no URL of their own, could not
 * be listed in a sidebar, and could not carry their own examples or source
 * link. learn.microsoft.com gives every method and property a page; so does
 * this now.
 *
 * The id is the page, so the mapping is total and needs no lookup: a member,
 * a member-less type and a free function all resolve the same way, where
 * before each was a separate branch and two of them were wrong often enough
 * to produce 114 links to pages that were never generated.
 *
 * Unversioned, and so not what the site renders: a reference page lives under
 * its port's version and its package's section, which this package cannot
 * know. `MentionContext.symbolHref` is how the site supplies the real one.
 */
export function hrefFor(port: string, _model: ApiModel, symbol: ApiSymbol): string {
  return `/reference/${port}/${symbol.slug ?? pageSlug(symbol.publicId ?? symbol.id)}/`
}

/**
 * Is this span a reference to a symbol, or just a word in backticks?
 *
 * The table linker's version required a call, a separator or type-casing, so
 * `wait_for` — a real Python method, named in prose as "Python's checked wait
 * is `wait_for`" — was rejected before the resolver ever saw it. A bare
 * lowercase name is admitted here, but only as a *candidate*: it still has to
 * resolve uniquely, and `notASymbol` still turns away shell commands, flags
 * and prose fragments. Widening the candidate set costs nothing when the
 * resolver is the thing that decides.
 */
export function looksLikeApiMention(text: string, port?: string): boolean {
  const t = text.trim()
  if (!t || t.length > 80) return false
  // Lean applies functions with spaces. Stripping the argument from
  // `.ok (some row)` would turn an Except value into Control.Block.ok.
  // Escaped components of a declaration can contain literal spaces.
  if (port === 'lean' && /\s/.test(t)) return isLeanName(t)
  // Common Lisp writes a call as its accessor and the object, `sessions snapshot`, with no parentheses around it.
  if (port === 'lisp' && /^[a-z][a-z0-9-]*\s+[a-z][a-z0-9-]*$/.test(t)) return true
  // Two words with no call is prose, not a symbol — "go generate ./tmux".
  if (/\s/.test(t) && !/\(/.test(t)) return false
  if (/\(/.test(t)) return true
  if (/[.:]|->/.test(t)) return true
  if (/^[A-Z][A-Za-z0-9_]*$/.test(t)) return true
  if (/^(?:[\w.]+\\)?[A-Z][A-Za-z]+-[A-Za-z][\w]*$/.test(t)) return true
  // PHP qualifies a type with its namespace, `LibTmux\Server`.
  if (port === 'php' && /^\\?[A-Z]\w*(?:\\[A-Z]\w*)+$/.test(t)) return true
  // Clojure's `data/windows`: the alias of a namespace, a slash and the var.
  if (port === 'clojure' && /^[a-z][\w.-]*\/[a-z][\w*+!?<>=-]*$/.test(t)) return true
  // Erlang names a function with its arity, `to_list/1`.
  if (port === 'erlang' && /^[a-z_]\w*\/\d+$/.test(t)) return true
  // `wait_for`, `capture_pane`, `activeWindow`, `same-entity?`: an identifier, admitted as a
  // candidate for the resolver to accept or reject.
  return /^@?[a-z_][A-Za-z0-9_-]*[!?]?$/.test(t)
}

/**
 * The port a sentence is talking about.
 *
 * "Python's checked wait is `wait_for`" names its port in the words before
 * the span, and that beats the page's own language — a Java page saying what
 * Python does should link to Python. Only the nearest name counts, and only
 * within the same sentence, so a paragraph that mentions four ports does not
 * attribute all of them to the last span.
 */
export function portFromSentence(before: string): string | undefined {
  const sentence = (before.split(/(?<=[.!?])\s+(?=[A-Z])/).pop() ?? before)
  return namedPorts(sentence).at(-1)?.port
}

/**
 * The languages a text names, in the order it names them, each with where. A path, a URL, a file with an anchor
 * (`options-table.c#L359`) and a dotted or scoped name (`java.util.Set`, `std::map`) are code: they name a place or a symbol,
 * and a language only by the letters inside them.
 */
export function namedPorts(text: string): { port: string; at: number }[] {
  const prose = text.split(/\s+/).filter((token) => !/[\\/_()]|:\/\/|\w[.:]\w/.test(token)).join(' ')
  const found: { port: string; at: number }[] = []
  for (const [slug, pattern] of PORT_WORDS) {
    pattern.lastIndex = 0
    for (const match of prose.matchAll(pattern)) found.push({ port: slug, at: match.index })
  }
  return found.sort((a, b) => a.at - b.at)
}

/**
 * A language's name as a whole word: `Java` is not `JavaScript`, `Go` is not `algorithm` or `going`, and `C#` is not
 * the end of `table.c#L359`. `Go` is also an English verb, so it is read only with its capital.
 */
const PORT_WORDS: [string, RegExp][] = Object.entries(PORT_NAME).map(([slug, name]) => [
  slug, new RegExp(`(?<![A-Za-z0-9#+])${name.replace(/[+#.]/g, '\\$&')}(?![A-Za-z#+])`, name === 'Go' ? 'g' : 'gi'),
])

/**
 * Whether a failure to resolve is worth reporting.
 *
 * `looksLikeApiMention` is deliberately wide — a bare `wait_for` is a real
 * method and has to be offered to the resolver. But most bare lowercase words
 * in backticks are not references at all: `pytest`, `sleep`, `bool`, `q`,
 * `width`. Reporting every one of those as a dangling reference buried the 8
 * that matter under 265 that do not, which is how a ceiling stops being read.
 *
 * So: attempt the wide set, report only the narrow one. A span with a call, a
 * path separator or type-casing was meant as a reference, and its failure is
 * a fact about the corpus. A bare word that resolves is a bonus; a bare word
 * that does not is just a word.
 */
export function isLikelyReference(text: string): boolean {
  const t = text.trim()
  return /\(/.test(t) || /[.:]|->/.test(t) || /^[A-Z][A-Za-z0-9_]*$/.test(t)
    || /^(?:[\w.]+\\)?[A-Z][A-Za-z]+-[A-Za-z][\w]*$/.test(t)
}

/**
 * Spans that are code but are not this estate's API, with the reason.
 *
 * The list is the deliverable half of "zero unresolved": every remaining
 * failure is either something to fix or something named here. Each entry says
 * what the category is, so a reader can disagree with the category rather
 * than guess at a regex.
 */
const NOT_API: { why: string; test: RegExp }[] = [
  // tmux's own format language: `#{pane_id}`, `#{...}`. Never a symbol.
  { why: 'tmux format token', test: /^#\{/ },
  // Environment variables and tmux option names are SCREAMING_CASE and
  // belong to tmux or the shell, not to a port.
  { why: 'environment variable', test: /^[A-Z][A-Z0-9_]{2,}$/ },
  // `CC` names the C compiler. Two letters is too short for the pattern above,
  // which would also take a module such as `IO`, so it is named.
  { why: 'environment variable', test: /^CC$/ },
  { why: 'single-letter flag or type parameter', test: /^[A-Z]$/ },
  // A tmux release, its candidates and development builds: `3.3a`,
  // `3.8-rc2`, `next-3.9`. A version names tmux, not a port's symbol.
  { why: 'tmux release name', test: /^(?:next-)?\d+\.\d+[a-z]?(?:-rc\d*)?$/ },
  // The same shapes written as a pattern: `X.Y-rc`, `X.Ya-rcN`, `next-X.Y`.
  { why: 'tmux release pattern', test: /^(?:next-X\.Y|X\.Y[a-z]?(?:-rcN?)?)$/ },
  // A terminfo capability: `Ms` sets the clipboard. Two letters, so the environment-variable pattern misses it.
  { why: 'terminfo capability', test: /^Ms$/ },
  { why: 'operating system', test: /^(?:Linux|FreeBSD|OpenBSD|NetBSD)$/ },
  // Big-O notation: `O(1)` ID indexes.
  { why: 'complexity notation', test: /^O\([^)]*\)$/ },
  // A shell or PowerShell variable and what it reaches: `$captured.Windows[0]`.
  { why: 'variable expression', test: /^\$[A-Za-z_]/ },
  // An expression, not a name: it carries arguments, a string, or a glob.
  { why: 'expression, not a symbol', test: /["']|\*|=>|\.\.\./ },
  { why: 'expression, not a symbol', test: /^\(|,\s/ },
  // A call whose arguments are spelled out — `snapshot.windows(of: session)`,
  // `fields.pane_active.eq(true)` — is an example, not a name.
  { why: 'call with arguments', test: /\([^)]*[\s:][^)]*\)/ },
  // A keyword argument with its value: `mode=:rendered`, `encoding=:tmux`.
  { why: 'keyword argument with a value', test: /^[a-z_]\w*=[^=]/ },
  // Two members of one module written as a brace group: `LibTmux.Option.{get!,set!}`.
  { why: 'group of names', test: /\.\{[^}]+\}$/ },
  // A file in the port's repository: `scripts/Live.lean`.
  { why: 'file path', test: /^(?:[\w-]+\/)+[\w.-]+\.[a-z]+$/ },
  // A YAML key or a doc marker: `environment:`, `docs:watching`.
  { why: 'configuration key', test: /:$|^[a-z]+:[a-z]/ },
  { why: 'Cabal project file', test: /^cabal\.project$/ },
  // Bundler's manifest, named in prose as the file a Ruby page saves beside its program.
  { why: 'Bundler manifest file', test: /^Gemfile$/ },
  // The Clojure CLI and sbt build files a JVM guide saves beside its program.
  { why: 'build manifest file', test: /^(?:deps\.edn|build\.sbt)$/ },
  // A CPAN distribution's changelog, named in prose as a file.
  { why: 'CPAN changelog file', test: /^Changes$/ },
  // A versioned wire format: `libtmux.where/v1`.
  { why: 'wire format name', test: /\/v\d+$/ },
  // A query path with an operator segment: `pane.where.width.-gte`.
  { why: 'query path', test: /\.-\w/ },
  // A fragment beginning with the separator — `.filter()`, `.gt(...)` — names
  // a method without its receiver, so there is nothing to resolve against.
  { why: 'method without a receiver', test: /^[.:]/ },
  // Test and example fixtures live in files the extractors exclude, so they
  // are real classes that are deliberately not public API.
  // `Example.check`, the assertion helper a program's support file adds, belongs to the fixture too.
  { why: 'test or example fixture', test: /(Tests?|TestCase|RunTest)$|^Test[A-Z]|^Example(?:\(\)|\.\w+[?!]?(?:\(\))?)?$/ },
]

/** The consumer test projects in libtmux-dotnet's tests/ directory, which a C# or F# guide may name. */
const DOTNET_TEST_PROJECTS = ['LibTmux.PackageConsumer', 'LibTmux.FSharp.PackageConsumer', 'LibTmux.FSharp.Sdk10Consumer']

/** Why this span is not an API reference, or undefined if it might be. */
export function notApiReason(text: string, port?: string): string | undefined {
  const t = text.trim()
  if (port === 'haskell' && t === 'With') return 'deadline variant suffix'
  // The runtime's memory budget, `LibTmux.Internal.Budget`: the status guide sizes captures by it, and no public module exports it.
  if (port === 'haskell' && t === 'Budget') return 'internal Haskell type'
  // The schema the capability registry's JSON projection names, such as `libtmux-haskell.capabilities/1`.
  if (port === 'haskell' && /^libtmux-haskell\.[a-z-]+\/\d+$/.test(t)) return 'manifest schema name'
  if (port === 'elixir') {
    // The overview names these planned features before they have reference pages.
    if (['Query', 'Batch', 'Plan', 'Observation', 'Tracker'].includes(t)) return 'planned Elixir feature'
    // Modules a guide asks the reader to write: `lib/embedded_escript_pane.ex`.
    if (['ApplicationConnection', 'EmbeddedEscriptPane'].includes(t)) return 'example module'
    if (t === 'r1:N') return 'capture row prefix'
  }
  // A test project in libtmux-dotnet's tests/: the F# guide names `LibTmux.FSharp.Sdk10Consumer` as
  // the application that verifies its FSharp.Core floor. Each builds an executable, not a library type.
  // Only these names: another `…Consumer` is the resolver's, and reported when it finds nothing.
  if ((port === 'fsharp' || port === 'csharp') && DOTNET_TEST_PROJECTS.includes(t)) return 'test project'
  // A cmdlet's FullyQualifiedErrorId, which a guide names so a script can catch it.
  if (port === 'powershell' && /^Tmux\.[A-Z][A-Za-z]*Failed$/.test(t)) return 'PowerShell error ID'
  // The module that installs from the PowerShell Gallery, named beside Install-Module.
  if (port === 'powershell' && t === 'PSResourceGet') return 'PowerShell module name'
  // A `-Criteria` key: `Name = 'editor'` matches the queried window's name, a property the model gives no page.
  if (port === 'powershell' && t === 'Name') return 'query criterion key'
  // A Lean core namespace the package builds on, and the timer module it avoids; the Lean manual documents
  // both by function or type, not by module.
  if (port === 'lean' && (t === 'IO.Process' || t === 'Std.Async.Timer')) return 'Lean core module or namespace'
  // What the control guide explains its waits by: the library's own `Tmux.Internal.Gate`, and the C function
  // under `IO.FS.Handle.read`.
  if (port === 'lean' && t === 'Gate') return 'internal Lean type'
  if (port === 'lean' && t === 'std::fread') return 'C function'
  // `Tmux.Format`, named for its schemas, and the optional `Tmux.Proofs` library: the model gives neither
  // a page, only `Tmux.Format.Schema` and the theorems in their own namespaces.
  if (port === 'lean' && (t === 'Format' || t === 'Tmux.Proofs')) return 'Lean namespace without a page'
  if (port === 'scala') {
    if (/^Some\((?:-?\d+L?|true|false)\)$/.test(t)) return 'option value'
    if (/^F\[.*\]$/.test(t)) return 'effect type'
    if (t === '_root_.') return 'Scala root package prefix'
    if (t === 'PascalCase') return 'naming convention'
  }
  // The schema that libtmux-jackson writes into a serialized filter.
  if (t === 'libtmux.filter/1') return 'schema name'
  for (const { why, test } of NOT_API) {
    if (port === 'lisp' && why === 'configuration key' && /^libtmux(?:\.[\w-]+)*:[\w-]+$/.test(t)) continue
    if (test.test(t)) return why
  }
  return undefined
}

/**
 * Why the sentence before a span says it is not API, for a span that resolved to nothing.
 *
 * Only the words around it tell `Enter` in "key names such as `Enter`" from a type, or `error.message` in
 * "with `--json`, the refusal is in `error.message`" from a method: spelled alone each reads as a symbol.
 * It is asked after resolution fails, so a name the port defines still links wherever it is written.
 */
export function notApiInContext(text: string, before: string | undefined): string | undefined {
  const t = text.trim()
  const sentence = (before ?? '').split(/(?<=[.!?])\s+(?=[A-Z])/).pop() ?? ''
  const keyNames = /\b(?:key\s+names?\s+(?:such as|like|including)|tmux\s+recognizes\s+names?\s+such as)\b/i.test(sentence)
  if (/^[A-Z][A-Za-z0-9]*$/.test(t) && (keyNames || (t === 'Enter' && /\bsend-keys\b/.test(sentence)))) return 'tmux key name'
  if (/^[A-Z][A-Za-z0-9]*$/.test(t) && /\b(?:typ(?:e|es|ing)\s+the\s+word|(?:screen|output)\s+contains)\s*$/i.test(sentence)) return 'literal text'
  if (/^[a-z_]\w*(?:\.[a-z_]\w*)+$/.test(t) && /\bjson\b/i.test(sentence)) return 'field of JSON output'
  return undefined
}

export type MentionDecision =
  | { kind: 'link'; port: string; href: string; title: string; external: boolean }
  | { kind: 'skip'; why: string }
  | { kind: 'unresolved'; why: string; tried: string[] }

export interface MentionContext {
  pagePort?: string
  /**
   * Whether the page itself says `pagePort` is its language: its own port, a fence's language, a port-labelled row or section.
   * A page that is shared by every port is rendered once for each, so the port it is rendered for says where it is read, not
   * what it is about. A bare lowercase word is then not linked to that port's standard library or builtins: it is as likely a
   * shell command or an English word as a name, and `exit` in a sentence about a shell is not Python's, nor `timeout` in
   * one about coreutils Elixir's type. A name that carries its own evidence (`Base.strip`, `BTreeMap`, a call) still links.
   * Left unset, the page is taken to say its language.
   */
  languageSaid?: boolean
  product?: ApiProduct
  before?: string
  /**
   * Where this site puts a symbol and a module index.
   *
   * A reference URL carries a port, a version and a product, and only the
   * site knows which version a port is publishing. Tooling that asks whether
   * a span resolves at all — `check-api-links` — leaves these unset and takes
   * the unversioned default below.
   */
  symbolHref?: (port: string, symbol: ApiSymbol) => string
  moduleHref?: (port: string, module: string) => string
}

/**
 * The member that the one type named earlier in its sentence has, for a bare name that resolves to nothing alone.
 *
 * "`SendKeysRequest` converts with `ToCommands`" means `SendKeysRequest.ToCommands`, though `TmuxChaining` has a
 * `ToCommands` too. The name must be two words or more, as `ToCommands` is: `Id`, `Width` or `name` is as likely a
 * parameter or a map key of something else. A word counts only where the model says it is a type: Julia's `Base` and
 * C#'s `LibTmux` are a module and a namespace. The member must be a page of this site, and two named types that both
 * have it leave the name unresolved.
 */
function memberOfNamedType(
  text: string,
  before: string | undefined,
  ports: readonly string[],
  resolve: (port: string, name: string) => Resolution,
  link: (port: string, res: Resolution) => MentionDecision | undefined,
): MentionDecision | undefined {
  if (!/^[A-Za-z]\w*(?:[a-z\d][A-Z]|_[A-Za-z])\w*$/.test(text)) return undefined
  // A sentence ends at `.`, `!` or `?` and a space whatever comes next, since the build drops a code span's backticks
  // and the next sentence may open with a lowercase name. An abbreviation only shortens it.
  const sentence = (before ?? '').split(/(?<=[.!?])\s+/).pop() ?? ''
  // A whole name only: not the tail of `Get-TmuxHook`, `$Server` or `libtmux::Server`.
  const types = new Set([...sentence.matchAll(/(?<![\w.:$-])[A-Z]\w*(?:\.[A-Z]\w*)*/g)].map((match) => match[0]).filter((type) => type !== text))
  for (const port of ports) {
    const owners = new Map<string, MentionDecision>()
    for (const type of types) {
      const res = resolve(port, type)
      const kind = 'symbol' in res ? res.symbol.kind : res.how === 'federated' ? res.kind : undefined
      if (!kind || !TYPE_KINDS.has(kind)) continue
      const member = link(port, resolve(port, `${type}.${text}`))
      if (member?.kind === 'link' && !/^https?:\/\//i.test(member.href)) owners.set(member.href, member)
    }
    if (owners.size) return owners.size === 1 ? [...owners.values()][0] : undefined
  }
  return undefined
}

/**
 * Resolve one span, in order of how much the context tells us.
 *
 * The sentence first, then the page's own port, then the estate — and the
 * last of those only when exactly one port claims the name, because a name
 * that four ports define is not disambiguated by trying all four.
 */
export function decideMention(
  text: string,
  ctx: MentionContext,
  resolver: Resolver,
  models: Record<string, ApiModel>,
): MentionDecision {
  const said = ctx.before ? portFromSentence(ctx.before) : undefined
  if (!looksLikeApiMention(text, said ?? ctx.pagePort)) return { kind: 'skip', why: 'not a mention' }
  const never = neverLinks(text)
  if (never) return { kind: 'skip', why: never }
  // Tools.deps names a package with a slash; only registered coordinates are packages, not vars.
  if (ctx.pagePort === 'clojure' && models.clojure?.sources?.some((source) => source.package.replace(':', '/') === text)) {
    return { kind: 'skip', why: 'a dependency coordinate' }
  }

  const link = (port: string, res: ReturnType<Resolver['resolve']>): MentionDecision | undefined => {
    if (res.how === 'federated') {
      return { kind: 'link', port, href: res.href, title: `${text}: ${res.project}`, external: true }
    }
    if (res.how === 'module-index') {
      const href = ctx.moduleHref?.(port, res.module) ?? `/reference/${port}/#${res.module}`
      return { kind: 'link', port, href, title: `${res.module}: module`, external: false }
    }
    // Every outcome that carries a symbol, not just the two most common.
    // `module` and `chained` resolve to a real symbol too — dropping them
    // lost `tmuxtest.WaitForText`, which the resolver had answered correctly.
    if (res.how === 'unique' || res.how === 'scoped' || res.how === 'chained' || res.how === 'module') {
      const model = models[port]
      if (!model) return undefined
      return {
        kind: 'link',
        port,
        href: ctx.symbolHref?.(port, res.symbol) ?? hrefFor(port, model, res.symbol),
        title: `${res.symbol.publicId ?? res.symbol.id}: ${PORT_NAME[port] ?? port}`,
        external: false,
      }
    }
    return undefined
  }

  // The sentence says which variant of a mirrored API it is about when it names it: an async `capture_pane` is not the synchronous one.
  const scope = { mirrored: /\basync/i.test((ctx.before ?? '').split(/(?<=[.!?])\s+(?=[A-Z])/).pop() ?? '') }
  // A port that already goes to the named language (Scala to Java) stays itself: the sentence is about its wrappers. It answers first,
  // with its own symbols and its curated names; what only the language's inventory has is the language's, and the sentence says so.
  const reached = Boolean(said && ctx.pagePort && said !== ctx.pagePort && PLATFORM_REACH[ctx.pagePort]?.includes(said))
  const named = reached ? undefined : said
  const stated = (reached ? [ctx.pagePort, said] : [named, ctx.pagePort]).filter((port): port is string => Boolean(port && models[port]))
  const tried: string[] = []
  let ambiguous = false
  for (const port of stated) {
    // The language of a build that the page does not name is where the page is read: it owns the library's symbols, not the language's.
    const unsaid = port === ctx.pagePort && port !== named && ctx.languageSaid === false && !isLikelyReference(text)
    const res = resolver.resolve(port, text, ctx.product, scope)
    ambiguous ||= res.how === 'ambiguous'
    tried.push(`${port}:${res.how}`)
    // The page port answers with a symbol or a curated name, which the resolver files under the port's own name. A hit in any other
    // inventory, the JDK's or the parent library's (each build names that one differently), is the language's: the sentence says
    // which, and the language answers next.
    if (reached && port === ctx.pagePort && res.how === 'federated' && res.project !== PORT_NAME[port]) continue
    const hit = link(port, res)
    if (hit) {
      if (hit.kind === 'link' && /^https?:\/\//i.test(hit.href) && unsaid) return { kind: 'skip', why: 'a bare word on a page that does not say its language' }
      return hit
    }
    const builtin = builtinHref(port, text)
    if (builtin) {
      if (unsaid) return { kind: 'skip', why: 'a bare word on a page that does not say its language' }
      return { kind: 'link', port, href: builtin, title: `${text}: ${PORT_NAME[port]}`, external: true }
    }
  }
  // A known language must never resolve a similarly named API in another port.
  if (tried.length) {
    if (ambiguous) return { kind: 'skip', why: 'ambiguous within the stated port; qualify the receiver to link it' }
    const owned = memberOfNamedType(text, ctx.before, stated, (port, name) => resolver.resolve(port, name, ctx.product, scope), link)
    if (owned) return owned
    const context = notApiInContext(text, ctx.before)
    return context ? { kind: 'skip', why: context } : { kind: 'unresolved', why: 'not defined in the stated port', tried }
  }

  // Nothing said which language. One claimant is an answer; several are not.
  const claims: { port: string; decision: MentionDecision }[] = []
  for (const port of Object.keys(models)) {
    const res = resolver.resolve(port, text, ctx.product, scope)
    tried.push(`${port}:${res.how}`)
    const hit = link(port, res)
    if (hit) claims.push({ port, decision: hit })
  }
  if (claims.length === 1) return claims[0]!.decision
  if (claims.length > 1) {
    // Several ports define this name and nothing said which is meant. Leaving
    // it plain is the decision the goal asks for — a wrong link costs more
    // than a missing one — so it is a skip, not a failure. In a port build
    // `ctx.pagePort` is set and this branch is not reached.
    return { kind: 'skip', why: `ambiguous across ${claims.map((c) => c.port).join(', ')}` }
  }
  const context = notApiInContext(text, ctx.before)
  return context ? { kind: 'skip', why: context } : { kind: 'unresolved', why: 'no port defines it', tried }
}

export type PathDecision =
  | { kind: 'link'; port: string; path: string; dir: boolean }
  | { kind: 'skip'; why: string }
  | { kind: 'unresolved'; why: string }

/**
 * A path named in prose, resolved against the files a port actually ships.
 *
 * Prose does not write paths the way a repository stores them. It says
 * `pane.py` when it means `src/libtmux/pane.py`, `tmux/tmuxtest/` when it
 * means a directory rather than a file, and `examples/.../Build.java` when
 * the middle is too long to be worth printing. Matching literally reported 67
 * of 167 paths as missing when almost none of them were.
 *
 * So: an exact path wins, then a directory prefix, then a unique basename —
 * and the port comes from the same places a symbol's does, because
 * `pane.py` exists in more than one of these repositories.
 *
 * @param trees port slug to the set of paths that port holds at the revision
 * its model records.
 */
export function decideFilePath(
  text: string,
  ctx: { pagePort?: string; before?: string },
  trees: Record<string, ReadonlySet<string>>,
): PathDecision {
  const t = text.trim()
  // Not a repository path: an absolute path is a machine's, and an elided one
  // names no file that could be opened.
  if (t.startsWith('/') || t.startsWith('~')) return { kind: 'skip', why: 'absolute path' }
  if (t.includes('...')) return { kind: 'skip', why: 'elided path' }
  // `src/{server,session}/` is one span naming several paths. Linking it
  // would have to pick one; saying so is better than picking.
  if (/[{}*]/.test(t)) return { kind: 'skip', why: 'pattern, not a path' }
  if (/\b(?:save|write|create)\b[^.!?]*\bas\s*$/i.test(ctx.before ?? '')) {
    return { kind: 'skip', why: 'file created by the example' }
  }

  const dir = t.endsWith('/')
  const needle = dir ? t.slice(0, -1) : t
  /**
   * Exact, then prefix, then suffix — and a suffix only when it is unique.
   *
   * Prose writes the tail of a path, not the whole of it:
   * `examples/orchestrate.rs` for `crates/libtmux/examples/orchestrate.rs`,
   * `_generated/` for `packages/libtmux/src/_generated/`. Matching only from
   * the repository root called both of those missing.
   *
   * Uniqueness is what keeps it honest. Four files are called `settings.rs`,
   * so that span is ambiguous rather than resolved, and saying so tells the
   * author to write the path out — which is more useful than a link to
   * whichever one sorted first.
   */
  let generic = false
  const claims = (port: string): { path: string; dir: boolean; ambiguous?: true } | undefined => {
    const tree = trees[port]
    if (!tree) return undefined
    if (!dir && tree.has(needle)) return { path: needle, dir: false }

    const asDir = `${needle}/`
    for (const p of tree) if (p.startsWith(asDir)) return { path: needle, dir: true }

    const dirHits = new Set<string>()
    const fileHits: string[] = []
    for (const p of tree) {
      if (!dir && p.endsWith(`/${needle}`)) fileHits.push(p)
      const at = p.indexOf(`/${needle}/`)
      if (at !== -1) dirHits.add(p.slice(0, at + 1 + needle.length))
    }
    if (!dir && fileHits.length === 1) return { path: fileHits[0]!, dir: false }
    if (dirHits.size === 1) return { path: [...dirHits][0]!, dir: true }
    // A bare name matching several files is prose describing a kind of file,
    // not a claim about one: "a `settings.rs` per tier", "`capabilities.hpp`
    // are separate headers". Written with a directory it would be a claim,
    // and a wrong one is worth reporting — bare, it is generic and correct.
    if (!needle.includes('/') && (fileHits.length > 1 || dirHits.size > 1)) {
      generic = true
      return undefined
    }
    if (fileHits.length > 1 || dirHits.size > 1) return { path: needle, dir, ambiguous: true }
    return undefined
  }

  const named = ctx.before ? portFromSentence(ctx.before) : undefined
  for (const port of [named, ctx.pagePort]) {
    if (!port) continue
    const hit = claims(port)
    if (hit?.ambiguous) return { kind: 'unresolved', why: `several files named this in ${port} — write the path out` }
    if (hit) return { kind: 'link', port, path: hit.path, dir: hit.dir }
  }
  if (named || ctx.pagePort) return generic
    ? { kind: 'skip', why: 'names a kind of file, not one path' }
    : { kind: 'unresolved', why: 'not held by the stated port' }
  const all = Object.keys(trees).flatMap((port) => {
    const hit = claims(port)
    return hit && !hit.ambiguous ? [{ port, path: hit.path, dir: hit.dir }] : []
  })
  if (all.length === 1) return { kind: 'link', ...all[0]! }
  if (all.length > 1) return { kind: 'unresolved', why: `held by ${all.map((a) => a.port).join(', ')}` }
  if (generic) return { kind: 'skip', why: 'names a kind of file, not one path' }
  return { kind: 'unresolved', why: 'no port holds it' }
}
