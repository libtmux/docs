import { createHash } from 'node:crypto'
import { commandFacts, memberTier, moduleOf, parameterBindingFacts, parameterBindingText, qualifiedNameOf, typeParametersOf, type ApiModelBase, type ApiSymbol, type MemberSignals, type Param, type Signature, type SymbolIndex } from '@libtmux/api-model/reference'
import { apiGlossaryHref } from './api-glossary'
import { nativeKind, relatedLabels } from './api-labels'
import { csharpParameters, supportsCSharpSignatures, supportsElixirSignatures, supportsErlangSignatures, supportsGoSignatures, supportsJavaSignatures, supportsLuaSignatures, supportsRubySignatures, supportsRustSignatures, supportsTypeScriptSignatures, swiftBaseName } from './code-layout'

export interface ApiSection {
  id: string
  label: string
  nested?: boolean
  count?: number
}

/** Scalar properties of a native constant object use a value table. */
export function hasScalarMembers(owner: ApiSymbol, members: ApiSymbol[]): boolean {
  return Boolean(owner.declarations?.some((declaration) => declaration.kind === 'constant')) &&
    members.length > 0 && members.every((member) => member.kind === 'property' &&
      member.modifiers.includes('readonly') && member.value !== undefined)
}

interface FieldTable {
  /** Whether an owner of this shape holds the data that a Fields table lists. */
  owner: (owner: ApiSymbol) => boolean
  /** Whether a member of such an owner is one of its fields. */
  field: (member: ApiSymbol) => boolean
  /** What the port calls them: C# and Swift declare properties, Rust and Go fields. */
  label: string
  /**
   * Whether a row repeats a type that its field's own page also draws, so `check-type-links` counts the name there.
   * A row that does not is counted where it stands.
   */
  repeated: boolean
  /** The type text a row draws, for a port whose member `type` holds more than the type. The member's own `type` when absent. */
  cellType?: (member: ApiSymbol) => string
}

const isRecord = (owner: ApiSymbol) => owner.kind === 'struct' || owner.variant === 'struct' || owner.variant === 'tuple'
const isClassOrStruct = (owner: ApiSymbol) => owner.kind === 'class' || owner.kind === 'struct'
const typedAttribute = (member: ApiSymbol) => member.kind === 'attribute' && member.type !== undefined
const typedInstanceProperty = (member: ApiSymbol) => member.kind === 'property' && member.type !== undefined && !member.modifiers.includes('static')

/**
 * A Swift property records its whole declaration as its type, `let name: Type`, and a row names the property in its own
 * column, so the row draws what follows the name. A declaration of another shape, or of another name, stays whole.
 */
function swiftDeclaredType(member: ApiSymbol): string {
  const type = member.type!
  for (const keyword of ['let', 'var']) {
    const head = `${keyword} ${member.name}: `
    if (type.startsWith(head) && type.slice(head.length).trim() !== '') return type.slice(head.length)
  }
  return type
}

/**
 * Ports whose extracted fields carry a name, a type and a summary, and where each keeps them.
 *
 * Rust and Go declare fields on a struct or payload variant. A C# or Swift type declares its data as
 * properties, on classes and structs alike; a static property is a named value of the type, like a
 * constant, so it stays in the member list. A Swift enum's properties are computed from its cases, so
 * enums keep the member list.
 */
const FIELD_TABLES: Readonly<Partial<Record<string, FieldTable>>> = {
  rs: { owner: isRecord, field: typedAttribute, label: 'Fields', repeated: false },
  go: { owner: isRecord, field: typedAttribute, label: 'Fields', repeated: false },
  csharp: { owner: isClassOrStruct, field: typedInstanceProperty, label: 'Properties', repeated: true },
  swift: { owner: isClassOrStruct, field: typedInstanceProperty, label: 'Properties', repeated: true, cellType: swiftDeclaredType },
}

/** The type a field row draws: the member's `type`, unless its port keeps more than the type there. */
export function fieldCellType(member: ApiSymbol, port?: string): string {
  return FIELD_TABLES[port ?? '']?.cellType?.(member) ?? member.type!
}

/** Whether the rows of a port's Fields table repeat types that each field's own page draws and the gate counts. */
export function fieldsRepeated(port?: string): boolean {
  return FIELD_TABLES[port ?? '']?.repeated ?? false
}

/** The heading of a port's Fields table, in the word its language uses. The section keeps one id, `api-fields`, whatever the word. */
export function fieldsLabel(port?: string): string {
  return FIELD_TABLES[port ?? '']?.label ?? 'Fields'
}

/** The typed fields an owner declares, apart from every other member, in member order. */
export function splitFieldMembers(owner: ApiSymbol, members: ApiSymbol[], port?: string): { fields: ApiSymbol[]; rest: ApiSymbol[] } {
  const table = FIELD_TABLES[port ?? '']
  if (!table?.owner(owner)) return { fields: [], rest: members }
  // A table describes what the type holds, so a member it only inherits stays in the list.
  const isField = (member: ApiSymbol) => !member.inheritedFrom && table.field(member)
  return { fields: members.filter(isField), rest: members.filter((member) => !isField(member)) }
}

/** A type whose members are all typed fields uses one Name/Type/Description table. */
export function hasFieldMembers(owner: ApiSymbol, members: ApiSymbol[], port?: string): boolean {
  const { fields, rest } = splitFieldMembers(owner, members, port)
  return fields.length > 0 && rest.length === 0
}

/** Ports whose enums list their cases in a Variants table: Rust names a case a variant. */
const VARIANT_TABLE_PORTS: ReadonlySet<string> = new Set(['rs'])

/**
 * A variant is a constant of an enum. The extractor leaves the shape off a variant it does not read (a field with an
 * attribute, or an owner marked `#[doc(hidden)]`), so those have none; a `const` item always has a type annotation,
 * a variant never does.
 */
const isVariant = (member: ApiSymbol) => member.kind === 'constant' && (member.variant !== undefined || member.type === undefined)

/** The variants an enum declares, apart from its methods, in member order. A port without a variants table leaves every member in `rest`. */
export function splitVariantMembers(owner: ApiSymbol, members: ApiSymbol[], port?: string): { variants: ApiSymbol[]; rest: ApiSymbol[] } {
  if (!VARIANT_TABLE_PORTS.has(port ?? '') || owner.kind !== 'enum') return { variants: [], rest: members }
  const variant = (member: ApiSymbol) => !member.inheritedFrom && isVariant(member)
  return { variants: members.filter(variant), rest: members.filter((member) => !variant(member)) }
}

export interface MemberTable {
  /** `fields` draws a Type per row, `variants` the Payload that the variant carries. */
  columns: 'fields' | 'variants'
  rows: ApiSymbol[]
  /** The members that stay in the usual list below the table. */
  rest: ApiSymbol[]
  /** The section's heading, in the word its language uses. */
  label: string
  /** The section's id: its role, whatever the word. */
  id: 'api-fields' | 'api-variants'
}

/** The table that opens a type's members, if its port has one: typed fields, else the variants of an enum. */
export function memberTable(owner: ApiSymbol, members: ApiSymbol[], port?: string): MemberTable | undefined {
  const { fields, rest } = splitFieldMembers(owner, members, port)
  if (fields.length > 0) return { columns: 'fields', rows: fields, rest, label: fieldsLabel(port), id: 'api-fields' }
  const { variants, rest: others } = splitVariantMembers(owner, members, port)
  return variants.length > 0 ? { columns: 'variants', rows: variants, rest: others, label: 'Variants', id: 'api-variants' } : undefined
}

/** What a Payload cell says of a variant when it carries no fields. */
const NO_PAYLOAD = 'No payload'
const PAYLOAD_NOT_EXTRACTED = 'Not extracted'

/**
 * What a variant's Payload cell holds. `fields` is the payload as Rust writes it: `{ pane: PaneId }` for named fields,
 * `(PaneId)` for a tuple. `none` is a variant the model read as carrying nothing, and `unknown` one it holds no shape
 * for, which may carry fields the model did not keep; the cell says so rather than read as an empty payload.
 */
export type VariantPayload =
  | { kind: 'fields'; open: string; close: string; named: boolean; fields: ApiSymbol[] }
  | { kind: 'none'; label: string }
  | { kind: 'unknown'; label: string }

/**
 * The payload of each of these variants, by variant id.
 * HTML and Markdown read the same entries, so the two draw the same text.
 */
export function variantPayloads(symbols: readonly ApiSymbol[], variants: readonly ApiSymbol[]): Map<string, VariantPayload> {
  const byId = new Map(variants.map((variant) => [variant.id, variant]))
  const payloads = new Map<string, VariantPayload>(variants.map((variant) => [variant.id,
    variant.variant === undefined ? { kind: 'unknown', label: PAYLOAD_NOT_EXTRACTED } : { kind: 'none', label: NO_PAYLOAD }]))
  for (const symbol of symbols) {
    const variant = symbol.parent === undefined ? undefined : byId.get(symbol.parent)
    if (!variant?.variant || !typedAttribute(symbol)) continue
    const tuple = variant.variant === 'tuple'
    const payload = payloads.get(variant.id)
    const fields = payload?.kind === 'fields' ? payload : { kind: 'fields' as const, open: tuple ? '(' : '{ ', close: tuple ? ')' : ' }', named: !tuple, fields: [] }
    fields.fields.push(symbol)
    payloads.set(variant.id, fields)
  }
  return payloads
}

/**
 * Characters of a table's longest name and longest unbreakable type together that still leave a readable description
 * beside them in the narrow stacking width. A table over it stacks in a wider box; see `api.css`.
 */
export const LONG_CELL_CHARACTERS = 36

/** The text of a Type, Payload or Value cell, as `ApiScalarMembers` writes it. */
function cellText(member: ApiSymbol, columns: 'value' | 'fields' | 'variants', payloads?: ReadonlyMap<string, VariantPayload>, cellType?: (member: ApiSymbol) => string): string {
  if (columns === 'fields') return cellType ? cellType(member) : member.type ?? ''
  if (columns === 'value') return String(member.value ?? '')
  const payload = payloads?.get(member.id)
  if (payload?.kind === 'fields') {
    return `${payload.open}${payload.fields.map((field) => payload.named ? `${field.name}: ${field.type ?? ''}` : field.type ?? '').join(', ')}${payload.close}`
  }
  return payload?.kind === 'unknown' ? payload.label : ''
}

/**
 * The room a table's cells ask for, in characters: its longest name and the longest run of a type that cannot break,
 * since a name stays whole and a type breaks only at its spaces. A `fields` row measures the text its `cellType` draws.
 */
export function scalarCellCharacters(members: readonly ApiSymbol[], columns: 'value' | 'fields' | 'variants', payloads?: ReadonlyMap<string, VariantPayload>, cellType?: (member: ApiSymbol) => string): number {
  const longest = (texts: Iterable<string>) => Math.max(0, ...[...texts].map((text) => text.length))
  return longest(members.map((member) => member.name))
    + longest(members.flatMap((member) => cellText(member, columns, payloads, cellType).split(/\s+/)))
}

/** Whether a table's cells ask for more room than the narrow stacking width leaves beside a description. */
export const scalarCellsAreLong = (...args: Parameters<typeof scalarCellCharacters>) => scalarCellCharacters(...args) > LONG_CELL_CHARACTERS

/** The member entries of a type page's section navigation: a table block beside the member list, then its groups. */
export function apiMemberSections(options: {
  fields: number; members: number; label: string; groups: { id: string; label: string }[]
  /** The table block's heading: the port's word for its fields, see `fieldsLabel`, or Variants. */
  fieldsLabel?: string
  /** The table block's id, `api-fields` unless it lists variants. */
  fieldsId?: string
}): ApiSection[] {
  return [
    ...(options.fields ? [{ id: options.fieldsId ?? 'api-fields', label: options.fieldsLabel ?? 'Fields', count: options.fields }] : []),
    ...(options.members ? [{ id: 'api-members', label: options.label, count: options.members },
      ...options.groups.map((group) => ({ id: group.id, label: group.label, nested: true }))] : []),
  ]
}

/** The table a type page lists its members in, or none for the grouped list. */
export function memberTableColumns(owner: ApiSymbol, members: ApiSymbol[], port?: string): 'fields' | 'variants' | 'value' | undefined {
  const table = memberTable(owner, members, port)
  return table && table.rest.length === 0 ? table.columns : hasScalarMembers(owner, members) ? 'value' : undefined
}

/** Match the rendered declaration in HTML and Markdown, including long lists. */
export function signatureParameterText(param: Param, port?: string): string {
  const variadic = param.variadic === 'keyword' ? '**' : param.variadic ? (port === 'ts' ? '...' : '*') : ''
  return `${variadic}${param.name}${param.optional ? '?' : ''}${param.type ? `: ${param.type}` : ''}${param.default !== undefined ? ` = ${param.default}` : ''}`
}

export function signatureMultiline(symbol: ApiSymbol, signature: Signature, port?: string): boolean {
  const params = signature.params.map((param) => signatureParameterText(param, port)).join(', ')
  return params.includes('\n') || (params.length > 0 && symbol.name.length + params.length + (signature.returns?.length ?? 0) + 6 > 88)
}

/** Ports whose type aliases record the declared type in `type`, verbatim. */
const ALIAS_DECLARATION_PORTS: ReadonlySet<string> = new Set(['ts', 'rs'])

/**
 * `type Name<T> = Value`, in the parts both renderers share.
 *
 * Only an alias that has no signature of its own and records what it names: an alias without
 * `type` has nothing to declare, and a port with signatures prints them instead.
 */
export function aliasDeclaration(symbol: ApiSymbol, language?: string): { name: string; typeParams: string; value: string; text: string } | undefined {
  if (symbol.kind !== 'typealias' || symbol.signatures.length || !symbol.type || !ALIAS_DECLARATION_PORTS.has(language ?? '')) return undefined
  const typeParams = symbol.typeParams?.length ? `<${symbol.typeParams.join(', ')}>` : ''
  return { name: symbol.name, typeParams, value: symbol.type, text: `type ${symbol.name}${typeParams} = ${symbol.type}` }
}

/** Keep native declaration syntax consistent in HTML and copied Markdown. */
export function usesNativeSignatures(symbol: ApiSymbol, port?: string): boolean {
  return (port === 'rs' && Boolean(symbol.variant)) || supportsRustSignatures(symbol, port) || supportsTypeScriptSignatures(symbol, port) || supportsGoSignatures(symbol, port) || supportsJavaSignatures(symbol, port) || supportsCSharpSignatures(symbol, port) || supportsRubySignatures(symbol, port) || supportsLuaSignatures(symbol, port) || supportsElixirSignatures(symbol, port) || supportsErlangSignatures(symbol, port) || ['perl', 'kotlin', 'scala', 'fsharp', 'ocaml', 'c', 'powershell', 'julia', 'clojure', 'lisp', 'raku', 'php'].includes(port ?? '') ||
    ((port === 'haskell' || port === 'lean') && symbol.signatures.length > 0) || (port === 'cxx' && symbol.signatures.length > 0 && symbol.signatures.every((signature) => Boolean(signature.raw)))
}

/** Break only the outer argument list; Julia types and defaults can contain commas. */
function juliaSignatureText(raw: string): string {
  if (raw.length <= 88 && !raw.includes('\n')) return raw
  const stack: { delimiter: string; interpolate?: boolean }[] = []
  let open = -1
  let start = -1
  let parts: string[] = []
  for (let i = 0; i < raw.length; i++) {
    const char = raw[i]!
    const frame = stack.at(-1)
    if (frame?.interpolate !== undefined) {
      if (char === '\\') i++
      else if (raw.startsWith(frame.delimiter, i)) { stack.pop(); i += frame.delimiter.length - 1 }
      // Interpolation may contain nested strings, calls and punctuation.
      else if (frame.interpolate && raw.startsWith('$(', i)) { stack.push({ delimiter: ')' }); i++ }
      continue
    }
    if (raw.startsWith('#=', i)) {
      let depth = 1
      for (i += 2; i < raw.length && depth; i++) {
        if (raw.startsWith('#=', i)) { depth++; i++ }
        else if (raw.startsWith('=#', i)) { depth--; i++ }
      }
      i--
      continue
    }
    if (char === '#') {
      const end = raw.indexOf('\n', i)
      if (end < 0) return raw
      i = end
      continue
    }
    if (char === '"' || char === '`') {
      const quote = raw.startsWith('"""', i) ? '"""' : char
      stack.push({ delimiter: quote, interpolate: !/[\p{L}\p{N}_!]$/u.test(raw.slice(0, i)) })
      i += quote.length - 1
      continue
    }
    // A character literal is distinct from the postfix adjoint operator.
    if (char === "'") {
      const prefix = raw.slice(0, i)
      const word = /[\p{L}\p{N}\p{M}\p{Pc}!]+$/u.exec(prefix)?.[0]
      // Julia permits adjacent literals after prefix keywords, e.g. return')'.
      const keyword = word && /^(?:baremodule|begin|break|const|continue|do|export|for|function|global|if|import|let|local|macro|module|quote|return|struct|try|using|while|catch|finally|else|elseif)$/.test(word)
      if ((word && !keyword) || /[)\]}'"`.]$/.test(prefix)) continue
      const literal = /^'(?:\\(?:[0-7]{1,3}|[xuU][0-9a-fA-F]+|.)|[^'\\])'/u.exec(raw.slice(i))
      if (literal) { i += literal[0].length - 1; continue }
    }
    if (char === '(' || char === '[' || char === '{') {
      if (!stack.length && char === '(') { open = i; start = i + 1; parts = [] }
      stack.push({ delimiter: char === '(' ? ')' : char === '[' ? ']' : '}' })
    } else if (char === ')' || char === ']' || char === '}') {
      if (frame?.delimiter !== char) return raw
      stack.pop()
      if (!stack.length && open >= 0) {
        // Callable receivers and quoted operator names precede the argument list.
        if (/^\s*\(/.test(raw.slice(i + 1))) { open = -1; continue }
        const last = raw.slice(start, i).trim()
        if (last) parts.push(last)
        if (!parts.length) return raw
        const keywordOnly = parts[0] === ';' ? parts.shift() : ''
        return `${raw.slice(0, open + 1)}${keywordOnly}\n    ${parts.join('\n    ')}\n${raw.slice(i)}`
      }
    } else if (open >= 0 && stack.length === 1 && (char === ',' || char === ';')) {
      parts.push(raw.slice(start, i + 1).trim())
      start = i + 1
    }
  }
  return raw
}

/** Keep native declaration layout identical in HTML and copied Markdown. */
export function nativeSignatureText(symbol: ApiSymbol, signature: Signature, language?: string): string {
  const raw = signature.raw ?? symbol.name
  if (language === 'powershell') return raw.replace(/\s+(?=\[*-|\[<CommonParameters>\])/g, '\n    ')
  return language === 'julia' ? juliaSignatureText(raw) : raw
}

function signatureLabels(symbol: ApiSymbol, port?: string): string[] {
  const name = port === 'swift' ? swiftBaseName(symbol.name) : symbol.name
  const labels = symbol.signatures.map((signature) =>
    signature.label ?? (port === 'haskell' || port === 'lean' ? signature.raw ?? name : `${name}(${signature.params.map((param) => param.name).join(', ')})`))
  return labels.map((label, i) => labels.filter((entry) => entry === label).length > 1
    ? `${label} [overload ${i + 1}]` : label)
}

/** The fields shown by ApiEntry, shared with its section navigation. */
export function apiEntryFields(symbol: ApiSymbol, port?: string) {
  // Every parameter the declaration has is listed with its type, documented or not.
  const labels = signatureLabels(symbol, port)
  // Python's extractor merges @overload stubs followed by their implementation.
  // The implementation docstring documents the complete callable, not one stub.
  const familyDocumentation = port === 'py' && !symbol.modifiers.includes('overload')
    ? symbol.signatures.length - 1 : -1
  const collect = <T>(read: (signature: Signature, index: number) => T[]) => {
    const fields = new Map<string, { value: T; signatures: Set<number> }>()
    symbol.signatures.forEach((signature, i) => {
      for (const value of read(signature, i)) {
        const key = JSON.stringify(value)
        const field = fields.get(key) ?? { value, signatures: new Set<number>() }
        field.signatures.add(i)
        fields.set(key, field)
      }
    })
    return [...fields.values()].map(({ value, signatures }) => ({
      ...value,
      overloads: signatures.size < symbol.signatures.length && !signatures.has(familyDocumentation)
        ? [...signatures].map((i) => labels[i]) : [],
    }))
  }
  // A type's own parameters apply to every signature; a callable's belong to the overload that declares them.
  const own = typeParametersOf(symbol, port).map((parameter) => ({ ...parameter, overloads: [] as string[] }))
  const declared = new Set(own.map((parameter) => JSON.stringify([parameter.name, parameter.bound, parameter.default])))
  return {
    typeParameters: [...own, ...collect((signature) => typeParametersOf(signature, port)
      .filter((parameter) => !declared.has(JSON.stringify([parameter.name, parameter.bound, parameter.default]))))],
    params: collect((signature, i) => {
      // The implementation is the complete callable; its @overload stubs repeat narrower parameters.
      if (familyDocumentation > 0 && i !== familyDocumentation) return []
      // A C# params array is extracted as two entries; only the declared name is a parameter.
      const declared = port === 'csharp' ? csharpParameters(signature) : undefined
      // Python, Rust and Lua spell the receiver as a first parameter; the call never passes it.
      // A C function's `self` is an argument like any other.
      const receiver = (param: Param, position: number) => port !== 'c' && position === 0 && !param.doc &&
        (param.name === 'self' || (port === 'py' && param.name === 'cls') || (port === 'rs' && isRustReceiver(param.name)))
      return signature.params.filter((param, position) => !receiver(param, position) &&
        (!declared || declared.some((entry) => entry.index === position)))
    }),
    returns: collect((signature) => signature.returnsDoc ? [{ doc: signature.returnsDoc }] : []),
    raises: collect((signature) => signature.raises ?? []),
  }
}

/** Rust spells the receiver `self`, `mut self`, `&self`, `&mut self`, or a borrow with a lifetime, as in `&'a self`. */
export const isRustReceiver = (name: string) => /^(?:&\s*(?:'\w+\s+)?)?(?:mut\s+)?self$/.test(name)

/** The parameters of enclosing declarations that the symbol's own types mention. */
export function apiInheritedTypeParameters(symbol: ApiSymbol, index?: SymbolIndex) {
  return index?.inheritedTypeParameters(symbol) ?? []
}

/** Past this many rows a member list keeps its place in the page and scrolls inside its own box (`--list-budget`, 28rem). */
export const MEMBER_BUDGET = 14

/**
 * What a member collection says about itself: whether it outgrows the budget, the word its count uses, and whether it mixes
 * kinds. The count is text beside the heading ("175 members", "12 properties"), and the kind word trails a row only where the
 * kinds differ: in a list of one kind the mark already says it.
 */
export function memberCollectionFacts(members: ApiSymbol[], heading: string, kindOf: (member: ApiSymbol) => string) {
  return {
    budgeted: members.length > MEMBER_BUDGET,
    countNoun: /^[A-Z][a-z]+$/.test(heading) ? heading.toLowerCase() : 'members',
    mixed: new Set(members.map(kindOf)).size > 1,
  }
}

/** "Errors" everywhere; Python keeps "Raises" because the language says so. */
export const apiErrorsLabel = (port?: string) => port === 'py' ? 'Raises' : 'Errors'

/**
 * Only sections that the declaration actually renders, in reading order: the contract (type parameters, parameters,
 * returns, errors), then the examples and references that illustrate it.
 */
export function apiEntrySections(symbol: ApiSymbol, port?: string, index?: SymbolIndex): ApiSection[] {
  const anchor = symbol.publicId ?? symbol.id
  const fields = apiEntryFields(symbol, port)
  const sections: ApiSection[] = []
  if (symbol.doc?.body) sections.push({ id: `${anchor}.description`, label: 'Description' })
  if (symbol.command) sections.push({ id: `${anchor}.command`, label: 'Command details' })
  if (apiMethodDetails(symbol, port).some(({ signature }) => apiMethodHasContent(symbol, signature))) sections.push({ id: `${anchor}.methods`, label: 'Methods' })
  if (fields.typeParameters.length || apiInheritedTypeParameters(symbol, index).length) {
    sections.push({ id: `${anchor}.type-parameters`, label: 'Type parameters' })
  }
  if (fields.params.length) sections.push({ id: `${anchor}.parameters`, label: 'Parameters' })
  if (fields.returns.length) sections.push({ id: `${anchor}.returns`, label: 'Returns' })
  if (fields.raises.length) sections.push({ id: `${anchor}.errors`, label: apiErrorsLabel(port) })
  if (symbol.doc?.examples?.length) sections.push({ id: `${anchor}.examples`, label: 'Examples' })
  if (symbol.doc?.references?.length) sections.push({ id: `${anchor}.references`, label: 'References' })
  return sections
}

/** Signature identities survive display formatting and overload reordering. */
export function apiOverloadIdentity(signature: Signature): string {
  if (signature.identity) return signature.identity
  // Keep word boundaries and quoted values while discarding layout whitespace.
  const tokens = (text?: string) => text?.match(/"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'(?![\p{L}\p{N}_$])|`(?:\\[\s\S]|[^`\\])*`|[\p{L}\p{N}_$]+|[^\s]/gu)
  const shape = signature.raw ? { raw: tokens(signature.raw), label: signature.label, methodKind: signature.methodKind } : {
    label: signature.label, methodKind: signature.methodKind,
    params: signature.params.map((param) => ({ name: tokens(param.name), type: tokens(param.type),
      variadic: param.variadic, optional: Boolean(param.optional), keywordOnly: Boolean(param.keywordOnly) })),
    returns: tokens(signature.returns), typeParams: signature.typeParams?.map(tokens),
    receiver: signature.receiver && { name: tokens(signature.receiver.name), type: tokens(signature.receiver.type) },
  }
  return createHash('sha256').update(JSON.stringify(shape)).digest('hex')
}

export function apiOverloadId(symbol: ApiSymbol, signature: Signature): string {
  return `${symbol.publicId ?? symbol.id}.overload-${createHash('sha256').update(apiOverloadIdentity(signature)).digest('hex').slice(0, 16)}`
}

/** Dispatch methods retain their own documentation and stable fragment identities. */
/**
 * Whether a method entry shows anything beyond the declaration above it: its own signature
 * when there are several, a different source line, an extension it needs, or its own prose.
 */
export function apiMethodHasContent(symbol: ApiSymbol, signature: Signature) {
  return symbol.signatures.length > 1 || Boolean(signature.extension || signature.doc?.summary || signature.doc?.body)
    || (signature.source !== undefined && JSON.stringify(signature.source) !== JSON.stringify(symbol.source))
}

export function apiMethodDetails(symbol: ApiSymbol, port?: string) {
  // Haskell constructors are exported data declarations, not dispatch methods.
  if (port === 'haskell' || port === 'lean') return []
  const labels = signatureLabels(symbol)
  return symbol.signatures.flatMap((signature, i) => signature.methodKind ? [{
    signature,
    id: `${symbol.publicId ?? symbol.id}.method-${createHash('sha256').update(apiOverloadIdentity(signature)).digest('hex').slice(0, 16)}`,
    label: signature.raw ?? signature.label ?? symbol.name,
    overloadLabel: labels[i],
  }] : [])
}

/** The same native command facts appear in HTML and copied Markdown. */
export function apiCommandFacts(symbol: ApiSymbol, contextPath?: string): { label: string; value: string }[] {
  const command = symbol.command
  return command ? commandFacts(command, apiGlossaryHref(command.kind, contextPath)) : []
}

/** Native help links prefer the same generated declaration in this reference. */
export function apiCommandRelatedLinks(symbol: ApiSymbol, index?: SymbolIndex) {
  const links = (symbol.command?.relatedLinks ?? []).flatMap((link) => {
    if (!link.href) return []
    const native = /^https:\/\/github\.com\/libtmux\/libtmux-powershell\/blob\/[^/]+\/docs\/reference\/([^/]+)\/([^/]+)\.md$/.exec(link.href)
    const target = native ? index?.resolve(`${native[1]}\\${native[2]}`, 'any', symbol) : undefined
    if (target?.symbol?.id === symbol.id) return []
    return [{ text: target?.symbol?.name ?? link.text ?? link.href,
      href: target?.symbol ? target.href : link.href, symbol: target?.symbol }]
  })
  return links.filter((link, i) => links.findIndex((entry) => entry.href === link.href) === i)
}

export { parameterBindingFacts, parameterBindingText }

export { POWER_SHELL_COMMON_HELP, POWER_SHELL_COMMON_HELP_TITLE, powerShellCommonParameterHref, powerShellCommonParameterLabel } from './powershell-common-parameters'

/** Group the existing semantic order without sorting or omitting members. */
export function apiMemberGroups(members: ApiSymbol[], signals: MemberSignals) {
  const groups = [
    { id: 'api-parent-objects', label: 'Parent objects', members: [] as ApiSymbol[] },
    { id: 'api-collections', label: 'Collections and queries', members: [] as ApiSymbol[] },
    { id: 'api-operations', label: 'Common operations', members: [] as ApiSymbol[] },
    { id: 'api-other-members', label: 'Other members', members: [] as ApiSymbol[] },
  ]
  for (const member of members) {
    const tier = memberTier(member, signals)
    const group = tier === 'parent' ? 0 : tier === 'listing' || tier === 'query' ? 1 : tier === 'concept' || tier === 'discussed' ? 2 : 3
    groups[group].members.push(member)
  }
  return groups.filter((group) => group.members.length > 0)
}

/** The declarations a related-types list can hold. */
const RELATED_KINDS: ReadonlySet<string> = new Set(['class', 'struct', 'union', 'interface', 'trait', 'enum', 'typealias'])

/** Related declarations come from ownership, inheritance and return types. */
export function relatedApiTypes(owner: ApiSymbol, members: ApiSymbol[], index: SymbolIndex, parent?: ApiSymbol, options: { includeInternal?: boolean } = {}) {
  const types = new Map<string, ApiSymbol>()
  const add = (symbol?: ApiSymbol) => {
    if (!symbol || symbol.id === owner.id || (!options.includeInternal && symbol.apiScope === 'internal') ||
        !RELATED_KINDS.has(symbol.kind)) return
    types.set(symbol.publicId ?? symbol.id, symbol)
  }
  add(parent)
  for (const type of owner.extends ?? []) {
    for (const span of index.linkType(type, owner)) add(span.link?.symbol)
  }
  for (const symbol of [owner, ...members]) {
    if (options.includeInternal && symbol.type) {
      for (const span of index.linkType(symbol.type, symbol)) add(span.link?.symbol)
    }
    for (const signature of symbol.signatures) {
      for (const type of [signature.returns, ...(options.includeInternal ? signature.params.map((param) => param.type) : [])]) {
        if (type) for (const span of index.linkType(type, symbol)) add(span.link?.symbol)
      }
    }
  }
  return [...types.values()].slice(0, 6)
}

export interface RelatedTypeLink {
  /** The label the page shows. */
  name: string
  /** Whether the label spells out the owner, so it breaks at the owner's separator. */
  qualified: boolean
  /** The source-qualified name, for the link's title. */
  identity: string
  /** Native presentation kind; source categories remain on the symbol. */
  kind: string
  href: string
  symbol: ApiSymbol
}

const typeNameCounts = new WeakMap<ApiSymbol[], Map<string, number>>()
const symbolsById = new WeakMap<ApiSymbol[], Map<string, ApiSymbol>>()

/**
 * The related types of a page with the label it shows for each; `repeated` counts the top-level types that share a name.
 * `language` selects the owner-bound spelling of an Elixir type, see `relatedLabels`.
 */
export function relatedTypeLinks(
  model: ApiModelBase, owner: ApiSymbol, members: ApiSymbol[], index: SymbolIndex, hrefFor: (symbol: ApiSymbol) => string,
  options: { language?: string; repeated: ReadonlyMap<string, number>; includeInternal?: boolean },
): RelatedTypeLink[] {
  let ids = symbolsById.get(model.symbols)
  let names = typeNameCounts.get(model.symbols)
  if (!ids || !names) {
    ids = new Map(model.symbols.map((symbol) => [symbol.id, symbol]))
    names = new Map()
    for (const symbol of model.symbols) if (RELATED_KINDS.has(symbol.kind)) names.set(symbol.name, (names.get(symbol.name) ?? 0) + 1)
    symbolsById.set(model.symbols, ids)
    typeNameCounts.set(model.symbols, names)
  }
  const symbols = relatedApiTypes(owner, members, index, owner.parent ? ids.get(owner.parent) : undefined, { includeInternal: options.includeInternal })
  const inputs = symbols.map((symbol) => {
    const declarer = symbol.parent ? ids.get(symbol.parent) : undefined
    return {
      id: symbol.id, name: symbol.name, qualifiedName: qualifiedNameOf(symbol), shared: (names.get(symbol.name) ?? 0) > 1,
      label: (options.repeated.get(symbol.name) ?? 0) > 1 ? `${symbol.name} (${moduleOf(symbol)})` : symbol.name,
      owner: declarer && { id: declarer.id, name: declarer.name },
    }
  })
  const labels = relatedLabels(inputs, new Set([owner.id, ...(owner.parent ? [owner.parent] : [])]), options.language)
  return symbols.map((symbol, i) => ({
    name: labels[i]!, qualified: labels[i] !== inputs[i]!.label, identity: qualifiedNameOf(symbol), kind: nativeKind(symbol, options.language), href: hrefFor(symbol), symbol,
  }))
}

/** Describe unnamed native types without inventing a compilable declaration. */
export function anonymousDeclarationLabel(symbol: ApiSymbol): string {
  return symbol.type ? `${symbol.name}: ${symbol.type}` : `Anonymous ${symbol.kind}`
}
