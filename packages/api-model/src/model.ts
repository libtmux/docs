/**
 * A shared API model for language libraries.
 *
 * The site renders every port's reference through the same components, so the
 * shape below is the contract those components read. It is deliberately
 * *syntactic*: it records what the source says, not what a type checker would
 * conclude. See `docs/DESIGN.md` for why that boundary is where it is, and for
 * what the renderer does instead of resolution.
 *
 * Modelled on what `gp-sphinx` produces for libtmux-python, because that is the
 * house style the other ports are being brought up to — signature line,
 * kind and modifier badges, parameter/return/raises field lists, and a
 * permalink per symbol.
 */

/** Language libraries, by the slug the site uses. */
export type PortSlug = 'perl' | 'py' | 'ruby' | 'lua' | 'ts' | 'rs' | 'go' | 'java' | 'csharp' | 'cxx' | 'swift' | 'kotlin' | 'scala' | 'fsharp' | 'powershell' | 'julia' | 'elixir' | 'ocaml' | 'haskell' | 'lean' | 'clojure' | 'lisp' | 'erlang'
  | 'raku' | 'php'

export type ApiProduct = 'core' | 'workspace' | 'mcp'

/** One independently versioned repository or package contributing reference entries. */
export interface ApiSource {
  product: ApiProduct
  package: string
  repo: string
  revision?: string
  extractedRevision?: string
  version?: string
  /** A Rust crate's documented Cargo features: the keys of its `[features]` table at the extracted revision, less the private ones. */
  features?: string[]
}

/**
 * What a symbol *is*.
 *
 * Deliberately smaller than the union of eight languages' concepts. A Rust
 * `impl` block, a Go interface and a C# partial class all have a home here;
 * anything that does not is either dropped or flattened, and the extractor
 * says which in its own comments rather than growing this list. gp-sphinx
 * renders a badge per kind, so a kind that renders identically to another is
 * a kind that should not exist.
 */
export type SymbolKind =
  | 'module'
  | 'class'
  | 'interface'
  | 'struct'
  | 'union'
  | 'enum'
  | 'trait'
  | 'function'
  | 'method'
  | 'property'
  | 'attribute'
  | 'constant'
  | 'typealias'
  | 'exception'

/**
 * Orthogonal facts about a symbol, rendered as gp-sphinx modifier badges.
 *
 * `overload` is the one that pays for the whole set: Python's `@t.overload`,
 * TypeScript's declaration merging, C#'s method groups and C++'s overloads all
 * produce several signatures for one name, and a reference that shows only the
 * first is wrong in a way readers do not notice. Only a callable with more than
 * one signature carries it; a type merged from several declarations does not.
 */
export type Modifier =
  | 'static'
  | 'macro'
  | 'classmethod'
  | 'abstract'
  | 'async'
  | 'readonly'
  | 'deprecated'
  | 'overload'
  | 'opaque'
  | 'private'
  | 'generator'
  | 'unsafe'
  | 'annotation'

/** A compiler-resolved name in exact annotation text; offsets use UTF-16 code units. */
export interface TypeReference {
  start: number
  end: number
  /** Native symbol identity, including its namespace and arity where applicable. */
  target: string
  /** A provider-validated canonical language-library destination. */
  external?: { href: string; project: string }
}

/** One parameter, as written. */
export interface Param {
  /** Lean inserts implicit arguments and resolves instances during elaboration. */
  leanBinding?: 'explicit' | 'implicit' | 'strictImplicit' | 'instance'
  name: string
  /** Type annotation verbatim from the source, unresolved. */
  type?: string
  typeReferences?: TypeReference[]
  /** Default value verbatim, when one is written. */
  default?: string
  /** The caller may omit the parameter without supplying a default. */
  optional?: boolean
  /** `*args` / `**kwargs` / variadic / `params` — rendered with its sigil. */
  variadic?: 'positional' | 'keyword'
  /** Doc text for this parameter, from the doc comment's field list. */
  doc?: string
  /** True after a bare `*` in Python, or an equivalent marker elsewhere. */
  keywordOnly?: boolean
  /**
   * `.. versionadded::` and `.. deprecated::` written inside this parameter's
   * own description.
   *
   * A parameter added in 0.56 to a method that has existed for years is
   * exactly what a reader checking compatibility needs, and it is attached to
   * the parameter rather than the method for that reason. 93 of the estate's
   * parameters carry one; before this they rendered as the literal text
   * ".. versionadded:: 0.56" at the end of the description.
   */
  since?: string
  deprecated?: string
  /** Native command binding, specific to the containing parameter set. */
  binding?: {
    mandatory: boolean
    position?: number
    switch: boolean
    common: boolean
    dynamic: boolean
    aliases: string[]
    pipeline: { byValue: boolean; byPropertyName: boolean; remainingArguments: boolean }
    documentedDefault?: string
    nativeType: string
    declaration?: { text: string; initializer?: string; source: ApiSymbol['source'] }
    attributes: { type: string; arguments: unknown[]; namedArguments: Record<string, unknown> }[]
  }
}

/**
 * One parameter of a generic declaration, split into the parts a reader asks
 * about: what it is called, what it must satisfy, what it falls back to.
 *
 * `typeParams` keeps the declaration text as written, which the signature
 * layouts splice back into a header; this is the same list read apart, plus
 * the documentation the doc comment attaches to each name. A bound that the
 * language writes outside the list — C# `where T : class`, a Rust `where T:
 * Clone` — is merged in, because to a reader it is still a bound on `T`.
 */
export interface TypeParameter {
  /** The bound name: `Model`, `T`, `'a`, `N`. */
  name: string
  /** What the language lets precede the name: `in`, `out`, `const`, `reified`, `+`, `-`. */
  modifier?: string
  /** `lifetime` and `const` parameters share the list but are not type variables. */
  kind?: 'lifetime' | 'const'
  /**
   * Bound or constraint without its introducer: `Clone + Send` for `T: Clone +
   * Send`, `Foo & Bar` for `T extends Foo & Bar`. A const parameter's bound is
   * the type of its value. A lower bound keeps its `>:` because it is not the
   * upper bound every other language means.
   */
  bound?: string
  /** Default type or value, as written. */
  default?: string
  /** `@typeParam`, `@param <T>`, `<typeparam>`, `@tparam`: what the doc comment says it is for. */
  doc?: string
}

/** One callable signature. A symbol has several only when it is overloaded. */
export interface Signature {
  /** Lean declarations with the same display shape can have different proof or reduction rules. */
  leanKind?: 'structure' | 'inductive' | 'field' | 'constructor' | 'theorem' | 'abbrev' | 'def' | 'opaque' | 'instance'
  /** Native method identity or command parameter-set identity. */
  identity?: string
  /** Native dispatch distinguishes constructors from calls on an instance. */
  methodKind?: 'function' | 'constructor' | 'call'
  /** Parameter-set label or native method label. */
  label?: string
  isDefault?: boolean
  /** Documentation and source belonging to this method or parameter set. */
  doc?: DocBlock
  source?: ApiSymbol['source']
  /** Optional extension module that supplies this method. */
  extension?: string
  /** Native signature text when its grammar carries more than the shared fields. */
  raw?: string
  /** Native header text and links, in order. Their text concatenates exactly to `raw`. */
  nativeSpans?: {
    text: string
    /** Original native destination, retained even when a public target is remapped. */
    href?: string
    /** Public identity resolved by the native producer. */
    target?: string
    declaration?: boolean
    keyword?: boolean
  }[]
  /** Native producer offsets into raw declaration text; no renderer reparsing. */
  nativeSyntax?: ({ start: number; end: number; kind: 'name' } | { start: number; end: number; kind: 'parameter'; parameter: number })[]
  /** References into `raw`, supplied by the native compiler rather than inferred from spelling. */
  references?: TypeReference[]
  /** Native impl or trait header that owns this callable, without its body. */
  enclosingDeclaration?: string
  /** Lexical bindings from that impl or trait, separate from callable generics. */
  enclosingTypeParamNames?: string[]
  params: Param[]
  returns?: string
  returnsReferences?: TypeReference[]
  returnsDoc?: string
  /** Type parameters / generics, as written: `T`, `T: Clone`, `<T extends X>`. */
  typeParams?: string[]
  /** Names bound by native type-parameter declarations, without annotations or bounds. */
  typeParamNames?: string[]
  /**
   * The same parameters read apart, with bounds, defaults and documentation.
   * Absent in models extracted before it existed; `typeParametersOf` then
   * derives it from `typeParams`.
   */
  typeParameters?: TypeParameter[]
  /** Whether this overload excludes enclosing type variables; false retains instance scope. */
  typeScopeBoundary?: boolean
  /** Named or implicit receiver of a native extension declaration. */
  receiver?: Param
  /** `throws` / `raises`, as a type and its doc text. */
  raises?: { type: string; doc?: string }[]
}

/** A parsed doc comment, normalized across eight comment dialects. */
export interface DocBlock {
  /** First paragraph. gp-sphinx renders this beside the signature. */
  summary: string
  /** Everything after the summary, still Markdown/MyST. */
  body?: string
  /**
   * Examples, in order, each with the prose that introduces it.
   *
   * One entry per code block rather than one per section: a docstring that
   * shows six things shows them one at a time, with a sentence between —
   * "The server can be used as a context manager to ensure proper cleanup:".
   * Merged into a single block, the sentences render inside the code.
   */
  examples?: {
    lang: string
    code: string
    intro?: string
    /** Prose following the code, retained in reading order. */
    outro?: string
    /** Source for this complete example, independent of native comment syntax. */
    sourceUrl?: string
    /** Repository-relative path of a validated complete program. */
    sourcePath?: string
  }[]
  /**
   * Citations the docstring defines, as `.. [name] text`.
   *
   * Kept because prose refers to them — `[server_manual]_` — and a reference
   * to a citation that was dropped reads as a typo.
   */
  references?: { name: string; text: string }[]
  /** `.. deprecated::`, `@deprecated`, `[Obsolete]`, `@available(*, deprecated)`. */
  deprecated?: string
  /** `.. versionadded::` and friends. */
  since?: string
  /** `See also` targets, as symbol ids to be resolved by the linker. */
  seeAlso?: string[]
  /**
   * `.. note::`, `.. warning::` — directives with no field of their own.
   *
   * Kept rather than dropped, and lifted out of the body rather than left in
   * it: an unrecognised directive rendered as its own literal syntax, so a
   * page showed ".. deprecated:: 0.17" as a line of prose *and* the
   * deprecation notice built from the same directive.
   */
  admonitions?: { kind: string; text: string }[]
  /** `.. versionchanged::`. */
  changed?: string
}

/** A place in the pinned source a fact is read from. */
export interface BehaviorSource {
  file: string
  /** 1-based line of the sentence or declaration the fact cites. */
  line: number
}

/**
 * One statement about how a call behaves, with the line it came from.
 *
 * `text` is the doc comment's own sentence (or a structural statement about the signature), never a paraphrase or a
 * guess from another port or a name; `source` lets a reader check it against the code at the pinned revision.
 */
export interface BehaviorFact {
  text: string
  source: BehaviorSource
  /** Where the sentence stands: a doc comment, the declaration's own signature, or a curated entry that cites a line. */
  origin: 'doc comment' | 'signature' | 'curated'
  /** The declaration whose doc comment states it, when it is not the one the fact describes. */
  via?: string
}

/**
 * Facts that change how a call is used, in the order a reader needs them. Absent rows are omitted: nothing here is
 * "unknown", and nothing is inferred from another port.
 */
export interface Behavior {
  completion?: BehaviorFact
  boundedBy?: BehaviorFact
  returns?: BehaviorFact
  ownership?: BehaviorFact
  mutation?: BehaviorFact
  errors?: BehaviorFact
  transport?: BehaviorFact
  cleanup?: BehaviorFact
  /** The tmux version or feature a field or call states it needs. */
  requires?: { tmux?: string; feature?: string; source: BehaviorSource }
}

/** One documented symbol. */
export interface ApiSymbol {
  /** Product exporting this declaration; absent in older core models. */
  product?: ApiProduct
  /** Independently installable package that exports this declaration. */
  package?: string
  /** Public owner of an inherited or projected declaration, when distinct. */
  publicOwner?: string
  /** Importable declaration, signature-only contract, or a retained legacy internal entry. */
  apiScope?: 'exported' | 'supporting' | 'internal'
  /**
   * Declaration id: where the symbol is actually written,
   * `libtmux.pane.Pane.capture_pane`.
   */
  id: string
  /**
   * Stable public reference identity, usually the shortest importable path,
   * such as `libtmux.Pane.capture_pane`. Anchors and cross-links use this;
   * `id` stays the key. Historical file-based identities remain here when
   * `qualifiedName` records a different source spelling.
   */
  publicId?: string
  /** Source-qualified spelling, when a stable public id includes legacy file segments. */
  qualifiedName?: string
  /** Declared package or namespace; an empty string means the unnamed namespace. */
  namespace?: string
  /** Last path segment: `capture_pane`. */
  name: string
  /** The release this name first appeared in, or the one its comment says it will. */
  added?: string
  kind: SymbolKind
  modifiers: Modifier[]
  /** Whether this native owner or field excludes enclosing type-parameter bindings. */
  typeScopeBoundary?: boolean
  /** Enclosing symbol's id, or undefined at module level. */
  parent?: string
  signatures: Signature[]
  /** Native enum case shape; its child attributes are fields, not callable parameters. */
  variant?: 'unit' | 'tuple' | 'struct'
  /** Distinct native declarations sharing one public name, such as a TypeScript type/value pair. */
  declarations?: { kind: SymbolKind; text: string; source: ApiSymbol['source']; doc?: DocBlock }[]
  /** Original native comments; doc holds their normalized rendered content. */
  nativeDocumentation?: string[]
  /** Explicit source imports used to resolve aliases in native signatures. */
  imports?: Record<string, string>
  /** Relationships resolved by the native documentation producer. */
  references?: { target: string; kind: 'type' | 'call' | 'reference'; sites?: { file: string; line: number }[] }[]
  /** Opened namespaces, in source order, for native unqualified types. */
  namespaceImports?: string[]
  /** Declaration forwarded by a native export, such as a Scala companion field. */
  exportedFrom?: string
  /** Names other packages give this declaration without a page of their own, such as a top-level Scala export. */
  exportedAs?: string[]
  doc?: DocBlock
  /** What the doc comment and signature state about completion, ownership, errors and the like, each with its source line. */
  behavior?: Behavior
  /** Base classes, implemented interfaces or public Scala upper bounds, as written. */
  extends?: string[]
  /**
   * The URL segment for this symbol's page, unique within its port.
   *
   * Decided by `gen-api-model.mjs` rather than derived at render time,
   * because `pageSlug` is not injective — it lowercases and strips
   * punctuation, so `libtmux::Client::name` and `libtmux::client::name`
   * collapse together, as do Swift's `!=` and `==` — each pair would
   * otherwise share a page, silently, with Astro keeping the last writer.
   */
  slug?: string
  /**
   * Where it lives, for the "source" link gp-sphinx puts on every entry.
   *
   * `line` is absent when the declaration cannot be located in the commit the
   * link names — see `source-lines.ts`. The link then points at the file,
   * which is honest, rather than at a line that has moved.
   */
  source: { file: string; line?: number; endLine?: number; column?: number; endColumn?: number; selectionLine?: number; selectionColumn?: number; repo?: string; revision?: string; extractedRevision?: string }
  /**
   * Set when this symbol reached its parent through a base class rather than
   * being written there.
   *
   * autodoc's `:inherited-members:` renders these identically to declared
   * members, and so does the site — but the model keeps the provenance, so a
   * page can say "inherited from Obj" and the linker can point the permalink
   * at the declaration rather than at the copy.
   */
  inheritedFrom?: string
  /** Type annotation for an attribute or property, as written. */
  type?: string
  /** Value for a constant or a defaulted field, as written. */
  value?: string
  /** Type parameters on the declaration, independent of constructor methods. */
  typeParams?: string[]
  /** Names bound by native type-parameter declarations, without annotations or bounds. */
  typeParamNames?: string[]
  /** The declaration's type parameters read apart; see `Signature.typeParameters`. */
  typeParameters?: TypeParameter[]
  /** Command behavior beyond its individual parameter sets. */
  command?: {
    kind: 'cmdlet' | 'function'
    aliases: string[]
    defaultParameterSet?: string
    supportsShouldProcess: boolean
    supportsPaging: boolean
    supportsTransactions: boolean
    confirmImpact: string
    positionalBinding: boolean
    inputTypes: { type: string; description: string }[]
    outputTypes: string[]
    relatedLinks: { text: string; href: string }[]
  }
}

/** Everything extracted from one port's source tree. */
/** Declarations and provenance shared by library and source references. */
export interface ApiModelBase {
  /** Native module export groups, in authored order, with exact public identities. */
  exportGroups?: { owner: string; title: string; members: string[] }[]
  /** Native producer and inputs retained alongside the normalized surface. */
  nativeProvenance?: {
    files: { path: string; sha256: string }[]
    exporter: Record<string, unknown>
    /** The library revision a native exporter described, when it records one apart from the exporter's own. */
    library?: { repository: string; revision: string; workingTree: boolean }
  }
  /** Generated public source files, stored with the revision that produced them. */
  generatedSources?: Record<string, string>
  repo?: string
  sources?: ApiSource[]
  /** Commit the tree was at, so a rendered page can say what it describes. */
  revision?: string
  /** Extractor version, so a stale model is detectable rather than silent. */
  extractor: string
  symbols: ApiSymbol[]
  /**
   * What pruning removed, so a rule that starts eating real API is visible.
   * A count that silently doubles is the failure mode worth catching.
   */
  pruned?: { dropped: number; kept: number; rules: string[] }
}

export interface ApiModel extends ApiModelBase {
  port: PortSlug
}

/** A source project is a documentation area, not a libtmux language port. */
export interface SourceApiModel extends ApiModelBase {
  project: string
  language: string
  version: string
}

/** What the extractor should include, mirroring autodoc's own flags. */
export interface ExtractOptions {
  /** `:private-members:` — names with a single leading underscore. */
  privateMembers?: boolean
  /** `:special-members:` — dunders. autodoc takes a list; this is all or none. */
  specialMembers?: boolean
  /** `:inherited-members:` — resolve base classes through the symbol table. */
  inheritedMembers?: boolean
  /** Stop inheriting at these bases, the way autodoc stops at `object`. */
  inheritanceStopList?: string[]
  /**
   * Public-path prefixes to drop entirely.
   *
   * A namespace a consumer cannot import is not API, however public its
   * members are to the compiler: 1,426 of TypeScript's 2,242 symbols live
   * under `_internal`, and a reader browsing the reference met generated
   * graph projections before they met `Pane`.
   *
   * This is deliberately *not* "anything with an underscore". `LibTmux.Testing`
   * is a shipped namespace users call when writing tests, and Python's
   * `_private` members are documented by gp-sphinx and kept for parity with
   * it. The rule names paths, not spellings.
   */
  excludePaths?: RegExp[]
}

export const DEFAULT_EXTRACT_OPTIONS: Required<ExtractOptions> = {
  privateMembers: false,
  specialMembers: false,
  inheritedMembers: true,
  inheritanceStopList: ['object', 'Generic', 'Protocol', 'ABC', 'Enum', 'BaseException'],
  excludePaths: [],
}
