/**
 * Where an API call sits in a displayed program.
 *
 * A recording names each call by an anchor, the text of its first line, and the
 * page finds the call's lines in whichever view of the program it shows. The
 * Error handling and Cleanup views add and remove lines, so no line number is
 * stored. `scripts/gen-core-recording.mjs` uses the same function to place its
 * markers, so the page and the recorder agree on what a call is.
 */

/** Inclusive, one-based line numbers. */
export type LineRange = readonly [start: number, end: number]

/**
 * What a language writes around code that holds no brackets: the comment that
 * runs to the end of a line and the quotes a string or a quoted name can sit in.
 * A bracket in any of them is text, so the scan below must read them as the
 * language does. Lisp's `'(a)` and Erlang's `$)` are code that looks like a
 * quote or a bracket to a scan written for C.
 */
export interface StatementSyntax {
  /** What starts a comment that runs to the end of the line, if the language has one. */
  comment?: string
  /** The characters that open a string or quoted name. A backtick is raw: it has no escapes and may run past its line. */
  quotes: string
  /** What makes the next character a plain one, so that a quote or bracket it names is not one: Lisp's `#\`, Erlang's and Perl's `$`, Clojure's `\`. */
  literal?: string
  /** The characters that make up an operator. A `comment` that is part of a longer run of them is an operator, not a comment: Haskell's `-->`. */
  operator?: string
  /** A comment between these two that nests and may run over lines: OCaml's `(* *)` and Haskell's `{- -}`. OCaml reads the strings inside it, so `"*)"` does not end it. */
  block?: { open: string; close: string; strings?: boolean }
  /** `'` is a character literal only if one character, or one escape, and a `'` follow it; anywhere else it is a type variable, a prime in a name or a promotion tick. */
  ticks?: boolean
  /** OCaml's `{id|...|id}` strings, which end at `|id}` whatever they hold. */
  braces?: boolean
}

const DEFAULT: StatementSyntax = { comment: '//', quotes: '"\'`' }

/**
 * Syntax for the ports whose programs are not read as C is. Lisp quotes a form
 * with `'`, so `'("/bin/cat")` holds no string; Erlang's `'` quotes an atom and
 * its `%` starts a comment; Perl's `#` starts a comment except after the `$` of
 * `$#array`. OCaml's comments are `(* *)` and its `'` is a character, or a type
 * variable; Haskell's are `--` and `{- -}`, and `'` ends many names; Clojure
 * quotes a form with `'` and writes a character as `\)`.
 */
const SYNTAX: Readonly<Record<string, StatementSyntax>> = {
  lisp: { comment: ';', quotes: '"', literal: '#\\' },
  erlang: { comment: '%', quotes: '"\'', literal: '$' },
  perl: { comment: '#', quotes: '"\'', literal: '$' },
  raku: { comment: '#', quotes: '"\'' },
  ocaml: { quotes: '"', block: { open: '(*', close: '*)', strings: true }, ticks: true, braces: true },
  lean: { comment: '--', quotes: '"', block: { open: '/-', close: '-/' }, ticks: true },
  haskell: { comment: '--', quotes: '"', operator: '!#$%&*+./<=>?@\\^|-~:', block: { open: '{-', close: '-}' }, ticks: true },
  clojure: { comment: ';', quotes: '"', literal: '\\' },
}

/** How `port`'s programs are read: its own syntax if it needs one, else C's. */
export const syntaxOf = (port: string | undefined): StatementSyntax => (port === undefined ? undefined : SYNTAX[port]) ?? DEFAULT

/**
 * The lines of the statement that holds `anchor`: from the line that contains
 * it to the line where the first parenthesis opened at or after it closes.
 * Strings, character literals and comments are skipped, so a bracket inside
 * them does not count. It returns nothing when the anchor is on no line or on
 * several, since a call that cannot be found once cannot be highlighted. A
 * program that makes the same call on several lines says which one with
 * `occurrence` (one-based, among the lines that hold the anchor).
 *
 * `syntax` is a language's rules (`syntaxOf`), or just the text that starts its
 * comments, with the quotes of C, Go and Rust.
 */
export function statementLines(code: string, anchor: string, syntax: string | StatementSyntax = '//', occurrence?: number): LineRange | undefined {
  const { comment, quotes, literal, operator, block, ticks, braces } = typeof syntax === 'string' ? { ...DEFAULT, comment: syntax } : syntax
  const lines = code.split('\n')
  const hits = lines.flatMap((line, index) => (line.includes(anchor) ? [index] : []))
  if (occurrence === undefined ? hits.length !== 1 : !Number.isInteger(occurrence) || occurrence < 1 || occurrence > hits.length) return undefined
  const first = hits[occurrence === undefined ? 0 : occurrence - 1]!
  let depth = 0
  let opened = false
  let quote: string | undefined
  // How many block comments are open, and what ends the brace-quoted string we are in.
  let comments = 0
  let closer: string | undefined
  for (let index = first; index < lines.length; index++) {
    const line = lines[index]!
    for (let column = index === first ? line.indexOf(anchor) : 0; column < line.length; column++) {
      const char = line[column]!
      if (quote) {
        if (char === '\\' && quote !== '`') column++
        else if (char === quote) quote = undefined
        continue
      }
      if (closer !== undefined) {
        if (line.startsWith(closer, column)) { column += closer.length - 1; closer = undefined }
        continue
      }
      if (comments > 0) {
        if (block!.strings && char === '"') quote = char
        else if (line.startsWith(block!.close, column)) { comments--; column += block!.close.length - 1 }
        else if (line.startsWith(block!.open, column)) { comments++; column += block!.open.length - 1 }
        continue
      }
      if (comment && line.startsWith(comment, column) && !partOfOperator(line, column, comment, operator)) break
      if (block && line.startsWith(block.open, column)) { comments++; column += block.open.length - 1; continue }
      if (literal && line.startsWith(literal, column)) {
        // The character after the prefix, and the one a backslash there escapes (Erlang's `$\n`; Lisp's `#\\` is complete).
        column += literal.length + (!literal.endsWith('\\') && line[column + literal.length] === '\\' ? 1 : 0)
        continue
      }
      if (braces && char === '{') {
        const open = /^\{([a-z_]*)\|/.exec(line.slice(column))
        if (open) { closer = `|${open[1]}}`; column += open[0].length - 1; continue }
      }
      if (ticks && char === "'") {
        column = afterTick(line, column)
        continue
      }
      if (quotes.includes(char)) quote = char
      else if (char === '(') { depth++; opened = true }
      else if (char === ')') { depth--; if (opened && depth === 0) return [first + 1, index + 1] }
    }
    // A quote that is not closed by the end of its line is a raw string only when it is a backtick.
    if (quote && quote !== '`') quote = undefined
    if (!opened) return [first + 1, first + 1]
  }
  return undefined
}

/** What places a step in a program: the call it makes, and the line where its scope ends when it runs there. */
export interface StepPlace {
  /** The text of the call's first line. */
  anchor: string
  /** Which of the lines that hold the anchor, when several do (one-based). */
  occurrence?: number
  /** The text of the line where the scope that runs the call ends, for a step that runs when its scope ends. */
  marker?: string
  /** Which of the lines that hold the marker, when several do (one-based). */
  markerOccurrence?: number
}

/**
 * The lines a step's marker and highlight sit on. A call is marked where it is
 * written, unless it runs when its scope ends: its `marker` then names the line
 * where the scope ends, so the markers read in the order the steps run (record 0084).
 * A program that does not hold the call has no lines for it, whatever it holds
 * of the marker, so a view without the call does not play the step.
 */
export function stepLines(code: string, step: StepPlace, syntax: string | StatementSyntax = '//'): LineRange | undefined {
  const call = statementLines(code, step.anchor, syntax, step.occurrence)
  return call && step.marker !== undefined ? statementLines(code, step.marker, syntax, step.markerOccurrence) : call
}

/**
 * Whether the comment text at `column` is the start of a longer operator and so no comment (Haskell's `-->`, `|--`):
 * an operator's character comes just before it or just after the run of its last character.
 */
function partOfOperator(line: string, column: number, comment: string, operator: string | undefined): boolean {
  if (!operator) return false
  let end = column + comment.length
  while (line[end] === comment.at(-1)) end++
  return operator.includes(line[column - 1] ?? ' ') || operator.includes(line[end] ?? ' ')
}

/**
 * The column to carry on from after a `'` at `column`: the end of the character literal it opens (`'x'`, `'\n'`, `'\''`),
 * or the tick itself when it is a prime in a name (`x'`, `foldl'`) or a type variable or promotion tick (`'a`, `'[]`).
 */
function afterTick(line: string, column: number): number {
  if (/[\w']/.test(line[column - 1] ?? ' ')) return column
  if (line[column + 1] === '\\') {
    const end = line.indexOf("'", column + 3)
    return end < 0 ? column : end
  }
  return line[column + 2] === "'" ? column + 2 : column
}
