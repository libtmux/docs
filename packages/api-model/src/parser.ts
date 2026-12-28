import { createRequire } from 'node:module'
import { Language, Parser, type Tree } from 'web-tree-sitter'

/**
 * Grammar loading, and the version pin that makes it work.
 *
 * `web-tree-sitter` must match the era its grammars were compiled in. The
 * prebuilt WASM in `tree-sitter-wasms` is ABI 13-14; runtime 0.26 and 0.27
 * both reject it, and 0.27 does so by throwing a bare `Error` with no message
 * from inside `getDylinkMetadata` — which reads like a corrupt file rather
 * than a version mismatch. 0.25.10 loads the pinned grammars. The dependency is pinned
 * exactly, not caret-ranged, for that reason.
 *
 * Prebuilt WASM rather than building grammars here: `tree-sitter build --wasm`
 * needs emscripten or docker, which would make this package unusable on a
 * machine that just wants to render docs. `tree-sitter-wasms` is Unlicense.
 */
// SSR bundles move this module away from its dependencies. Resolve both the
// runtime and grammar WASM from the package that owns their pinned versions.
const require = createRequire(import.meta.resolve('@libtmux/api-model'))

/** Grammar file per language, by the name tree-sitter-wasms uses. */
const GRAMMAR = {
  python: 'python',
  typescript: 'typescript',
  rust: 'rust',
  go: 'go',
  java: 'java',
  csharp: 'c_sharp',
  cpp: 'cpp',
  swift: 'swift',
  kotlin: 'kotlin',
  scala: 'scala',
  ruby: 'ruby',
  lua: 'lua',
  ocaml: 'ocaml',
  haskell: 'haskell',
  php: 'php',
} as const

export type GrammarName = keyof typeof GRAMMAR

let ready: Promise<void> | undefined
const cache = new Map<GrammarName, Language>()

/** Load a grammar once per process. Parser.init() is idempotent but not free. */
export async function loadLanguage(name: GrammarName): Promise<Language> {
  ready ??= Parser.init({ locateFile: () => require.resolve('web-tree-sitter/tree-sitter.wasm') })
  await ready
  const hit = cache.get(name)
  if (hit) return hit
  // The older bundle predates Scala 3 opaque types, givens, and extensions.
  const wasm = require.resolve(name === 'scala'
    ? 'tree-sitter-scala/tree-sitter-scala.wasm'
    : name === 'haskell' ? 'tree-sitter-haskell/tree-sitter-haskell.wasm'
    : `tree-sitter-wasms/out/tree-sitter-${GRAMMAR[name]}.wasm`)
  const lang = await Language.load(wasm)
  cache.set(name, lang)
  return lang
}

/**
 * A parser bound to one grammar. Parsers are cheap; grammars are not.
 *
 * The language is awaited *before* the constructor runs, not inside the
 * argument list: `new Parser()` throws "cannot construct a Parser before
 * calling `init()`", and in `new Parser(await load(...))` the constructor is
 * evaluated first, so the await that would have satisfied it comes too late.
 */
export async function parserFor(name: GrammarName): Promise<Parser> {
  const language = await loadLanguage(name)
  const parser = new Parser()
  parser.setLanguage(language)
  return parser
}

// The grammar reads `using x = v` as an assignment with an optional `using` prefix, so a
// typed `await using x: T = v` is a syntax error that takes the rest of the class with it.
const TYPED_USING = /^([ \t]*)((?:await[ \t]+)?)using(?=[ \t]+[\w$]+[ \t]*:)/gm

/**
 * Parse TypeScript, reading a typed `using` declaration as the constant it declares.
 *
 * `using` and `const` are both five letters, so replacing the keyword, and blanking
 * any `await` before it, keeps every line, column and offset and leaves the annotation.
 * A swap stands only where the grammar reads the `const` back as a declaration: the
 * same text inside a comment or a template is not code.
 */
export function parseTypeScript(parser: Parser, source: string): Tree | null {
  const swaps = [...source.matchAll(TYPED_USING)].map((found) => {
    const start = found.index + found[1]!.length
    return { start, keyword: start + found[2]!.length }
  })
  const apply = (kept: typeof swaps) => kept.reduceRight((text, { start, keyword }) =>
    `${text.slice(0, start)}${' '.repeat(keyword - start)}const${text.slice(keyword + 5)}`, source)
  const tree = parser.parse(apply(swaps))
  if (!tree || !swaps.length) return tree
  const kept = swaps.filter(({ keyword }) => {
    const node = tree.rootNode.descendantForIndex(keyword)
    return node?.type === 'const' && node.parent?.type === 'lexical_declaration'
  })
  if (kept.length === swaps.length) return tree
  tree.delete()
  return parser.parse(apply(kept))
}
