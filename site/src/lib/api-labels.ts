import type { ApiSymbol, SymbolKind } from '@libtmux/api-model'

/** Native declaration words reuse the shared palette without changing source-model kinds. */
export const NATIVE_KINDS = {
  'lean-constructor': { label: 'constructor', plural: 'Constructors', mark: 'c', palette: 'function' },
  'lean-theorem': { label: 'theorem', plural: 'Theorems', mark: '⊢', palette: 'function' },
  'lean-instance': { label: 'instance', plural: 'Instances', mark: 'i', palette: 'constant' },
  'data-type': { label: 'data type', plural: 'Data types', mark: 'T', palette: 'typealias' },
  'data-constructor': { label: 'data constructor', plural: 'Data constructors', mark: 'c', palette: 'function' },
  'record-field': { label: 'record field', plural: 'Record fields', mark: 'r', palette: 'property' },
} as const

const nativeKindInfo = (kind: string) => Object.hasOwn(NATIVE_KINDS, kind) ? NATIVE_KINDS[kind as keyof typeof NATIVE_KINDS] : undefined

/**
 * A port's own word for a kind, modifier or context the shared reference names by a machine token.
 * The token stays the glossary's term id, so anchors and links do not move.
 */
const PORT_WORDS: Record<string, Record<string, string>> = {
  lean: { struct: 'structure', enum: 'inductive type', typealias: 'abbreviation', property: 'field', function: 'definition', package: 'Lake package' },
  erlang: { struct: 'record', typealias: 'type', abstract: 'callback', package: 'application' },
}
const portWord = (kind: string, port?: string) => port && Object.hasOwn(PORT_WORDS, port) && Object.hasOwn(PORT_WORDS[port]!, kind) ? PORT_WORDS[port]![kind] : undefined
export const kindLabel = (kind: string, port?: string) => portWord(kind, port) ?? nativeKindInfo(kind)?.label ?? kind
export const kindPalette = (kind: string) => nativeKindInfo(kind)?.palette ?? (kind === 'cmdlet' ? 'function' : kind)

/** Presentation of the qualified native declaration; identity and ownership remain in the model. */
export function nativeKind(symbol: Pick<ApiSymbol, 'kind' | 'signatures'>, language?: string): string {
  if (language === 'lean') {
    const kind = symbol.signatures[0]?.leanKind
    if (kind === 'theorem' || kind === 'instance' || kind === 'constructor') return `lean-${kind}`
  }
  if (language !== 'haskell') return symbol.kind
  if (symbol.kind === 'typealias' && symbol.signatures.some((signature) => /^(?:data|newtype)\b/.test(signature.raw ?? ''))) return 'data-type'
  if (symbol.kind === 'function' && symbol.signatures.some((signature) => signature.methodKind === 'constructor')) return 'data-constructor'
  return symbol.kind === 'property' ? 'record-field' : symbol.kind
}

/** Compact marks retain the documented kind, including module versus method. */
const KIND_MARKS: Record<SymbolKind, string> = {
  class: 'C', interface: 'I', struct: 'S', union: 'U', enum: 'E', trait: 'T',
  module: 'M', function: 'f', method: 'm', property: 'p', attribute: 'a',
  constant: 'k', typealias: 'A', exception: '!',
}

const PROTOCOL_MARKS: Record<string, string> = { tool: 't', prompt: 'P', resource: 'r', 'resource-template': 'R' }
// tmux names borrow the sigils people already type: a shell prompt for commands, `#` for formats.
// A workspace command and option take the tmux marks; a configuration key takes the colon that follows it in YAML.
const TMUX_MARKS: Record<string, string> = { command: '$', option: 'o', hook: 'h', format: '#', key: ':', section: '§' }
export const kindMark = (kind: string) => nativeKindInfo(kind)?.mark ?? KIND_MARKS[kindPalette(kind) as SymbolKind] ?? PROTOCOL_MARKS[kind] ?? TMUX_MARKS[kind]

/** Marks drawn at x-height; the rest stand at cap height. A badge lifts these to centre their ink. */
export const markHeight = (mark: string): 'x' | undefined => /^[acemnorsuvwxz:]$|^p$/.test(mark) ? 'x' : undefined

/**
 * How a mark's ink sits on its baseline, so a badge can centre it by font metrics:
 * `x` for a m o p r, `col` for the colon (x-height, no overshoot), `asc` for the ascenders f h k, `tee` for the short t, `cap` for the rest.
 */
export type MarkClass = 'x' | 'col' | 'asc' | 'tee' | 'cap'
export const markClass = (mark: string): MarkClass => mark === ':' ? 'col' : markHeight(mark) ?? (/^[fhk]$/.test(mark) ? 'asc' : mark === 't' ? 'tee' : 'cap')

/** A member written `Owner#member`, as a doc comment links Ruby and Java members. */
export const memberReference = /^(?:[\w$]+(?:\.[\w$]+)*)?#[^\s#]+(?:\([^#]*\))?$/

/** `label` with the `#` of a member reference as a part of its own, which the page can mark as the separator. */
export const labelParts = (label: string, qualified: boolean) => qualified ? label.split(/(#)/) : [label]

const namespaceSegments = new Intl.Segmenter('en', { granularity: 'grapheme' })
const FULL_NAMESPACE_LENGTH = 48

/** Keep ordinary namespaces readable; shorten only long paths, preserving their final segment and separators. */
export function abbreviateNamespace(namespace: string): string {
  if ([...namespaceSegments.segment(namespace)].length <= FULL_NAMESPACE_LENGTH) return namespace
  const parts = namespace.split(/(::|[./])/)
  return parts.map((part, index) => index % 2 === 0 && index < parts.length - 1
    ? namespaceSegments.segment(part)[Symbol.iterator]().next().value?.segment ?? '' : part).join('')
}

/**
 * A qualified name as its path and the declaration's own name: `libtmux::pane::Pane::send_keys` is
 * `libtmux::pane::Pane::` and `send_keys`. Clojure separates a namespace and var with `/`;
 * Elixir's trailing `/arity` belongs to the declaration's own name.
 * A Swift name ends in argument labels, `send(keys:)`, which belong to the name, so the search stops at the first `(`.
 */
export function splitQualifiedName(name: string): [path: string, leaf: string] {
  const last = [...name.split('(')[0]!.matchAll(/::|[.#:\\]|\/(?!\d+$)/g)].at(-1)
  const cut = last ? last.index + last[0].length : 0
  return cut < name.length ? [name.slice(0, cut), name.slice(cut)] : ['', name]
}

/**
 * Languages whose type names mean nothing without their module: Elixir writes a type as `name/arity` and calls
 * each module's main type `t`, so `t/0` outside its own module has to be `Snapshot.t/0`.
 */
const OWNER_BOUND_TYPES: ReadonlySet<string> = new Set(['elixir'])

/** What the related-types label rule needs to know about one entry. */
export interface RelatedLabelInput {
  id: string
  /** The label before this rule: the name, with the module of a top-level type whose name repeats. */
  label: string
  name: string
  /** The source-qualified spelling the page's own heading and title use. */
  qualifiedName: string
  /** The declaration this one is a member of. */
  owner?: { id: string; name: string }
  /** More than one type in the port has this name. */
  shared: boolean
}

/**
 * `Owner.name` or `Owner::name`: the owner's name and the separator the language's qualified name puts before the entry.
 * An entry with no owner, or whose qualified name does not end in `owner.name`, is spelled in full.
 */
export function ownerQualifiedName({ name, qualifiedName, owner }: RelatedLabelInput): string {
  const head = qualifiedName.endsWith(name) ? qualifiedName.slice(0, qualifiedName.length - name.length) : undefined
  const separator = head?.match(/[^\w$]+$/)?.[0]
  if (!owner || !head || !separator || !head.slice(0, head.length - separator.length).endsWith(owner.name)) return qualifiedName
  return `${owner.name}${separator}${name}`
}

/**
 * The visible labels of one page's related types, in order.
 *
 * A bare name stands when it is unambiguous and the page's own subject owns it. An entry another declaration owns takes
 * that owner when the language binds a type's name to its module, or when more than one type in the port carries the
 * name. Entries that still share a label then take their owner, and last their full name, so no two read alike.
 * Every other label is left as it was.
 *
 * `home` holds the ids of the page's subject and of what contains it; an entry that is one of them, or that one declares,
 * is at home.
 */
export function relatedLabels(inputs: readonly RelatedLabelInput[], home: ReadonlySet<string>, language?: string): string[] {
  const bound = language !== undefined && OWNER_BOUND_TYPES.has(language)
  const atHome = (input: RelatedLabelInput) => home.has(input.id) || (input.owner !== undefined && home.has(input.owner.id))
  const labels = inputs.map((input) => input.owner && !atHome(input) && (bound || input.shared) ? ownerQualifiedName(input) : input.label)
  for (const spell of [ownerQualifiedName, (input: RelatedLabelInput) => input.qualifiedName]) {
    const counts = new Map<string, number>()
    for (const label of labels) counts.set(label, (counts.get(label) ?? 0) + 1)
    for (const [i, input] of inputs.entries()) if ((counts.get(labels[i]!) ?? 0) > 1) labels[i] = spell(input)
  }
  return labels
}
