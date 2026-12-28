import { fromMarkdown } from 'mdast-util-from-markdown'

/**
 * reST cross-reference roles, which are most of the interlinking.
 *
 * libtmux's docstrings carry 524 of them — `` :meth:`Pane.send_keys` ``,
 * `` :class:`~libtmux.Server` ``, `` :attr:`.panes` ``. gp-sphinx resolves
 * every one to a link; a doc parser that leaves them as literal text produces
 * a reference that reads like source code and links nowhere.
 *
 * This tokenizes them into spans. Resolution against the symbol table happens
 * in `link.ts`, because the same span shape is produced by the signature
 * tokenizer and both want one resolver.
 */

/** Roles worth resolving. Anything else stays literal, deliberately. */
const ROLES = new Set([
  'class',
  'meth',
  'attr',
  'func',
  'exc',
  'obj',
  'mod',
  'data',
  'const',
  'py:class',
  'py:meth',
  'py:attr',
  'py:func',
])

export type DocSpan =
  | { kind: 'text'; text: string }
  | { kind: 'code'; text: string }
  | { kind: 'link'; text: string; href: string; code?: boolean }
  | { kind: 'kbd'; text: string }
  /** `**like this**`, which Markdown and reST spell the same way. */
  | { kind: 'strong'; text: string }
  | { kind: 'emphasis'; text: string }
  /** `[server_manual]_` — points at a citation the References section defines. */
  | { kind: 'citation'; target: string; label: string }
  | {
      kind: 'ref'
      /** `meth`, `class`, … — drives which symbol kinds may match. */
      role: string
      /** What to search for: `Pane.send_keys`. */
      target: string
      /** What to show. `~` means "last segment only"; explicit titles win. */
      label: string
      /** Custom odoc labels are prose rather than code. */
      code?: boolean
      /** An authored symbol link, rather than inline code offered for resolution. */
      explicit?: boolean
    }

/**
 * `:role:`target`` with reST's two label forms.
 *
 * - `` :meth:`~libtmux.Pane.send_keys` `` shows `send_keys`.
 * - `` :meth:`send keys <Pane.send_keys>` `` shows `send keys`.
 * - `` :attr:`.panes` `` is a relative reference; the leading dot means
 *   "search upward", and the label drops it.
 */
const ROLE_RE = /:([a-z:]+):`([^`]+)`/g
/** Embedded reST hyperlinks, including anonymous links with two underscores. */
const REST_LINK_RE = /`([^`<>]+?)(\s*)<((?:\\[\s\S]|[^\\<>`])+)>`_{1,2}/g
/** reST distinguishes opening and closing ASCII delimiters from Unicode punctuation. */
/* eslint-disable no-control-regex -- Docutils also treats U+001C through U+001F as whitespace. */
const REST_LINK_START_RE = /(?:[\p{White_Space}\u001c-\u001f"'(<[{/:-]|(?=[^\x00-\x7f])[\p{Ps}\p{Pi}\p{Pf}\p{Pd}\p{Po}])$/u
const REST_LINK_END_RE = /^(?:[\p{White_Space}\u001c-\u001f"')>\]}/:.,;!?\\-]|(?=[^\x00-\x7f])[\p{Pe}\p{Pi}\p{Pf}\p{Pd}\p{Po}])/u
/* eslint-enable no-control-regex */

/**
 * A citation reference: `[server_manual]_`.
 *
 * reST's trailing underscore is the reference marker, not part of the name,
 * and leaving it in place rendered "[server_manual]_." mid-sentence. The
 * citation itself is parsed out of the References section, so this points at
 * the anchor that section renders.
 */
const CITATION_RE = /\[([A-Za-z][\w-]*)\]_/g

/**
 * A Rust intra-doc link: `[Error::UnsupportedCapability]`.
 *
 * Rust writes cross-references in brackets with no role, which is
 * indistinguishable from ordinary brackets except by content. Requiring a
 * `::` is what makes it safe: `[see below]` and `[0]` are not references, and
 * a path with a scope operator in it is not prose.
 *
 * Both spellings occur — libtmux-rs has 419 of `` [`Path`] `` and 304 of
 * `[Path]` — and the backticked form has to be matched *with* its backticks,
 * or the inline-literal pass claims the inside and leaves the brackets
 * printed around it.
 */
const INTRA_DOC_RE = /\[`?([A-Za-z_][\w]*(?:::[\w]+)+)`?\](?!\()/g

/**
 * A rustdoc link written in Markdown's own syntax: `` [`Window`](crate::Window) ``.
 *
 * rustdoc accepts an item path where Markdown expects a URL, so the target
 * has to be shaped like one or `[design.md](../docs/design.md)` and every
 * external URL in the corpus would be claimed as a reference.
 *
 * https://doc.rust-lang.org/rustdoc/write-documentation/linking-to-items-by-name.html
 */
const INTRA_DOC_PAREN_RE =
  /\[`?([^\]`]+)`?\]\(((?:crate|self|super|Self)?(?:::)?[A-Za-z_]\w*(?:::\w+)*)\)/g

/**
 * A backticked path with no scope operator: `` [`Window`] ``.
 *
 * The `::` guard on `INTRA_DOC_RE` is there so `[see below]` is not read as a
 * reference, and it also excludes every link to an item already in scope —
 * which is the form rustdoc's documentation leads with. The backticks are
 * what make this one safe: prose in brackets does not carry them.
 */
const INTRA_DOC_TICK_RE = /\[`([A-Za-z_]\w*)`\](?![(:])/g

/**
 * A path written as plain code: `` `Server::kill` ``.
 *
 * rustdoc links only the bracketed forms, but prose also names an item by its path in code, and the path means
 * the same item. Anything past the path, such as the call in `TmuxText::from(value)`, is an expression and not a name.
 */
const RUST_CODE_PATH_RE = /^(?:[A-Za-z_]\w*::)+[A-Za-z_]\w*$/

/** `crate::`, `self::` and `super::`, however many, start a path inside the crate. */
export const RUST_CRATE_PREFIX = /^(?:(?:crate|self|super)::)+/

/**
 * `crate::`, `self::` and `super::` address the crate, not the item.
 *
 * `Self::run` is rustdoc's "on this type", which the resolver reads as a
 * leading dot the same way it reads javadoc's `#`.
 */
function rustTarget(path: string): string {
  const inner = path.replace(RUST_CRATE_PREFIX, '')
  if (inner.startsWith('Self::')) return `.${inner.slice(6).replace(/::/g, '.')}`
  return inner.replace(/::/g, '.')
}

/**
 * A Go doc link: `[Name]`, `[Name.Method]`, `[pkg.Name]`.
 *
 * Go 1.19 gave doc comments their own link syntax and libtmux-go uses it
 * 2,021 times. It is the same bracket shape as Rust's, separated by a dot
 * instead of `::` — which is why the Rust matcher's `::` guard, there to keep
 * `[see below]` and `[0]` from being read as references, excluded every Go
 * link in the estate.
 *
 * Safety comes from the identifier shape instead: no spaces, starts with a
 * letter, and not followed by `(` so a Markdown link is left alone. A bare
 * `[Name]` is ambiguous with an ordinary bracketed word, and the resolver is
 * what settles it — an unresolved one renders as plain text, which is what it
 * was already doing.
 */
const GO_DOC_LINK_RE = /\[\*?([A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)*)\](?![(_])/g
/** https://go.dev/doc/comment#links */

/**
 * Javadoc and TSDoc inline tags: `{@link Target}`, `{@link Target label}`.
 *
 * `{@code x}` and `{@literal x}` are inline literals rather than references —
 * the same thing reST spells with double backticks.
 */
const JSDOC_LINK_RE = /\{@link(?:plain|code)?\s+([^}\s]+)(?:\s+([^}]+))?\}/g
/** https://docs.oracle.com/en/java/javase/21/docs/specs/javadoc/doc-comment-spec.html */
const JSDOC_CODE_RE = /\{@(?:code|literal)\s+([^}]+)\}/g

/**
 * C# documentation XML, which is markup rather than prose.
 *
 * `<see cref="T:LibTmux.Server"/>` carries a one-letter kind prefix — `T:` for
 * a type, `M:` a method, `P:` a property — that is addressing metadata, not
 * part of the name.
 */
const XML_SEE_RE = /<see(?:also)?\s+cref="(?:[A-Z]:)?([^"]+)"\s*\/?>(?:<\/see(?:also)?>)?/g
const XML_PARAMREF_RE = /<paramref\s+name="([^"]+)"\s*\/?>/g
/** A type parameter is looked up among the ones in scope, never among global names. */
const XML_TYPEPARAMREF_RE = /<typeparamref\s+name="([^"]+)"\s*\/?>/g
/**
 * `<see langword="null"/>` names a C# keyword, not a member.
 *
 * The `cref` matcher requires an addressable target, so these six reached the
 * page as printed XML. A keyword is a literal, which is what `<c>` maps to.
 */
const XML_LANGWORD_RE = /<see\s+langword="([^"]+)"\s*\/?>(?:<\/see>)?/g
const XML_CODE_RE = /<c>([^<]+)<\/c>/g
/** Shared Markdown/reST strong emphasis. */
const STRONG_RE = /\*\*(?!\s)([^*\n]+?)(?<!\s)\*\*/g
/** Word boundaries keep globs, multiplication and escaped stars literal. */
const EMPHASIS_RE = /(?<![\w*\\])\*(?![\s*])([^*\n]+?)(?<![\s\\])\*(?![\w*])/g

/**
 * A DocC symbol link as the symbol index spells it.
 *
 * Swift ids keep their argument labels, `Server.using(_:_:)`, so the label
 * list stays; only the path before it changes, from DocC's `Type/member` to the
 * dotted form every id uses.
 */
const doccTarget = (text: string): string =>
  text.replace(/^[^(]*/, (path) => path.replace(/(?<=\w)\/(?=\w)/g, '.'))

/**
 * YARD's brace link: `{Class}`, `{Class#m}`, `{Class.m}`, `{#m}`, each with an
 * optional label.
 *
 * Only a constant path or a method name opens one, and a label starts like a
 * word. That leaves a hash literal (`{Foo => 1}`, `{a: 1}`), an RBS record
 * (`{ closed: bool }`) and string interpolation (`#{Foo}`) as text.
 */
const YARD_LINK_RE = /(?<!#)\{(#[A-Za-z_]\w*[?!=]?|(?:::)?[A-Z]\w*(?:::[A-Z]\w*)*(?:[#.][A-Za-z_]\w*[?!=]?)?)(?:[ \t]+(?=[\w`"'([])([^}\n]*[^}\s]))?\}/g

/** A bare double-backtick literal, which is never a link. */
const LITERAL_RE = /``([^`]+)``/g
/** reST literals can contain single backticks without enabling nested markup. */
const REST_LITERAL_RE = /``((?:[^`]|`(?!`))+)``/g
/** A single-backtick reference, which napoleon also resolves. */
const BACKTICK_RE = /`([^`<>]+)`/g

/** Match equal-length Markdown delimiters without interpreting their code as reST. */
function markdownCode(text: string, masked: string): { start: number; end: number; text: string; ticks: number }[] {
  const runs = [...masked.matchAll(/`+/g)]
  const next = new Map<number, number>()
  const closing = runs.map(() => -1)
  for (let i = runs.length - 1; i >= 0; i--) {
    closing[i] = next.get(runs[i][0].length) ?? -1
    next.set(runs[i][0].length, i)
  }
  const spans: ReturnType<typeof markdownCode> = []
  for (let i = 0; i < runs.length; i++) {
    const open = runs[i]
    let slashes = 0
    for (let at = open.index - 1; at >= 0 && text[at] === '\\'; at--) slashes++
    if (slashes % 2 || closing[i] < 0) continue
    const close = runs[closing[i]]
    let code = text.slice(open.index + open[0].length, close.index).replace(/\r\n?|\n/g, ' ')
    if (code.startsWith(' ') && code.endsWith(' ') && /[^ ]/.test(code)) code = code.slice(1, -1)
    spans.push({ start: open.index, end: close.index + close[0].length, text: code, ticks: open[0].length })
    i = closing[i]
  }
  return spans
}

function labelFor(raw: string): { target: string; label: string } {
  const titled = /^(.*?)\s*<([^>]+)>$/.exec(raw.trim())
  if (titled) return { target: titled[2].trim(), label: titled[1].trim() }
  const t = raw.trim()
  if (t.startsWith('~')) {
    const target = t.slice(1)
    return { target, label: target.split('.').pop() ?? target }
  }
  // The leading dot is kept on the target so the resolver knows this is a
  // relative reference and must not fall through to a global match; the label
  // drops it, which is what Sphinx renders.
  if (t.startsWith('.')) return { target: t, label: t.slice(1) }
  return { target: t, label: t }
}

/**
 * Split doc text into spans.
 *
 * Order matters: double-backtick literals are consumed before single-backtick
 * references, or ``like this`` is read as two adjacent references to nothing.
 */
/**
 * How each language spells a cross-reference in a doc comment.
 *
 * This dispatch is the thing that was missing. Block parsing has always been
 * per-language — NumPy sections for Python, Markdown for the five that write
 * it, Doxygen XML for C++ — but inline parsing was one reST-shaped function
 * for all eight, so Go, Java, .NET, Swift and TypeScript reached the page
 * with every reference rendered as literal text. Measured across the built
 * reference: Python 8.3 links per thousand characters of description, Go and
 * Java and .NET exactly 0.
 *
 * `undefined` means "no language declared", which gets the reST set. That is
 * the historical behaviour and the Python corpus depends on it; a caller who
 * forgets loses the new syntaxes rather than the old ones.
 */
const SYNTAX: Record<string, ReadonlySet<string>> = {
  py: new Set(['rest', 'citation']),
  // Pod::Simple exports local POD targets as roles and external targets as Markdown links.
  perl: new Set(['pod', 'markdown-link']),
  // The RakuDoc adapter resolves L<> links into roles. The exporter writes C<> as a Markdown span, `start` or ` start `, which
  // names a member of the class being described like any other port's code span; a doubled span stays literal.
  raku: new Set(['rest-role', 'markdown-link']),
  rs: new Set(['intra-doc']),
  go: new Set(['go-link']),
  java: new Set(['jsdoc']),
  ts: new Set(['jsdoc', 'markdown-link']),
  php: new Set(['markdown-link']),
  csharp: new Set(['xml-doc']),
  // `.fsi` doc comments are the same XML, parsed by the same `parseXmlDoc`.
  fsharp: new Set(['xml-doc']),
  // DocC gives double backticks a meaning reST reserves for a literal: in a
  // Swift doc comment ``Server`` is a symbol link, not code.
  swift: new Set(['docc']),
  ruby: new Set(['yard']),
  lua: new Set(['markdown-link']),
  cxx: new Set([]),
  kotlin: new Set(['kdoc', 'jsdoc']),
  scala: new Set(['scaladoc', 'jsdoc']),
  clojure: new Set(['cljdoc', 'markdown-link']),
  julia: new Set(['markdown-link', 'documenter']),
  // ExDoc links a Markdown destination written as code: [the server](`LibTmux.Server`).
  elixir: new Set(['markdown-link', 'exdoc']),
  erlang: new Set(['markdown-link', 'exdoc']),
  powershell: new Set(['markdown-link']),
  ocaml: new Set(['odoc', 'markdown-link']),
  // Haddock's producer resolves public links into roles and preserves external Markdown links.
  haskell: new Set(['rest-role', 'markdown-link', 'literal-code']),
}

/**
 * A doc summary as plain prose, in the dialect it was written in.
 *
 * A page's `<meta description>`, its Open Graph card and its JSON-LD all take
 * the summary as a string, so they were serving raw markup: 211 `{@link}`,
 * ``Symbol`` and `<see cref>` across the reference, in exactly the three
 * places a reader never sees them and a search engine only sees them.
 */
export function docSummaryText(text: string, lang?: string): string {
  return tokenizeDoc(text, lang)
    .map((span) =>
      span.kind === 'ref' || span.kind === 'citation' ? span.label : span.text,
    )
    .join('')
}

/**
 * Tokenize doc text into spans. Fenced code is literal: it is cut out first and kept as text, so
 * the backticks of a fence, and the code between two fences, pair with nothing around them.
 */
export function tokenizeDoc(text: string, lang?: string): DocSpan[] {
  const fence = /^ {0,3}(`{3,}|~{3,})[^`~]*$/
  const lines = text.split('\n')
  if (!lines.some((line) => fence.test(line))) return tokenizeRun(text, lang)
  const spans: DocSpan[] = []
  let prose: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const open = fence.exec(lines[i])
    if (!open) {
      prose.push(lines[i])
      continue
    }
    if (prose.length) spans.push(...tokenizeRun(`${prose.join('\n')}\n`, lang))
    prose = []
    const close = new RegExp(`^ {0,3}${open[1][0]}{${open[1].length},}\\s*$`)
    const code = [lines[i]]
    while (++i < lines.length) {
      code.push(lines[i])
      if (close.test(lines[i])) break
    }
    spans.push({ kind: 'text', text: code.join('\n') + (i < lines.length - 1 ? '\n' : '') })
  }
  if (prose.length) spans.push(...tokenizeRun(prose.join('\n'), lang))
  return spans
}

function tokenizeRun(text: string, lang?: string): DocSpan[] {
  const spans: DocSpan[] = []
  let index = 0
  const syntax = lang ? (SYNTAX[lang] ?? new Set<string>()) : SYNTAX.py

  type Hit = { start: number; end: number; span: DocSpan }
  const hits: Hit[] = []

  if (syntax.has('odoc')) {
    // The native exporter preserves references and converts odoc code and URL links to Markdown.
    for (const match of text.matchAll(/\{\{!([^{}\s]+)\}([^{}]*)\}|\{!([^{}\s]+)\}/g)) {
      let target = match[1] ?? match[3]!
      const legacy = /^(type|val|module|module-type|class|class-type|exception|constructor|field):(.+)$/.exec(target)
      const typed = /(?:^|\.)(module-type|class-type|type|val|value|module|class|exception|exn|constructor|const|field|recfield)-([^.]+)$/.exec(target)
      const kind = legacy?.[1] ?? typed?.[1]
      if (legacy) target = legacy[2]!
      else if (typed) target = target.slice(0, typed.index) + (typed[0].startsWith('.') ? '.' : '') + typed[2]!
      const label = match[1] ? match[2]! : target.replace(/(?:^|(?<=\.))(?:module-type|class-type|type|val|value|module|class|exception|exn|constructor|const|field|recfield)-/g, '')
      hits.push({ start: match.index, end: match.index + match[0].length,
        span: { kind: 'ref', role: `odoc:${kind ?? 'any'}`, target, label, ...(match[1] ? { code: false } : {}) } })
    }
  }

  if (syntax.has('documenter')) {
    // Documenter's named @ref destination contains spaces that Markdown URLs cannot.
    for (const match of text.matchAll(/\[(?:(`+)([^\n]*?)\1|([^\]\n]+))\]\(@ref\s+([^\n)]+)\)/g)) {
      hits.push({ start: match.index, end: match.index + match[0].length,
        span: { kind: 'ref', role: 'any', target: match[4].trim(), label: match[1] ? match[2] : match[3] } })
    }
  }
  if (syntax.has('markdown-link') && text.includes('](')) {
    // Authored links own their labels, including generic code and balanced URI parentheses.
    type MarkdownNode = ReturnType<typeof fromMarkdown> | ReturnType<typeof fromMarkdown>['children'][number]
    const labelText = (node: MarkdownNode): string => 'value' in node ? node.value
      : 'children' in node ? node.children.map((child) => labelText(child as MarkdownNode)).join('')
        : 'alt' in node ? node.alt ?? '' : ''
    const visit = (node: MarkdownNode) => {
      if (node.type === 'link') {
        const start = node.position!.start.offset!
        const end = node.position!.end.offset!
        const label = labelText(node)
        const target = node.url
        let span: DocSpan = { kind: 'text', text: text.slice(start, end) }
        const exdoc = syntax.has('exdoc') ? /^`([^`]+)`$/.exec(target)?.[1] : undefined
        if (exdoc) {
          hits.push({ start, end, span: { kind: 'ref', role: 'any', target: exdoc, label } })
          return
        }
        if (syntax.has('documenter') && /^@ref(?:\s|$)/.test(target)) {
          span = { kind: 'ref', role: 'any', target: target.slice(4).trim() || label, label }
        } else if (/^https?:\/\//i.test(target) || !/^(?:[a-z][\w+.-]*:|\/\/)/i.test(target)) {
          span = { kind: 'link', text: label, href: target,
            ...(node.children.length === 1 && node.children[0].type === 'inlineCode' ? { code: true } : {}) }
        }
        hits.push({ start, end, span })
        return
      }
      if ('children' in node) for (const child of node.children) visit(child as Parameters<typeof visit>[0])
    }
    visit(fromMarkdown(text))
  }

  for (const match of text.matchAll(/<kbd>([^<\n]+)<\/kbd>/g)) {
    hits.push({ start: match.index, end: match.index + match[0].length, span: { kind: 'kbd', text: match[1] } })
  }

  if (syntax.has('kdoc') || syntax.has('scaladoc') || syntax.has('cljdoc')) {
    const prose = text.split('')
    for (const pattern of [LITERAL_RE, BACKTICK_RE]) {
      for (const match of text.matchAll(pattern)) {
        for (let i = match.index; i < match.index + match[0].length; i++) prose[i] = ' '
      }
    }
    const wiki = syntax.has('scaladoc') || syntax.has('cljdoc')
    const links = wiki
      ? /\[\[([^\]\s]+)(?:\s+([^\]]+))?\]\]/g
      : /(?<!\[)\[([^\]\n]+)\](?:\[([\w.]+)\])?(?![\](])/g
    for (const match of prose.join('').matchAll(links)) {
      const target = wiki ? match[1] : (match[2] ?? match[1])
      const label = wiki ? (match[2] ?? match[1]) : match[1]
      if (!(syntax.has('cljdoc') ? /^[\w.*+!?<>=&$%/-]+$/ : /^[\w.#]+$/).test(target)) continue
      hits.push({ start: match.index, end: match.index + match[0].length,
        span: { kind: 'ref', role: 'any', target, label,
          ...(syntax.has('cljdoc') ? { explicit: true } : {}) } })
    }
  }

  for (const m of text.matchAll(STRONG_RE)) {
    hits.push({ start: m.index, end: m.index + m[0].length, span: { kind: 'strong', text: m[1] } })
  }

  if (syntax.has('intra-doc')) {
    for (const m of text.matchAll(INTRA_DOC_PAREN_RE)) {
      hits.push({
        start: m.index,
        end: m.index + m[0].length,
        span: { kind: 'ref', role: 'any', target: rustTarget(m[2]), label: m[1] },
      })
    }
    for (const m of text.matchAll(INTRA_DOC_RE)) {
      hits.push({
        start: m.index,
        end: m.index + m[0].length,
        span: { kind: 'ref', role: 'any', target: rustTarget(m[1]), label: m[1] },
      })
    }
    for (const m of text.matchAll(INTRA_DOC_TICK_RE)) {
      hits.push({
        start: m.index,
        end: m.index + m[0].length,
        span: { kind: 'ref', role: 'any', target: m[1], label: m[1] },
      })
    }
  }

  if (syntax.has('go-link')) {
    for (const m of text.matchAll(GO_DOC_LINK_RE)) {
      hits.push({
        start: m.index,
        end: m.index + m[0].length,
        span: { kind: 'ref', role: 'any', target: m[1], label: m[1] },
      })
    }
  }

  if (syntax.has('jsdoc')) {
    for (const m of text.matchAll(JSDOC_CODE_RE)) {
      hits.push({ start: m.index, end: m.index + m[0].length, span: { kind: 'code', text: m[1] } })
    }
    for (const m of text.matchAll(JSDOC_LINK_RE)) {
      // `#member` is javadoc for "in this type"; the resolver reads a leading
      // dot the same way, which is reST's spelling of the same idea.
      const target = m[1].replace(/^#/, '.').replace(/#/g, '.')
      hits.push({
        start: m.index,
        end: m.index + m[0].length,
        span: { kind: 'ref', role: 'any', target, label: m[2]?.trim() || m[1] },
      })
    }
  }

  if (syntax.has('yard')) {
    // A code span is a literal, whatever it holds.
    const literal = markdownCode(text, text)
    for (const m of text.matchAll(YARD_LINK_RE)) {
      const end = m.index + m[0].length
      if (literal.some((code) => code.start < end && code.end > m.index)) continue
      // YARD documents a constructor as `#initialize`; Ruby callers, and the model, use `.new`.
      const target = m[1].replace(/#initialize$/, '.new')
      hits.push({ start: m.index, end, span: { kind: 'ref', role: 'any', target, label: m[2] ?? target } })
    }
  }

  if (syntax.has('xml-doc')) {
    for (const m of text.matchAll(XML_LANGWORD_RE)) {
      hits.push({ start: m.index, end: m.index + m[0].length, span: { kind: 'code', text: m[1] } })
    }
    for (const m of text.matchAll(XML_CODE_RE)) {
      hits.push({ start: m.index, end: m.index + m[0].length, span: { kind: 'code', text: m[1] } })
    }
    for (const m of text.matchAll(XML_PARAMREF_RE)) {
      hits.push({ start: m.index, end: m.index + m[0].length, span: { kind: 'code', text: m[1] } })
    }
    for (const m of text.matchAll(XML_TYPEPARAMREF_RE)) {
      hits.push({ start: m.index, end: m.index + m[0].length, span: { kind: 'ref', role: 'typeparam', target: m[1], label: m[1] } })
    }
    for (const m of text.matchAll(XML_SEE_RE)) {
      // `{T}` spells a generic parameter in a compiler-checked cref; ids carry none.
      const target = m[1].replace(/\(.*$/, '').replace(/\{[^{}]*\}/g, '')
      hits.push({
        start: m.index,
        end: m.index + m[0].length,
        span: { kind: 'ref', role: 'any', target, label: (target.split('.').pop() ?? target).replace(/`+\d+$/, '') },
      })
    }
  }

  if (syntax.has('docc')) {
    const literal = markdownCode(text, text)
    for (const m of text.matchAll(/<doc:([A-Za-z0-9_./#-]+)>/g)) {
      const end = m.index + m[0].length
      if (literal.some((code) => code.start < end && code.end > m.index)) continue
      const page = m[1].split('#')[0].split('/').pop() ?? m[1]
      const label = page.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[-_]+/g, ' ')
      hits.push({ start: m.index, end, span: { kind: 'text', text: label } })
    }
  }

  if (syntax.has('citation')) {
    for (const m of text.matchAll(CITATION_RE)) {
      hits.push({
        start: m.index,
        end: m.index + m[0].length,
        span: { kind: 'citation', target: m[1], label: `[${m[1]}]` },
      })
    }
  }

  if (syntax.has('rest') || syntax.has('rest-role') || syntax.has('pod')) for (const m of text.matchAll(ROLE_RE)) {
    const role = m[1].replace(/^py:/, '')
    const { target, label } = labelFor(m[2])
    if (!ROLES.has(m[1])) {
      // A role this resolver does not handle — `:term:`, `:ref:`, `:doc:` —
      // still has to claim its range. Skipping it outright leaves its
      // backticks visible to the single-backtick fallback below, which then
      // invents a symbol reference out of a glossary term: `:term:`winlinks
      // <winlink>`` was being reported as an unresolved symbol named
      // `winlinks`. Emitting the label as literal text is both correct
      // rendering and correct masking.
      hits.push({ start: m.index, end: m.index + m[0].length, span: { kind: 'text', text: label } })
      continue
    }
    hits.push({
      start: m.index,
      end: m.index + m[0].length,
      span: { kind: 'ref', role, target, label },
    })
  }
  if (syntax.has('rest')) for (const m of text.matchAll(REST_LITERAL_RE)) {
    hits.push({
      start: m.index,
      end: m.index + m[0].length,
      span: { kind: 'code', text: m[1] },
    })
  }
  if (syntax.has('rest')) {
    for (const match of text.matchAll(REST_LINK_RE)) {
      const start = match.index
      const end = start + match[0].length
      if (hits.some((hit) => hit.start < end && hit.end > start)) continue
      const rawLabel = match[1]
      const separator = match[2]
      const rawTarget = match[3]
      let span: DocSpan = { kind: 'text', text: match[0] }
      const delimited = (start === 0 || REST_LINK_START_RE.test(text.slice(Math.max(0, start - 2), start)))
        && (end === text.length || REST_LINK_END_RE.test(text.slice(end, end + 2)))
      /* eslint-disable no-control-regex -- Match Docutils whitespace and its NUL escape markers. */
      const validWhitespace = !/^[\p{White_Space}\u001c-\u001f]/u.test(rawLabel)
        && /^[ \t\r\n]+$/.test(separator)
        && !/^[\p{White_Space}\u001c-\u001f]|[\p{White_Space}\u001c-\u001f]$/u.test(rawTarget)
      if (delimited && validWhitespace) {
        const label = rawLabel.replace(/\\([ \n])|\\([\s\S]?)/g, (_match, _space, char: string | undefined) => char ?? '')
        // Docutils folds URI whitespace before removing native escape markers.
        const target = rawTarget.replace(/\\([\s\S]?)/g, '\u0000$1').split(/\u0000[ \n]/)
          .map((part) => part.replace(/[\p{White_Space}\u001c-\u001f]/gu, '')).join(' ')
          .replaceAll('\u0000', '').replace(/\\_$/, '_')
        try {
          const destination = new URL(target)
          if (/^https?:\/\//i.test(target) && (destination.protocol === 'http:' || destination.protocol === 'https:')) {
            span = { kind: 'link', text: label, href: target }
          }
        } catch {
          // Malformed destinations remain literal.
        }
      }
      /* eslint-enable no-control-regex */
      hits.push({ start, end, span })
    }
  }
  // Single-backtick references are scanned over a *masked* copy, with every
  // range already claimed by a role or a literal blanked out. Filtering
  // matches afterwards is not equivalent and quietly loses references: the
  // pairing is greedy and left-to-right, so an unclaimed backtick can pair
  // with one inside a role and swallow everything between them. In
  // ``:meth:`send keys <Pane.send_keys>` plus `Window`.`` that consumed the
  // `Window` reference entirely.
  // Native tags can contain unmatched ticks; they cannot consume a later code opener.
  // Code units, not code points: `hits` are regex indices into the string.
  const masked = text.split('')
  for (const hit of hits) {
    for (let i = hit.start; i < hit.end; i++) masked[i] = ' '
  }
  if (syntax.has('rest')) {
    for (const m of masked.join('').matchAll(BACKTICK_RE)) {
      const { target, label } = labelFor(m[1])
      hits.push({
        start: m.index,
        end: m.index + m[0].length,
        span: { kind: 'ref', role: 'any', target, label },
      })
    }
  } else {
    for (const code of markdownCode(text, masked.join(''))) {
      const span: DocSpan = syntax.has('odoc') || syntax.has('literal-code') || syntax.has('pod') ? { kind: 'code', text: code.text }
        : code.ticks === 1
        ? { kind: 'ref', role: 'any', target: syntax.has('intra-doc') && RUST_CODE_PATH_RE.test(code.text) ? rustTarget(code.text) : code.text, label: code.text }
        : syntax.has('docc') && code.ticks === 2
          ? { kind: 'ref', role: 'any', target: doccTarget(code.text), label: code.text }
          : { kind: 'code', text: code.text }
      if (lang === 'erlang' && span.kind === 'ref') span.label = span.label.replace(/^[mtc]:/, '')
      hits.push({ start: code.start, end: code.end, span })
    }
  }

  for (const match of text.matchAll(EMPHASIS_RE)) {
    const start = match.index
    const end = start + match[0].length
    if (!hits.some((hit) => hit.start < end && hit.end > start)) {
      hits.push({ start, end, span: { kind: 'emphasis', text: match[1] } })
    }
  }

  if (lang === 'powershell') {
    // Native help stores these references as plain text rather than Markdown.
    // A cmdlet is Verb-Noun, and a verb may be several words: `ConvertTo`.
    const names = /(?<![\w$])(?:\$[A-Za-z_]\w*|(?:LibTmux|System)(?:\.[A-Za-z_]\w*)+|(?:[A-Za-z_]\w*\\)?[A-Z][a-z]+(?:[A-Z][a-z]+)*-[A-Z][A-Za-z0-9]*|-[A-Z][A-Za-z0-9]*)(?!\w)/g
    for (const match of text.matchAll(names)) {
      const start = match.index
      const end = start + match[0].length
      if (hits.some((hit) => hit.start < end && hit.end > start)) continue
      hits.push({ start, end, span: { kind: 'ref',
        role: match[0].startsWith('$') ? 'variable' : 'any', target: match[0], label: match[0] } })
    }
  }

  hits.sort((a, b) => a.start - b.start)
  for (const hit of hits) {
    if (hit.start < index) continue
    if (hit.start > index) spans.push({ kind: 'text', text: text.slice(index, hit.start) })
    spans.push(hit.span)
    index = hit.end
  }
  if (index < text.length) spans.push({ kind: 'text', text: text.slice(index) })
  return spans
}

/** Every reference target in a block of doc text, for index building. */
export function referencesIn(text: string): { role: string; target: string }[] {
  // Bodies may retain narrative code blocks. Their code and delimiter ticks
  // are literals, not cross-references or names to add to the search graph.
  let fence: string | undefined
  const prose = text.split('\n').map((line) => {
    if (fence) {
      if (new RegExp(`^\\s*${fence[0]}{${fence.length},}\\s*$`).test(line)) fence = undefined
      return ''
    }
    const start = /^\s*(`{3,}|~{3,})/.exec(line)
    if (start) { fence = start[1]; return '' }
    return line
  }).join('\n')
  return tokenizeDoc(prose)
    .filter((s): s is Extract<DocSpan, { kind: 'ref' }> => s.kind === 'ref')
    .map(({ role, target }) => ({ role, target }))
}
