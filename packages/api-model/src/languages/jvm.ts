import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Node } from 'web-tree-sitter'
import { markOverload } from '../overloads.ts'
import { parserFor } from '../parser.ts'
import { parseMarkdownDocFull } from '../doc/markdown.ts'
import type { ApiModel, ApiSymbol, Param, Signature, SymbolKind, TypeParameter } from '../model.ts'
import { parseTypeParameters, splitTopLevel, withTypeParameterDocs } from '../type-params.ts'

type Language = 'kotlin' | 'scala'
const childrenOf = (node: Node): Node[] => node.namedChildren.filter((child): child is Node => child !== null)
const named = (node: Node, ...types: string[]) => childrenOf(node).find((child) => types.includes(child.type))
const compact = (text: string) => text.replace(/\s+/g, ' ').trim()
const field = (node: Node, name: string) => node.childForFieldName(name)
const visible = (node: Node) => {
  const modifiers = named(node, 'modifiers')
  const access = named(node, 'access_modifier')
  const name = field(node, 'name')
  // Scala places a private constructor's access after the public class name.
  const declarationAccess = access && (!name || access.startIndex < name.startIndex) ? access.text : ''
  return !/\b(private|internal|protected)\b/.test(modifiers?.text ?? declarationAccess)
}

/** Public declarations only: method bodies and private containers never become API pages. */
function declarations(node: Node, language: Language): Node[] {
  const types = language === 'kotlin'
    ? /^(class_declaration|object_declaration|companion_object|function_declaration|property_declaration|type_alias|secondary_constructor|enum_entry)$/
    : /^(class_definition|trait_definition|object_definition|enum_definition|type_definition|function_definition|function_declaration|val_definition|var_definition|given_definition|extension_definition|export_declaration|simple_enum_case|full_enum_case)$/
  return childrenOf(node).flatMap((child) => child.type === 'enum_case_definitions'
    ? declarations(child, language) : types.test(child.type) ? [child] : [])
}

function documentation(node: Node, language: Language, signature: Signature, comments: Node[], source: string) {
  // A grammar can attach a trailing comment to the preceding expression's
  // body. Source adjacency, rather than sibling ownership, binds the comment.
  const before = comments.findLast((comment) => comment.endIndex <= node.startIndex)
  if (!before || node.startPosition.row > before.endPosition.row + 1 ||
      source.slice(before.endIndex, node.startIndex).trim()) return undefined
  const raw = before.text.slice(3, -2).split('\n').map((line) => line.replace(/^\s*\* ?/, '')).join('\n').trim()
  // Keep native links intact; the inline tokenizer must distinguish them
  // from generic brackets inside code such as `Execution[F]`.
  const parsed = parseMarkdownDocFull(raw, language)
  for (const param of signature.params) param.doc = parsed.params.get(param.name)
  // KDoc documents a type parameter with `@param T`, Scaladoc with `@tparam T`.
  if (signature.typeParameters) {
    const named = new Map(parsed.typeParams)
    for (const parameter of signature.typeParameters) {
      const text = named.get(parameter.name) ?? (language === 'kotlin' && !signature.params.some((param) => param.name === parameter.name)
        ? parsed.params.get(parameter.name) : undefined)
      if (text) named.set(parameter.name, text)
    }
    signature.typeParameters = withTypeParameterDocs(signature.typeParameters, named)
  }
  if (parsed.returnsDoc) signature.returnsDoc = parsed.returnsDoc
  if (parsed.raises.length) signature.raises = parsed.raises
  return parsed.doc
}

function parameters(node: Node, language: Language, firstGroupOnly = false): Param[] {
  const groups = node.type === 'primary_constructor' ? [node] : childrenOf(node).filter((child) => language === 'kotlin'
    ? ['function_value_parameters', 'class_parameters'].includes(child.type)
    : ['parameters', 'class_parameters'].includes(child.type))
  return (firstGroupOnly ? groups.slice(0, 1) : groups).flatMap((group) => childrenOf(group)
    .filter((param) => /^(parameter|class_parameter)$/.test(param.type))
    .map((param): Param => {
      const name = field(param, 'name') ?? named(param, 'simple_identifier', 'identifier')
      const type = field(param, 'type') ?? param.children.find((child, index, all) => all[index - 1]?.type === ':')
      const value = field(param, 'default_value') ?? field(param, 'value') ??
        param.children.find((child, index, all) => all[index - 1]?.type === '=') ??
        (param.nextSibling?.type === '=' ? param.nextSibling.nextSibling : undefined)
      if (!name || !type) throw new Error(`Unparsed ${language} parameter: ${param.text}`)
      return {
        name: name.text,
        type: compact(type.text),
        ...(value ? { default: compact(value.text) } : {}),
        ...(/\bvararg\b/.test(param.text) ? { variadic: 'positional' as const } : {}),
      }
    }))
}

/** Bound names only: nested arguments such as the `_` in `F[_]` are not binders. */
function typeParameters(node: Node, language: Language): string[] {
  const group = named(node, 'type_parameters')
  return group ? childrenOf(group).flatMap((param) => {
    const name = language === 'kotlin' ? named(param, 'type_identifier')
      : param.type === 'identifier' ? param : /^(co|contra)variant_type_parameter$/.test(param.type) ? field(param, 'name') : undefined
    return name ? [name.text] : []
  }) : []
}

/**
 * The same list with its bounds and variance: `[F[_], +A <: Other]` or
 * `<in T : Comparable<T>, reified Q>`, plus a Kotlin `where` clause, whose
 * bounds belong to the parameter they restrict.
 */
function typeParameterDetails(node: Node, language: Language): TypeParameter[] {
  const group = named(node, 'type_parameters')
  if (!group) return []
  const parameters = parseTypeParameters(language, splitTopLevel(group.text.trim().replace(/^[<[]|[>\]]$/g, ''), ','))
  const where = new Map<string, string[]>()
  for (const constraint of childrenOf(named(node, 'type_constraints') ?? node).filter((child) => child.type === 'type_constraint')) {
    const [target, ...bound] = compact(constraint.text).split(/\s*:\s*/)
    if (target && bound.length) where.set(target, [...where.get(target) ?? [], bound.join(': ')])
  }
  return parameters.map((parameter) => where.has(parameter.name)
    ? { ...parameter, bound: [parameter.bound, ...where.get(parameter.name)!].filter(Boolean).join(', ') } : parameter)
}

function upperBounds(node: Node): string[] {
  const types = (type: Node): string[] => type.type === 'infix_type' && field(type, 'operator')?.text === '&'
    ? [field(type, 'left'), field(type, 'right')].flatMap((part) => part ? types(part) : []) : [compact(type.text)]
  return childrenOf(node).filter((child) => child.type === 'upper_bound')
    .flatMap((bound) => { const type = field(bound, 'type'); return type ? types(type) : [] })
}

/** Extract handwritten declarations and generated extensions in one symbol table. */
export async function extractJvm(port: Language, roots: string[], revision?: string): Promise<ApiModel> {
  const parser = await parserFor(port)
  const symbols = new Map<string, ApiSymbol>()
  const extensions: ApiSymbol[] = []
  const exports: { parent: string; target: string; names?: string[] }[] = []
  const packageExports: { namespace: string; target: string; names: Map<string, string> }[] = []
  const files: string[] = []
  const collect = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) collect(path)
      else if (path.endsWith(port === 'kotlin' ? '.kt' : '.scala')) files.push(path)
    }
  }
  roots.forEach(collect)
  if (!files.length) throw new Error(`No ${port} public sources in ${roots.join(', ')}`)

  const emit = (symbol: ApiSymbol) => {
    const previous = symbols.get(symbol.id)
    if (!previous) { symbols.set(symbol.id, symbol); return }
    const pair = (a: SymbolKind, b: SymbolKind) =>
      (previous.kind === a && symbol.kind === b) || (previous.kind === b && symbol.kind === a)
    const scalaAliasVal = port === 'scala' && pair('typealias', 'property')
    const scalaFieldMethod = port === 'scala' && pair('property', 'method')
    const companion = previous.kind === 'module' || symbol.kind === 'module' || scalaAliasVal || scalaFieldMethod
    if (companion) {
      // A Scala opaque type and its companion, a re-exported `type` alias and
      // its companion `val`, or a companion query-field `val` and instance
      // extension `def` of the same name share one reference page.
      if (scalaAliasVal || scalaFieldMethod) {
        if (previous.kind === 'property') {
          previous.kind = symbol.kind
          previous.imports = symbol.imports
        }
      } else if (previous.kind === 'module' && symbol.kind !== 'module') {
        previous.kind = symbol.kind
        previous.imports = symbol.imports
      }
    } else if (previous.kind !== symbol.kind) {
      throw new Error(`Conflicting ${port} declarations for ${symbol.id}`)
    }
    previous.signatures.push(...symbol.signatures)
    if (!companion) markOverload(previous)
    previous.extends ??= symbol.extends
    previous.modifiers = [...new Set([...previous.modifiers, ...symbol.modifiers])]
    previous.doc ??= symbol.doc
  }

  try {
    for (const file of files.sort()) {
      const source = readFileSync(file, 'utf8')
      const tree = parser.parse(source)
      if (!tree) throw new Error(`Cannot parse ${file}`)
      try {
        const root = tree.rootNode
        const comments: Node[] = []
        const collectComments = (node: Node): void => {
          if (/comment/.test(node.type) && node.text.startsWith('/**')) comments.push(node)
          else for (const child of childrenOf(node)) collectComments(child)
        }
        collectComments(root)
        const packageNode = named(root, 'package_header', 'package_clause')
        const namespace = packageNode && (field(packageNode, 'name') ?? named(packageNode, 'identifier'))?.text
        if (!namespace || /[{};]/.test(namespace)) throw new Error(`Unsupported ${port} package in ${file}`)
        const imports = new Map<string, string>()
        for (const match of source.matchAll(/^import\s+([\w.]+)(?:\s+as\s+(\w+))?\s*$/gm)) {
          imports.set(match[2] ?? match[1].split('.').at(-1)!, match[1])
        }
        for (const match of source.matchAll(/^import\s+([\w.]+)\.\{([^{}]+)\}/gm)) {
          for (const entry of match[2].split(',')) {
            const [name, alias] = entry.trim().split(/\s+(?:=>|as)\s+/)
            if (/^\w+$/.test(name) && (!alias || /^\w+$/.test(alias))) imports.set(alias ?? name, `${match[1]}.${name}`)
          }
        }
        const receiverId = (type: string) => {
          const bare = type.replace(/[<[].*$/, '').trim()
          const [head, ...rest] = bare.split('.')
          return [imports.get(head) ?? `${namespace}.${head}`, ...rest].join('.')
        }
        const checkSyntax = (node: Node): void => {
          // Kotlin's bundled grammar rejects the soft keyword `open()` in
          // an internal implementation. A private subtree cannot contribute
          // declarations. Every error in public syntax still stops extraction.
          if (!visible(node)) return
          if (node.isError || node.isMissing) throw new Error(`${file}:${node.startPosition.row + 1}: unparsed public ${port} syntax: ${node.text}`)
          for (const child of childrenOf(node)) if (child.hasError || child.isError || child.isMissing) checkSyntax(child)
        }
        checkSyntax(root)

        const walk = (body: Node, parent?: string, receiver?: string, extensionHeader?: string,
          extensionTypes: string[] = [], extensionReceiver?: Param, extensionDetails: TypeParameter[] = []): void => {
          for (const node of declarations(body, port)) {
            if (!visible(node)) continue
            if (node.type === 'export_declaration') {
              const path = childrenOf(node).filter((child) => child.type === 'identifier').map((child) => child.text)
              const wildcard = Boolean(named(node, 'namespace_wildcard'))
              const selectors = named(node, 'namespace_selectors')
              const resolveTarget = (segments: string[]) => {
                const [head, ...rest] = segments
                if (imports.has(head!)) return [imports.get(head!)!, ...rest].join('.')
                return segments.length === 1 ? `${namespace}.${head}` : segments.join('.')
              }
              if (!parent) {
                // A package re-export adds a name, not a page: the symbol keeps
                // the page of the module that defines it. `*` stands for every
                // name the selectors leave out, and `_` hides one.
                if (wildcard && path.length >= 1) {
                  packageExports.push({ namespace, target: resolveTarget(path), names: new Map([['*', '*']]) })
                } else if (selectors && path.length >= 1) {
                  const names = childrenOf(selectors).map((child): [string, string] =>
                    [field(child, 'name')?.text ?? child.text, field(child, 'alias')?.text ?? child.text])
                  packageExports.push({ namespace, target: resolveTarget(path), names: new Map(names) })
                } else if (!wildcard && !selectors && path.length >= 2) {
                  packageExports.push({ namespace, target: resolveTarget(path.slice(0, -1)), names: new Map([[path.at(-1)!, path.at(-1)!]]) })
                } else {
                  throw new Error(`Unsupported Scala export: ${node.text}`)
                }
                continue
              }
              if (wildcard && path.length >= 1) {
                exports.push({ parent, target: resolveTarget(path) })
              } else if (selectors && path.length >= 1) {
                const names = childrenOf(selectors).map((child) =>
                  child.type === 'identifier' ? child.text : (field(child, 'name') ?? named(child, 'identifier'))?.text ?? child.text
                )
                exports.push({ parent, target: resolveTarget(path), names })
              } else if (!wildcard && !selectors && path.length >= 2) {
                exports.push({ parent, target: resolveTarget(path.slice(0, -1)), names: [path.at(-1)!] })
              } else {
                throw new Error(`Unsupported Scala export: ${node.text}`)
              }
              continue
            }
            if (node.type === 'extension_definition') {
              const params = parameters(node, port, true)
              if (params.length !== 1 || !params[0].type) throw new Error(`Unsupported extension receiver: ${node.text}`)
              const end = Math.max(...childrenOf(node).filter((child) => ['parameters', 'type_parameters'].includes(child.type)).map((child) => child.endIndex))
              const header = node.text.slice(0, end - node.startIndex).trim()
              walk(node, parent, receiverId(params[0].type), header, typeParameters(node, port), params[0], typeParameterDetails(node, port))
              continue
            }
            const variable = named(node, 'variable_declaration')
            const nameNode = field(node, 'name') ?? (variable && named(variable, 'simple_identifier')) ?? named(node, 'simple_identifier', 'type_identifier', 'identifier')
            const name = nameNode?.text ?? (node.type === 'companion_object' ? 'Companion'
              : node.type === 'given_definition' ? `given_${field(node, 'return_type')?.text.replace(/\W+/g, '_').replace(/_$/, '')}` : undefined)
            if (!name) throw new Error(`Unnamed public ${port} declaration in ${file}:${node.startPosition.row + 1}: ${node.type}`)
            const container = /^(class_declaration|object_declaration|companion_object|class_definition|trait_definition|object_definition|enum_definition)$/.test(node.type)
            const kind: SymbolKind = /^(object_|companion_)/.test(node.type) ? 'module'
              : /enum/.test(node.type) ? (container ? 'enum' : 'constant')
              : /trait/.test(node.type) ? 'trait'
              : container ? (node.children.some((child) => child?.type === 'interface') ? 'interface' : 'class')
              : /type_(alias|definition)/.test(node.type) ? 'typealias'
              : /function/.test(node.type) ? (parent || receiver ? 'method' : 'function')
              : /given/.test(node.type) ? 'constant' : 'property'
            let owner = parent
            let ownReceiver = receiver
            let receiverParam = extensionReceiver
            // Kotlin extensions put their receiver before the member name.
            if (port === 'kotlin' && !container && nameNode) {
              const receiverNode = childrenOf(node).find((child) => /^(user_type|nullable_type|receiver_type)$/.test(child.type) && child.endIndex < nameNode.startIndex)
              if (receiverNode) {
                ownReceiver = receiverId(receiverNode.text)
                receiverParam = { name: 'this', type: compact(receiverNode.text) }
              }
            }
            if (ownReceiver) owner = ownReceiver
            const id = `${owner ?? namespace}.${name}`
            const block = field(node, 'body') ?? named(node, 'class_body', 'enum_class_body', 'function_body', 'template_body', 'enum_body', 'getter')
            const equal = node.children.find((child) => child?.type === '=')
            const end = kind === 'typealias' ? node.endIndex : Math.min(block?.startIndex ?? node.endIndex, equal?.startIndex ?? node.endIndex)
            let raw = source.slice(node.startIndex, end).trim()
            const constructor = named(node, 'primary_constructor')
            const scalaConstructorAccess = port === 'scala' && container ? named(node, 'access_modifier') : undefined
            const privateConstructor = constructor && !visible(constructor) ||
              scalaConstructorAccess && /\b(private|protected)\b/.test(scalaConstructorAccess.text)
            if (constructor && !visible(constructor)) {
              raw = (source.slice(node.startIndex, constructor.startIndex) + source.slice(constructor.endIndex, end)).trim()
            }
            if (scalaConstructorAccess && privateConstructor) {
              const last = childrenOf(node).filter((child) => child.type === 'class_parameters').at(-1)
              raw = (source.slice(node.startIndex, scalaConstructorAccess.startIndex) +
                source.slice(last?.endIndex ?? scalaConstructorAccess.endIndex, end)).trim()
            }
            const returns = field(node, 'return_type') ?? (variable && variable.children.find((child, i, all) => all[i - 1]?.type === ':')) ??
              node.children.find((child, i, all) => all[i - 1]?.type === ':')
            const signature: Signature = {
              raw: extensionHeader ? `${extensionHeader}\n${raw}` : raw,
              params: parameters(constructor ?? node, port),
              ...(returns ? { returns: compact(returns.text) } : {}),
              ...(receiverParam ? { receiver: receiverParam } : {}),
            }
            const generics = [...new Set([...extensionTypes, ...typeParameters(node, port)])]
            if (generics.length) signature.typeParams = generics
            const details = [...extensionDetails, ...typeParameterDetails(node, port)]
              .filter((parameter, at, all) => all.findIndex((entry) => entry.name === parameter.name) === at)
            if (details.length) signature.typeParameters = details
            // A private constructor is not a public callable signature.
            if (privateConstructor) signature.params = []
            const symbol: ApiSymbol = {
              id, name, kind: ownReceiver && kind === 'function' ? 'method' : kind,
              parent: owner, signatures: [signature], imports: Object.fromEntries(imports),
              modifiers: /\bsuspend\b/.test(named(node, 'modifiers')?.text ?? '') ? ['async'] : [],
              doc: documentation(node, port, signature, comments, source), source: { file, line: node.startPosition.row + 1 },
            }
            if (port === 'scala' && kind === 'typealias') {
              const bounds = upperBounds(node)
              if (bounds.length) symbol.extends = bounds
              if (named(node, 'opaque_modifier')) symbol.modifiers.push('opaque')
            }
            if (ownReceiver) extensions.push(symbol)
            else emit(symbol)
            if (container) {
              if (port === 'scala') {
                for (const group of childrenOf(node).filter((child) => child.type === 'class_parameters')) {
                  for (const prop of childrenOf(group).filter((child) => child.type === 'class_parameter')) {
                    if (!visible(prop) || !/\b(?:val|var)\b/.test(prop.text)) continue
                    const propName = field(prop, 'name')?.text
                    const propType = field(prop, 'type')?.text
                    if (!propName || !propType) throw new Error(`Unparsed public Scala property: ${prop.text}`)
                    emit({ id: `${id}.${propName}`, name: propName, kind: 'property', parent: id,
                      imports: Object.fromEntries(imports), modifiers: [],
                      signatures: [{ raw: prop.text, params: [], returns: propType }],
                      source: { file, line: prop.startPosition.row + 1 } })
                  }
                }
              }
              if (constructor) {
                for (const prop of childrenOf(constructor).filter((child) => child.type === 'class_parameter')) {
                  if (!visible(prop) || !named(prop, 'binding_pattern_kind')) continue
                  const propName = named(prop, 'simple_identifier')?.text
                  if (!propName) throw new Error(`Unnamed constructor property: ${prop.text}`)
                  emit({ id: `${id}.${propName}`, name: propName, kind: 'property', parent: id,
                    modifiers: [], signatures: [{ raw: prop.text, params: [] }],
                    source: { file, line: prop.startPosition.row + 1 } })
                }
              }
              if (block) walk(block, id)
            }
          }
        }
        walk(root)
      } finally { tree.delete() }
    }
    for (const entry of exports) {
      const members = [...symbols.values()].filter(
        (symbol) => symbol.parent === entry.target && (!entry.names || entry.names.includes(symbol.name))
      )
      if (!members.length) throw new Error(`Scala export target has no public members: ${entry.target}`)
      for (const member of members) {
        emit({ ...structuredClone(member), id: `${entry.parent}.${member.name}`,
          parent: entry.parent, exportedFrom: member.id })
      }
    }
    for (const extension of extensions) {
      // Extensions of a foreign standard-library type remain public functions.
      // Their written receiver stays in the signature; inventing an owner
      // would create broken breadcrumbs and an empty reference destination.
      if (extension.parent && !symbols.has(extension.parent)) {
        extension.parent = undefined
        if (extension.kind === 'method') extension.kind = 'function'
      }
      emit(extension)
    }
    for (const symbol of symbols.values()) {
      // A class and its companion share member ids, so an exported member could
      // be either one's. Only a type takes the exported name.
      if (!/^(class|trait|enum|typealias|module)$/.test(symbol.kind)) continue
      const names = packageExports.flatMap(({ namespace, target, names }) => {
        if (symbol.id !== `${target}.${symbol.name}`) return []
        const name = names.get(symbol.name) ?? (names.has('*') ? symbol.name : '_')
        return name === '_' ? [] : [`${namespace}.${name}`]
      })
      if (names.length) symbol.exportedAs = names
    }
    return { port, revision, extractor: `@libtmux/api-model (${port} syntax)`, symbols: [...symbols.values()] }
  } finally { parser.delete() }
}
