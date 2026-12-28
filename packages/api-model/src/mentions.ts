import { fromMarkdown } from 'mdast-util-from-markdown'
import type { ApiModel, ApiProduct } from './model.ts'
import { decideMention, isLikelyReference, looksLikeApiMention, notApiReason, portFromSentence } from './prose.ts'
import { notASymbol, type Resolver } from './resolver.ts'
export { looksLikeApiMention } from './prose.ts'

/** One code span found in a port-labelled table row. */
export interface TableMention {
  port: string
  text: string
  /** 1-based line in the source, for reporting. */
  line: number
}

/**
 * Read the port-labelled tables out of a Markdown document.
 *
 * The estate's prose compares the same operation across ports in a table whose
 * first column names the language — `| Python | \`server.sessions\` | …`. That
 * is the structure `rehype-api-links` reads from the rendered tree, and this
 * reads the same structure from the source, so a mention index can be built
 * before anything renders.
 *
 * Pipe tables only. A cell's code spans are its backticked runs; anything else
 * in the cell is prose.
 */
/**
 * Split a pipe-table row into cells.
 *
 * Scanned rather than matched with a regex, because a pipe inside a code span
 * is content: `str | None` is one type annotation, and a lookahead clever
 * enough to know that is a lookahead nobody can read. Tracking backtick state
 * across the line is both shorter and right.
 */
function splitRow(line: string): string[] {
  const cells: string[] = []
  let cell = ''
  let inCode = false
  for (const ch of line.replace(/^\|/, '').replace(/\|$/, '')) {
    if (ch === '`') inCode = !inCode
    if (ch === '|' && !inCode) {
      cells.push(cell.trim())
      cell = ''
      continue
    }
    cell += ch
  }
  cells.push(cell.trim())
  return cells
}

export function tableMentions(
  markdown: string,
  portByLabel: Record<string, string>,
): TableMention[] {
  const out: TableMention[] = []
  const lines = markdown.split('\n')

  for (const [i, line] of lines.entries()) {
    if (!line.trimStart().startsWith('|')) continue
    const cells = splitRow(line.trim())
    if (cells.length < 2) continue

    const port = portByLabel[cells[0]]
    if (!port) continue

    for (const cell of cells.slice(1)) {
      for (const m of cell.matchAll(/`([^`]+)`/g)) {
        const text = m[1].trim()
        if (text && looksLikeApiMention(text, port)) out.push({ port, text, line: i + 1 })
      }
    }
  }
  return out
}

export interface ProseMention {
  text: string
  port?: string
  before: string
  linked?: boolean
  /** Authored destination; a linked label must not be resolved by name again. */
  href?: string
  /** 1-based source line. */
  line: number
  /** Source offsets including the code span's delimiters. */
  start: number
  end: number
  /** Whether the page's key rule renders this span as a key cap. */
  key?: boolean
}

/** One child of an inline container, as the site's key rule reads it. */
export type InlineItem = { type: 'text'; value: string } | { type: 'code'; value: string } | { type: 'other' }

/** Which code spans among one container's children the page renders as key caps. */
export type KeysInProse = (items: InlineItem[]) => boolean[]

const FENCE_PORT: Record<string, string> = {
  python: 'py', py: 'py', typescript: 'ts', ts: 'ts', javascript: 'ts', js: 'ts',
  rust: 'rs', rs: 'rs', go: 'go', java: 'java', csharp: 'csharp', cs: 'csharp',
  cpp: 'cxx', 'c++': 'cxx', swift: 'swift',
  powershell: 'powershell', pwsh: 'powershell', ps1: 'powershell', julia: 'julia',
  elixir: 'elixir', ex: 'elixir', exs: 'elixir',
  perl: 'perl', pl: 'perl', pm: 'perl',
  lisp: 'lisp', 'common-lisp': 'lisp',
  raku: 'raku',
  php: 'php',
}

/** A symbol that a link on a page names. */
export interface LinkedOwner {
  port: string
  symbol: string
}

/**
 * The owners that links earlier on one page gave a name, so the same name
 * written bare later keeps it.
 *
 * A name is kept apart by the port section its link was written in: a link in
 * the C# section says nothing about the same word in the PowerShell section of
 * a shared page. A name that earlier links gave two different owners stays
 * unresolved, because the page has not said which one a bare use means.
 */
export class LinkedOwners {
  private readonly owners = new Map<string, Map<string, LinkedOwner>>()

  private static key(port: string | undefined, text: string): string {
    return `${port ?? ''}\0${text}`
  }

  /** Record the owner that a link in `port`'s text gave `text`. */
  link(port: string | undefined, text: string, owner: LinkedOwner): void {
    const key = LinkedOwners.key(port, text)
    const owners = this.owners.get(key) ?? new Map<string, LinkedOwner>()
    owners.set(`${owner.port}\0${owner.symbol}`, owner)
    this.owners.set(key, owners)
  }

  /** The one owner earlier links in `port`'s text gave `text`, or undefined when there is none or there are several. */
  recur(port: string | undefined, text: string): LinkedOwner | undefined {
    const owners = this.owners.get(LinkedOwners.key(port, text))
    return owners?.size === 1 ? [...owners.values()][0] : undefined
  }
}

/** A code span that looks like API and names nothing the page's port defines. */
export interface DanglingMention {
  port: string
  text: string
  page: string
  line: number
  why: string
}

export interface PageMentionsInput {
  /** The page's Markdown after its port regions are selected. */
  body: string
  portAt?: (offset: number) => string | undefined
  portByLabel: Record<string, string>
  /** The page's route, carried into each unresolved row. */
  page: string
  /** The port a page under `ports/<slug>/` belongs to; a shared page has none. */
  authoredPort?: string
  /** Prose about tmux itself, where only an authored link is a mention. */
  nativeTmux: boolean
  product?: ApiProduct
  resolver: Resolver
  models: Record<string, ApiModel>
  /** The symbol an authored destination names, if it names one. */
  authoredTarget: (href: string | undefined) => LinkedOwner | undefined
  /** The site's key rule. A bare span it renders as a key cap is not linked, so it names no symbol. */
  keysInProse?: KeysInProse
}

/**
 * Whether a bare member name is a member of the one qualified type that an earlier span in its paragraph names.
 *
 * `The exception carries `ActualVersion` and `Command`` follows a paragraph that names
 * `LibTmux.TmuxUnsupportedOnReleaseException`; `Command` alone belongs to many types, but only that one
 * type named there has it. Two types with the member leave the name unresolved.
 */
function ownedByPrecedingType(text: string, before: string, port: string, resolver: Resolver, product: ApiProduct | undefined): boolean {
  if (!/^[A-Za-z_]\w*$/.test(text)) return false
  const types = new Set([...before.matchAll(/`([A-Z]\w*(?:\.\w+)+)`/g)].map((match) => match[1]!))
  const owned = [...types].filter((type) => {
    const res = resolver.resolve(port, `${type}.${text}`, product)
    return res.how === 'federated' || 'symbol' in res
  })
  return owned.length === 1
}

/**
 * The symbols one page mentions, and the spans in it that look like API but resolve to nothing.
 *
 * A link names its own symbol. A bare span that renders as a key cap names none: the page does not
 * link it. Any other bare span is resolved by `decideMention`, and when that leaves it
 * unresolved it takes the owner an earlier link in the same port section of the page gave the same
 * text. `targets` repeats a symbol once for each mention; counting a symbol once per page is the
 * caller's.
 */
export function pageMentions(input: PageMentionsInput): { targets: LinkedOwner[]; dangling: DanglingMention[] } {
  const { page, authoredPort, nativeTmux, product, resolver, models } = input
  const targets: LinkedOwner[] = []
  const dangling: DanglingMention[] = []
  const linkedHere = new LinkedOwners()
  for (const { port: contextPort, text, line, before, linked, href, key } of proseMentions(input.body, input.portByLabel, input.portAt, input.keysInProse)) {
    const pagePort = authoredPort ?? contextPort
    const effectivePort = portFromSentence(before) ?? pagePort
    if (!linked && (nativeTmux || key)) continue
    if (notASymbol(text, effectivePort)) continue
    let target: LinkedOwner | undefined
    if (linked) {
      target = input.authoredTarget(href)
      if (target) linkedHere.link(contextPort, text, target)
    } else {
      const decision = decideMention(text, { pagePort, product, before }, resolver, models)
      if (decision.kind !== 'link') {
        const authored = decision.kind === 'unresolved' ? linkedHere.recur(contextPort, text) : undefined
        if (!authored && decision.kind === 'unresolved' && pagePort && ownedByPrecedingType(text, before, pagePort, resolver, product)) continue
        if (!authored) {
          if (decision.kind === 'unresolved' && effectivePort && isLikelyReference(text) && !notApiReason(text, effectivePort)) {
            dangling.push({ port: effectivePort, text, page, line, why: decision.why })
          }
          continue
        }
        target = authored
      } else {
        const res = resolver.resolve(decision.port, text, product)
        if ('symbol' in res) target = { port: decision.port, symbol: res.symbol.id }
      }
    }
    if (target) targets.push(target)
  }
  return { targets, dangling }
}

/**
 * Inline references in prose, including port sections, tables, and existing links.
 *
 * Given the site's key rule, a span gets `key` when the rule renders it as a key cap. The rule reads
 * each container's children as the renderer does, with a link around a lone code span read as that span.
 */
export function proseMentions(markdown: string, portByLabel: Record<string, string>, portAt?: (offset: number) => string | undefined, keysInProse?: KeysInProse): ProseMention[] {
  const out: ProseMention[] = []
  const lines = markdown.split('\n')
  const context: { port?: string; before: string; heading?: boolean }[] = []
  // Keep offsets stable when frontmatter and examples are masked.
  const bodyLines = lines.map((line) => ' '.repeat(line.length))
  const sections: { depth: number; port?: string }[] = []
  let fence: string | undefined
  let fencePort: string | undefined
  let paragraph = ''
  let frontmatter = false

  for (const [i, line] of lines.entries()) {
    if (i === 0 && line.trim() === '---') { frontmatter = true; continue }
    if (frontmatter) {
      if (line.trim() === '---') frontmatter = false
      continue
    }
    const boundary = /^\s{0,3}(`{3,}|~{3,})\s*([\w+-]*)/.exec(line)
    if (fence) {
      if (boundary && boundary[1][0] === fence[0] && boundary[1].length >= fence.length) fence = undefined
      continue
    }
    if (boundary) {
      fence = boundary[1]
      fencePort = FENCE_PORT[boundary[2].toLowerCase()]
      paragraph = ''
      continue
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (heading) {
      const depth = heading[1].length
      while (sections.length && sections.at(-1)!.depth >= depth) sections.pop()
      const port = portByLabel[heading[2]] ?? sections.at(-1)?.port
      sections.push({ depth, port })
      // A task heading can link its API explicitly. Keep the Markdown parser
      // responsible for the link target, including reference definitions.
      context[i] = { port, before: '', heading: true }
      bodyLines[i] = line
      fencePort = undefined
      paragraph = ''
      continue
    }
    if (!line.trim()) { paragraph = ''; continue }
    const row = line.trim().startsWith('|') ? splitRow(line.trim()) : undefined
    const port = (row && portByLabel[row[0]]) ?? fencePort ?? sections.at(-1)?.port
    context[i] = { port, before: paragraph }
    bodyLines[i] = line
    paragraph = row ? '' : `${paragraph}${line}\n`
  }

  const body = bodyLines.join('\n')
  interface MarkdownNode {
    type: string
    value?: string
    identifier?: string
    url?: string
    children?: MarkdownNode[]
    position?: { start: { offset?: number }; end: { offset?: number } }
  }
  const tree = fromMarkdown(body)
  const definitions = new Map<string, string>()
  const collectDefinitions = (node: MarkdownNode) => {
    if (node.type === 'definition' && node.identifier && node.url !== undefined) {
      const id = node.identifier.toLowerCase()
      if (!definitions.has(id)) definitions.set(id, node.url)
    }
    node.children?.forEach(collectDefinitions)
  }
  collectDefinitions(tree)
  const spans: { text: string; start: number; end: number; href?: string; key?: boolean }[] = []
  const keys = new Set<MarkdownNode>()
  const codeOf = (node: MarkdownNode): MarkdownNode | undefined => node.type === 'inlineCode' ? node
    : (node.type === 'link' || node.type === 'linkReference') && node.children?.length === 1 ? codeOf(node.children[0]!) : undefined
  const markKeys = (children: MarkdownNode[]) => {
    const flags = keysInProse!(children.map((child): InlineItem => {
      if (child.type === 'text') return { type: 'text', value: child.value ?? '' }
      const code = codeOf(child)
      return code ? { type: 'code', value: (code.value ?? '').trim() } : { type: 'other' }
    }))
    children.forEach((child, index) => { if (flags[index]) keys.add(codeOf(child)!) })
  }
  const collectSpans = (node: MarkdownNode, href?: string) => {
    if (node.type === 'image' || node.type === 'imageReference') return
    if (node.type === 'link') href = node.url
    if (node.type === 'linkReference') href = definitions.get(node.identifier!.toLowerCase())
    const start = node.position?.start.offset
    const end = node.position?.end.offset
    if (node.type === 'inlineCode' && start !== undefined && end !== undefined) {
      spans.push({ text: node.value!, start, end, ...(href !== undefined ? { href } : {}), ...(keys.has(node) ? { key: true } : {}) })
    }
    if (keysInProse && node.children) markKeys(node.children)
    node.children?.forEach((child) => collectSpans(child, href))
  }
  collectSpans(tree)
  for (const span of spans) {
    const text = span.text.replace(/\n/g, ' ').trim()
    if (!text) continue
    const beforeMatch = body.slice(0, span.start)
    const line = beforeMatch.split('\n').length
    const ctx = context[line - 1]
    if (!ctx || (ctx.heading && span.href === undefined)) continue
    const before = ctx.before + beforeMatch.slice(beforeMatch.lastIndexOf('\n') + 1)
    out.push({ text, port: portAt?.(span.start) ?? ctx.port, before, line,
      start: span.start, end: span.end,
      ...(span.href !== undefined ? { linked: true, href: span.href } : {}),
      ...(span.key ? { key: true } : {}) })
  }
  return out
}
