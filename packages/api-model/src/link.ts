import { RUST_CRATE_PREFIX, tokenizeDoc, type DocSpan } from './doc/roles.ts'
import { docSectionId, docSectionTitles } from './doc/prose-blocks.ts'
import { symbolEntries, type InventoryEntry } from './inventory.ts'
import type { ApiProduct, ApiSource, ApiSymbol, Param, Signature, SymbolKind, TypeParameter } from './model.ts'
import { cargoFeatureHref, documentedFeature } from './cargo-features.ts'
import { builtinHref, CURATED_BEFORE_INVENTORY, ELIXIR_STDLIB_MODULES, elixirStdlibHref } from './builtins.ts'
import { isLeanName, leanNames } from './languages/lean.ts'
import { neverLinks } from './never-links.ts'
import { qualifiedNameOf } from './modules.ts'
import { findTopLevel, splitTopLevel, typeParametersOf } from './type-params.ts'

/**
 * Turn reference targets into links, and type annotations into linked spans.
 *
 * This is where "very interlinked" is actually earned. Two inputs produce the
 * same span shape and share one resolver: doc-comment roles
 * (`` :meth:`Pane.send_keys` ``) and type annotations as written
 * (`t.Literal["-"] | int | None`, `list[Window]`).
 *
 * Resolution is by name against the symbol table, never by inference. An
 * identifier that matches nothing stays plain text — which is the correct
 * outcome, and much better than a link to a guess.
 */

/** Which symbol kinds a role is allowed to match. */
/**
 * Ports whose doc comments are read beside their source, in an editor's hover or on GitHub, so a relative link in one
 * names a file in the repository: `../docs/server.md` from `packages/libtmux/src/server.ts`. Other documentation tools
 * resolve a relative link against the pages they generate, and the site maps those to its own.
 */
const SOURCE_RELATIVE_LINK_PORTS: ReadonlySet<string> = new Set(['ts'])

/** The repository file a relative doc link names, at the revision `context` was read from. */
function repositoryHref(href: string, context: ApiSymbol | undefined): string | undefined {
  const source = context?.source
  if (!href || /^(?:[a-z][a-z0-9+.-]*:|\/|#|\?)/i.test(href) || !source?.repo || !source.revision) return undefined
  const cut = href.search(/[?#]/)
  const parts = source.file.split('/').slice(0, -1)
  for (const segment of (cut < 0 ? href : href.slice(0, cut)).split('/')) {
    if (segment === '..') {
      if (!parts.length) return undefined
      parts.pop()
    } else if (segment && segment !== '.') parts.push(segment)
  }
  return `https://github.com/${source.repo}/blob/${source.revision}/${parts.join('/')}${cut < 0 ? '' : href.slice(cut)}`
}

/** The enum variants Rust's prelude puts in scope by their bare names. */
const RUST_PRELUDE_VARIANTS: ReadonlySet<string> = new Set(['None', 'Some', 'Ok', 'Err'])

const ROLE_KINDS: Record<string, SymbolKind[]> = {
  class: ['class', 'exception', 'enum', 'struct', 'union', 'interface', 'typealias', 'trait'],
  exc: ['exception', 'class'],
  meth: ['method', 'function'],
  func: ['function', 'method'],
  attr: ['attribute', 'property', 'constant'],
  data: ['constant', 'attribute'],
  const: ['constant'],
  mod: ['module'],
  obj: [],
  any: [],
}

const ODOC_KINDS = new Map<string, readonly SymbolKind[]>([
  ['type', ['typealias', 'enum', 'struct', 'union']],
  ['val', ['function', 'constant']], ['value', ['function', 'constant']],
  ['module', ['module']], ['module-type', ['interface']],
  ['class', ['class']], ['class-type', ['interface']],
  ['exception', ['exception']], ['exn', ['exception']],
  ['constructor', ['constant']], ['const', ['constant']],
  ['field', ['attribute']], ['recfield', ['attribute']],
])

/**
 * Names that belong to the language, not to us.
 *
 * gp-sphinx links these through intersphinx, and the rendered pages show
 * `reference external` hrefs into docs.python.org. Reproducing the whole
 * inventory is not the goal; covering what libtmux's annotations actually
 * mention is, and the rest stays plain rather than wrong.
 */
const PY_INTERSPHINX: Record<string, string> = {
  int: 'builtins/functions.html#int',
  str: 'builtins/stdtypes.html#str',
  bool: 'builtins/functions.html#bool',
  float: 'builtins/functions.html#float',
  bytes: 'builtins/stdtypes.html#bytes',
  list: 'builtins/stdtypes.html#list',
  dict: 'builtins/stdtypes.html#dict',
  set: 'builtins/stdtypes.html#set',
  tuple: 'builtins/stdtypes.html#tuple',
  None: 'builtins/constants.html#None',
  object: 'builtins/functions.html#object',
  Exception: 'builtins/exceptions.html#Exception',
  type: 'builtins/functions.html#type',
  Any: 'library/typing.html#typing.Any',
  Literal: 'library/typing.html#typing.Literal',
  Optional: 'library/typing.html#typing.Optional',
  Union: 'library/typing.html#typing.Union',
  // The abstract bases live in `collections.abc`; `typing.Mapping` and the rest are its deprecated aliases,
  // and a name written with `typing.` still reaches them through the inventory.
  Callable: 'library/collections.abc.html#collections.abc.Callable',
  Iterator: 'library/collections.abc.html#collections.abc.Iterator',
  Sequence: 'library/collections.abc.html#collections.abc.Sequence',
  Mapping: 'library/collections.abc.html#collections.abc.Mapping',
  Path: 'library/pathlib.html#pathlib.Path',
}

const PY_DOCS = 'https://docs.python.org/3/'

/** The dotted name before a trailing call or subscript (`shutil.which` in `shutil.which("tmux")`), else the text as written. */
function pythonCallee(text: string): string {
  const stripped = text.replace(/\((?:[^()]|\([^()]*\))*\)$/, '').replace(/\[[^\]]*\]$/, '')
  return stripped !== text && /^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)+$/.test(stripped) ? stripped : text
}

/** Language keywords in declarations and type annotations. */
const SIGNATURE_KEYWORDS: Record<string, Set<string>> = Object.fromEntries(Object.entries({
  kotlin: 'public private protected internal class interface object fun val var suspend override abstract open final data sealed enum inline reified crossinline noinline vararg in out where companion constructor operator infix tailrec external expect actual by',
  scala: 'def extension val var class trait object type given using implicit inline transparent opaque override abstract final sealed case lazy private protected open infix export derives end extends enum true false',
  fsharp: 'module namespace type member static abstract override interface inherit let rec mutable inline internal private public of with get set new val and when',
  ts: 'readonly keyof typeof infer extends unique private static async function const',
  go: 'func chan map struct interface',
  rs: 'as const dyn extern fn for impl mut unsafe',
  swift: 'any',
  julia: 'where struct mutable abstract primitive type function end',
  // Attributes that open a declaration, and the guard of a spec.
  elixir: 'spec type opaque callback macrocallback when',
  cxx: 'alignas alignof auto class concept const const_cast consteval constexpr constinit decltype default delete dynamic_cast enum explicit extern false final friend inline mutable namespace noexcept nullptr operator override register reinterpret_cast requires sizeof static static_cast struct template thread_local true typedef typename union using virtual volatile',
  ocaml: 'type val module sig end with and of private mutable exception include functor',
}).map(([port, words]) => [port, new Set(words.split(' '))]))

/** Language help stays separate from links to API declarations. */
export interface KeywordHelp {
  title: string
  description: string
  href: string
}

export const KEYWORD_HELP: Record<string, Record<string, KeywordHelp>> = {
  cxx: {
    nodiscard: {
      title: 'C++ nodiscard attribute',
      description: 'Asks the compiler to warn when a result is discarded. An explicit cast to void acknowledges that the result is intentionally ignored.',
      href: 'https://eel.is/c++draft/dcl.attr.nodiscard',
    },
  },
  kotlin: {
    suspend: {
      title: 'Kotlin suspending functions',
      description: 'Allows a function to call suspending operations and pause without blocking a thread. It does not start a coroutine by itself.',
      href: builtinHref('kotlin', 'suspend')!,
    },
  },
  scala: {
    def: {
      title: 'Scala method declarations',
      description: 'Declares a method, with its name, parameter lists and return type.',
      href: 'https://docs.scala-lang.org/tour/basics.html#methods',
    },
    extension: {
      title: 'Scala extension methods',
      description: 'Adds methods callable on the receiver type without changing its definition.',
      href: 'https://docs.scala-lang.org/scala3/reference/contextual/extension-methods.html',
    },
  },
  fsharp: {
    val: {
      title: 'F# value signatures',
      description: 'Declares the name and type of a value or function in a signature.',
      href: 'https://learn.microsoft.com/en-us/dotnet/fsharp/language-reference/signature-files',
    },
  },
}

/** A keyword argument (`cancel:`, `clients: true`) names a parameter, not a member. */
export const keywordArgument = /^[A-Za-z_]\w*[?!]?:(?:\s|$)/

/** A tmux control-mode marker (`%begin`, `%output`, `%session-changed`) names a protocol line, not the member that shares its word. */
const controlMarker = /^%[\w-]+$/

/** A kebab-case word (`control-mode`, a Cargo feature) is one name: its hyphen is no minus between two members, `control` and `mode`. */
const kebabName = /^[a-z0-9]+(?:-[a-z0-9]+)+$/

/**
 * A code literal shaped like a file path: a `/` in it with the extension of a file after the last one
 * (`src/main/java/ListWindows.java`), or a source directory at its start (`include/libtmux/`). Its segments are
 * file and directory names, not members that share a word with them, so none of it links. A URL is no path, and
 * neither is a qualified name that a language writes with a slash: Go's `net/http.Client`, `os/exec.Command` and
 * Swift's `Server/Direction.up` end in a member, which is no file extension. Extensions are lowercase: `.HTML`,
 * `.JS` and `.CSS` end Go's `html/template.HTML` and the types beside it.
 */
const SOURCE_ROOTS = /^(?:\.{1,2}\/|~\/)?(?:src|lib|include|test|tests|docs|examples|benches|scripts|cmd|pkg|internal|Sources|Tests)\//
const FILE_EXTENSIONS: ReadonlySet<string> = new Set([
  'java', 'kt', 'kts', 'scala', 'sc', 'rs', 'go', 'py', 'rb', 'lua', 'cs', 'csproj', 'fs', 'fsi', 'fsx', 'fsproj', 'jl', 'ex', 'exs',
  'ps1', 'psm1', 'psd1', 'swift', 'ts', 'tsx', 'js', 'mjs', 'cjs', 'c', 'h', 'cc', 'cpp', 'cxx', 'hh', 'hpp',
  'md', 'mdx', 'rst', 'txt', 'json', 'jsonc', 'toml', 'yaml', 'yml', 'xml', 'html', 'css', 'sh', 'bash', 'zsh', 'sql',
  'conf', 'cfg', 'ini', 'lock', 'gradle', 'tmux',
])
export function isFilePath(text: string): boolean {
  if (/\s/.test(text) || /^[a-z][a-z0-9+.-]*:\/\//i.test(text)) return false
  if (SOURCE_ROOTS.test(text)) return true
  const extension = /\/[^\s/]*\.([A-Za-z][A-Za-z0-9]{0,7})$/.exec(text)?.[1]
  return extension !== undefined && FILE_EXTENSIONS.has(extension)
}

/**
 * A plain lowercase word, such as `server` or `pane`. A name with an underscore, an inner capital or a qualifier
 * (`send_keys`, `sendKeys`, `Server::kill`) is an identifier: it says which declaration it means, and keeps its link.
 */
const plainWord = /^[a-z][a-z0-9]*$/
/** A bare Raku name: one word, with the hyphens a Raku identifier takes, and no qualifier, sigil, adverb or call. */
const rakuBareName = /^[A-Za-z_][\w-]*$/

interface TypeSpan {
  text: string
  link?: LinkTarget
  declaration?: true
  keyword?: true
  help?: KeywordHelp
  /** Syntax the grammar owns, such as an atom or a keyword key: it names no API. */
  nonReference?: true
}

/**
 * Builtin exceptions, which docstrings reference constantly and which all live
 * on one page.
 */
const PY_EXCEPTIONS = new Set([
  'ArithmeticError', 'AssertionError', 'AttributeError', 'BaseException',
  'BlockingIOError', 'BrokenPipeError', 'BufferError', 'ChildProcessError',
  'ConnectionError', 'EOFError', 'FileExistsError', 'FileNotFoundError',
  'GeneratorExit', 'ImportError', 'IndentationError', 'IndexError',
  'InterruptedError', 'IsADirectoryError', 'KeyError', 'KeyboardInterrupt',
  'LookupError', 'MemoryError', 'NameError', 'NotADirectoryError',
  'NotImplementedError', 'OSError', 'OverflowError', 'PermissionError',
  'ProcessLookupError', 'RecursionError', 'ReferenceError', 'RuntimeError',
  'StopAsyncIteration', 'StopIteration', 'SyntaxError', 'SystemError',
  'SystemExit', 'TimeoutError', 'TypeError', 'UnboundLocalError',
  'UnicodeDecodeError', 'UnicodeError', 'ValueError', 'ZeroDivisionError',
])

/**
 * Standard-library modules whose members resolve by construction.
 *
 * A hand-maintained name table only ever covers what someone remembered to
 * add — `subprocess.Popen` and `dataclasses.dataclass` were both missing, and
 * nothing would have reported that. `module.Member` where the module is known
 * resolves to `library/<module>.html#<module>.<Member>`, which is exactly
 * where intersphinx sends it.
 */
const PY_STDLIB_MODULES = new Set([
  'subprocess', 'dataclasses', 'pathlib', 'typing', 'logging', 'os', 'sys',
  'shutil', 'enum', 'abc', 'collections', 'functools', 'itertools', 'json',
  'time', 'datetime', 'warnings', 'contextlib', 'traceback', 're', 'io',
  'threading', 'asyncio', 'unittest', 'tempfile', 'textwrap', 'random',
])

export interface LinkTarget {
  /** Which project an external link points into, for the title attribute. */
  project?: string
  href: string
  /** True when the link leaves libtmux.org. */
  external: boolean
  /** The symbol it resolved to, when it resolved locally. */
  symbol?: ApiSymbol
  /**
   * Set when the target is a type parameter's anchor on its declaring symbol's
   * page. `symbol` stays unset: the declaring type is not what the name refers to.
   */
  typeParameter?: { owner: ApiSymbol; parameter: TypeParameter }
}

/** Stable parameter anchors shared by prose links and the definition list. */
export const parameterId = (symbol: ApiSymbol, name: string) => `${symbol.publicId ?? symbol.id}.parameter.${name}`

/** The anchor of a type parameter on the page of the symbol that declares it. */
export const typeParameterId = (symbol: ApiSymbol, name: string) => `${symbol.publicId ?? symbol.id}.type-parameter.${name}`

/**
 * What a name written in a declaration means when it is a type parameter.
 * `owner` and `parameter` are absent when the model records that a name is
 * bound but not where it is declared, as with a Rust impl that renames the
 * type's parameter.
 */
export interface TypeParameterBinding {
  owner?: ApiSymbol
  parameter?: TypeParameter
}

export const TYPE_KINDS: ReadonlySet<SymbolKind> = new Set(['class', 'interface', 'struct', 'union', 'enum', 'trait', 'typealias', 'exception'])
/** Roles whose target may name a type parameter; `typeparam` names nothing else. */
const TYPE_PARAMETER_ROLES: ReadonlySet<string> = new Set(['any', 'class', 'obj', 'typeparam'])

/** Index of the bracket closing the one at `open`, counting only the same kind. */
function closingBracket(text: string, open: number): number {
  const pairs: Record<string, string> = { '<': '>', '[': ']', '(': ')', '{': '}' }
  const opener = text[open]!
  let depth = 0
  for (let i = open; i < text.length; i++) {
    if (text.startsWith('->', i) || text.startsWith('=>', i)) { i++; continue }
    if (text[i] === opener) depth++
    else if (text[i] === pairs[opener]) {
      depth--
      if (!depth) return i
    }
  }
  return -1
}

/**
 * Whether `name: Type` here declares a value, not names a type: a colon after
 * the name inside parentheses, as in Scala's `(using F: Async[F])`. A type
 * parameter list is bracketed, so its `C : Ordering` is not caught.
 */
function declaresValue(before: string, after: string): boolean {
  if (!/^\s*\??:(?!:)/.test(after)) return false
  const open: string[] = []
  for (const char of before) {
    if ('([{<'.includes(char)) open.push(char)
    else if (')]}>'.includes(char)) open.pop()
  }
  return open.at(-1) === '('
}

/** C++ keywords that are part of a type themselves: `char` in `unsigned char`, `const` in `Pane const`. */
const CXX_TYPE_WORDS = new Set(['const', 'volatile', 'signed', 'unsigned', 'short', 'long', 'int', 'char', 'wchar_t',
  'char8_t', 'char16_t', 'char32_t', 'bool', 'float', 'double', 'void', 'auto'])
/** What may precede a type that stands alone: `Pane` in `const Pane` or `struct Pane` is the type, not a name. */
const CXX_TYPE_LEADS = /^(?:(?:const|volatile|struct|class|enum|union|typename)\s+)*$/

/**
 * Where each parameter name a `std::function` type spells starts:
 * `pane_id` in `std::function<bool(std::string_view pane_id)>`. The name
 * labels the callback's argument, so nothing declares it to link to.
 */
function cxxFunctionParameterNames(annotation: string): Set<number> {
  const names = new Set<number>()
  // The first parenthesis from `from` to `to` that is outside template arguments.
  const parenthesis = (from: number, to: number) => {
    for (let i = from, depth = 0; i < to; i++) {
      if (annotation[i] === '<') depth++
      else if (annotation[i] === '>') depth--
      else if (annotation[i] === '(' && !depth) return i
    }
    return -1
  }
  for (const match of annotation.matchAll(/\bstd::function\s*</g)) {
    const open = match.index! + match[0].length - 1
    // The parameter list is the first parenthesis outside the return type's template arguments.
    const list = parenthesis(open + 1, closingBracket(annotation, open))
    const end = list === -1 ? -1 : closingBracket(annotation, list)
    if (end === -1) continue
    const parameters: [number, number][] = []
    let from = list + 1
    for (let i = from, depth = 0; i < end; i++) {
      if ('<([{'.includes(annotation[i]!)) depth++
      else if ('>)]}'.includes(annotation[i]!)) depth--
      else if (annotation[i] === ',' && !depth) {
        parameters.push([from, i])
        from = i + 1
      }
    }
    parameters.push([from, end])
    for (const [start, stop] of parameters) {
      // A function pointer's declarator is not read here. A nested `std::function`'s parentheses are inside its `<>`.
      if (parenthesis(start, stop) !== -1) continue
      const text = annotation.slice(start, stop)
      const name = /(?<![\w:])([A-Za-z_]\w*)\s*$/.exec(text)
      if (!name) continue
      // An unnamed parameter's last word is its type: `Pane`, `const Pane` or `unsigned char`.
      if (CXX_TYPE_WORDS.has(name[1]!) || CXX_TYPE_LEADS.test(text.slice(0, name.index).trimStart())) continue
      names.add(start + name.index)
    }
  }
  return names
}

/**
 * The arguments a Rust `impl` header gives its self type: `T` in
 * `impl<T: Clone> Slot<T> where T: Send`. Undefined for a header that is not
 * an `impl`, where the members are written inside the declaring type.
 */
function implSelfArguments(header: string): string[] | undefined {
  const text = header.replace(/^(?:\s*#\[[^\n]*\]\s*)+/, '').trim()
  const start = /^(?:unsafe\s+)?impl\b\s*/.exec(text)
  if (!start) return undefined
  let rest = text.slice(start[0].length)
  if (rest.startsWith('<')) rest = rest.slice(closingBracket(rest, 0) + 1)
  const trait = findTopLevel(rest, [' for '])
  if (trait) rest = rest.slice(trait.index + 5)
  const where = findTopLevel(rest, [' where ', '\nwhere'])
  if (where) rest = rest.slice(0, where.index)
  rest = rest.trim().replace(/^&\s*(?:'\w+\s+)?(?:mut\s+)?/, '')
  const open = rest.indexOf('<')
  const close = open < 0 ? -1 : closingBracket(rest, open)
  return close < 0 ? [] : splitTopLevel(rest.slice(open + 1, close), ',')
}

/**
 * An index built once per port and queried per span.
 *
 * Three lookups, tried in order, because reST references are written three
 * ways: fully qualified (`libtmux.Pane.send_keys`), partially
 * (`Pane.send_keys`), and bare (`send_keys`, or `.panes` with a leading dot
 * meaning "search upward"). A bare name is ambiguous by construction — 45
 * classes have a `name` attribute — so it resolves only when exactly one
 * candidate matches the role's kinds. Ambiguity produces no link, never an
 * arbitrary one.
 */
export class SymbolIndex {
  private readonly byPublic = new Map<string, ApiSymbol>()
  private readonly byQualified = new Map<string, ApiSymbol[]>()
  /** Native qualified names and contextual constructor/field paths share this lookup. */
  private readonly ocamlPaths = new Map<string, ApiSymbol[]>()
  // Keyed by declaration id. `parent` is a declaration id, so looking an owner
  // up in byPublic silently misses every time — which is why relative
  // references stayed at 0% until this map existed.
  private readonly byDeclared = new Map<string, ApiSymbol>()
  private readonly bySuffix = new Map<string, ApiSymbol[]>()
  private readonly byName = new Map<string, ApiSymbol[]>()
  /** Swift declarations that take labels, under the path without them: `Server.sessions`. */
  private readonly swiftCallables = new Map<string, ApiSymbol[]>()
  /** The outermost namespaces a Ruby id starts with, for a name written without one. */
  private readonly rubyRoots = new Set<string>()
  /** The crates a Rust id starts with, which a type names as rustdoc prints it: `libtmux_core::query::IntegerField`. */
  private readonly rustCrates = new Set<string>()
  /** An Elixir module's members, by the module's id. */
  private readonly elixirMembers = new Map<string, ApiSymbol[]>()
  /** The declarations each declaration owns, by its id. */
  private readonly membersByOwner = new Map<string, ApiSymbol[]>()
  /** The type declarations a symbol's own types name, by its id. */
  private readonly typesNamed = new Map<string, Set<string>>()

  // A plain field, not a constructor parameter property. Node's
  // --experimental-strip-types rejects parameter properties outright
  // ("not supported in strip-only mode"), and this package is imported by
  // build scripts running under bare node as well as by Vite and vitest,
  // which both accept them. The stricter consumer sets the rule.
  private readonly hrefFor: (symbol: ApiSymbol) => string

  /**
   * External inventories, in intersphinx's own shape.
   *
   * `{ name: { baseUrl, entries } }` mirrors `intersphinx_mapping`. A name
   * that matches nothing locally is looked up here before falling back to the
   * built-in table — so `subprocess.Popen` resolves from CPython's 19,441
   * entries rather than from a list somebody remembered to extend.
   */
  private readonly external: {
    baseUrl: string
    byName: Map<string, InventoryEntry>
    langs?: string[]
    project?: string
  }[] = []

  /**
   * Which port this index describes.
   *
   * Gates every Python-specific fallback below. Undefined means "no
   * language-specific fallbacks" rather than "assume Python": a caller that
   * forgets to say produces fewer links, not wrong ones.
   */
  private readonly lang: string | undefined
  private readonly docHref: ((href: string) => string) | undefined

  /** The port this index describes, which decides how a page writes a symbol. */
  get language(): string | undefined {
    return this.lang
  }

  /** The declaration that owns `symbol`. */
  parentOf(symbol: Pick<ApiSymbol, 'parent'>): ApiSymbol | undefined {
    return symbol.parent ? this.byDeclared.get(symbol.parent) : undefined
  }

  constructor(symbols: ApiSymbol[], hrefFor: (symbol: ApiSymbol) => string, lang?: string, docHref?: (href: string) => string) {
    this.lang = lang
    this.hrefFor = hrefFor
    this.docHref = docHref
    for (const s of symbols) {
      if (!this.byDeclared.has(s.id) || !s.inheritedFrom) this.byDeclared.set(s.id, s)
      if (this.lang === 'rs') this.rustCrates.add(s.id.split('.')[0]!)
      const pub = s.publicId ?? s.id
      // Declared members win over inherited copies: a link should land on the
      // page where the thing is written, not on one of its 30 subclasses.
      if (!this.byPublic.has(pub) || !s.inheritedFrom) this.byPublic.set(pub, s)

      const qualified = qualifiedNameOf(s)
      const aliases = this.byQualified.get(qualified) ?? []
      aliases.push(s)
      this.byQualified.set(qualified, aliases)

      if (this.lang === 'ocaml') {
        for (const path of new Set([qualified, s.id.replace(/:type(?=\.|$)/g, '')])) {
          this.ocamlPaths.set(path, [...(this.ocamlPaths.get(path) ?? []), s])
        }
      }

      const suffixes = new Set([pub, qualified].flatMap((name) => {
        const parts = name.split('.')
        return parts.slice(1).map((_, i) => parts.slice(i + 1).join('.'))
      }))
      for (const suffix of suffixes) {
        const list = this.bySuffix.get(suffix) ?? []
        list.push(s)
        this.bySuffix.set(suffix, list)
      }
      const list = this.byName.get(s.name) ?? []
      list.push(s)
      this.byName.set(s.name, list)
      if (s.parent) this.membersByOwner.set(s.parent, [...(this.membersByOwner.get(s.parent) ?? []), s])
      if (this.lang === 'ruby' && pub.includes('::')) this.rubyRoots.add(pub.slice(0, pub.indexOf('::')))
      if (this.lang === 'elixir' && s.parent) this.elixirMembers.set(s.parent, [...(this.elixirMembers.get(s.parent) ?? []), s])
      const labels = this.lang === 'swift' ? pub.indexOf('(') : -1
      if (labels > 0) {
        const overloads = this.swiftCallables.get(pub.slice(0, labels)) ?? []
        overloads.push(s)
        this.swiftCallables.set(pub.slice(0, labels), overloads)
      }
    }
    // A declaration of the same name in the exporting package keeps it.
    for (const s of symbols) for (const name of s.exportedAs ?? []) if (!this.byPublic.has(name)) this.byPublic.set(name, s)
  }

  /**
   * Preference order for an untyped reference.
   *
   * A bare `` `Window` `` is `py:obj` in Sphinx, whose default resolution
   * prefers a type over a member. Here it matched two symbols — the `Window`
   * class and the `OptionScope.Window` enum member — and strict uniqueness
   * refused both, which loses a link that has an obviously right answer.
   * Ranking first and requiring uniqueness *within the top rank* keeps the
   * safety (two classes of the same name still resolve to nothing) without
   * throwing away the easy case.
   */
  private static rank(kind: SymbolKind): number {
    if (kind === 'class' || kind === 'exception' || kind === 'struct' || kind === 'union' || kind === 'interface') {
      return 0
    }
    if (kind === 'enum' || kind === 'trait' || kind === 'typealias') return 1
    if (kind === 'function' || kind === 'method') return 2
    if (kind === 'module') return 3
    return 4
  }

  /**
   * Add an inventory to resolve against, the way `intersphinx_mapping` does.
   *
   * Entries are keyed by name only; the role is not used to disambiguate,
   * because an inventory's names are already fully qualified and a collision
   * between `py:class os.PathLike` and anything else does not occur in
   * practice. If it ever does, the first inventory registered wins, which is
   * the same rule intersphinx applies to its own mapping order.
   */
  /**
   * Attach an external inventory, optionally scoped to the ports it describes.
   *
   * `langs` is not optional in spirit. Sphinx gives every project its own
   * `intersphinx_mapping`; nothing makes a Go project consult CPython's
   * inventory. This index serves eight ports from one code path, so the scope
   * that is implicit in Sphinx has to be written down here — and when it was
   * not, `time.Time`, `os.File` and `Optional` resolved into docs.python.org
   * from Go, Java and Rust pages: 1,889 links that sent a reader of one
   * language to another language's manual.
   */
  addInventory(
    baseUrl: string,
    entries: InventoryEntry[],
    langs?: string[],
    project?: string,
  ): void {
    const byName = new Map<string, InventoryEntry>()
    // A page of the manual or a command-line option is not a symbol: Julia's `index` is its front
    // page, and CPython's `search` is its search page, not a function of that name.
    for (const entry of symbolEntries(entries)) if (!byName.has(entry.name)) byName.set(entry.name, entry)
    this.external.push({ baseUrl: baseUrl.replace(/\/*$/, '/'), byName, langs, project })
  }

  /** The callables a port's MCP server registers as tools, by id: a tool is named as a command is, and never called. */
  private readonly mcpTools = new Set<string>()

  addMcpTools(ids: Iterable<string>): void {
    for (const id of ids) this.mcpTools.add(id)
  }

  isMcpTool(symbol: Pick<ApiSymbol, 'id'>): boolean {
    return this.mcpTools.has(symbol.id)
  }

  /** A Rust product's crate, the Cargo features it documents and the crate version docs.rs shows for it. */
  private readonly cargoCrates = new Map<ApiProduct, { crate: string; features: ReadonlySet<string>; version: string }>()
  private readonly cargoPackages = new Map<string, { crate: string; features: ReadonlySet<string>; version: string }>()

  /**
   * The Cargo features each product's crate declares, so `feature = "…"` in an attribute links to docs.rs only
   * when the crate has that feature. `versionOf` names the crate version docs.rs should show for a source, or
   * `latest`: the crates of one repository carry their own versions.
   */
  addCargoFeatures(sources: readonly ApiSource[], versionOf: (source: ApiSource) => string): void {
    for (const source of sources) {
      if (source.features) {
        const declared = { crate: source.package, features: new Set(source.features), version: versionOf(source) }
        this.cargoCrates.set(source.product, declared)
        this.cargoPackages.set(source.package, declared)
      }
    }
  }

  /**
   * The docs.rs page of a feature of the crate that `context` is written in, or nothing when the crate has no such
   * feature. A private feature, with a leading underscore, has no anchor on that page, so no list can make it link.
   */
  cargoFeature(feature: string, context: ApiSymbol): LinkTarget | undefined {
    const crate = /(?:^|\/)crates\/([^/]+)\/src\//.exec(context.source.file)?.[1]
    const declared = crate ? this.cargoPackages.get(crate) : this.cargoCrates.get(context.product ?? 'core')
    if (!declared?.features.has(feature) || !documentedFeature(feature)) return undefined
    return { href: cargoFeatureHref(declared.crate, feature, declared.version), external: true, project: 'docs.rs features' }
  }

  private pick(
    candidates: ApiSymbol[] | undefined,
    role: string,
    context?: ApiSymbol,
  ): ApiSymbol | undefined {
    if (!candidates?.length) return undefined
    const kinds = ROLE_KINDS[role] ?? []
    const filtered = kinds.length ? candidates.filter((c) => kinds.includes(c.kind)) : candidates
    if (this.lang === 'go' && role === 'class' && !filtered.length) return undefined
    const pool = filtered.length ? filtered : candidates
    // A declaration beats an inherited copy: a link should land where the
    // thing is written, not on one of its thirty subclasses.
    const declared = pool.filter((c) => !c.inheritedFrom)
    const final = declared.length ? declared : pool
    if (final.length === 1) return final[0]
    const best = Math.min(...final.map((c) => SymbolIndex.rank(c.kind)))
    const top = final.filter((c) => SymbolIndex.rank(c.kind) === best)
    return top.length === 1 ? top[0] : SymbolIndex.nearest(top, context)
  }

  /**
   * The candidate nearest the referring symbol in the namespace tree.
   *
   * `Pane` written on `tmux.Window.NewPane` means `tmux.Pane`, not
   * `workspace.Pane`; `Builder` written on `SplitSpec.Builder.percent` means
   * that Builder and not the eight others. Both are the rule the compiler
   * applies, and sharing a prefix is the only thing separating candidates that
   * are otherwise identical in kind.
   *
   * A candidate must share at least one leading segment. Without that floor
   * this would pick an arbitrary winner for names that are ambiguous *and*
   * unrelated, and a bare `Error` on a `session.` page would land on whichever
   * of them the model happened to list first.
   *
   * The floor is strict enough that a language whose types are siblings gets
   * no link from it at all: `Window` written in `pane::Pane` shares nothing
   * with `window::Window`. That is why Rust's `impl` blocks are folded onto
   * the type they extend before this runs — with one candidate the question
   * never reaches here.
   */
  private static nearest(candidates: ApiSymbol[], context?: ApiSymbol): ApiSymbol | undefined {
    if (!context || candidates.length === 0) return undefined
    const from = qualifiedNameOf(context).split('.')
    const shared = (c: ApiSymbol) => {
      const id = qualifiedNameOf(c).split('.')
      let n = 0
      while (n < id.length && n < from.length && id[n] === from[n]) n++
      return n
    }
    const scored = candidates.map((c) => ({ c, n: shared(c) }))
    const best = Math.max(...scored.map((x) => x.n))
    if (best === 0) return undefined
    const top = scored.filter((x) => x.n === best)
    return top.length === 1 ? top[0].c : undefined
  }

  private readonly sharedBindings = new WeakMap<ApiSymbol, Map<string, TypeParameterBinding>>()

  /** What a declaration introduces: its own list, plus a Kotlin or Scala type's constructor-shaped signatures. */
  private declaredBy(symbol: ApiSymbol): TypeParameter[] {
    const own = typeParametersOf(symbol, this.lang)
    if ((this.lang !== 'kotlin' && this.lang !== 'scala') || !TYPE_KINDS.has(symbol.kind)) return own
    return [...own, ...symbol.signatures.flatMap((entry) => typeParametersOf(entry, this.lang))]
  }

  /**
   * Bind an impl's or receiver's spelling of the declaring type's parameters
   * to the declared ones, by position. `impl<U> Slot<U>` renames `T`, and an
   * `impl<T> From<T> for Slot<String>` introduces a `T` the type never declared.
   */
  private bindEnclosing(found: Map<string, TypeParameterBinding>, context: ApiSymbol, signature: Signature): void {
    const owner = context.parent ? this.byDeclared.get(context.parent) : undefined
    const declared = owner ? this.declaredBy(owner) : []
    const bind = (name: string, parameter?: TypeParameter) => {
      if (!found.has(name)) found.set(name, parameter ? { owner, parameter } : {})
    }
    if (this.lang === 'go') {
      const spelled = /\[([^\]]*)\]\s*$/.exec(signature.receiver?.type ?? '')?.[1]
      if (spelled) splitTopLevel(spelled, ',').forEach((name, at) => { if (name !== '_') bind(name, declared[at]) })
      return
    }
    const names = signature.enclosingTypeParamNames ?? []
    const positional = implSelfArguments(signature.enclosingDeclaration ?? '')
    for (const name of names) {
      if (!positional) bind(name, declared.find((parameter) => parameter.name === name))
      else bind(name, declared[positional.indexOf(name)])
    }
  }

  /**
   * The names a declaration binds as type parameters, innermost first.
   *
   * Without a `signature` this is shared prose, which has no selected
   * overload, so every overload's parameters count. A name bound anywhere
   * must not link to a same-named global type.
   */
  typeParameterBindings(context?: ApiSymbol, signature?: Signature): Map<string, TypeParameterBinding> {
    if (!context) return new Map()
    const cached = signature ? undefined : this.sharedBindings.get(context)
    if (cached) return cached
    const found = new Map<string, TypeParameterBinding>()
    const add = (owner: ApiSymbol, parameters: readonly TypeParameter[]) => {
      for (const parameter of parameters) if (!found.has(parameter.name)) found.set(parameter.name, { owner, parameter })
    }
    const signatures = signature ? [signature] : context.signatures
    // Kotlin and Scala record a type's own parameters on its signature, which the scope walk below reads.
    const typeShaped = (this.lang === 'kotlin' || this.lang === 'scala') && TYPE_KINDS.has(context.kind)
    if (!typeShaped) for (const entry of signatures) add(context, typeParametersOf(entry, this.lang))
    const insideImpl = this.lang === 'rs' && context.signatures.some((entry) => entry.enclosingDeclaration)
    if (insideImpl || this.lang === 'go') for (const entry of signatures) this.bindEnclosing(found, context, entry)
    if (!insideImpl) {
      const detached = signatures.length > 0 && signatures.every((entry) => entry.typeScopeBoundary === true)
      for (let scope: ApiSymbol | undefined = context; scope; scope = scope.parent ? this.byDeclared.get(scope.parent) : undefined) {
        add(scope, this.declaredBy(scope))
        if (scope.typeScopeBoundary || (scope === context && detached)) break
      }
    }
    if (!signature) this.sharedBindings.set(context, found)
    return found
  }

  private bindingLink(binding: TypeParameterBinding): LinkTarget | undefined {
    const { owner, parameter } = binding
    if (!owner || !parameter) return undefined
    const page = this.hrefFor(owner).split('#')[0]
    return { href: `${page}#${encodeURIComponent(typeParameterId(owner, parameter.name))}`, external: false, typeParameter: { owner, parameter } }
  }

  /**
   * A name as spans when it is a bound type parameter, or a projection from
   * one: `F::Output` and `T.Element` name an associated type of the parameter.
   */
  private boundSpans(text: string, bindings: Map<string, TypeParameterBinding>): TypeSpan[] | undefined {
    const spanFor = (name: string, binding: TypeParameterBinding): TypeSpan => {
      const link = this.bindingLink(binding)
      return { text: name, declaration: true, ...(link ? { link } : {}) }
    }
    const direct = bindings.get(text)
    if (direct) return [spanFor(text, direct)]
    const separator = this.lang === 'swift' ? '.' : this.lang === 'rs' || this.lang === 'cxx' ? '::' : undefined
    const head = separator ? text.split(separator)[0]! : undefined
    const binding = head && head !== text ? bindings.get(head) : undefined
    return binding ? [spanFor(head!, binding), { text: text.slice(head!.length) }] : undefined
  }

  /** `text` as spans when it names a type parameter bound where `context` is written; otherwise undefined. */
  typeParameterSpans(text: string, context?: ApiSymbol, signature?: Signature): TypeSpan[] | undefined {
    return this.boundSpans(text, this.typeParameterBindings(context, signature))
  }

  /** The anchor of the type parameter `name` names where `context` is written, if it names one. */
  typeParameterLink(name: string, context?: ApiSymbol, signature?: Signature): LinkTarget | undefined {
    const binding = this.typeParameterBindings(context, signature).get(name)
    return binding && this.bindingLink(binding)
  }

  /** The parameters a symbol declares on itself, as its own page lists them. */
  typeParametersDeclaredBy(symbol: ApiSymbol): TypeParameter[] {
    return this.declaredBy(symbol)
  }

  /**
   * Type parameters declared by an enclosing symbol that this symbol's own
   * types mention. Read through `linkType`, so the list and the links in the
   * signature cannot disagree about which name means which declaration.
   */
  inheritedTypeParameters(symbol: ApiSymbol): { owner: ApiSymbol; parameter: TypeParameter; href: string }[] {
    const used = new Map<string, { owner: ApiSymbol; parameter: TypeParameter; href: string }>()
    const scan = (text: string | undefined, signature?: Signature) => {
      if (!text) return
      for (const span of this.linkType(text, symbol, signature)) {
        const target = span.link?.typeParameter
        if (target && target.owner.id !== symbol.id) used.set(`${target.owner.id}\0${target.parameter.name}`, { ...target, href: span.link!.href })
      }
    }
    scan(symbol.type)
    for (const base of symbol.extends ?? []) scan(base)
    for (const entry of symbol.signatures) {
      scan(entry.raw, entry)
      scan(entry.returns, entry)
      scan(entry.receiver?.type, entry)
      for (const param of entry.params) scan(param.type, entry)
      for (const parameter of typeParametersOf(entry, this.lang)) { scan(parameter.bound, entry); scan(parameter.default, entry) }
    }
    const depth = (owner: ApiSymbol) => {
      let count = 0
      for (let scope: ApiSymbol | undefined = symbol; scope && scope.id !== owner.id; scope = scope.parent ? this.byDeclared.get(scope.parent) : undefined) count++
      return count
    }
    return [...used.values()].sort((a, b) => depth(a.owner) - depth(b.owner) ||
      this.declaredBy(a.owner).indexOf(a.parameter) - this.declaredBy(b.owner).indexOf(b.parameter))
  }

  /**
   * Resolve a reference, optionally from inside a symbol.
   *
   * `context` is what makes reST's relative form work. `` :attr:`.panes` ``
   * inside `Session`'s docstring means `Session.panes`, and the leading dot
   * says so — without it the bare name `panes` is ambiguous across five
   * classes and correctly resolves to nothing. Passing the enclosing symbol
   * turned 59 dead references into links, most of the remaining gap.
   */
  resolve(target: string, role = 'any', context?: ApiSymbol): LinkTarget | undefined {
    if (this.lang === 'ocaml' && role.startsWith('odoc:')) return this.resolveOdoc(target, role.slice(5), context)
    // A name the context binds as a type parameter is that parameter, never a
    // same-named global.
    if (context && TYPE_PARAMETER_ROLES.has(role) && /^[A-Za-z_$][\w$]*$/.test(target)) {
      const parameter = this.typeParameterLink(target, context)
      if (parameter) return parameter
    }
    if (role === 'typeparam') return undefined
    const hit = this.resolveSymbol(target, role, context)
    return this.lang === 'raku' && role === 'any' && context && rakuBareName.test(target) ? this.rakuMember(target, hit, context) : hit
  }

  /**
   * What a bare Raku name in a description means: a member of the class being described, or of the class a module is
   * named for, and no member of another class that happens to share its name. `bell` on the page of `LibTmux::Catalogue`,
   * a list of tmux format names, is a format name and not `WindowLink.bell`; `where` on the page of `LibTmux::Selection`
   * is `Selection::Selection.where`. A type, a module and a function keep the way they resolve. A name that no class in
   * scope declares is plain code. An identifier, with a hyphen or a capital (`to-json`, `ACCEPTS`), also names a member
   * of a class declared directly in the module being described, as it names one declaration; a plain word does not, as
   * `reset` on the page of `LibTmux::Model` is a shell command and not `PaneRef.reset`.
   */
  private rakuMember(name: string, hit: LinkTarget | undefined, context: ApiSymbol): LinkTarget | undefined {
    const member = hit?.symbol
    const owner = member?.parent ? this.byDeclared.get(member.parent) : undefined
    if (hit && (!member || TYPE_KINDS.has(member.kind) || member.kind === 'module' || !owner || !TYPE_KINDS.has(owner.kind))) return hit
    const scope = this.rakuScope(context, !plainWord.test(name))
    if (owner && scope.has(owner.id)) return hit
    // The scope may declare the name although the global lookup picked another class's, or was ambiguous.
    const declared = [...scope].flatMap((id) => {
      const found = this.byPublic.get(`${this.byDeclared.get(id)?.publicId ?? id}.${name}`)
      return found && !TYPE_KINDS.has(found.kind) ? [found] : []
    })
    return declared.length === 1 ? { href: this.hrefFor(declared[0]!), external: false, symbol: declared[0] } : undefined
  }

  /**
   * The declarations a bare Raku name is looked up in: the symbol and what encloses it, and the class a module is named
   * for. With `nested`, the classes declared directly in the symbol too, when it is a module.
   */
  private rakuScope(context: ApiSymbol, nested = false): Set<string> {
    const owners = this.ownersOf(context)
    const scope = new Set(owners)
    for (const id of owners) {
      const module = this.byDeclared.get(id)
      if (module?.kind !== 'module') continue
      for (const child of this.membersByOwner.get(id) ?? []) {
        if (TYPE_KINDS.has(child.kind) && (child.name === module.name || (nested && id === context.id))) scope.add(child.id)
      }
    }
    return scope
  }

  /** Resolve odoc's namespaces from the containing module outward, without a global suffix guess. */
  private resolveOdoc(target: string, role: string, context?: ApiSymbol, aliases = new Set<string>()): LinkTarget | undefined {
    const segments = target.split('.').map((part) => {
      const typed = /^(module-type|class-type|type|val|value|module|class|exception|exn|constructor|const|field|recfield)-(.+)$/.exec(part)
      return { name: typed?.[2] ?? part, role: typed?.[1] }
    })
    if (segments.some((part) => !part.name)) return undefined
    const path = segments.map((part) => part.name).join('.')
    const matches = (symbol: ApiSymbol, kind: string | undefined) => {
      if (!kind || kind === 'any') return true
      if (!ODOC_KINDS.get(kind)?.includes(symbol.kind)) return false
      if (kind === 'constructor' || kind === 'const') return symbol.variant !== undefined
      if (kind === 'val' || kind === 'value') return symbol.variant === undefined
      return true
    }
    const scopes = new Set<string>()
    for (let owner = context; owner; owner = this.parentOf(owner)) {
      if (owner.kind === 'module' || owner.kind === 'interface') scopes.add(`${qualifiedNameOf(owner)}.`)
    }
    scopes.add('')
    const parentsMatch = (symbol: ApiSymbol, last: number) => {
      let ancestor = this.parentOf(symbol)
      for (let i = last - 1; i >= 0; i--) {
        // OCaml also exposes record labels and variant constructors directly in their module.
        while (ancestor && ancestor.name !== segments[i]!.name && !['module', 'interface'].includes(ancestor.kind)) ancestor = this.parentOf(ancestor)
        if (!ancestor || ancestor.name !== segments[i]!.name || !matches(ancestor, segments[i]!.role)) return false
        ancestor = this.parentOf(ancestor)
      }
      return true
    }
    for (const scope of scopes) {
      const candidates = (this.ocamlPaths.get(`${scope}${path}`) ?? [])
        .filter((symbol) => matches(symbol, role) && parentsMatch(symbol, segments.length - 1))
      if (candidates.length === 1) {
        const symbol = candidates[0]!
        return { href: this.hrefFor(symbol), external: false, symbol }
      }
      if (candidates.length > 1) return undefined
      // A module alias keeps its own page; its members link to their public declarations.
      for (let count = segments.length - 1; count > 0; count--) {
        const prefix = `${scope}${segments.slice(0, count).map((part) => part.name).join('.')}`
        const modules = (this.ocamlPaths.get(prefix) ?? []).filter((symbol) =>
          symbol.kind === 'module' && symbol.exportedFrom &&
          matches(symbol, segments[count - 1]!.role) && parentsMatch(symbol, count - 1))
        if (modules.length > 1) return undefined
        const alias = modules[0]
        if (!alias) continue
        if (aliases.has(alias.id)) return undefined
        const suffix = target.split('.').slice(count).join('.')
        return this.resolveOdoc(`${alias.exportedFrom}.${suffix}`, role, undefined, new Set([...aliases, alias.id]))
      }
    }
    return undefined
  }

  private resolveSymbol(target: string, role: string, context?: ApiSymbol): LinkTarget | undefined {
    if (this.lang === 'perl' && target.includes('#')) {
      const separator = target.indexOf('#')
      const owner = this.byDeclared.get(target.slice(0, separator))
      let section: string
      try { section = decodeURIComponent(target.slice(separator + 1)) } catch { return undefined }
      if (!owner || docSectionTitles(owner).filter((title) => title === section).length !== 1) return undefined
      return { href: `${this.hrefFor(owner).split('#')[0]}#${encodeURIComponent(docSectionId(owner, section))}`, external: false, symbol: owner }
    }
    if (this.lang === 'erlang') return this.resolveErlang(target, role, context)
    // A Raku call names its method before the parenthesis, whatever the arguments or adverbs: `has-session(:name)`.
    if (this.lang === 'raku') target = target.replace(/^([A-Za-z_][\w-]*(?:(?:::|\.)[A-Za-z_][\w-]*)*)\(.*\)$/s, '$1')
    const relative = target.startsWith('.')
    const goType = this.lang === 'go' && role === 'class'
    if (this.lang === 'ruby') {
      const yard = this.resolveYard(target, context)
      if (yard) return yard
    }
    if (this.lang === 'elixir') {
      const elixir = this.resolveElixir(target, context)
      if (elixir) return elixir
    }
    let clean = target.replace(/^[~.]/, '')
    // `System.getenv()` is the overload that takes nothing, and an inventory that lists overloads says which.
    const nullary = this.lang !== 'swift' && this.lang !== 'py' && clean.endsWith('()')
    // Swift ids keep their argument labels, so `isRunning()` names `Server.isRunning()`.
    if (this.lang !== 'swift') clean = clean.replace(/\(\)$/, '')
    if (this.lang === 'haskell') clean = clean.trimEnd()
    // Elixir names a type `t:name/0` and a function `name/2`; the prefix and arity select, they do not spell.
    if (this.lang === 'elixir') clean = clean.replace(/^[tc]:(?=[A-Za-z_])/, '').replace(/\/\d+$/, '')
    let opaqueContext = false
    if (this.lang === 'powershell' && context) {
      const prefixed = /^[$-]/.test(clean)
      const parameter = context.signatures.flatMap((signature) => signature.params)
        .find((param) => param.name.toLowerCase() === (prefixed ? clean.slice(1) : clean).toLowerCase()
          && (prefixed || param.binding?.common || ['WhatIf', 'Confirm'].includes(param.name)))
      if (parameter) return { href: `${this.hrefFor(context).split('#')[0]}#${encodeURIComponent(parameterId(context, parameter.name))}`, external: false }
      // These are ErrorRecord identifiers, not exception classes. Native help
      // owns their meaning; keep the destination pinned to the extracted help.
      if (/^Tmux\.[A-Za-z_]\w*$/.test(clean) && context.doc?.body) {
        const notes = context.doc.body.split(/^### Notes\s*$/m)[1] ?? ''
        const documented = [...notes.matchAll(/\bTmux\.[A-Za-z_]\w*/g)].some((match) => match[0] === clean)
        const revision = context.source.extractedRevision ?? context.source.revision
        const help = context.doc.examples?.map((example) => example.sourceUrl).find((href) =>
          revision && href?.startsWith(`https://github.com/${context.source.repo}/blob/${revision}/docs/reference/`)
            && href.endsWith(`/${context.name}.md`))
        if (documented && help) return { href: `${help}#notes`, external: true, project: 'PowerShell command help' }
      }
    }
    // A variable names no page and a printed string names no symbol, whatever else resolves under that spelling. A command's own
    // parameter, which a `$name` may stand for, is answered above.
    if (neverLinks(target)) return undefined
    if (this.lang === 'scala') clean = clean.replace(/^_root_\./, '').replace(/#/g, '.')
    if (this.lang === 'fsharp' || this.lang === 'csharp') clean = clean.replace(/`\d+/g, '')
    const [importHead, ...tail] = clean.split('.')
    const imported = !relative && context?.imports?.[importHead]
    if (imported) clean = [imported, ...tail].join('.')
    if (this.lang === 'scala') clean = clean.replace(/^_root_\./, '')

    const called = target.endsWith('()')
    const javaCallable = this.lang === 'java' && (role === 'meth' || role === 'func' || (role === 'any' && called))
    if (javaCallable) {
      const accessor = this.byPublic.get(`${clean}()`) ?? this.byQualified.get(clean)
        ?.find((symbol) => symbol.kind === 'method' && symbol.id.endsWith('()'))
      if (accessor && (called || this.byPublic.get(clean)?.kind !== 'method')) {
        return { href: this.hrefFor(accessor), external: false, symbol: accessor }
      }
    }

    if (context && ['kotlin', 'scala', 'fsharp'].includes(this.lang ?? '') && !relative &&
        context.signatures.some((sig) => sig.params.some((param) => param.name === clean))) {
      return { href: `${this.hrefFor(context).split('#')[0]}#${encodeURIComponent(parameterId(context, clean))}`, external: false }
    }
    if (context && ['kotlin', 'scala'].includes(this.lang ?? '')) {
      const receiver = context.signatures.find((sig) => sig.receiver?.name === clean)?.receiver
      const receiverType = receiver?.type?.replace(/[<[].*$/, '')
      if (receiverType && receiverType !== clean) {
        // The receiver's name reaches its type's page in this reference. Another site's page does not document it.
        const type = this.resolve(receiverType, 'class', context)
        return type?.external ? undefined : type
      }
    }

    // Walk outward from the current symbol: a member first, then a sibling of
    // its owner. This is Sphinx's own search order for a relative target.
    if (context) {
      const scopes: string[] = []
      const own = context.publicId ?? context.id
      scopes.push(own)
      if (context.parent) {
        const owner = this.byDeclared.get(context.parent)
        scopes.push(owner?.publicId ?? context.parent)
      }
      if (this.lang === 'kotlin' || this.lang === 'scala' || this.lang === 'java') {
        let scope = qualifiedNameOf(context)
        while (scope.includes('.')) {
          scope = scope.slice(0, scope.lastIndexOf('.'))
          scopes.push(scope)
        }
      }
      if (this.lang === 'cxx') {
        let scope = own
        while (scope.includes('::')) {
          scope = scope.slice(0, scope.lastIndexOf('::'))
          scopes.push(scope)
        }
      }
      for (const scope of scopes) {
        const target = `${scope}${this.lang === 'cxx' ? '::' : '.'}${clean}`
        const declaration = this.byPublic.get(target) ?? this.pick(this.byQualified.get(target), role, context)
        const accessor = javaCallable ? this.byPublic.get(`${target}()`) : undefined
        const hit = accessor && (called || declaration?.kind !== 'method') ? accessor : declaration
        if (hit && role === 'class' && (goType || this.lang === 'java' || this.lang === 'csharp') && !ROLE_KINDS.class.includes(hit.kind)) continue
        if (hit) return { href: this.hrefFor(hit), external: false, symbol: hit }
        // DocC takes a bare name to the one declaration that owns it. Several
        // overloads leave it ambiguous, and the global match below would pick
        // a same-named property of another type instead.
        const overloads = this.lang === 'swift' && !clean.includes('(') ? this.swiftCallables.get(target) : undefined
        if (overloads) {
          // A parameter named like a method means the parameter, and a name
          // in its own declaration's documentation needs no link to itself.
          const parameter = context.signatures.some((sig) => sig.params.some((param) => param.name === clean))
          return overloads.length === 1 && overloads[0] !== context && !parameter
            ? { href: this.hrefFor(overloads[0]), external: false, symbol: overloads[0] }
            : undefined
        }
      }
      if (this.lang === 'scala') {
        const owners: ApiSymbol[] = []
        for (let scope: ApiSymbol | undefined = context; scope; scope = scope.parent ? this.byDeclared.get(scope.parent) : undefined) {
          owners.push(scope)
          opaqueContext ||= scope.modifiers.includes('opaque')
        }
        if (opaqueContext && !clean.includes('.') && role !== 'class') {
          const inherited = new Map<string, LinkTarget>()
          const visited = new Set<string>()
          for (const owner of owners) {
            if (visited.has(owner.id)) continue
            visited.add(owner.id)
            for (const bound of owner.extends ?? []) {
              // Only named public bounds establish ownership; complex types stay unresolved.
              const type = bound.trim()
              if (!/^[A-Za-z_]\w*(?:\.[A-Za-z_]\w*)*$/.test(type)) continue
              const base = this.resolve(type, 'class', owner)
              if (!base) continue
              const name = base.symbol ? qualifiedNameOf(base.symbol) : type
              const member = this.resolve(`${name}.${clean}`, role, owner)
              if (member) inherited.set(member.href, member)
              else if (base.symbol) owners.push(base.symbol)
            }
          }
          if (inherited.size === 1) return [...inherited.values()][0]
          if (inherited.size > 1) return undefined
        }
      }
      // A relative reference must not fall through to a global bare-name
      // match: `.panes` written in Session means Session's, or nothing.
      if (relative && !clean.includes('.')) return undefined
    }

    // Rust's prelude brings `None`, `Some`, `Ok` and `Err` into every module. A crate's variant of the same name is
    // reached through its enum, `RequiredContext::None`, and inside that enum the walk above has already found it.
    if (this.lang === 'rs' && RUST_PRELUDE_VARIANTS.has(clean)) {
      const prelude = builtinHref('rs', clean)
      if (prelude) return { href: prelude, external: true }
    }

    const exact = this.byPublic.get(clean)
    if (exact && (!goType || ROLE_KINDS.class.includes(exact.kind))) return { href: this.hrefFor(exact), external: false, symbol: exact }

    // Keep existing ids authoritative when a constructor's native spelling
    // also names a legacy type id.
    const qualified = this.pick(this.byQualified.get(clean), role, context)
    if (qualified) return { href: this.hrefFor(qualified), external: false, symbol: qualified }

    // Native extension prose often names its receiver in lower case.
    if (context?.parent && ['kotlin', 'scala'].includes(this.lang ?? '')) {
      const owner = this.byDeclared.get(context.parent)
      if (owner && clean === owner.name[0]?.toLowerCase() + owner.name.slice(1)) {
        return { href: this.hrefFor(owner), external: false, symbol: owner }
      }
    }

    const bySuffix = this.pick(this.bySuffix.get(clean), role, context)
    if (bySuffix && opaqueContext && !clean.includes('.') && bySuffix.parent &&
        ['method', 'property', 'attribute'].includes(bySuffix.kind)) return undefined
    if (bySuffix) return { href: this.hrefFor(bySuffix), external: false, symbol: bySuffix }

    if (!clean.includes('.')) {
      const byName = this.pick(this.byName.get(clean), role, context)
      if (byName) return { href: this.hrefFor(byName), external: false, symbol: byName }
    }

    // Scala and Kotlin default imports take precedence over a JDK inventory's
    // bare aliases. An explicit java.util.Vector import still resolves there.
    const usingAlias = this.lang === 'scala' && (clean === 'Using' || clean.startsWith('Using.'))
    const shadowedUsing = usingAlias && (this.byName.has('Using') || this.bySuffix.has(clean) ||
      context?.signatures.some((sig) => sig.params.some((param) => param.name === 'Using') || sig.receiver?.name === 'Using'))
    const builtin = this.lang && !shadowedUsing ? builtinHref(this.lang, clean) : undefined
    if (builtin && CURATED_BEFORE_INVENTORY.has(this.lang ?? '')) return { href: builtin, external: true }

    // Intersphinx order: exact name, then the shortest suffix. An inventory
    // is authoritative for its own project, so it is consulted before the
    // built-in table rather than after.
    // A Python reference may be written as a call or a subscript, as in `shutil.which("tmux")` or
    // `sys.path[0]`. CPython documents the name before it, so that is what the inventory is asked,
    // when that name is itself dotted. A bare call such as `run(self.x)` names a function of the
    // reader's own, and a dotted argument does not make it CPython's.
    const stdlib = this.lang === 'py' ? pythonCallee(clean) : clean
    for (const inv of this.external) {
      if (inv.langs && (!this.lang || !inv.langs.includes(this.lang))) continue
      // A call with no arguments is not an overload that takes some: it has the entry written with its
      // parentheses, or the plain name when that entry's anchor lists no parameters.
      const entry = (name: string) => {
        const exact = nullary ? inv.byName.get(`${name}()`) : undefined
        if (exact) return exact
        const plain = inv.byName.get(name)
        return plain && !(nullary && /\([^)]/.test(plain.uri.split('#')[1] ?? '')) ? plain : undefined
      }
      const hit = entry(stdlib) ?? context?.namespaceImports?.toReversed()
        .map((namespace) => entry(`${namespace}.${clean}`)).find(Boolean) ??
        (this.lang === 'julia' && !clean.includes('.')
          ? entry(`Core.${clean}`) ?? entry(`Base.${clean}`) : undefined)
      if (hit) return {
        href: inv.baseUrl === '/' && hit.uri.startsWith('/') ? hit.uri : inv.baseUrl + hit.uri,
        external: true,
        project: inv.project,
      }
    }

    if (builtin) return { href: builtin, external: true }

    // Everything below is CPython's, and applies to CPython only. `time`,
    // `os` and `io` are Python stdlib module names *and* Go package names;
    // without this guard the Go reference linked `time.Time` to Python's
    // `time` module.
    if (this.lang !== 'py') return undefined

    const last = clean.split('.').pop() ?? clean
    const std = PY_INTERSPHINX[last]
    if (std) return { href: `${PY_DOCS}${std}`, external: true, project: 'Python' }
    if (PY_EXCEPTIONS.has(last)) {
      return { href: `${PY_DOCS}builtins/exceptions.html#${last}`, external: true, project: 'Python' }
    }
    // A module is a page CPython documents under its own name. A member of one
    // is only a link when the inventory above lists it: a guessed fragment lands
    // on the module's page at an anchor that may not exist, as `re.error` did.
    const [head, ...rest] = clean.split('.')
    if (!rest.length && PY_STDLIB_MODULES.has(head)) {
      return { href: `${PY_DOCS}library/${head}.html`, external: true, project: 'Python' }
    }

    return undefined
  }

  /** Resolve compiler-qualified Erlang identities within the native namespace. */
  private resolveErlang(target: string, role: string, context?: ApiSymbol): LinkTarget | undefined {
    const prefix = /^(?:([mtc]):)?/.exec(target)![1]
    const body = prefix ? target.slice(2) : target
    const wanted = prefix === 'm' ? body : target
    const kinds = ROLE_KINDS[role] ?? []
    const matches = (symbol: ApiSymbol | undefined) => symbol &&
      (!kinds.length || kinds.includes(symbol.kind)) &&
      (prefix === 'm' ? symbol.kind === 'module' : prefix === 't' ? symbol.kind === 'typealias'
        : prefix === 'c' ? symbol.modifiers.includes('abstract') : !symbol.id.startsWith('t:') && !symbol.id.startsWith('c:'))
    let hit = this.byDeclared.get(wanted)
    if (!matches(hit) && prefix !== 'm') {
      let owner = context
      while (owner?.parent) owner = this.byDeclared.get(owner.parent)
      if (owner?.kind === 'module') hit = this.byDeclared.get(`${prefix ? `${prefix}:` : ''}${owner.id}:${body}`)
    }
    return matches(hit) ? { href: this.hrefFor(hit!), external: false, symbol: hit } : undefined
  }

  /** The module a declaration belongs to: itself, or its parent. */
  private elixirOwner(context?: ApiSymbol): ApiSymbol | undefined {
    return context?.parent ? this.byDeclared.get(context.parent) : context
  }

  /**
   * A module as Elixir's aliases write it. `Server` inside `LibTmux.Foo` is
   * `LibTmux.Server`: the full name first, then the enclosing namespaces of the
   * referring module from the innermost out, then the one module a suffix names.
   */
  private elixirModule(path: string, context?: ApiSymbol): ApiSymbol | undefined {
    const isModule = (symbol?: ApiSymbol) => symbol && ['module', 'struct', 'exception', 'interface'].includes(symbol.kind) ? symbol : undefined
    const exact = isModule(this.byPublic.get(path))
    if (exact) return exact
    const segments = (this.elixirOwner(context)?.id ?? '').split('.')
    for (let length = segments.length - 1; length > 0; length--) {
      const hit = isModule(this.byPublic.get(`${segments.slice(0, length).join('.')}.${path}`))
      if (hit) return hit
    }
    const suffixed = (this.bySuffix.get(path) ?? []).filter((symbol) => isModule(symbol))
    return suffixed.length === 1 ? suffixed[0] : undefined
  }

  /** The operand count of a call or remote type that opens at the start of `rest`. */
  private static elixirArity(rest: string): number | undefined {
    const open = /^\s*\(/.exec(rest)
    if (!open) return undefined
    const closing = closingBracket(rest, open[0].length - 1)
    if (closing < 0) return undefined
    const operands = rest.slice(open[0].length, closing)
    return operands.trim() ? splitTopLevel(operands, ',').length : 0
  }

  /**
   * An ExDoc reference: `Mod`, `Mod.fun/2`, `fun/2`, `t:Mod.type/0`, `c:callback/1`.
   *
   * `fun/2` and `t:type/0` belong to the module being documented. A module
   * that is not ours but is the standard library's links to its own page; the
   * rest stays plain, because a guess would send a reader somewhere else.
   */
  private resolveElixir(target: string, context?: ApiSymbol): LinkTarget | undefined {
    // A call with operands, `System.find_executable("tmux")`, names the function of that arity.
    const call = /^([^\s/()]+)(\(\S+\))$/.exec(target.trim())
    const spelled = call && closingBracket(call[2], 0) === call[2].length - 1
      ? `${call[1]}/${SymbolIndex.elixirArity(call[2])}` : target.trim().replace(/\(\)$/, '')
    const parts = /^(?:([tc]):)?([^\s/]+?)(?:\/(\d+))?$/.exec(spelled)
    if (!parts) return undefined
    const [, kind, body, arity] = parts as unknown as [string, 't' | 'c' | undefined, string, string | undefined]
    const link = (symbol: ApiSymbol): LinkTarget => ({ href: this.hrefFor(symbol), external: false, symbol })
    const segments = body.split('.')
    const last = segments.at(-1)!
    const named = /^[a-z_]/.test(last)
    const modulePath = named ? segments.slice(0, -1).join('.') : body
    const owner = modulePath ? this.elixirModule(modulePath, context) : this.elixirOwner(context)
    if (!named) return owner && !kind && !arity ? link(owner) : undefined
    if (!owner) {
      const head = modulePath.split('.')[0]!
      if (!modulePath || !ELIXIR_STDLIB_MODULES.has(head) || this.elixirModule(head, context)) return undefined
      return { href: elixirStdlibHref(modulePath, last, arity === undefined ? undefined : Number(arity), kind), external: true, project: 'Elixir' }
    }
    const wanted = (this.elixirMembers.get(owner.id) ?? []).filter((member) => {
      const [, memberName, memberArity] = /^(.*?)(?:\/(\d+))?$/.exec(member.name)!
      return memberName === last && (arity === undefined || memberArity === arity) &&
        (kind === 't' ? member.kind === 'typealias' : kind === 'c' ? member.kind === 'method' : true)
    })
    // A name shared by a type and a function means the function, unless the reference says `t:`.
    const callable = wanted.filter((member) => member.kind !== 'typealias')
    const hits = kind || !callable.length ? wanted : callable
    return hits.length === 1 ? link(hits[0]!) : undefined
  }

  /**
   * A YARD target: `Class`, `Class#m`, `Class.m` or `#m`.
   *
   * A constant is looked up the way Ruby looks one up, from the namespace of
   * the documented class outward, so `Selection` written inside
   * `LibTmux::Server` reaches `LibTmux::Selection`. `#` names an instance
   * method and `.` a singleton one, and neither stands in for the other. A
   * bare `#m` belongs to the class being documented. Only the class is
   * searched for outward; once it is found, a missing member ends the lookup.
   */
  private resolveYard(target: string, context?: ApiSymbol): LinkTarget | undefined {
    const parts = /^(::)?([A-Z]\w*(?:::[A-Z]\w*)*)?(?:([#.])([A-Za-z_]\w*[?!=]?))?$/.exec(target)
    if (!parts || (!parts[2] && parts[3] !== '#')) return undefined
    const [, absolute, path, separator, member] = parts
    const classOf = (symbol: ApiSymbol) =>
      ['class', 'module'].includes(symbol.kind) ? symbol : this.byDeclared.get(symbol.parent ?? '')
    const within = context && classOf(context)
    let owner: ApiSymbol | undefined
    if (path) {
      const namespaces = (within?.publicId ?? within?.id ?? '').split('::').filter(Boolean)
      const prefixes = absolute ? [''] : [
        ...namespaces.map((_, i) => `${namespaces.slice(0, namespaces.length - i).join('::')}::`),
        '', ...[...this.rubyRoots].map((root) => `${root}::`),
      ]
      for (const prefix of prefixes) {
        owner = this.byPublic.get(`${prefix}${path}`)
        if (owner) break
      }
    } else {
      owner = within
    }
    const hit = !owner || !separator ? owner : this.byPublic.get(`${owner.publicId ?? owner.id}${separator}${member}`)
    return hit && { href: this.hrefFor(hit), external: false, symbol: hit }
  }

  /** Resolve every ref span in place; unresolved ones become plain text. */
  /**
   * Tokenize and link one run of doc prose, in this index's own language.
   *
   * The tokenizer needs to know whether a bracket is a Go doc link, whether
   * double backticks mean a DocC symbol or a literal, and whether `{@link}`
   * means anything at all. The index is the only object at the call site that
   * knows which port it serves, so asking it is what keeps the caller from
   * having to.
   */
  linkText(text: string, context?: ApiSymbol): (DocSpan & { link?: LinkTarget })[] {
    const spans = this.linkDoc(tokenizeDoc(text, this.lang), context)
    if (this.lang !== 'powershell') return spans
    // Reflected PowerShell help often leaves type and parameter names unmarked.
    // Only promote a plain word when this command's resolver knows its target.
    return spans.flatMap((span) => {
      if (span.kind !== 'text') return [span]
      const linked: (DocSpan & { link?: LinkTarget })[] = []
      let start = 0
      for (const match of span.text.matchAll(/(?<![\w$.-])[A-Z][A-Za-z0-9_]*(?:\.[A-Za-z_]\w*)*(?!\w|\.[A-Za-z_])/g)) {
        const link = this.resolve(match[0], 'any', context)
        if (!link) continue
        if (match.index > start) linked.push({ kind: 'text', text: span.text.slice(start, match.index) })
        linked.push({ kind: 'ref', target: match[0], label: match[0], role: 'any', link })
        start = match.index + match[0].length
      }
      if (start < span.text.length) linked.push({ kind: 'text', text: span.text.slice(start) })
      return linked
    })
  }

  linkDoc(spans: DocSpan[], context?: ApiSymbol): (DocSpan & { link?: LinkTarget })[] {
    return spans.map((span) => {
      if (span.kind === 'link') {
        const href = this.docHref ? this.docHref(span.href) : span.href
        const inRepository = href === span.href && SOURCE_RELATIVE_LINK_PORTS.has(this.lang ?? '') ? repositoryHref(href, context) : undefined
        return inRepository ? { ...span, href: inRepository } : href === span.href ? span : { ...span, href }
      }
      if (span.kind !== 'ref') return span
      // A Lean term such as `.ok none` is one literal. Resolving each word separately
      // can send readers to an unrelated field named `ok` and the predicate `Selection.none`.
      if (this.lang === 'lean' && !isLeanName(span.target)) {
        return { kind: 'code' as const, text: span.label }
      }
      const found = this.resolve(span.target, span.role, context)
      // As in a signature, a Rust path written from a module reaches a type's member only through the type.
      const resolved = this.lang === 'rs' && RUST_CRATE_PREFIX.test(span.label) && found?.symbol && this.isUnnamedMember(found.symbol, span.target) ? undefined : found
      const lone = /^([A-Za-z_$][\w$]*)(\(.*\))?$/s.exec(span.target)
      const link = lone && this.isAnotherOwnersMember(lone[1]!, resolved, context, this.isCall(lone[2] ?? '')) ? undefined : resolved
      // A `typeparam` reference that names nothing in scope is a literal, not a lookup of a global. So is a Raku span that names
      // nothing whole: a name has hyphens and an adverb a leading colon (`:deadline(Instant)`), which the literal tokenizer reads as
      // operators between other names, so it would link `deadline` to the member of another class.
      return !link && (span.role === 'typeparam' || this.lang === 'raku' || this.lang === 'lean') ? { kind: 'code' as const, text: span.label } : { ...span, link }
    })
  }

  /**
   * Link the names in a prose code literal.
   *
   * A keyword argument such as `cancel:` or `clients: true` names a parameter
   * of the call being described, not the member elsewhere that shares its
   * name, so it stays plain code. So does a control-mode marker such as `%end`,
   * and a kebab-case word such as the feature `control-mode`, which names no
   * member and was split at its hyphen into one that does. tmux options and
   * commands written that way are named whole by the tmux linker, before the
   * parts of a literal are drawn. A file path links nothing, and a plain word links
   * no member of a type the referring symbol is not part of (`isAnotherOwnersMember`).
   * A variable and the text a program prints stay
   * plain too (`neverLinks`), in `linkType`, which every path calls.
   */
  linkLiteral(text: string, context?: ApiSymbol): TypeSpan[] {
    if (keywordArgument.test(text) || controlMarker.test(text) || kebabName.test(text) || this.isPathLiteral(text)) return [{ text }]
    return this.plainShortNames(this.plainArguments(this.linkPaths(this.linkType(text, context), context)), context)
  }

  /** Whether `member`, found for the Rust module path `path` (`since`, `server.Server.kill`), belongs to a type the path does not name. */
  private isUnnamedMember(member: ApiSymbol, path: string): boolean {
    const owner = member.parent ? this.byDeclared.get(member.parent) : undefined
    return owner !== undefined && TYPE_KINDS.has(owner.kind) && path.split('.').at(-2) !== owner.name
  }

  /** Whether the literal is a file path, whose directory and file names are no members. */
  private isPathLiteral(text: string): boolean {
    return isFilePath(text)
  }

  /**
   * Whether a plain lowercase word reached `hit` only by the short name of a member of a type that `context` has
   * nothing to do with. `server` in the docs of `OptionArgs.scope` is the tmux scope a value names, not
   * `TestServer::server`; a member of a type the page is about is what a bare name means there. An identifier
   * (`typed_global_option`, `sendKeys`), a qualified name, a type and a module's function say which declaration they
   * mean, and are not this.
   */
  private isAnotherOwnersMember(word: string, hit: LinkTarget | undefined, context?: ApiSymbol, called = false, whole = true): boolean {
    const member = hit?.symbol
    if (!context || !member || !plainWord.test(word) || TYPE_KINDS.has(member.kind) || member.kind === 'module') return false
    const owner = member.parent ? this.byDeclared.get(member.parent) : undefined
    if (!owner || !TYPE_KINDS.has(owner.kind)) return false
    // A page of the public API links nothing into the library's internals.
    if ((this.isInternal(member) || this.isInternal(owner)) && !this.isInternal(context)) return true
    const chain = this.lang === 'raku' ? this.rakuScope(context) : this.ownersOf(context)
    if (chain.has(owner.id)) return false
    // A language whose ids this index does not walk by `.` may hold the member in an enclosing type as well.
    if ((this.byName.get(member.name) ?? []).some((other) => other.parent !== undefined && chain.has(other.parent))) return false
    // A parameter of the page's own signature is that parameter, whatever type its name is also a member of.
    if (context.signatures.some((signature) => signature.params.some((param) => param.name === word))) return true
    // A word that is called is an identifier: `where({ active: true })` names the method, not a tmux scope.
    if (called) return false
    // A word among others, in `struct client` or `#{E:status-left}`, is part of a phrase and not a name the page's types claim.
    return !whole || !this.isRelated(member, owner, context, chain)
  }

  /**
   * Whether the text after a word calls it in a way that names the callee: with arguments, `where({ active: true })`, or
   * with its result used, `capabilities().supports(...)`. A bare `iter()` or `close()` is as likely the method of that
   * name on some other type, and is not this.
   */
  private isCall(rest: string): boolean {
    return /^\((?!\s*\))/.test(rest) || /^\(\s*\)\s*(?:\.|->)/.test(rest)
  }

  /** A declaration of the library's internals: `detail::Row`, or one the model scopes as internal. */
  private isInternal(symbol: ApiSymbol): boolean {
    // A `detail` namespace holds internals; a member that is itself named `detail` is public.
    return symbol.apiScope === 'internal' || /(?:^|[.:])detail[.:]/.test(symbol.publicId ?? symbol.id)
  }

  /**
   * Whether the type `owner` of `member` is one the page is about besides the types that enclose it: a type its
   * signatures name, an enumeration their members or its own hold, a type whose `member` gives back the type the
   * page documents, or the type a function is named for.
   */
  private isRelated(member: ApiSymbol, owner: ApiSymbol, context: ApiSymbol, chain: Set<string>): boolean {
    const related = this.relatedTypes(context, chain)
    if (related.has(owner.id)) return true
    // `CommandRuntime::close` gives back the shutdown report that the page documents.
    if (TYPE_KINDS.has(context.kind) && this.returnedTypes(member).has(context.id)) return true
    // A function named for a type builds it, as `snapshot` builds a `Snapshot`.
    return context.kind === 'function' && owner.name.toLowerCase() === context.name.replace(/\(.*$/s, '').toLowerCase()
  }

  /** The symbol and every declaration that encloses it. */
  private ownersOf(symbol: ApiSymbol): Set<string> {
    const chain = new Set<string>()
    for (let scope: ApiSymbol | undefined = symbol; scope && !chain.has(scope.id); scope = scope.parent ? this.byDeclared.get(scope.parent) : undefined) chain.add(scope.id)
    return chain
  }

  /**
   * The types a page is about: those that enclose its symbol and those its signatures name (parameters, what it
   * returns and what it raises). The enumerations that the members of those types, and of a type page itself, hold
   * count too, since a value of a field is named in the field's own type: `Server::run` returns a `CommandFailure`
   * whose `kind` is a `FailureKind`, so a `truncated` in its docs is that kind's.
   */
  private relatedTypes(symbol: ApiSymbol, chain: Set<string>): Set<string> {
    const named = this.typesNamedByEvery(symbol)
    const related = new Set([...chain, ...named])
    const holders = [...named, ...(TYPE_KINDS.has(symbol.kind) ? [symbol.id] : [])]
    for (const holder of holders) {
      for (const member of this.membersByOwner.get(holder) ?? []) {
        for (const type of this.typesNamedBy(member)) if (this.byDeclared.get(type)?.kind === 'enum') related.add(type)
      }
    }
    return related
  }

  /** The ids of the type declarations that a symbol's signatures give back. */
  private returnedTypes(symbol: ApiSymbol): Set<string> {
    return new Set(symbol.signatures.flatMap((signature) => [...this.typesIn(signature.returns, symbol, signature)]))
  }

  /** The ids of the type declarations that one annotation names. */
  private typesIn(annotation: string | undefined, symbol: ApiSymbol, signature?: Signature): Set<string> {
    const named = new Set<string>()
    for (const span of annotation ? this.linkType(annotation, symbol, signature) : []) {
      const type = span.link?.symbol
      if (type && TYPE_KINDS.has(type.kind)) named.add(type.id)
    }
    return named
  }

  /** The type declarations that one signature names: its parameters, what it returns and what it raises. */
  private typesInSignature(symbol: ApiSymbol, signature: Signature): Set<string> {
    return new Set([
      ...signature.params.flatMap((param) => [...this.typesIn(param.type, symbol, signature)]),
      ...this.typesIn(signature.returns, symbol, signature),
      ...(signature.raises ?? []).flatMap((raised) => [...this.typesIn(raised.type, symbol, signature)]),
    ])
  }

  /** The ids of the type declarations that a symbol's own type, parameters, result and raised errors name. */
  private typesNamedBy(symbol: ApiSymbol): Set<string> {
    const cached = this.typesNamed.get(symbol.id)
    if (cached) return cached
    const named = new Set([...this.typesIn(symbol.type, symbol), ...symbol.signatures.flatMap((signature) => [...this.typesInSignature(symbol, signature)])])
    this.typesNamed.set(symbol.id, named)
    return named
  }

  /** The type declarations that every signature of a symbol names, which shared prose may claim: no overload is selected. */
  private typesNamedByEvery(symbol: ApiSymbol): Set<string> {
    const each = symbol.signatures.map((signature) => this.typesInSignature(symbol, signature))
    const shared = each.length ? [...each[0]!].filter((id) => each.every((named) => named.has(id))) : []
    return new Set([...this.typesIn(symbol.type, symbol), ...shared])
  }

  /** A plain word in a literal that matched another type's member by its short name links nothing (`isAnotherOwnersMember`). */
  private plainShortNames(spans: TypeSpan[], context?: ApiSymbol): TypeSpan[] {
    let before = ''
    return spans.map((span, at) => {
      const qualified = /[.:#/>]$/.test(before.trimEnd())
      before += span.text
      const called = this.isCall(spans.slice(at + 1).map((next) => next.text).join(''))
      return !qualified && this.isAnotherOwnersMember(span.text, span.link, context, called, spans.length === 1) ? { text: span.text } : span
    })
  }

  /**
   * A path that names nothing whole links its longest prefix that names a type: `TmuxText::from` links
   * `TmuxText` when the trait method is not a member of its own. Only a type: a variable's name could match
   * an unrelated field.
   */
  private linkPaths(spans: TypeSpan[], context?: ApiSymbol): TypeSpan[] {
    const separator = this.lang === 'rs' || this.lang === 'cxx' ? '::' : '.'
    return spans.flatMap((span) => {
      if (span.link || !span.text.includes(separator) || !/^[A-Za-z_$][\w$]*(?:[.:]+[A-Za-z_$][\w$]*)+$/.test(span.text)) return [span]
      const segments = span.text.split(separator)
      for (let n = segments.length - 1; n > 0; n--) {
        const head = segments.slice(0, n).join(separator)
        const linked = this.linkType(head, context)
        if (linked.length === 1 && linked[0]!.link?.symbol && TYPE_KINDS.has(linked[0]!.link.symbol.kind)) {
          return [linked[0]!, { text: span.text.slice(head.length) }]
        }
      }
      return [span]
    })
  }

  /**
   * A bare name inside a call's parentheses is the caller's own value, not a reference to a member of another
   * type that shares its name: `value` in `TmuxText::from(value)` is no field. A type, a builtin and a
   * qualified name (`pane::index`, `.active().isTrue()`) keep their links.
   */
  private plainArguments(spans: TypeSpan[]): TypeSpan[] {
    let depth = 0
    let before = ''
    return spans.map((span) => {
      const symbol = span.link?.symbol
      const value = depth > 0 && symbol && !TYPE_KINDS.has(symbol.kind) && !/[.:#/]/.test(span.text) && !/[.:#/>]$/.test(before.trimEnd())
      if (!/^["'/]./.test(span.text)) for (const char of span.text) depth = Math.max(0, depth + (char === '(' ? 1 : char === ')' ? -1 : 0))
      before += span.text
      return value ? { text: span.text } : span
    })
  }

  /**
   * One run of doc prose as the page renders it: the spans `linkText` finds, and for a reference that
   * resolves nowhere, the linked parts of its literal. `ApiDoc` renders these spans and the link verifier
   * reads its destinations from them, so both see the same links.
   */
  docSpans(text: string, context?: ApiSymbol): (DocSpan & { link?: LinkTarget; parts?: TypeSpan[] })[] {
    return this.linkText(text, context).map((span) => (span.kind === 'ref' && !span.link ? { ...span, parts: this.linkLiteral(span.label, context) } : span))
  }

  /**
   * One name in an Elixir declaration or typespec.
   *
   * Atoms (`:ok`) and keyword keys (`cwd:`) are values, an attribute word
   * after `@` is syntax, and the declared function and its parameters are
   * declarations. What is left is a module, or a type written as a call:
   * `LibTmux.Snapshot.t()` is the type `t/0` of that module and `t()` is the
   * current module's own. Their operands decide the arity.
   */
  private elixirType(ident: string, annotation: string, at: number, context?: ApiSymbol, signature?: Signature): TypeSpan[] {
    const before = annotation.slice(0, at)
    const after = annotation.slice(at + ident.length)
    if (/^\d/.test(ident) || /(?:^|[^:]):$/.test(before) || /^:(?!:)/.test(after)) return [{ text: ident, nonReference: true }]
    if (SIGNATURE_KEYWORDS.elixir!.has(ident) && (before.endsWith('@') || ident === 'when')) return [{ text: ident, keyword: true }]
    const lineStart = before.slice(before.lastIndexOf('\n') + 1)
    const parameter = signature?.params.find((param) => param.name === ident)
    if (context && signature && ident === context.name.replace(/\/\d+$/, '') && /^\s*(?:@\w+\s+)?$/.test(lineStart)) {
      return [{ text: ident, declaration: true }]
    }
    if (parameter && context && /^\s*(?:\\\\|::|,|\))/.test(after) && (/[(,]\s*$/.test(before) || /^\s*::/.test(after))) {
      return [{ text: ident, declaration: true, link: {
        href: `${this.hrefFor(context).split('#')[0]}#${encodeURIComponent(parameterId(context, ident))}`, external: false,
      } }]
    }
    const arity = SymbolIndex.elixirArity(after)
    const dot = ident.lastIndexOf('.')
    let hit: ApiSymbol | undefined
    if (/^[A-Z]/.test(ident) && arity === undefined) hit = this.elixirModule(ident, context)
    else if (arity !== undefined) {
      const owner = dot < 0 ? this.elixirOwner(context) : this.elixirModule(ident.slice(0, dot), context)
      hit = (this.elixirMembers.get(owner?.id ?? '') ?? []).find((member) => member.name === `${ident.slice(dot + 1)}/${arity}`)
    }
    if (hit) return [{ text: ident, link: { href: this.hrefFor(hit), external: false, symbol: hit } }]
    const builtin = builtinHref('elixir', ident)
    return [{ text: ident, ...(builtin ? { link: { href: builtin, external: true } } : {}) }]
  }

  /**
   * In a dependent argument, only earlier parameters are in scope. Use the
   * first occurrence of a repeated annotation so every such link is valid.
   * A fully qualified library type keeps its compiler identity.
   */
  private leanTypeSpans(annotation: string, context?: ApiSymbol, signature?: Signature): TypeSpan[] {
    const sig = signature ?? context?.signatures?.[0]
    const params = sig?.params ?? []
    const at = params.findIndex((param) => param.type === annotation)
    const bound = new Set(params.slice(0, at < 0 ? params.length : at).map((param) => param.name))
    const spans: TypeSpan[] = []
    let offset = 0
    for (const match of leanNames(annotation)) {
      if (match.index > offset) spans.push({ text: annotation.slice(offset, match.index), nonReference: true })
      const text = match[0]
      if (context && bound.has(text)) {
        const anchor = encodeURIComponent(parameterId(context, text))
        spans.push({ text, link: { href: `${this.hrefFor(context).split('#')[0]}#${anchor}`, external: false } })
      } else if (text.startsWith('Tmux.')) {
        const symbol = this.byDeclared.get(text)
        spans.push({ text, link: symbol && { href: this.hrefFor(symbol), symbol, external: false } })
      } else {
        const href = builtinHref('lean', text)
        spans.push({ text, ...(href ? { link: { href, external: true } } : {}) })
      }
      offset = match.index + text.length
    }
    if (offset < annotation.length) spans.push({ text: annotation.slice(offset), nonReference: true })
    return spans
  }

  /** Consume exact compiler ranges; literal gaps never introduce a guessed type. */
  private erlangTypeSpans(annotation: string, context?: ApiSymbol, signature?: Signature): TypeSpan[] {
    const candidates = (signature ? [signature] : context?.signatures ?? []).flatMap((entry) => [
      { text: entry.raw, references: entry.references },
      { text: entry.returns, references: entry.returnsReferences },
      ...entry.params.map((param) => ({ text: param.type, references: param.typeReferences })),
    ])
    const match = candidates.find((entry) => entry.text === annotation && entry.references !== undefined)
    if (!match) return [{ text: annotation }]
    const out: TypeSpan[] = []
    let offset = 0
    for (const reference of match.references!) {
      if (reference.start > offset) out.push({ text: annotation.slice(offset, reference.start), nonReference: true })
      const link = this.resolveErlang(reference.target, 'any', context) ??
        (reference.external ? { ...reference.external, external: true } : undefined)
      out.push({ text: annotation.slice(reference.start, reference.end), ...(link ? { link } : {}) })
      offset = reference.end
    }
    if (offset < annotation.length) out.push({ text: annotation.slice(offset), nonReference: true })
    return out
  }


  /** Lisp names include package colons and hyphens; only method specializers are type references in a lambda list. */
  private lispType(annotation: string, context?: ApiSymbol, signature?: Signature): TypeSpan[] {
    if (!annotation.trimStart().startsWith('(')) {
      const text = annotation.trim()
      const link = /^[^\s()"]+$/.test(text) ? this.resolveSymbol(text, 'class', context) : undefined
      return [{ text: annotation, ...(link ? { link } : {}) }]
    }
    const frames: { atoms: number; parameter?: Param }[] = []
    const out: TypeSpan[] = []
    for (const match of annotation.matchAll(/"(?:\\[\s\S]|[^"\\])*"|[()]|[^\s()"]+|\s+/g)) {
      const text = match[0]
      if (text === '(') { frames.push({ atoms: 0 }); out.push({ text }); continue }
      if (text === ')') { frames.pop(); out.push({ text }); continue }
      const frame = frames.at(-1)
      if (!frame || /^\s|^"/.test(text)) { out.push({ text }); continue }
      const at = frame.atoms++
      const parameter = signature?.params.find((param) => param.name === text)
      if (frames.length === 1 && at === 0) {
        out.push({ text, declaration: true })
      } else if (parameter && (frames.length === 1 || frames.length === 2 && at === 0)) {
        if (frames.length === 2) frame.parameter = parameter
        out.push({ text, declaration: true })
      } else if (frames.length === 2 && at === 1 && frame.parameter?.type === text &&
          !frame.parameter.optional && !frame.parameter.variadic) {
        out.push({ text, link: this.resolveSymbol(text, 'class', context) })
      } else {
        out.push({ text, ...(/^[:&]/.test(text) ? { keyword: true } : {}) })
      }
    }
    return out
  }

  /**
   * Split a type annotation into linked and literal spans.
   *
   * A tokenizer, not a regex substitution: `list[Window]` must link `Window`
   * and leave the brackets alone, `t.Literal["-"]` must not link the string,
   * and `dict[str, Pane]` has two linkable names and a separator. Splitting on
   * identifier boundaries and passing everything else through verbatim is what
   * makes those all work without a grammar for type syntax.
   */
  linkType(annotation: string, context?: ApiSymbol, signature?: Signature): TypeSpan[] {
    if (this.lang === 'lean') return this.leanTypeSpans(annotation, context, signature)
    if (this.lang === 'erlang') return this.erlangTypeSpans(annotation, context, signature)
    if (neverLinks(annotation)) return [{ text: annotation }]
    if (this.lang === 'lisp') return this.lispType(annotation, context, signature)
    const out: TypeSpan[] = []
    const rustPayload = this.lang === 'rs' && (context?.variant || (context?.parent && this.byDeclared.get(context.parent)?.variant))
    const variantDelimiters: string[] = []
    const functionParameters = this.lang === 'cxx' ? cxxFunctionParameterNames(annotation) : undefined
    // Names a TypeScript type binds inside its own text: `[Key in Keys]` and `infer Item`.
    const innerBound = new Set<string>()
    if (this.lang === 'ts') {
      for (const bound of annotation.matchAll(/\[\s*([A-Za-z_$][\w$]*)\s+in\s|\binfer\s+([A-Za-z_$][\w$]*)/g)) innerBound.add(bound[1] ?? bound[2]!)
    }
    // A bound name never takes a same-named global type's URL; it links to its declaration instead.
    const bindings = this.typeParameterBindings(context, signature)
    // Identifiers, including dotted ones; everything else is punctuation,
    // whitespace or a string literal and passes through untouched.
    // `::` is part of a name, not punctuation between two. Splitting there
    // turned `std::vector` into `std` and `vector`, so neither half matched
    // anything and C++ annotations rendered almost entirely plain.
    const identifier = this.lang === 'julia'
      ? String.raw`[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*!?`
      // A number is matched whole, so `1_000` is not a literal followed by a name.
      : this.lang === 'elixir' ? String.raw`\d[\d_]*(?:\.\d+)?(?:[eE][+-]?\d+)?|[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*[!?]?`
      : this.lang === 'clojure' ? String.raw`::?[^\s,()[\]{}"';]+|[A-Za-z_][A-Za-z0-9_./?!*+<>=:$%&-]*`
      : this.lang === 'powershell' ? String.raw`(?:[A-Za-z_][A-Za-z0-9_.]*\\)?[A-Za-z_][A-Za-z0-9_.-]*`
      // `DispatchState::Replied` is one name; `Pane::class` is a type and a keyword.
      : this.lang === 'php' ? String.raw`\d[\d_]*|[A-Za-z_]\w*(?:\\[A-Za-z_]\w*)*(?:::(?!class\b)[A-Za-z_]\w*)?`
      : this.lang === 'ts' ? String.raw`[A-Za-z_$][A-Za-z0-9_$.]*`
      : this.lang === 'rs' ? String.raw`(?:r#)?[A-Za-z_][A-Za-z0-9_.]*(?:::(?:r#)?[A-Za-z_][A-Za-z0-9_.]*)*`
      : String.raw`[A-Za-z_][A-Za-z0-9_.]*(?:::[A-Za-z_][A-Za-z0-9_.]*)*`
    // C++ prefixes, escaped quotes, raw delimiters and suffixes belong to the
    // literal token. Its contents cannot introduce an attribute or type link.
    const cppLiteral = String.raw`(?:(?:u8|u|U|L)?R"(?<delimiter>[^ ()\\\t\v\f\r\n]{0,16})\([\s\S]*?\)\k<delimiter>"|(?:u8|u|U|L)?(?:"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'))(?:[A-Za-z_]\w*)?`
    const initial = this.lang === 'ts' ? 'A-Za-z_$' : this.lang === 'elixir' || this.lang === 'php' ? 'A-Za-z_0-9' : this.lang === 'clojure' ? 'A-Za-z_:' : 'A-Za-z_'
    const pattern = String.raw`(?<ident>\/\*[\s\S]*?\*\/|\/\/[^\n]*|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|${identifier})|(?<other>[^${initial}"'/]+|["'/${this.lang === 'clojure' ? ':' : ''}])`
    // F# type variables start with an apostrophe but do not close like strings.
    const re = new RegExp(this.lang === 'cxx'
      ? String.raw`(?<literal>${cppLiteral}|\d(?:[eEpP][+-]|[\w.'])*)|(?<ident>\/\*[\s\S]*?\*\/|\/\/[^\n]*|${identifier})|(?<other>[^A-Za-z_0-9"'/]+|["'/])`
      : this.lang === 'fsharp' || this.lang === 'ocaml' ? pattern.replace('(?<ident>', String.raw`(?<ident>'[A-Za-z_][A-Za-z0-9_]*(?![A-Za-z0-9_'])|`)
      : pattern, 'g')
    for (const m of annotation.matchAll(re)) {
      const whole = m[0]
      const { ident, other } = m.groups!
      if (other !== undefined || !ident) {
        if (rustPayload && context?.variant && signature) {
          for (const delimiter of whole.match(/->|=>|[{}()[\]<>]/g) ?? []) {
            if ('{[(<'.includes(delimiter)) variantDelimiters.push(delimiter)
            else if (variantDelimiters.length && '}])>'.indexOf(delimiter) === '{[(<'.indexOf(variantDelimiters.at(-1)!)) variantDelimiters.pop()
          }
        }
        out.push({ text: whole })
        continue
      }
      // Keywords are values, including a namespaced key inside a map.
      if (this.lang === 'clojure' && ident.startsWith(':')) {
        out.push({ text: ident, nonReference: true })
        continue
      }
      if (/^(?:["']|\/[/*])/.test(ident)) {
        out.push({ text: ident })
        continue
      }
      if (functionParameters?.has(m.index!)) {
        out.push({ text: ident, declaration: true })
        continue
      }
      if (this.lang === 'rs' && context?.variant && signature) {
        if (ident === context.name && annotation.slice(0, m.index).trim() === '') {
          out.push({ text: ident, declaration: true })
          continue
        }
        if (context.variant === 'struct' && /^\s*:(?!:)/.test(annotation.slice(m.index! + ident.length))) {
          const field = this.byDeclared.get(`${context.id}.${ident}`)
          if (variantDelimiters.length === 1 && variantDelimiters[0] === '{' && field?.parent === context.id) {
            out.push({ text: ident, declaration: true, link: { href: this.hrefFor(field), external: false, symbol: field } })
            continue
          }
        }
      }
      if (rustPayload && /^\s*:(?!:)/.test(annotation.slice(m.index! + ident.length))) {
        out.push({ text: ident, declaration: true })
        continue
      }
      // A locally bound type parameter must not acquire an unrelated global type's URL.
      if (this.lang === 'rs' && annotation[m.index! - 1] === "'") {
        out.push({ text: ident })
        continue
      }
      if (this.lang === 'ts') {
        const before = annotation.slice(0, m.index)
        const after = annotation.slice(m.index! + ident.length)
        // Type predicates, mapped types and assertions: syntax, unless a field is called `is` or `in`.
        if (/^(?:is|in|as|asserts)$/.test(ident) && !/^\s*\??\s*:/.test(after)) {
          out.push({ text: ident, keyword: true })
          continue
        }
        if ((innerBound.has(ident) && !before.endsWith('.')) || /^\s+is\s/.test(after)) {
          out.push({ text: ident, declaration: true })
          continue
        }
        if (/^(?:true|false)$/.test(ident) && !/^\s*\??\s*:/.test(after)) {
          out.push({ text: ident, nonReference: true })
          continue
        }
        // A method signature in an object type, `{ execute(request: Request): Result }`, names its member.
        if (/^\s*\??\s*[(<]/.test(after) && /(?:^|[{;,])(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*)*(?:readonly\s+)?$/.test(before) && /\{/.test(before)) {
          out.push({ text: ident, declaration: true })
          continue
        }
        // A computed key, `readonly [brand]: Kind`, names the member it declares.
        if (/^\s*\]\s*\??\s*:(?!:)/.test(after) &&
            /(?:^|[{;,])(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*)*(?:readonly\s+)?\[\s*$/.test(before)) {
          out.push({ text: ident, declaration: true })
          continue
        }
      }
      const bound = declaresValue(annotation.slice(0, m.index), annotation.slice(m.index! + ident.length))
        ? undefined : this.boundSpans(ident, bindings)
      if (bound) {
        out.push(...bound)
        continue
      }
      if (this.lang === 'scala') {
        // `F[_]` leaves its argument unnamed, and `Layout.type` is the type of the value `Layout`.
        if (ident === '_') {
          out.push({ text: ident, nonReference: true })
          continue
        }
        const singleton = /^(.+)\.type$/.exec(ident)?.[1]
        if (singleton) {
          out.push(...this.linkType(singleton, context), { text: '.' }, { text: 'type', keyword: true })
          continue
        }
      }
      if (this.lang === 'elixir') {
        out.push(...this.elixirType(ident, annotation, m.index!, context, signature))
        continue
      }
      if (this.lang === 'cxx' && ident === 'nodiscard' &&
          /\[\[\s*$/.test(annotation.slice(0, m.index)) &&
          /^\s*(?:\]\]|\(|,)/.test(annotation.slice(m.index! + ident.length))) {
        out.push({ text: ident, keyword: true, help: KEYWORD_HELP.cxx.nodiscard })
        continue
      }
      if (this.lang === 'powershell' && signature && context) {
        if (ident === context.name || ident === context.publicId) {
          out.push({ text: ident, declaration: true })
          continue
        }
        const parameter = annotation[m.index! - 1] === '-' && signature.params.find((param) => param.name === ident)
        if (parameter) {
          out.push({ text: ident, declaration: true, link: {
            href: `${this.hrefFor(context).split('#')[0]}#${encodeURIComponent(parameterId(context, parameter.name))}`, external: false,
          } })
          continue
        }
      }
      if (this.lang === 'cxx' && signature && context) {
        if (ident === context.name && /^\s*\(/.test(annotation.slice(m.index! + ident.length))) {
          out.push({ text: ident, declaration: true })
          continue
        }
        if (signature.params.some((param) => param.name === ident) && /^\s*(?:[,)=]|\[)/.test(annotation.slice(m.index! + ident.length))) {
          out.push({ text: ident, declaration: true, link: {
            href: `${this.hrefFor(context).split('#')[0]}#${encodeURIComponent(parameterId(context, ident))}`, external: false,
          } })
          continue
        }
      }
      if (this.lang === 'ts' && signature && context && ident === context.name &&
          /^(?:(?:private|static|async)\s+)*(?:function\s*)?\*?\s*$/.test(annotation.slice(0, m.index)) &&
          /^\s*[<(]/.test(annotation.slice(m.index! + ident.length))) {
        out.push({ text: ident, declaration: true })
        continue
      }
      // Julia's :session is a Symbol value, not the session function. A
      // Type assertions and subtype/supertype bounds must still link types.
      if (this.lang === 'julia' && /(?:^|[^:<>]):$/.test(annotation.slice(0, m.index))) {
        out.push({ text: ident })
        continue
      }
      // A declaration's bindings are not references to other APIs. Keep this
      // separate from prose resolution, where an explicit parameter reference
      // can still point to that parameter's documentation.
      if (SIGNATURE_KEYWORDS[this.lang ?? '']?.has(ident)) {
        const languageHelp = KEYWORD_HELP[this.lang ?? ''] ?? {}
        const help = Object.hasOwn(languageHelp, ident) ? languageHelp[ident] : undefined
        out.push({ text: ident, keyword: true, ...(help ? { help } : {}) })
        continue
      }
      if (signature && context && (ident === context.name || ident.endsWith(`.${context.name}`)) &&
          (/\b(?:def|fun|class|interface|trait|object|type|val|var|member|let)\s+$/.test(annotation.slice(0, m.index)) ||
            (this.lang === 'clojure' && annotation === signature.raw && annotation.slice(0, m.index).trim() === '(') ||
            (this.lang === 'julia' && annotation.slice(0, m.index).trim() === '' && /^[{(]/.test(annotation.slice(m.index! + ident.length))))) {
        const receiver = ident.slice(0, -context.name.length).replace(/\.$/, '')
        if (receiver) out.push(...this.linkType(receiver, context), { text: '.' })
        out.push({ text: context.name, declaration: true })
        continue
      }
      if (signature && (signature.params.some((param) => param.name === ident) || signature.receiver?.name === ident) &&
          ((this.lang === 'clojure' && annotation === signature.raw) ||
            /^\s*\??\s*:(?!:)/.test(annotation.slice(m.index! + ident.length)) ||
            (this.lang === 'julia' && /(?:^|[(,;])\s*$/.test(annotation.slice(0, m.index)) &&
              /^\s*(?:::|[=,;)]|\.\.\.)/.test(annotation.slice(m.index! + ident.length))))) {
        const parameter = this.lang === 'julia' && context && signature.params.some((param) => param.name === ident)
        out.push({ text: ident, declaration: true, ...(parameter ? { link: {
          href: `${this.hrefFor(context).split('#')[0]}#${encodeURIComponent(parameterId(context, ident))}`, external: false,
        } } : {}) })
        continue
      }
      // Object fields, callback parameters and tuple labels declare names;
      // the types after their colons still use ordinary reference resolution.
      if (this.lang === 'ts' && /^\s*\??\s*:(?!:)/.test(annotation.slice(m.index! + ident.length)) &&
          /(?:^|[{[(;,])(?:\s|\/\*[\s\S]*?\*\/|\/\/[^\n]*)*(?:readonly\s+)?(?:\.\.\.)?$/.test(annotation.slice(0, m.index))) {
        out.push({ text: ident, declaration: true })
        continue
      }
      // A crate-relative path is looked up as the model spells it, without the prefix and with `.` between segments.
      // So is a path from one of the model's own crates, the public path rustdoc prints for a re-exported type.
      const crateRelative = this.lang === 'rs' && RUST_CRATE_PREFIX.test(ident)
      const fromCrate = this.lang === 'rs' && !crateRelative && ident.includes('::') && this.rustCrates.has(ident.split('::')[0]!)
      const path = crateRelative ? ident.replace(RUST_CRATE_PREFIX, '').replaceAll('::', '.') : fromCrate ? ident.replaceAll('::', '.') : ident
      // `crate::` starts at the root of the symbol's own crate: in `libtmux_core`, `crate::Error` is `libtmux_core::Error`
      // whatever the module itself calls `Error`. The crate's public path comes before the path as the model spells it.
      const rooted = crateRelative && context?.namespace && /^crate::(?!(?:crate|self|super)::)/.test(ident)
        ? this.byPublic.get(`${context.namespace}.${path}`) : undefined
      // The model first, then the language's own documentation. Most of what
      // renders unlinked in a signature is a builtin — `bool`, `Task`,
      // `Result`, `string` — which nothing here defines and no intersphinx
      // inventory covers for five of the eight ports.
      let link = rooted ? { href: this.hrefFor(rooted), external: false, symbol: rooted } : this.lang === 'ocaml'
        ? /^[A-Z]/.test(path.split('.').at(-1)!)
          ? this.resolveOdoc(path, 'module', context) ?? this.resolveOdoc(path, 'module-type', context)
          : this.resolveOdoc(path, 'type', context)
        : this.resolveSymbol(path, 'class', context)
      // A path from a module reaches a type's member only through the type: `crate::since` is a module the model
      // does not hold, not the `since` method of whichever type has one.
      if ((crateRelative || fromCrate) && link?.symbol && this.isUnnamedMember(link.symbol, path)) link = undefined
      if (!link && this.lang === 'php' && path.includes('::')) {
        const [type, member] = path.split('::') as [string, string]
        const symbol = this.byDeclared.get(`${this.resolveSymbol(type, 'class', context)?.symbol?.id}::${member}`)
        if (symbol) link = { href: this.hrefFor(symbol), external: false, symbol }
      }
      if (!link && this.lang === 'ocaml') {
        const href = builtinHref('ocaml', path)
        if (href) link = { href, external: true }
      }
      if (link || !['kotlin', 'scala'].includes(this.lang ?? '') || !ident.includes('.')) {
        out.push({ text: ident, link })
        continue
      }
      let previous: LinkTarget | undefined
      const parts = ident.split('.')
      for (const [position, part] of parts.entries()) {
        if (position > 0) out.push({ text: '.' })
        // Follow only an explicit declared return type. Imported extension
        // functions can resolve independently after a call's parentheses.
        const returns = previous?.symbol?.signatures[0]?.returns
        const member = returns ? this.resolveSymbol(`${returns}.${part}`, 'any', previous?.symbol) : undefined
        const resolved = member ?? (position === 0 ? this.resolveSymbol(part, 'any', context) : undefined)
        out.push({ text: part, link: resolved })
        previous = resolved
      }
    }
    return out
  }
}
