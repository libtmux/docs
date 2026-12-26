import { endsText, versionNote } from '../history.ts'
import type { DocBlock } from '../model.ts'

/**
 * Doc comments in the five languages that write Markdown in them.
 *
 * Rust, TypeScript, Go, Java and C# all put prose and fenced code in a
 * comment above the declaration. The spec extractor was splitting that on the
 * first blank line — summary, then everything else as one body string — which
 * meant 434 fenced examples in libtmux-rs reached the reference as literal
 * ```` ``` ```` fences inside a paragraph, and nothing carried them to the
 * renderer that knows how to draw an example.
 *
 * Python is not handled here. Its docstrings are NumPy-sectioned, which is a
 * different grammar with its own parser in `python.ts`.
 */

/**
 * A Markdown mark around `inner`, with the whitespace it started with left
 * outside: `** x**` is not strong, `**x** ` is. Empty content takes no mark.
 */
export const markText = (inner: string, mark: string): string =>
  inner.replace(/^(\s*)([\s\S]*?)(\s*)$/, (_, before: string, text: string, after: string) =>
    text ? `${before}${mark}${text}${mark}${after}` : inner)

/**
 * ` ```info ` … ` ``` `: whatever follows the fence is its info string, which
 * a closing fence leaves empty. An info string holds no backtick, so a line
 * of inline code is not a fence.
 */
const FENCE = /^\s*(?:```|~~~)\s*([^`]*?)\s*$/

/**
 * Rust spells doctest behaviour where other languages spell a language.
 *
 * ` ```no_run `, ` ```compile_fail,E0597 ` and ` ```rust,edition2021 ` say
 * what cargo should do with the block, not what it is written in — it is
 * Rust either way, and a renderer asked to highlight `compile_fail`
 * highlights nothing. rustdoc splits the info string at commas and spaces.
 */
const DOCTEST_ATTRIBUTE = /^(?:no_run|should_panic|compile_fail|ignore(?:-[\w-]+)?|test_harness|edition\d{4}|E\d{4})$/

/**
 * What a fence's info string says: the language written in it, if any, with
 * the doctest attributes set aside. An empty language means the doc's own.
 */
function fenceLanguage(info: string): string {
  return info.split(/[\s,]+/).find((word) => /^[\w+-]+$/.test(word) && !DOCTEST_ATTRIBUTE.test(word)) ?? ''
}

/**
 * The lines of a Rust code block that rustdoc shows.
 *
 * Rust hides setup lines from rendered docs with a leading `#`: a line that
 * starts `# ` or is a bare `#` is part of the compiled doctest and not part
 * of the example a reader is being shown, and `##` escapes to a literal `#`.
 * Only a Rust block is read this way; `# comment` is code in a shell, Python
 * or Ruby block.
 */
function rustdocVisible(lines: string[]): string[] {
  return lines.flatMap((line) => {
    const trimmed = line.trim()
    if (trimmed.startsWith('##')) return [line.replace('##', '#')]
    return trimmed === '#' || trimmed.startsWith('# ') ? [] : [line]
  })
}

/**
 * A Rust-style section heading: `# Examples`, `# Panics`, `# Errors`.
 *
 * Matched only at the start of a line and only for the handful of headings
 * these conventions actually use, because `#` opens a comment in some of
 * these languages and a heading in others.
 */
const HEADING = /^\s*#{1,3}\s+(Examples?|Panics|Errors|Safety|Notes?|Returns?|Arguments)\s*$/i

/**
 * Any ATX heading, for a format whose sections are Markdown headings.
 *
 * ExDoc writes `## Examples` and then `## Guarantees and limits`, and its page
 * ends the examples at the second heading. Five libtmux-elixir moduledocs are
 * written that way. While only `HEADING` ended the examples, their guarantees
 * were held as the introduction of an example that never came, and the
 * reference dropped them.
 */
const SECTION_HEADING = /^ {0,3}(#{1,6})[ \t]+\S/

/**
 * @param defaultLang what a bare fence means in this language. A ```` ``` ````
 * with no language in a Rust doc comment is Rust, and rendering it as plain
 * text throws away the highlighting for the 104 blocks that are written that
 * way.
 */
/**
 * A javadoc or TSDoc block tag: `@param name text`, `@return text`.
 *
 * Only at the start of a line, because `@` is ordinary inside prose and
 * `foo@example.com` is not a tag. Java writes 183 `@param` in libtmux-java
 * and none of them reached a field list, because this parser treated the
 * whole comment as prose.
 */
const BLOCK_TAG = /^\s*@(param|arg|argument|returns?|throws|exception|deprecated|since|typeParam|typeparam|template|tparam)\b\s*(.*)$/

/**
 * A Markdown link definition: `` [`Window`]: crate::Window ``.
 *
 * rustdoc writes intra-doc links this way when the same item is named several
 * times, and libtmux-rs has 58 of them. The definition is plumbing for the
 * reference above it, not a sentence, and printing it put a bare
 * `[Window]: crate::Window` at the end of the description. The reference is
 * resolved by name, so dropping the definition loses nothing.
 */
const LINK_DEFINITION = /^\s*\[[^\]]+\]:\s+\S+\s*$/

/**
 * A callout: DocC's `> Warning: …` and GitHub's `> [!WARNING]`.
 *
 * Both are a blockquote whose first line names the kind, and both are meant
 * to be set apart rather than quoted. Without this, Swift's two `> Warning:`
 * blocks reached the page as a paragraph with a literal `>` before every
 * line, which is the one shape a reader reads as a rendering fault. An
 * ordinary blockquote — one that opens with prose — stays a blockquote.
 */
const CALLOUT_KINDS = new Set([
  'note',
  'tip',
  'important',
  'warning',
  'caution',
  'attention',
  'danger',
  'error',
  'bug',
  'experiment',
  'remark',
  'todo',
])
const QUOTE = /^\s*>\s?(.*)$/
const CALLOUT_LABEL = /^([A-Za-z]+):\s*(.*)$/
const CALLOUT_ALERT = /^\[!([A-Za-z]+)\]\s*$/

/** The admonition a blockquote's lines carry, or nothing if it is a quote. */
function callout(quoted: string[]): { kind: string; text: string } | undefined {
  const [first, ...rest] = quoted
  const alert = CALLOUT_ALERT.exec(first ?? '')
  if (alert && CALLOUT_KINDS.has(alert[1].toLowerCase())) {
    return { kind: alert[1].toLowerCase(), text: rest.join(' ').replace(/\s+/g, ' ').trim() }
  }
  const label = CALLOUT_LABEL.exec(first ?? '')
  if (!label || !CALLOUT_KINDS.has(label[1].toLowerCase())) return undefined
  return {
    kind: label[1].toLowerCase(),
    text: [label[2], ...rest].join(' ').replace(/\s+/g, ' ').trim(),
  }
}

export interface ParsedMarkdownDoc {
  doc: DocBlock
  params: Map<string, string>
  /** `@typeParam T`, `@template T`, `@tparam T`, and Javadoc's `@param <T>`, by parameter name. */
  typeParams: Map<string, string>
  returnsDoc?: string
  raises: { type: string; doc?: string }[]
}

/**
 * Drop an example that repeats the one immediately before it.
 *
 * Four consecutive accessors in libtmux-ts carry their example twice, the
 * whole fenced block copied — an authoring slip, and the reference rendered
 * both. Only an *adjacent* repeat is dropped, never an identical block later
 * in the run: a walkthrough legitimately shows the same verification step
 * again after a different setup, which is how libtmux's own `set_hooks`
 * docstring is written, and deduplicating those would cut a step out of it.
 */
function dropAdjacentRepeats<T extends { code: string }>(list: T[]): T[] {
  return list.filter((e, i) => i === 0 || e.code !== list[i - 1].code)
}

export function parseMarkdownDoc(raw: string, defaultLang = 'text'): DocBlock {
  return parseMarkdownDocFull(raw, defaultLang).doc
}

export type MarkdownDocLine = string | { code: string }

/**
 * @param options.markdownSections whether any heading at the Examples
 * heading's level or above ends the examples (`SECTION_HEADING`), and not only
 * the conventional headings `HEADING` names.
 */
export function parseMarkdownDocFull(raw: string | MarkdownDocLine[], defaultLang = 'text', options: { markdownSections?: boolean } = {}): ParsedMarkdownDoc {
  const lines = typeof raw === 'string' ? raw.split('\n') : raw
  const prose: string[] = []
  const examples: { lang: string; code: string; intro?: string }[] = []

  let fence: { lang: string; code: string[]; indent: number } | undefined
  /** Prose since the last block, which introduces the next one. */
  let pending: string[] = []
  let inExamples = false
  /** How many `#` the Examples heading has. */
  let examplesLevel = 0

  const params = new Map<string, string>()
  const typeParams = new Map<string, string>()
  const raises: { type: string; doc?: string }[] = []
  const admonitions: { kind: string; text: string }[] = []
  /** The blockquote currently collecting lines, callout or not. */
  let quote: string[] | undefined
  let returnsDoc: string | undefined
  let since: string | undefined
  const changed: string[] = []
  /** The block tag currently collecting continuation lines. */
  let tag: { kind: string; name?: string; text: string[] } | undefined

  /** A blockquote ends: an admonition if it named a kind, prose if not. */
  const closeQuote = () => {
    if (!quote) return
    const found = callout(quote)
    if (found) admonitions.push(found)
    else for (const l of quote) prose.push(`> ${l}`)
    quote = undefined
  }

  const closeTag = () => {
    if (!tag) return
    const text = tag.text.join(' ').replace(/\s+/g, ' ').trim()
    const javadocTypeParam = tag.kind === 'param' ? /^<(\w+)>$/.exec(tag.name ?? '')?.[1] : undefined
    if (tag.kind === 'typeparam' && tag.name) typeParams.set(tag.name, text.replace(/^-\s*/, ''))
    else if (javadocTypeParam) typeParams.set(javadocTypeParam, text)
    else if (tag.kind === 'param' && tag.name) params.set(tag.name, text)
    else if (tag.kind === 'returns') returnsDoc = text || undefined
    else if (tag.kind === 'throws' && tag.name) raises.push({ type: tag.name, doc: text || undefined })
    else if (tag.kind === 'since') since ??= text || undefined
    else if (tag.kind === 'version') {
      const note = versionNote(text)!
      if (note.kind === 'since') since ??= note.text
      else changed.push(note.text)
    }
    tag = undefined
  }

  const addExample = (lang: string, code: string) => {
    examples.push({
      lang,
      code: code.replace(/\s+$/, ''),
      intro: pending.join(' ').replace(/\s+/g, ' ').trim() || undefined,
    })
    pending = []
  }

  for (const [index, line] of lines.entries()) {
    if (typeof line !== 'string') {
      closeQuote()
      addExample(defaultLang, line.code)
      continue
    }
    const fenced = FENCE.exec(line)
    if (fence) {
      if (fenced) {
        const open = fence
        const code = defaultLang === 'rust' && (!open.lang || open.lang === 'rust') ? rustdocVisible(open.code) : open.code
        addExample(open.lang || defaultLang, code.map((l) => l.slice(open.indent)).join('\n'))
        fence = undefined
        continue
      }
      fence.code.push(line)
      continue
    }
    if (fenced) {
      closeQuote()
      fence = { lang: fenceLanguage(fenced[1]), code: [], indent: line.length - line.trimStart().length }
      continue
    }
    const quoted = !inExamples && QUOTE.exec(line)
    if (quoted) {
      quote = quote ?? []
      quote.push(quoted[1])
      continue
    }
    closeQuote()
    const block = BLOCK_TAG.exec(line)
    if (block) {
      closeTag()
      const kind = /^(param|arg|argument)$/.test(block[1])
        ? 'param'
        : /^(typeParam|typeparam|template|tparam)$/.test(block[1])
          ? 'typeparam'
          : /^returns?$/.test(block[1])
            ? 'returns'
            : /^(throws|exception)$/.test(block[1])
              ? 'throws'
              : block[1]
      // `@param name description` — the name is the first word for param and
      // throws, and absent for the rest.
      const rest = block[2] ?? ''
      const needsName = kind === 'param' || kind === 'throws' || kind === 'typeparam'
      const [first, ...tail] = rest.split(/\s+/)
      tag = needsName
        ? { kind, name: first || undefined, text: tail }
        : { kind, text: rest ? [rest] : [] }
      continue
    }
    const before = lines[index - 1] ?? ''
    if (versionNote(line) && (tag?.kind === 'version' || tag?.kind === 'since' || typeof before !== 'string' || endsText(before))) {
      closeTag()
      tag = { kind: 'version', text: [line.trim()] }
      continue
    }
    if (tag) {
      // A blank line ends a tag; an indented continuation extends it.
      if (!line.trim()) closeTag()
      else tag.text.push(line.trim())
      continue
    }

    if (LINK_DEFINITION.test(line)) continue

    const heading = HEADING.exec(line)
    if (heading) {
      // A heading ends whatever prose was accumulating and, for Examples,
      // marks that what follows belongs to the block rather than the body.
      inExamples = /^examples?$/i.test(heading[1])
      examplesLevel = inExamples ? /#+/.exec(line)![0].length : 0
      pending = []
      if (!inExamples) prose.push(line)
      continue
    }
    const section = inExamples && options.markdownSections ? SECTION_HEADING.exec(line) : null
    if (section && section[1]!.length <= examplesLevel) {
      inExamples = false
      examplesLevel = 0
      pending = []
      prose.push(line)
      continue
    }
    if (inExamples) {
      if (line.trim()) pending.push(line.trim())
      continue
    }
    prose.push(line)
  }

  closeQuote()
  closeTag()

  const text = prose.join('\n').trim()
  const [first, ...rest] = text.split(/\n\s*\n/)
  // Rustdoc often puts a method list directly below the overview, with no blank line.
  const list = defaultLang === 'rust' ? first.search(/^\s*(?:[-*+]|\d+[.)])\s+/m) : -1
  const summary = list < 0 ? first : first.slice(0, list)
  if (list >= 0) rest.unshift(first.slice(list))

  return {
    doc: {
      summary: summary.replace(/\s+/g, ' ').trim(),
      body: rest.join('\n\n').trim() || undefined,
      examples: examples.length ? dropAdjacentRepeats(examples) : undefined,
      admonitions: admonitions.length ? admonitions : undefined,
      ...(since ? { since } : {}),
      ...(changed.length ? { changed: changed.join('\n\n') } : {}),
    },
    params,
    typeParams,
    returnsDoc,
    raises,
  }
}
