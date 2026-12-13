import { readFileSync } from 'node:fs'
import type { Node, Parser } from 'web-tree-sitter'
import { parseMarkdownDocFull } from '../doc/markdown.ts'
import { parseXmlDoc } from '../doc/csharp.ts'
import { parseJavadoc } from '../doc/javadoc.ts'
import { parseGoDoc } from '../doc/go.ts'
import {
  DEFAULT_EXTRACT_OPTIONS,
  type ApiSymbol,
  type ExtractOptions,
  type Modifier,
  type Param,
  type DocBlock,
  type Signature,
  type SymbolKind,
  type TypeParameter,
} from '../model.ts'
import { markOverload } from '../overloads.ts'
import { type GrammarName, parseTypeScript, parserFor } from '../parser.ts'
import { parseTypeParameters, splitTopLevel, withTypeParameterDocs } from '../type-params.ts'
import { attachTypeScriptConstants } from './typescript-constants.ts'

/**
 * One extractor, five languages, driven by a per-language spec.
 *
 * TypeScript, Rust, Go, Java and C# differ in node names and almost nothing
 * else that matters here: each has a container declaration with a name and a
 * body, member declarations with a name and optionally parameters and a return
 * type, and a doc comment immediately above. Writing five walkers would mean
 * five places for the overload rule, the visibility rule and the id scheme to
 * drift apart — and they are the parts that were hard to get right in Python.
 *
 * Python keeps its own extractor. Its docstring is *inside* the body rather
 * than above the declaration, its visibility rules are three flags rather than
 * a keyword, and `@t.overload` has no equivalent here — abstracting over that
 * would produce a spec with a Python-shaped hole in it.
 */

export interface LanguageSpec {
  grammar: GrammarName
  /**
   * The dialect this language's doc comments are written in.
   *
   * Markdown when unset, which is what Rust and TypeScript write. C# is
   * documentation XML and Java is HTML; both printed their markup into the
   * reference until it was read in the dialect it was written in.
   */
  docDialect?: 'xml' | 'javadoc' | 'godoc'
  /**
   * The container kind this language reserves for extension blocks.
   *
   * Rust's `impl Window { … }` declares nothing; it attaches members to a
   * type declared elsewhere, often in another file. The project pass folds
   * such a block onto that type, so naming the kind here is what tells it
   * which containers are blocks rather than declarations.
   */
  extensionKind?: SymbolKind
  /** Declarations that own members: classes, structs, traits, interfaces. */
  containers: Record<string, SymbolKind>
  /** Declarations that are members: methods, fields, properties. */
  members: Record<string, SymbolKind>
  /** Node types whose children should be walked but which own nothing. */
  transparent?: string[]
  /** Comment node types that can carry documentation. */
  commentTypes: string[]
  /**
   * A container the walk should not descend into at all.
   *
   * Rust puts its unit tests in a `#[cfg(test)] mod tests` beside the code, so
   * a walk that treats every module as transparent publishes the test
   * doubles: `RefusingExecutor` and `ComposedSessionExecutor` had pages in the
   * reference and exist only inside `server.rs`'s test module.
   */
  skipNode?: (node: Node) => boolean
  /**
   * Node types that sit between a doc comment and what it documents.
   *
   * Rust writes `#[derive(Clone)]` and `#[must_use = "…"]` under the doc
   * comment and above the item, and the walk up from the declaration stopped
   * at the first sibling that was not a comment. That hid the prose on 488
   * Rust symbols and 188 of its examples: `pub struct Command` documents
   * itself with a runnable example and rendered blank.
   *
   * Only Rust needs this so far. C# writes `[Obsolete]` in the same position
   * but its grammar keeps the attribute inside the declaration, so the walk
   * never sees it.
   */
  attributeTypes?: string[]
  /**
   * The documentation an attribute from `attributeTypes` writes, or undefined
   * when it writes none. An attribute that writes none is skipped, not a break:
   * it belongs to the declaration, and the doc lines above it still do too.
   *
   * Rust documents with `#[doc = "…"]`, and `#[cfg_attr(feature = "query",
   * doc = "…")]` is how a feature-gated line sits among `///` lines. Stopping
   * at one cut `Pane`'s overview off at the last such line, so its summary
   * became the list item after it.
   */
  docAttribute?: (node: Node) => string | undefined
  /** Strip a doc comment's markers. Returning undefined rejects the comment. */
  stripDoc: (raw: string) => string | undefined
  /** Keywords or attributes that map to model modifiers. */
  modifiers?: Record<string, Modifier>
  /** True when a declaration is part of the public API. */
  isExported?: (node: Node) => boolean
  /** Fields to read a signature from, when they differ from the defaults. */
  fields?: { name?: string; params?: string; returns?: string; body?: string }
  /**
   * Node types whose name lives in a different field.
   *
   * Rust's `impl Pane { … }` has no `name` — the type it extends is in `type`.
   * Without this the whole block is skipped and every method on every struct
   * disappears, which is exactly what happened: 638 symbols extracted, 96
   * rendered, and no error anywhere.
   */
  nameFields?: Record<string, string>
  /**
   * Normalise a name the grammar reports with syntax attached.
   *
   * Rust's `impl` header parses as a type node, so the name arrived as
   * `&'values SparseValues` — a lifetime and a borrow glued to the type. An
   * inventory record is whitespace-delimited, so a name with a space in it is
   * unrepresentable and the writer rejects it outright.
   */
  cleanName?: (raw: string) => string
  /**
   * The type a member is declared on, when the grammar puts it outside the
   * type's own body.
   *
   * Go writes `func (w *Window) Panes()` at package scope, so without this
   * every method is a free function and no type has members.
   */
  receiverType?: (node: Node) => string | undefined
  /** Native parameters, including languages that group several names under one type. */
  parameter?: (node: Node) => Param | Param[] | undefined
  /** Receiver facts from the declaration, independently of its resolved owner. */
  receiver?: (node: Node) => Param | undefined
  /** A type without its annotation delimiter or documentation comments. */
  typeText?: (node: Node) => string
  /** Positional record parameters also declare public properties. */
  positionalProperties?: (node: Node) => boolean
  /** Java record components also declare public no-argument accessor methods. */
  recordAccessors?: (node: Node) => boolean
  /** Retain native declaration facts which the shared signature fields cannot express. */
  rawSignature?: (node: Node) => string | undefined
  /** Native binding names stay separate from the source type-parameter text. */
  typeParameterNames?: (node: Node) => string[] | undefined
  /**
   * Bounds the language writes outside the parameter list, by parameter name:
   * a Rust `where T: Clone`, a C# `where T : class`. They belong to the
   * parameter they restrict, joined in the language's own separator.
   */
  typeConstraints?: (node: Node) => { joiner: string; byName: Map<string, string[]> }
  /** Modifiers implied by the native declaration rather than a written keyword. */
  declarationModifiers?: (node: Node) => Modifier[]
  /** Whether a native owner or field excludes enclosing type-variable bindings. */
  typeScopeBoundary?: (node: Node) => boolean | undefined
  /** A callable boundary independent of the shared symbol's other overloads. */
  signatureTypeScopeBoundary?: (node: Node) => boolean | undefined
  /** Retain the native owner header and each callable's own source location. */
  enclosingDeclaration?: (node: Node) => { raw: string; typeParamNames?: string[] } | undefined
  /** Native enum cases own named or positional fields without a callable signature. */
  enumVariant?: (node: Node) => {
    shape: NonNullable<ApiSymbol['variant']>
    raw: string
    value?: string
    fields: { name: string; type: string; node: Node }[]
  } | undefined
  /**
   * The type a declaration has without spelling it, where the language
   * repeats one: in Go's `const` block a spec with no value takes the type of
   * the spec above it.
   */
  implicitType?: (node: Node) => string | undefined
}

const DEFAULT_FIELDS = { name: 'name', params: 'parameters', returns: 'return_type', body: 'body' }

/** The slug the shared model and its linker use for each grammar. */
const LANGUAGE: Partial<Record<GrammarName, string>> = {
  typescript: 'ts', rust: 'rs', go: 'go', java: 'java', csharp: 'csharp',
}

/**
 * The declaration text of each entry in a node's type-parameter list.
 *
 * Read from the list's text rather than its child nodes: Rust's grammar parses
 * `const N: usize = 3` as a parameter followed by an error node, which would
 * split a default from its parameter. Go groups names under one constraint, so
 * its entries stay one per declaration.
 */
function typeParameterTexts(node: Node, spec: LanguageSpec): string[] | undefined {
  const list = node.childForFieldName('type_parameters')
  if (!list) return undefined
  // After a parse error the grammar can read the arguments of a base type, `: IParsable<PaneId>`, as a list.
  if (node.children.some((child) => child?.type === 'ERROR' && child.endIndex <= list.startIndex)) return undefined
  if (spec.grammar === 'go') return list.namedChildren.flatMap((entry) => entry && !spec.commentTypes.includes(entry.type) ? [entry.text] : [])
  let text = list.text
  const comments = list.descendantsOfType(spec.commentTypes).filter((comment): comment is Node => comment !== null)
  for (const comment of comments.sort((a, b) => b.startIndex - a.startIndex)) {
    text = text.slice(0, comment.startIndex - list.startIndex) + text.slice(comment.endIndex - list.startIndex)
  }
  return splitTopLevel(text.trim().replace(/^[<[]|[>\]]$/g, ''), ',')
}

/** The same list read apart, with bounds the language writes elsewhere folded in. */
function typeParametersFrom(node: Node, spec: LanguageSpec, texts: string[]): TypeParameter[] | undefined {
  const parameters = parseTypeParameters(LANGUAGE[spec.grammar], texts)
  const constraints = spec.typeConstraints?.(node)
  const merged = constraints ? parameters.map((parameter) => {
    const extra = constraints.byName.get(parameter.name)
    return extra?.length ? { ...parameter, bound: [parameter.bound, ...extra].filter(Boolean).join(constraints.joiner) } : parameter
  }) : parameters
  return merged.length ? merged : undefined
}

/**
 * The doc comment attached to a declaration.
 *
 * "Immediately above" is load-bearing: a comment separated by a blank line is
 * a section marker, not documentation, and treating it as documentation
 * attaches a file header to whatever happens to be declared first. tree-sitter
 * gives positions, so the gap is measurable rather than guessed.
 */
function docCommentFor(node: Node, spec: LanguageSpec): string | undefined {
  const lines: string[] = []
  // `export class X {}` puts the declaration inside an `export_statement`, so
  // the doc comment is a sibling of the *wrapper*, not of the class. Walking
  // up through transparent wrappers is the difference between 16% and 80% of
  // TypeScript's symbols being documented — and nothing failed at 16%.
  let anchor: Node = node
  while (
    !anchor.previousNamedSibling &&
    anchor.parent &&
    spec.transparent?.includes(anchor.parent.type)
  ) {
    anchor = anchor.parent
  }
  let cursor: Node | null = anchor.previousNamedSibling
  let expectedRow = anchor.startPosition.row
  // Attributes and ordinary comments are part of the declaration, not a break
  // in it, so a doc comment above them still documents it — and they
  // interleave: `Plan` in libtmux-rs is a doc block, three `#[derive]`s, a
  // two-line `//` note, then the struct. Two loops in sequence stopped at
  // whichever kind came second, so this is one loop over both.
  //
  // Adjacency is still required throughout: a blank line ends the search.
  while (cursor) {
    if (cursor.endPosition.row < expectedRow - 1) break
    const isComment = spec.commentTypes.includes(cursor.type)
    if (!isComment && !spec.attributeTypes?.includes(cursor.type)) break
    const stripped = isComment ? spec.stripDoc(cursor.text) : spec.docAttribute?.(cursor)
    if (stripped === undefined) {
      // A comment the language does not count as documentation, sitting
      // between a declaration and its doc comment. libtmux-ts writes
      // `// eslint-disable-next-line` there, and the directive has to stay on
      // the line above the class for the suppression to apply — so the doc
      // comment cannot move down past it, and `Pane` had no summary.
      //
      // Only before any documentation has been collected. A plain comment
      // *above* a doc block belongs to whatever is above it, not to this.
      // An attribute belongs to the declaration wherever it sits among the doc
      // lines, so one that writes no documentation is stepped over.
      if (isComment && lines.length) break
      expectedRow = cursor.startPosition.row
      cursor = cursor.previousNamedSibling
      continue
    }
    lines.unshift(stripped)
    expectedRow = cursor.startPosition.row
    cursor = cursor.previousNamedSibling
  }
  const joined = lines.join('\n')
  const text = spec.docDialect === 'godoc' ? joined.replace(/^\n+|\n+$/g, '') : joined.trim()
  return text.trim() ? text : undefined
}

/** Modifier keywords on a declaration, including Rust's grouped function keywords. */
function modifiersFor(node: Node, spec: LanguageSpec): Modifier[] {
  if (!spec.modifiers) return []
  const found = new Set<Modifier>(spec.declarationModifiers?.(node))
  for (const child of node.children.flatMap((child) => child?.type === 'function_modifiers' ? child.children : [child])) {
    if (!child) continue
    // `modifiers` in Java/C#, bare keywords elsewhere, attributes in Rust.
    const text = child.type === 'modifiers' || child.type === 'modifier' ? child.text : child.type
    for (const [keyword, modifier] of Object.entries(spec.modifiers)) {
      if (text === keyword || text.includes(keyword)) found.add(modifier)
    }
  }
  return [...found]
}

function paramsOf(node: Node | null, spec: LanguageSpec): Param[] {
  if (!node) return []
  const out: Param[] = []
  for (const child of node.namedChildren) {
    if (!child) continue
    if (spec.commentTypes.includes(child.type)) continue
    const native = spec.parameter?.(child)
    if (native) {
      out.push(...Array.isArray(native) ? native : [native])
      continue
    }
    const name = child.childForFieldName('name') ?? child.childForFieldName('pattern')
    const type = child.childForFieldName('type')
    const value = child.childForFieldName('value') ?? child.childForFieldName('default_value')
      ?? child.namedChildren.find((node) => node?.type === 'equals_value_clause')?.namedChild(0)
    const label = name?.text ?? child.text.split(/[\s:]/)[0]
    if (!label) continue
    out.push({
      name: label.replace(/^[&*]+/, ''),
      type: type ? spec.typeText?.(type) ?? type.text.replace(/\s+/g, ' ') : undefined,
      default: value?.text,
    })
  }
  return out
}

function signatureOf(node: Node, spec: LanguageSpec, file: string): Signature {
  const f = { ...DEFAULT_FIELDS, ...spec.fields }
  const returns =
    node.childForFieldName(f.returns) ??
    node.childForFieldName('result') ??
    node.childForFieldName('type')
  const scopeBoundary = spec.signatureTypeScopeBoundary?.(node)
  const enclosing = spec.enclosingDeclaration?.(node)
  const declared = declaredTypeParameters(node, spec)
  return {
    raw: spec.rawSignature?.(node),
    ...(enclosing ? { enclosingDeclaration: enclosing.raw,
      ...(enclosing.typeParamNames ? { enclosingTypeParamNames: enclosing.typeParamNames } : {}) } : {}),
    ...(spec.enclosingDeclaration ? { source: { file, line: node.startPosition.row + 1 } } : {}),
    params: paramsOf(node.childForFieldName(f.params), spec),
    receiver: spec.receiver?.(node),
    // A grammar's return-type node often includes the syntax that introduces
    // it: TypeScript's `type_annotation` is `: string`, and all 240 of its
    // signatures rendered as `foo() → : string`. The arrow or colon is the
    // renderer's to draw.
    returns: returns ? spec.typeText?.(returns) ?? returns.text.replace(/\s+/g, ' ').replace(/^\s*(?:->|:)\s*/, '') : undefined,
    ...(spec.typeParameterNames?.(node) ? { typeParamNames: spec.typeParameterNames(node) } : {}),
    ...(scopeBoundary !== undefined ? { typeScopeBoundary: scopeBoundary } : {}),
    ...(declared ? { typeParams: declared.typeParams, ...typeParametersOf(declared) } : { typeParams: undefined }),
  }
}

/** A declaration's parameter list: as written, and read apart for the model. */
interface DeclaredTypeParameters { typeParams: string[]; typeParameters?: TypeParameter[] }

function declaredTypeParameters(node: Node, spec: LanguageSpec): DeclaredTypeParameters | undefined {
  const texts = typeParameterTexts(node, spec)
  if (!texts?.length) return undefined
  return { typeParams: texts, typeParameters: typeParametersFrom(node, spec, texts) }
}

const typeParametersOf = (declared: DeclaredTypeParameters): Pick<Signature, 'typeParameters'> =>
  declared.typeParameters ? { typeParameters: declared.typeParameters } : {}

interface Ctx {
  parser: Parser
  file: string
  module: string
  namespace?: string
  symbols: ApiSymbol[]
  byId: Map<string, ApiSymbol>
  spec: LanguageSpec
  options: Required<ExtractOptions>
}

function emit(ctx: Ctx, sym: ApiSymbol): void {
  if (ctx.namespace !== undefined) {
    const owner = sym.parent ? ctx.byId.get(sym.parent)?.qualifiedName : ctx.namespace
    sym.qualifiedName = owner ? `${owner}.${sym.name}` : sym.name
    sym.namespace = ctx.namespace
  }
  const existing = ctx.byId.get(sym.id)
  if (!existing) {
    ctx.byId.set(sym.id, sym)
    ctx.symbols.push(sym)
    return
  }
  // Same name twice in one scope is an overload set — Java, C# and C++ all
  // spell it this way, and rendering only the first is wrong invisibly.
  //
  // Only for callables. A type declared twice (`struct X` and `impl X`, `class
  // X` and `interface X`) or a field beside its accessor merges under one id
  // too, and keeps what both say, but is not an overload of itself.
  existing.signatures.push(...sym.signatures)
  if (sym.doc && !existing.doc) existing.doc = sym.doc
  markOverload(existing)
}

function walk(node: Node, ctx: Ctx, parent: string | undefined): void {
  for (const child of node.namedChildren) {
    if (!child) continue
    const { spec } = ctx
    const f = { ...DEFAULT_FIELDS, ...spec.fields }

    if (spec.transparent?.includes(child.type)) {
      if (spec.skipNode?.(child)) continue
      walk(child, ctx, parent)
      continue
    }

    const containerKind = spec.containers[child.type]
    const memberKind = spec.members[child.type]
    if (!containerKind && !memberKind) {
      // Namespaces, blocks and export wrappers own no symbols but contain them.
      if (child.namedChildCount > 0 && !spec.commentTypes.includes(child.type)) {
        walk(child, ctx, parent)
      }
      continue
    }

    const nameField = spec.nameFields?.[child.type] ?? f.name
    let nameNode = child.childForFieldName(nameField) ?? child.childForFieldName('declarator')
    // A declarator is `NAME = initialiser`, not a name. Taking its whole text
    // produced symbols called
    // `ControlProtocol.DEFAULT_MAX_REPLY_BYTES = 16 * 1024 * 1024` — which is
    // wrong on its own, and additionally unrepresentable in `objects.inv`,
    // whose records are whitespace-delimited. Two Java symbols vanished from
    // the inventory that way, and the inventory is how it was noticed.
    if (nameNode && nameNode.type.endsWith('declarator')) {
      nameNode = nameNode.childForFieldName('name') ?? nameNode
    }
    const rawName = nameNode?.text?.replace(/[<(].*$/, '').trim()
    const name = rawName ? (spec.cleanName?.(rawName) ?? rawName) : rawName
    if (!name) continue
    if (!ctx.options.privateMembers && spec.isExported && !spec.isExported(child)) continue

    const id = parent ? `${parent}.${name}` : `${ctx.module}.${name}`
    const raw = docCommentFor(child, spec)
    const modifiers = modifiersFor(child, spec)
    const scopeBoundary = spec.typeScopeBoundary?.(child)

    if (containerKind) {
      const accessors = spec.recordAccessors?.(child)
      const positional = spec.positionalProperties?.(child) || accessors
      const signatures = positional || (spec.grammar === 'java' && spec.rawSignature?.(child)) ? [signatureOf(child, spec, ctx.file)] : []
      const generics = declaredTypeParameters(child, spec)
      const names = generics && spec.typeParameterNames?.(child)
      const doc = docFor(raw, spec, signatures, ctx.parser, generics)
      emit(ctx, {
        id,
        name,
        kind: containerKind,
        modifiers,
        parent,
        signatures,
        ...(scopeBoundary !== undefined ? { typeScopeBoundary: scopeBoundary } : {}),
        ...(generics ? { typeParams: generics.typeParams, ...(names ? { typeParamNames: names } : {}), ...typeParametersOf(generics) } : {}),
        doc,
        source: { file: ctx.file, line: child.startPosition.row + 1 },
      })
      const body = child.childForFieldName(f.body) ?? child
      walk(body, ctx, id)
      if (positional) {
        const parameters = child.childForFieldName(f.params)?.namedChildren ?? []
        for (const parameter of signatures[0].params) {
          const componentId = `${id}.${parameter.name}`
          if (accessors) {
            const declaration = ctx.byId.get(componentId)
            if (declaration?.kind === 'method' && declaration.signatures.some((signature) =>
              signature.params.length === 0 && signature.returns !== undefined)) continue
            const accessorId = (declaration && declaration.kind !== 'method') || parameter.name === name
              ? `${componentId}()` : componentId
            const existing = ctx.byId.get(accessorId)
            if (existing?.signatures.some((signature) => signature.params.length === 0)) continue
            emit(ctx, {
              id: accessorId, name: parameter.name, kind: 'method', parent: id,
              modifiers: [], signatures: [{ params: [], returns: parameter.type, ...(existing ? { typeScopeBoundary: false } : {}) }],
              doc: parameter.doc ? { summary: parameter.doc } : undefined,
              // The accessor is implicit; no method declaration owns a source line.
              source: { file: ctx.file },
            })
            continue
          }
          if (ctx.byId.has(componentId)) continue
          const declaration = parameters.find((node) => node?.childForFieldName('name')?.text === parameter.name)
          emit(ctx, {
            id: componentId, name: parameter.name, kind: 'property', parent: id,
            type: parameter.type, modifiers: [], signatures: [],
            doc: parameter.doc ? { summary: parameter.doc } : undefined,
            source: { file: ctx.file, line: (declaration ?? child).startPosition.row + 1 },
          })
        }
      }
      continue
    }

    const hasParams = Boolean(child.childForFieldName(f.params)) || Boolean(memberKind === 'method' && spec.rawSignature?.(child))
    // A receiver re-homes the member onto its type, which lives in the same
    // module — Go's package — even when it is declared in another file.
    const receiver = spec.receiverType?.(child)
    const owner = receiver ? `${ctx.module}.${receiver}` : parent
    const memberId = receiver ? `${owner}.${name}` : id
    // A "method" with no owner is a free function. Rust spells both
    // `function_item`, so the spec cannot tell them apart — only the presence
    // of an enclosing `impl` or `trait` can, and that is known here. 85 Rust
    // functions in `mod` blocks were reported as ownerless methods.
    const resolvedKind: SymbolKind =
      memberKind === 'method' && !owner ? 'function' : memberKind
    // Built before the doc so C#'s `<param>` and `<exception>` can be lifted
    // onto it: the comment carries them, and nothing else does.
    const variant = spec.enumVariant?.(child)
    const memberSignatures = variant ? [{ raw: variant.raw, params: [] }] : hasParams ? [signatureOf(child, spec, ctx.file)] : []
    // A type alias carries its parameters on itself; a callable carries them on its signature.
    const generics = hasParams ? undefined : declaredTypeParameters(child, spec)
    const memberDoc = docFor(raw, spec, memberSignatures, ctx.parser, generics)
    // A TypeScript alias writes its right-hand side in `value`; Rust's `type_item` and
    // other members write the annotation in `type`.
    const aliasedType = child.childForFieldName('type') ?? (resolvedKind === 'typealias' ? child.childForFieldName('value') : null)
    emit(ctx, {
      id: memberId,
      name,
      kind: resolvedKind,
      modifiers,
      parent: owner,
      signatures: memberSignatures,
      ...(scopeBoundary !== undefined ? { typeScopeBoundary: scopeBoundary } : {}),
      ...(variant ? { variant: variant.shape } : {}),
      type: hasParams ? undefined : aliasedType && spec.typeText
        ? spec.typeText(aliasedType)
        : (aliasedType?.text ?? spec.implicitType?.(child))?.replace(/\s+/g, ' '),
      value: child.type === 'annotation_type_element_declaration' && spec.grammar === 'java' ? child.childForFieldName('value')?.text : variant ? variant.value : hasParams
        ? undefined
        : child.childForFieldName('declarator')?.childForFieldName('value')?.text.replace(/\s+/g, ' '),
      ...(generics ? { typeParams: generics.typeParams, ...typeParametersOf(generics) } : {}),
      doc: memberDoc,
      source: { file: ctx.file, line: child.startPosition.row + 1 },
    })
    for (const field of variant?.fields ?? []) {
      emit(ctx, {
        id: `${memberId}.${field.name}`, name: field.name, kind: 'attribute', parent: memberId,
        modifiers: [], signatures: [], type: field.type,
        doc: docFor(docCommentFor(field.node, spec), spec, [], ctx.parser),
        source: { file: ctx.file, line: field.node.startPosition.row + 1 },
      })
    }
  }
}

/**
 * A doc comment to a doc block, in the spelling this language uses.
 *
 * C# is XML and Java is HTML, and treating either as prose printed every tag.
 * C# is also the only one here whose comment carries parameter and exception
 * documentation inline, so those are lifted onto the signature the way
 * Python's NumPy sections already are.
 *
 * The dialect is declared on the spec rather than tested for by grammar name,
 * so adding a port that documents in markup is a field rather than a branch.
 */
function docFor(
  raw: string | undefined,
  spec: LanguageSpec,
  signatures: Signature[],
  parser: Parser,
  owner?: DeclaredTypeParameters,
): DocBlock | undefined {
  if (!raw) return undefined
  const parse =
    spec.docDialect === 'xml'
      ? parseXmlDoc
      : spec.docDialect === 'javadoc'
        ? parseJavadoc
        : spec.docDialect === 'godoc' ? (text: string) => parseGoDoc(text, parser)
          : (text: string) => parseMarkdownDocFull(text, spec.grammar)
  const { doc, params, typeParams, returnsDoc, raises } = parse(raw)

  const sig = signatures[0]
  // A comment documents the parameters of the one declaration it sits above.
  if (typeParams.size) for (const target of [sig, owner]) {
    if (target?.typeParameters) target.typeParameters = withTypeParameterDocs(target.typeParameters, typeParams)
  }
  if (sig) {
    for (const param of sig.params) {
      const text = params.get(param.name)
      if (text) param.doc = [text, param.doc].filter(Boolean).join('\n\n')
    }
    if (returnsDoc) sig.returnsDoc = returnsDoc
    if (raises.length) sig.raises = raises
  }
  return doc
}

/** Extract one file using a language spec. */
export async function extractWithSpec(
  spec: LanguageSpec,
  file: string,
  module: string,
  options: ExtractOptions = {},
): Promise<ApiSymbol[]> {
  return extractSourceWithSpec(spec, readFileSync(file, 'utf8'), file, module, options)
}

/** Extract native source text while retaining its owning file for provenance. */
export async function extractSourceWithSpec(
  spec: LanguageSpec,
  source: string,
  file: string,
  module: string,
  options: ExtractOptions = {},
): Promise<ApiSymbol[]> {
  const parser = await parserFor(spec.grammar)
  const tree = spec.grammar === 'typescript' ? parseTypeScript(parser, source) : parser.parse(source)
  if (!tree) return []
  const packageName = spec.grammar === 'java'
    ? tree.rootNode.namedChildren.find((node) => node?.type === 'package_declaration')
      ?.namedChildren.find((node) => node?.type === 'scoped_identifier' || node?.type === 'identifier')
    : undefined
  const ctx: Ctx = {
    parser,
    file,
    module,
    // Java packages come from declarations, not source paths or file names.
    namespace: spec.grammar === 'java'
      ? packageName?.type === 'identifier' ? packageName.text
        : packageName?.descendantsOfType('identifier').flatMap((node) => node ? [node.text] : []).join('.') ?? ''
      : undefined,
    symbols: [],
    byId: new Map(),
    spec,
    options: { ...DEFAULT_EXTRACT_OPTIONS, ...options },
  }
  walk(tree.rootNode, ctx, undefined)
  if (spec.grammar === 'typescript') {
    attachTypeScriptConstants(tree.rootNode, ctx.symbols, file, module,
      (node) => docFor(docCommentFor(node, spec), spec, [], parser))
  }
  return ctx.symbols
}
