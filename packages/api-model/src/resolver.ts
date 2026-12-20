import type { ApiModel, ApiProduct, ApiSymbol, SymbolKind } from './model.ts'
import { symbolEntries, type InventoryEntry } from './inventory.ts'
import { modulesIn, qualifiedNameOf } from './modules.ts'
import { CURATED_BEFORE_INVENTORY, NOT_THE_JDKS, builtinHref } from './builtins.ts'

/**
 * One resolver for every place a symbol is mentioned: a prose table cell, a
 * doc-comment role, a type annotation.
 *
 * The design is the one four rounds of spikes converged on
 * (`.git/spike/cross-language-interlinking.md`), and two of its rules exist
 * because a more obvious alternative was measured and lost:
 *
 * - **Tail-first.** Resolve the last segment, then scope by the one before it.
 *   Walking the path from the head scored 46% against tail-first's 66% on the
 *   same corpus, because prose receivers are conventional stand-ins
 *   (`server`, `session`, `snapshot`) and not expressions to evaluate.
 *   Chain-following survives only as a fallback, where it adds 12 more.
 * - **No column headers.** Using a table's column header as a scope resolved
 *   exactly zero, and structurally: columns whose header names a type hold
 *   cells that already carry a receiver, and cells lacking one sit under
 *   semantic headers ("Exactly-one", "Empty"). Do not retry this.
 */

export type Resolution =
  | { how: 'unique' | 'scoped' | 'chained' | 'module'; symbol: ApiSymbol; port: string }
  | { how: 'module-index'; module: string; port: string }
  /** `kind` is the declaring model's, for an inventory made from a model, such as a parent library's. */
  | { how: 'federated'; href: string; project: string; kind?: SymbolKind }
  | { how: 'ambiguous'; candidates: number }
  | { how: 'no-symbol' }
  | { how: 'not-a-symbol'; why: string }

/** Kinds that can own members, and therefore act as a scope. */
const TYPE_KINDS = new Set(['class', 'struct', 'union', 'interface', 'enum', 'trait', 'exception', 'module', 'typealias'])

/**
 * Ecosystems with no `objects.inv` to federate against.
 *
 * Sphinx projects publish inventories; javadoc and pkg.go.dev do not. Their
 * URLs are derivable from the qualified name instead — the same federation
 * idea with a template where a file would be. Naming that difference beats
 * pretending an inventory exists.
 */
export interface UrlTemplate {
  project: string
  prefixes: string[]
  href: (qualified: string) => string
  /**
   * Ports this template answers for. Omitted means every port, which is
   * almost never what a language's standard library wants: unscoped, the Go
   * template claimed `time.sleep()` in Python prose and the Java one claimed
   * `Stream.filter()`.
   */
  langs?: string[]
}

/**
 * The package a port's prose means when it does not say.
 *
 * Every port ships several: Rust has `libtmux` plus `tmux-workspace`, Go
 * `tmux` plus `tmuxq` and `workspace`. The core one is where an unqualified
 * `Window` comes from. Rust's `libtmux` holds a blocking and a Tokio client
 * with the same types, and its guides await theirs, so they mean the Tokio
 * client's; a name the Tokio client lacks, or `blocking::Server`, is read
 * from `libtmux`. A list is tried in order.
 */
export const DEFAULT_PRIMARY_MODULES: Record<string, string | readonly string[]> = {
  py: 'libtmux',
  ts: 'libtmux',
  rs: ['libtmux.tokio', 'libtmux'],
  go: 'tmux',
  java: 'io.github.libtmux',
  kotlin: 'io.github.libtmux.kotlin',
  scala: 'io.github.libtmux.scaladsl',
  fsharp: 'LibTmux.FSharp',
  csharp: 'LibTmux',
  cxx: 'libtmux',
  swift: 'LibTmux',
  powershell: 'LibTmux',
  julia: 'LibTmux',
  elixir: 'LibTmux',
  perl: 'LibTmux',
  lisp: 'libtmux',
  raku: 'LibTmux',
}

export const DEFAULT_TEMPLATES: UrlTemplate[] = [
  {
    project: 'Go standard library',
    langs: ['go'],
    prefixes: ['errors.', 'context.', 'fmt.', 'io.', 'os.', 'time.', 'sync.', 'strings.'],
    href: (q) => {
      const i = q.indexOf('.')
      return 'https://pkg.go.dev/' + q.slice(0, i) + '#' + q.slice(i + 1)
    },
  },
]

/**
 * The namespace segment that marks a package as the mirror of another, per port.
 *
 * Perl's `LibTmux::Async::Server` carries every `LibTmux::Server` method with a future for a result. A bare `capture_pane`
 * is the original's unless its sentence says it is about the mirror, so the mirror gives way when its original is a
 * candidate too. A port is listed only when its mirror is a whole package that repeats the original's names.
 */
const MIRROR_NAMESPACES: Record<string, string> = { perl: 'Async' }

/**
 * Ports whose bare member name goes to the declaration when subclasses inherit copies of it.
 *
 * Perl's `Selection` subclasses each list `where` and `grep`, and only `Selection` writes them. Python's and Lua's
 * inherited fields are the same shape, but a bare `pane_id` there is also a tmux format token and a bare `argv` an English
 * word for a table key, so those ports keep refusing until their prose has been read for it.
 */
const DECLARATION_OVER_INHERITED: ReadonlySet<string> = new Set(['perl'])

/** The number of arguments in an Erlang call's argument text, or undefined when counting commas would be a guess. */
function erlangArity(args: string): number | undefined {
  if (!args.trim()) return 0
  // A fun, a case or a binary carries commas and arrows of its own.
  if (/->|\b(?:fun|begin|case|if|receive|try|end)\b|<<|["'$]/.test(args)) return undefined
  let depth = 0
  let arity = 1
  for (const ch of args) {
    if ('([{'.includes(ch)) depth++
    else if (')]}'.includes(ch)) depth--
    else if (ch === ',' && depth === 0) arity++
  }
  return depth === 0 ? arity : undefined
}

/**
 * Text that looks like a call but is not a symbol reference.
 *
 * Excluding these gained three points where the cleverest idea tried in the
 * spikes gained zero. A denominator full of things that can never resolve
 * makes a resolver look worse than it is and hides the failures that matter.
 */
export function notASymbol(text: string, port?: string): string | undefined {
  if (/^libtmux\.docs\.(?:socket|binary)$/.test(text)) return 'an example fixture system property'
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return 'a protocol URI'
  if (/^(?:net|v)?\d+\.\d+(?:\.\d+)?(?:[a-z]|[-+][\w.-]+)?$/.test(text)) return 'a version'
  if (/^(?:net|v)?\d+(?:\.\d+)*\.[xXnN]$/.test(text)) return 'a version line'
  // `X.Y` stands for a release number and `X.Y-rcN` for one of its candidates.
  if (/^v?[XYZ](?:\.[XYZ])+(?:-[a-z]+N)?$/.test(text)) return 'a version placeholder'
  if (port !== 'lisp' && /^\w+(?:\.\w+)+:[\w.-]+(?::[\w.<>{}-]+)?$/.test(text)) return 'a dependency coordinate'
  // `objects.inv` is the published Sphinx inventory, named by the setup guides next to a Python fence.
  if (/\.(?:tsv|html|inv|lisp|asd|conf|sock|txt|gz)$/.test(text)) return 'a filename'
  if (/\.(py|ts|go|rs|java|kt|kts|scala|cs|fs|fsi|fsproj|properties|cpp|hpp|c|h|lua|rb|swift|jl|exs?|ps1|psm1|psd1|ml|mli|opam|md|json|ya?ml|toml|sh)\b/.test(text)) return 'a filename'
  if (/^[A-Za-z_][\w-]*:\d+$/.test(text)) return 'a numeric label'
  // Perl's examples are `.pl` programs, and its guides name third-party CPAN modules beside the LibTmux ones.
  if (port === 'perl' && /\.(?:pl|pm|pod)$/.test(text)) return 'a filename'
  if (port === 'perl' && /^(?!LibTmux(?:::|$))[A-Z]\w*(?:::\w+)+$/.test(text)) return 'a module outside the LibTmux namespace'
  // Erlang's rebar files and sources, and the getopt strings of the command capability tables: atoms and modules are lowercase.
  if (port === 'erlang' && /\.(?:erl|hrl|config|lock)$/.test(text)) return 'a filename'
  if (port === 'erlang' && /^[A-Za-z:]*[A-Z][A-Za-z:]*$/.test(text)) return 'a command option string'
  if (/(^|\s)--?[A-Za-z]/.test(text)) return 'a command-line flag'
  if (/^[A-Z_][A-Z0-9_]*=/.test(text)) return 'an environment assignment'
  if (/^(?:=[^:\s]+:[^\s]+|[\w-]+:\d+\.\d+)$/.test(text)) return 'a tmux target'
  if (port === 'lisp' && /^[a-z][\w-]*(?:\.[\w-]+)+\/\d+$/.test(text)) return 'a versioned schema identifier'
  if (text.startsWith('#(')) return 'a Lisp vector literal'
  if (/^@\[[^\]]+\][+*?]?$/.test(text)) return 'a regular expression'
  if (/[=<>!]=|\s[=<>]\s/.test(text)) return 'an expression, not a reference'
  if (/^new\s/.test(text)) return 'a constructor call'
  if (/^\.{3}/.test(text)) return 'an ellipsis'
  if (/\{[^}]*:/.test(text)) return 'a struct or object literal'
  return undefined
}

/** Strip call syntax down to a dotted path. */
export function toPath(text: string, port?: string): string[] {
  let path = text.replace(/^(await|try|new)\s+/, '')
  // Elixir spells a type `t:name/0` and a function `name/2`; neither prefix nor
  // arity names a segment. Elsewhere `/2` belongs to the name, as in `HTTP/2`.
  if (port === 'elixir') path = path.replace(/^[tc]:(?=[A-Za-z_])/, '').replace(/(?<=[A-Za-z_!?])\/\d+$/, '')
  return path
    .replace(/\(.*$/, '')
    .replace(/`\d+/g, '')
    .replace(/->/g, '.')
    .replace(/::/g, '.')
    // Lua's method call, `Session:new_window`. Only between two names, so a
    // Swift selector's labels (already cut with the argument list) and a
    // `{ key: value }` literal (refused by `notASymbol`) never reach it.
    .replace(/(\w):(?=[A-Za-z_])/g, '$1.')
    .replace(/\s+/g, '')
    .split('.')
    .filter(Boolean)
}

interface Row {
  port: string
  symbol: ApiSymbol
  qualified: string
}

export class Resolver {
  private readonly byMember = new Map<string, Row[]>()
  private readonly byQualified = new Map<string, Row>()
  /** Clojure namespaces by the last segment of their name, key `port segment`: what `data` in `data/windows` can stand for. */
  private readonly namespaceTails = new Map<string, string[]>()
  /**
   * Module names per port: key `port dotted-name`, value the name as written.
   *
   * Two forms because the lookup and the destination want different ones.
   * `toPath` normalises every separator to a dot, so C++'s `libtmux::test`
   * arrives as `libtmux.test` and has to be found under that key — but the
   * anchor on the port index is the name the language actually writes.
   */
  private readonly modules = new Map<string, string>()
  private readonly inventories: {
    project: string
    baseUrl: string
    entries: Map<string, InventoryEntry>
    langs?: string[]
  }[] = []
  private readonly templates: UrlTemplate[]

  /**
   * Modules whose symbols win a tie, per port.
   *
   * Extracting every public package — which the reference needs — introduced
   * ambiguity the single-package model never had: `workspace.Window` and
   * `tmux.Window` both exist, so `window.Panes` scopes to two owners and
   * resolution correctly refuses. But prose in a core guide means the core
   * type, and saying which module is primary is a fact about the project
   * rather than a guess about the sentence.
   */
  private readonly primary: Record<string, readonly string[]>

  constructor(
    models: ApiModel[],
    templates: UrlTemplate[] = DEFAULT_TEMPLATES,
    primaryModules: Record<string, string | readonly string[]> = DEFAULT_PRIMARY_MODULES,
  ) {
    this.templates = templates
    this.primary = Object.fromEntries(Object.entries(primaryModules)
      .map(([port, modules]) => [port, typeof modules === 'string' ? [modules] : modules]))
    for (const model of models) {
      // Exactly the modules the port index renders a section for. Deriving
      // both from one function is what keeps a resolvable module and an
      // existing anchor the same thing: registering enclosing prefixes once
      // gave `libtmux._internal` a resolution and nothing to land on.
      for (const mod of modulesIn(model)) {
        this.modules.set(model.port + ' ' + mod.name.replace(/::/g, '.'), mod.name)
      }
      for (const symbol of model.symbols) {
        const qualified = qualifiedNameOf(symbol)
        const row: Row = { port: model.port, symbol, qualified }
        // Swift's symbol graph names a method by its full selector —
        // `unsetEnvironment(_:in:)` — so prose saying `unsetEnvironment`
        // matched nothing at all. Index both forms: the labelled name is what
        // the reference displays, the bare one is what a sentence writes.
        const names = [symbol.name, symbol.name.replace(/\(.*$/, '')]
        // An Elixir function is `run/2`; prose says `run`.
        if (model.port === 'elixir') names.push(symbol.name.replace(/\/\d+$/, ''))
        // An F# active pattern is named by its cases, `|Found|Printed|TimedOut|`; prose names the case it
        // matches, `PaneWait.Found`. The partial pattern's `_` is not a case.
        if (model.port === 'fsharp' && /^\|.+\|$/.test(symbol.name)) {
          names.push(...symbol.name.split('|').filter((name) => name && name !== '_'))
        }
        for (const key of new Set(names)) {
          if (!key) continue
          const list = this.byMember.get(key) ?? []
          list.push(row)
          this.byMember.set(key, list)
        }
        if (model.port === 'clojure' && symbol.kind === 'module') {
          const tail = `${model.port} ${symbol.name.split('.').at(-1)}`
          this.namespaceTails.set(tail, [...(this.namespaceTails.get(tail) ?? []), symbol.name])
        }
        const key = model.port + ' ' + qualified
        if (model.port === 'java' && symbol.id.endsWith('()')) {
          this.byQualified.set(key + '()', row)
          if (!this.byQualified.has(key)) this.byQualified.set(key, row)
        } else this.byQualified.set(key, row)

      }
      // Old anchors remain accepted, including identities that overlap a
      // constructor's native qualified name.
      for (const symbol of model.symbols) {
        this.byQualified.set(model.port + ' ' + (symbol.publicId ?? symbol.id), {
          port: model.port, symbol, qualified: qualifiedNameOf(symbol),
        })
      }
    }
  }

  /**
   * Attach an inventory, scoped to the ports it actually describes.
   *
   * See `SymbolIndex.addInventory` for why the scope is mandatory in spirit:
   * an unscoped CPython inventory answered for all eight ports.
   */
  addInventory(
    project: string,
    baseUrl: string,
    entries: InventoryEntry[],
    langs?: string[],
  ): void {
    const map = new Map<string, InventoryEntry>()
    for (const e of symbolEntries(entries)) if (!map.has(e.name)) map.set(e.name, e)
    this.inventories.push({ project, baseUrl: baseUrl.replace(/\/*$/, '/'), entries: map, langs })
  }

  private members(port: string, name: string): Row[] {
    return (this.byMember.get(name) ?? []).filter((r) => r.port === port && r.symbol.apiScope !== 'internal')
  }

  private static preferProduct(rows: Row[], product: ApiProduct = 'core'): Row[] {
    const matching = rows.filter((r) => (r.symbol.product ?? 'core') === product)
    if (matching.length) return matching
    const core = rows.filter((r) => (r.symbol.product ?? 'core') === 'core')
    return core.length ? core : rows
  }

  /**
   * Drop a type's own constructor when the type itself is a candidate.
   *
   * C++, C# and Java all name a constructor after its class, so `Window`
   * matched both `libtmux::Window` and `libtmux::Window::Window`, and the
   * resolver refused a name that is not actually ambiguous. Twenty-five of
   * thirty-three ambiguities were a type losing to itself.
   *
   * The test is structural rather than a kind check: among candidates that
   * all share one name, a member whose parent is a candidate type *is* that
   * type's constructor. Members of an unrelated type keep their claim, so
   * genuinely contested names — Go's `OpenNotifications` on two receivers,
   * Rust's three `Error` types — still refuse.
   */
  private static preferTypeOverConstructor(rows: Row[]): Row[] {
    const types = new Set(
      rows.filter((r) => TYPE_KINDS.has(r.symbol.kind)).map((r) => r.symbol.id),
    )
    if (!types.size) return rows
    const kept = rows.filter((r) => !r.symbol.parent || !types.has(r.symbol.parent))
    return kept.length ? kept : rows
  }

  /**
   * Resolve one mention within one port.
   *
   * `scope.mirrored` says the sentence is about a mirrored package (see `MIRROR_NAMESPACES`), so a bare name stays with
   * both the original and its mirror.
   */
  resolve(port: string, text: string, product?: ApiProduct, scope: { mirrored?: boolean } = {}): Resolution {
    const why = notASymbol(text, port)
    if (why) return { how: 'not-a-symbol', why }

    // Selector labels distinguish Swift methods from same-named properties.
    const exact = this.byQualified.get(port + ' ' + text.trim())
    if (exact) return { how: 'module', symbol: exact.symbol, port }

    const written = this.writtenForm(port, text.trim(), product)
    if (written) return written

    if (port === 'java' && text.trim().endsWith('()')) {
      const name = text.trim().slice(0, -2)
      const callables = this.members(port, name.split('.').at(-1)!)
        .filter((row) => row.symbol.kind === 'method' && row.symbol.signatures.some((signature) => signature.returns !== undefined) &&
          (row.qualified === name || row.qualified.endsWith(`.${name}`)))
      if (callables.some((row) => row.symbol.id.endsWith('()'))) {
        const candidates = Resolver.preferProduct(callables, product)
        if (candidates.length === 1) return { how: 'unique', symbol: candidates[0].symbol, port }
        if (candidates.length > 1) return { how: 'ambiguous', candidates: candidates.length }
      }
    }

    const parts = toPath(text, port)
    if (!parts.length) return { how: 'not-a-symbol', why: 'empty after normalisation' }

    // A fully qualified name wins outright. `tmux.NewServer` is the module
    // path a Go reader writes, not a receiver, and treating it as one was the
    // single largest remaining failure.
    const whole = this.byQualified.get(port + ' ' + parts.join('.'))
    if (whole) return { how: 'module', symbol: whole.symbol, port }

    // Unqualified core prose uses the port's primary namespace. A nested
    // effect facade stays addressable through its explicit namespace.
    const primaryMember = !product || product === 'core'
      ? (this.primary[port] ?? []).map((primary) => this.byQualified.get(`${port} ${primary}.${parts.join('.')}`))
        .find((row) => row && row.symbol.apiScope !== 'internal') : undefined
    if (primaryMember) {
      return { how: 'scoped', symbol: primaryMember.symbol, port }
    }

    const member = parts[parts.length - 1]
    const members = this.members(port, member)
    const bare = port === 'java' && !text.trim().endsWith('()')
      ? members.filter((row) => !row.symbol.id.endsWith('()')) : members
    const candidates = Resolver.preferTypeOverConstructor(bare.length ? bare : members)
    if (parts.length > 2) {
      const suffix = `.${parts.join('.')}`
      const qualified = candidates.filter((row) => `.${toPath(row.qualified, port).join('.')}`.endsWith(suffix))
      if (qualified.length === 1) return { how: 'scoped', symbol: qualified[0].symbol, port }
    }
    if (parts.length === 1 && candidates.length === 1) return { how: 'unique', symbol: candidates[0].symbol, port }
    let local = Resolver.preferProduct(candidates, product)
    if (parts.length === 1) {
      // A bare type name does not name an unrelated enum variant or property.
      const types = candidates.filter((r) => TYPE_KINDS.has(r.symbol.kind))
      if (types.length) local = Resolver.preferProduct(types, product)
      if (local.length === 1) return { how: 'unique', symbol: local[0].symbol, port }
    }

    if (parts.length > 1) {
      const receiver = parts[parts.length - 2]
      // Prose names a variable after its type; both spellings occur.
      for (const cand of [receiver, receiver[0].toUpperCase() + receiver.slice(1)]) {
        const owners = this.members(port, cand).filter((r) => TYPE_KINDS.has(r.symbol.kind))
        const scoped = Resolver.preferProduct(candidates.filter((r) => owners.some((o) =>
          r.symbol.parent === o.symbol.id || (port === 'kotlin' && r.symbol.parent === `${o.symbol.id}.Companion`))), product)
        if (scoped.length === 1) return { how: candidates.length === 1 ? 'unique' : 'scoped', symbol: scoped[0].symbol, port }
        for (const prefix of scoped.length > 1 ? this.primary[port] ?? [] : []) {
          const preferred = scoped.filter((r) => r.qualified.startsWith(prefix + '.'))
          if (preferred.length === 1) return { how: 'scoped', symbol: preferred[0].symbol, port }
        }
      }
      // Fallback: the receiver is a property whose declared type owns the member.
      for (const via of Resolver.preferProduct(this.members(port, receiver), product)) {
        const declared = via.symbol.type ?? via.symbol.signatures[0]?.returns
        if (!declared) continue
        const bare = declared
          .replace(/[<[(].*$/, '')
          .replace(/[?!*&]/g, '')
          .split(/[.:]/)
          .pop()
          ?.trim()
        if (!bare) continue
        const owner = Resolver.preferProduct(this.members(port, bare), product).find((r) => TYPE_KINDS.has(r.symbol.kind))
        if (!owner) continue
        const hit = local.filter((r) => r.symbol.parent === owner.symbol.id)
        if (hit.length === 1) return { how: 'chained', symbol: hit[0].symbol, port }
      }
    }

    if (parts.length === 1 && local.length === 1) return { how: 'unique', symbol: local[0].symbol, port }

    const qualified = parts.join('.')

    // A module is not a symbol in any extractor's output, but prose names one
    // constantly — `libtmux.neo`, `LibTmux.Testing`, `libtmux::test`. It
    // resolves to that module's section on the port index, which is a real
    // destination rather than an approximation of one.
    //
    // Late, not early. docfx names a file after the member it documents, so
    // `Server.FromEnvironment` is both a method and, spuriously, a module
    // path; run first, this step claimed such names and sent a reader to a
    // module heading instead of the method they had just read about. A module
    // is what a name means when it means nothing more specific.
    const asModule = this.modules.get(port + ' ' + qualified)
    if (asModule) return { how: 'module-index', module: asModule, port }

    // As in a symbol's docs: where a language's curated names win over the inventory it shares, a name the project
    // does not declare is the language's before it is the JDK's.
    const curated = CURATED_BEFORE_INVENTORY.has(port) ? builtinHref(port, text.trim()) ?? builtinHref(port, qualified) : undefined
    if (curated) return { how: 'federated', href: curated, project: port === 'kotlin' ? 'Kotlin' : 'Scala' }

    for (const inv of this.inventories) {
      if (inv.langs && !inv.langs.includes(port)) continue
      if (inv.project === 'Java SE' && NOT_THE_JDKS[port]?.has(qualified)) continue
      // The full dotted name only. A tail match here made Java's
      // `Stream.filter()` resolve to Python's builtin `filter` — a link that
      // is worse than no link, because it looks deliberate.
      const hit = inv.entries.get(qualified)
      if (hit) return { how: 'federated', href: inv.baseUrl + hit.uri, project: inv.project, ...(hit.kind ? { kind: hit.kind } : {}) }
    }
    for (const t of this.templates) {
      if (t.langs && !t.langs.includes(port)) continue
      if (t.prefixes.some((p) => qualified.startsWith(p))) {
        return { how: 'federated', href: t.href(qualified), project: t.project }
      }
    }

    // A known qualified external name wins over an unrelated local tail.
    // AutoCloseable.close must not become Observation.close.
    if (local.length === 1) return { how: 'unique', symbol: local[0].symbol, port }
    if (local.length > 1 && parts.length === 1) {
      const narrowed = this.original(port, Resolver.declared(port, local), scope.mirrored)
      if (narrowed.length === 1) return { how: 'unique', symbol: narrowed[0].symbol, port }
    }
    if (local.length > 1) return { how: 'ambiguous', candidates: local.length }
    return { how: 'no-symbol' }
  }

  /**
   * A declaration beats the copies a subclass inherits from it, as it does in a doc comment's link: a link lands where the
   * method is written, not on one of its subclasses. Two declarations of one name are still two.
   */
  private static declared(port: string, rows: Row[]): Row[] {
    if (!DECLARATION_OVER_INHERITED.has(port)) return rows
    const declared = rows.filter((row) => !row.symbol.inheritedFrom)
    return declared.length ? declared : rows
  }

  /** The original of a mirrored package's members: the candidates that are not another candidate with the mirror's segment inserted. */
  private original(port: string, rows: Row[], mirrored = false): Row[] {
    const mirror = MIRROR_NAMESPACES[port]
    if (!mirror || mirrored || rows.length < 2) return rows
    const path = (row: Row) => toPath(row.qualified, port)
    const originals = new Set(rows.map((row) => path(row).join('.')))
    const kept = rows.filter((row) => !path(row).includes(mirror) || !originals.has(path(row).filter((segment) => segment !== mirror).join('.')))
    return kept.length ? kept : rows
  }

  /**
   * A reference as the port's own prose writes it, where the spelling is not a dotted path to a member.
   *
   * - Erlang's `tmux_query:pushdown(true, Query)` is a call of `pushdown/2`: the arguments written give the arity, and a
   *   function and its arity are exactly one symbol. A call whose arguments cannot be counted names nothing.
   * - Clojure's `data/windows` names a var through the alias of its namespace. Aliases are the author's, so only the
   *   convention that an alias is the last segment of the namespace it stands for is read, and only when one namespace
   *   has that segment and defines the var. `Instant/now` is a Java static call and stays what it was.
   * - Common Lisp's `sessions snapshot` is the call `(sessions snapshot)` without its parentheses: the accessor is the
   *   function of that name, and a type of the same name is not what is called.
   */
  private writtenForm(port: string, text: string, product?: ApiProduct): Resolution | undefined {
    if (port === 'erlang') {
      const call = /^(?:([a-z][\w@]*):)?([a-z][\w@]*)\((.*)\)$/s.exec(text)
      const arity = call && erlangArity(call[3]!)
      if (!call || arity === undefined) return undefined
      const row = call[1]
        ? this.byQualified.get(`${port} ${call[1]}:${call[2]}/${arity}`)
        : (() => {
            const rows = this.members(port, `${call[2]}/${arity}`)
            return rows.length === 1 ? rows[0] : undefined
          })()
      return row ? { how: 'module', symbol: row.symbol, port } : undefined
    }
    if (port === 'clojure') {
      const var_ = /^([a-z][\w-]*)\/(\S+)$/.exec(text)
      const namespaces = var_ ? this.namespaceTails.get(`${port} ${var_[1]}`) : undefined
      const row = namespaces?.length === 1 ? this.byQualified.get(`${port} ${namespaces[0]}/${var_![2]}`) : undefined
      return row ? { how: 'module', symbol: row.symbol, port } : undefined
    }
    if (port === 'lisp') {
      const call = /^([a-z][a-z0-9-]*)\s+[a-z][a-z0-9-]*$/.exec(text)
      if (!call) return undefined
      const callables = Resolver.preferProduct(this.members(port, call[1]!).filter((row) => row.symbol.kind === 'function'), product)
      return callables.length === 1 ? { how: 'unique', symbol: callables[0]!.symbol, port } : undefined
    }
    return undefined
  }

  /** Every port that declares a symbol of this name — the cross-port axis. */
  portsWith(name: string): string[] {
    return [...new Set((this.byMember.get(name) ?? []).map((r) => r.port))]
  }
}
