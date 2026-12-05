/** Languages the examples are written in, and what starts a comment or a string in each. */
const SYNTAX: Record<string, { line?: string; block?: [string, string]; quotes: string[] }> = {
  ocaml: { block: ['(*', '*)'], quotes: ['"'] },
  lean4: { line: '--', block: ['/-', '-/'], quotes: ['"'] },
  haskell: { line: '--', block: ['{-', '-}'], quotes: ['"'] },
  rust: { line: '//', block: ['/*', '*/'], quotes: ['"'] },
  go: { line: '//', block: ['/*', '*/'], quotes: ['"', '`', "'"] },
  ruby: { line: '#', quotes: ['"', "'"] },
  lua: { line: '--', quotes: ['"', "'"] },
}

/** The program with its comments and string literals blanked, so a name in either does not count as a use. */
export function withoutLiterals(code: string, lang: string): string {
  const syntax = SYNTAX[lang]
  if (!syntax) throw new Error(`core-apis: no comment and string rules for ${lang}`)
  let out = ''
  for (let i = 0; i < code.length;) {
    const rest = code.slice(i)
    const blank = (length: number) => { out += code.slice(i, i + length).replace(/[^\n]/g, ' '); i += length }
    const block = syntax.block && rest.startsWith(syntax.block[0]) ? syntax.block : undefined
    const luaBracket = lang === 'lua' && /^(?:--)?\[(=*)\[/.exec(rest)
    if (luaBracket) {
      const close = `]${luaBracket[1]}]`
      const end = rest.indexOf(close, luaBracket[0].length)
      blank(end < 0 ? rest.length : end + close.length)
    } else if (syntax.line && rest.startsWith(syntax.line) && !block) {
      const end = rest.indexOf('\n')
      blank(end < 0 ? rest.length : end)
    } else if (block) {
      let end = rest.indexOf(block[1], block[0].length)
      if (lang === 'ocaml' || lang === 'haskell' || lang === 'lean4') {
        let depth = 1
        let at = block[0].length
        while (at < rest.length && depth > 0) {
          if (rest.startsWith(block[0], at)) { depth++; at += block[0].length }
          else if (rest.startsWith(block[1], at)) { depth--; at += block[1].length }
          else at++
        }
        end = depth ? -1 : at - block[1].length
      }
      blank(end < 0 ? rest.length : end + block[1].length)
    } else if (syntax.quotes.includes(rest[0]!)) {
      const quote = rest[0]!
      let j = 1
      // Ruby runs the code in `#{...}` inside a double-quoted string, so a call there is a use.
      let interpolated = ''
      while (j < rest.length && rest[j] !== quote) {
        if (lang === 'ruby' && quote === '"' && rest.startsWith('#{', j)) {
          let depth = 0
          let k = j + 1
          for (; k < rest.length; k++) {
            if (rest[k] === '{') depth++
            else if (rest[k] === '}' && --depth === 0) break
          }
          interpolated += ' '.repeat(j - interpolated.length) + rest.slice(j + 2, k)
          j = k + 1
        } else j += rest[j] === '\\' && quote !== '`' ? 2 : 1
      }
      const length = Math.min(j + 1, rest.length)
      if (interpolated) { out += (interpolated + ' ').padEnd(length, ' '); i += length } else blank(length)
    } else { out += code[i]; i++ }
  }
  return out
}
