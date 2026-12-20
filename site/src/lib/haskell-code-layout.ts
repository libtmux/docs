import type { ApiSymbol, Signature } from '@libtmux/api-model'
import { CODE_COLUMNS, codeWidthFailures, type CodeLayout } from './code-layout.ts'

type NativeSpan = NonNullable<Signature['nativeSpans']>[number]
/** Where a scan stands: bracket depth, the native line it reads, and the last character that was not a space. */
interface Scan { depth: number; line: number; previous: string }

/**
 * Replace text at top-level punctuation outside character and string literals.
 * `at` returns the replacement and how many native characters it covers, or nothing to keep the character.
 */
function rewrite(spans: NativeSpan[], at: (text: string, i: number, scan: Scan) => [string, number] | undefined): NativeSpan[] {
  const scan: Scan = { depth: 0, line: 1, previous: '' }
  let quote: '"' | "'" | undefined
  let escaped = false
  return spans.map((span) => {
    let continued = ''
    const punctuation = !span.href && !span.target && !span.declaration
    for (let i = 0; i < span.text.length; i++) {
      const character = span.text[i]!
      if (quote) {
        continued += character
        if (escaped) escaped = false
        else if (character === '\\') escaped = true
        else if (character === quote) quote = undefined
        continue
      }
      if (character === '"' || (character === "'" && (span.text[i + 1] === '\\' || span.text[i + 2] === "'"))) {
        quote = character
      } else {
        const edit = punctuation && scan.depth === 0 ? at(span.text, i, scan) : undefined
        if (edit) {
          continued += edit[0]
          for (const covered of span.text.slice(i, i + edit[1])) {
            if (covered === '\n') scan.line++
            if (covered.trim()) scan.previous = covered
          }
          i += edit[1] - 1
          continue
        }
        if ('([{'.includes(character)) scan.depth++
        else if (')]}'.includes(character)) scan.depth--
      }
      if (character === '\n') scan.line++
      if (character.trim()) scan.previous = character
      continued += character
    }
    return { ...span, text: continued }
  })
}

const joined = (spans: NativeSpan[]) => spans.map((span) => span.text).join('')

/** Continue native type signatures without changing declarations, literals or links. */
export async function haskellSignatureLayout(symbol: ApiSymbol, signature: Signature): Promise<CodeLayout> {
  if (!signature.raw || !signature.nativeSpans?.length || joined(signature.nativeSpans) !== signature.raw) {
    throw new Error(`Unavailable native Haskell header: ${symbol.id}`)
  }
  let spans = signature.nativeSpans
  let text = signature.raw
  let failures = await codeWidthFailures(text, 'api')
  const typed = text.startsWith(`${symbol.name} :: `)
  if (failures.length && typed) {
    const separator = spans.findIndex((span) => !span.href && !span.target && !span.declaration && span.text.includes(' :: '))
    spans = spans.map((span, i) => i === separator ? { ...span, text: span.text.replace(' :: ', '\n  :: ') } : span)
    text = joined(spans)
    failures = await codeWidthFailures(text, 'api')
  }
  if (failures.length) {
    const positional = signature.methodKind === 'constructor' && signature.raw.startsWith(`${symbol.name} `) && !typed
    // A `forall` binder ends at its dot; the context after it continues under the type, before its `=>`.
    let binder = false
    const continuedSpans = rewrite(spans, (native, i, scan) => {
      if (native.startsWith('forall', i) && !/[\w']/.test(scan.previous) && !/[\w']/.test(native[i + 6] ?? '')) binder = true
      if (binder && native.startsWith('. ', i)) {
        binder = false
        return ['.\n     ', 2]
      }
      if (native.startsWith(' -> ', i)) return ['\n  -> ', 4]
      if (native.startsWith(' => ', i)) return ['\n  => ', 4]
      return positional && native[i] === ' ' ? ['\n  ', 1] : undefined
    })
    const continuedText = joined(continuedSpans)
    const continuedFailures = await codeWidthFailures(continuedText, 'api')
    if (!positional || !continuedFailures.length) {
      spans = continuedSpans
      text = continuedText
      failures = continuedFailures
    }
  }
  if (failures.length && typed) {
    // A type application still too wide puts each parenthesised argument on its own line, under its head.
    const wide = new Set(failures.map((failure) => failure.line))
    spans = rewrite(spans, (native, i, scan) =>
      wide.has(scan.line) && native.startsWith(' (', i) && /[\w')\]]/.test(scan.previous) ? ['\n       ', 1] : undefined)
    text = joined(spans)
    failures = await codeWidthFailures(text, 'api')
  }
  return { text, nativeSpans: spans, limit: CODE_COLUMNS.api, failures }
}
