import { fromMarkdown } from 'mdast-util-from-markdown'
import { parseMarkdownDocFull, type MarkdownDocLine, type ParsedMarkdownDoc } from './markdown.ts'

const FENCE = /^\s*(`{3,}|~{3,})/
const INDENTED = /^(?: {4}| {0,3}\t)/m
/** ExDoc's admonition: `> #### Heading {: .warning}`. */
const ADMONITION = /^>\s*#{1,6}\s+(.*?)\s*\{:\s*\.(warning|error|info|tip|neutral)\s*\}\s*$/
const ADMONITION_KIND: Record<string, string> = { warning: 'WARNING', error: 'CAUTION', info: 'NOTE', tip: 'TIP', neutral: 'NOTE' }

/** Use Markdown's block boundaries so paragraph and list continuation stays in prose. */
function indentedExamples(raw: string): MarkdownDocLine[] {
  const lines = raw.split('\n')
  if (!INDENTED.test(raw)) return lines

  const out: MarkdownDocLine[] = []
  let cursor = 0
  for (const node of fromMarkdown(raw).children) {
    if (node.type !== 'code' || !node.position) continue
    const first = node.position.start.line - 1
    if (!INDENTED.test(lines[first]!)) continue
    out.push(...lines.slice(cursor, first), { code: node.value })
    cursor = node.position.end.line
  }
  out.push(...lines.slice(cursor))
  return out
}

/** Rewrite ExDoc admonitions as the GitHub alerts the shared parser lifts into callouts. */
function alertAdmonitions(lines: MarkdownDocLine[]): MarkdownDocLine[] {
  const out: MarkdownDocLine[] = []
  let fence = false
  for (const line of lines) {
    if (typeof line !== 'string') { out.push(line); continue }
    if (FENCE.test(line)) fence = !fence
    const match = fence ? null : ADMONITION.exec(line)
    if (!match) { out.push(line); continue }
    out.push(`> [!${ADMONITION_KIND[match[2]!]}]`)
    if (match[1]) out.push(`> **${match[1]}**`)
  }
  return out
}

/** ExDoc Markdown with fenced and indented examples, example sections and admonitions. */
export function parseElixirDoc(raw: string): ParsedMarkdownDoc {
  const lines = alertAdmonitions(indentedExamples(raw.replaceAll('\r\n', '\n')))
  return parseMarkdownDocFull(lines, 'elixir', { markdownSections: true })
}
