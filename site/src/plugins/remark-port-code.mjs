import { exampleSourceKey } from '../lib/example-source.ts'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { resolvePortBody, resolvePortContent } from '../lib/workspace-shared-slots.ts'
import {
  EXCERPT_ATTRIBUTES,
  ExcerptError,
  excerptRequest,
  locateExcerpt,
  pageSource,
  parseFenceAttributes,
  stripBuildMarkers,
  withoutAttributes,
} from '../lib/example-excerpt.ts'
import { citeMeta, excerptMeta, isProgramFile } from '../lib/code-frame.mjs'
/** Static import keeps source bytes available in bundled HTML and Markdown exports. */
import CACHE from '../data/example-sources.json' with { type: 'json' }
import { visit } from 'unist-util-visit'
import { checkoutOverride } from '../../../scripts/lib/port-checkout.mjs'

/**
 * Fence language to port slug. A language absent here — console, json, yaml,
 * toml, diff — belongs to no port and always survives, because it is setup or
 * output rather than a language sample.
 */
/** @type {Record<string, string | undefined>} */
export const LANG_TO_PORT = {
  php: 'php',
  ocaml: 'ocaml',
  lean: 'lean',
  lean4: 'lean',
  python: 'py',
  py: 'py',
  ruby: 'ruby',
  rb: 'ruby',
  erlang: 'erlang',
  erl: 'erlang',
  lua: 'lua',
  lisp: 'lisp',
  commonlisp: 'lisp',
  typescript: 'ts',
  ts: 'ts',
  javascript: 'ts',
  js: 'ts',
  rust: 'rs',
  rs: 'rs',
  go: 'go',
  golang: 'go',
  java: 'java',
  kotlin: 'kotlin',
  clojure: 'clojure',
  scala: 'scala',
  fsharp: 'fsharp',
  fs: 'fsharp',
  'f#': 'fsharp',
  csharp: 'csharp',
  cs: 'csharp',
  'c#': 'csharp',
  cpp: 'cxx',
  'c++': 'cxx',
  cxx: 'cxx',
  swift: 'swift',
}

/** Checkout locations used to refresh the revision-bound cache. */
export const CHECKOUTS = {
  php: '~/work/libtmux/libtmux-php',
  ocaml: '~/work/libtmux/libtmux-ocaml-docs-site',
  erlang: '~/work/libtmux/libtmux-erlang-docs-site',
  py: '~/work/python/libtmux',
  ruby: '~/work/libtmux/libtmux-ruby-docs',
  lua: '~/work/libtmux/libtmux-lua-docs',
  powershell: '~/work/libtmux/libtmux-powershell-docs-site',
  julia: '~/work/libtmux/libtmux-julia-docs-site',
  lisp: '~/work/libtmux/libtmux-lisp-docs-site',
  ts: '~/work/libtmux/libtmux-ts-docs',
  rs: '~/work/libtmux/libtmux-rs-docs',
  go: '~/work/libtmux/libtmux-go-docs',
  java: '~/work/libtmux/libtmux-java-docs',
  // Wrappers quote the parent repository's native, executable examples.
  kotlin: '~/work/libtmux/libtmux-java',
  scala: '~/work/libtmux/libtmux-java',
  fsharp: '~/work/libtmux/libtmux-dotnet',
  csharp: '~/work/libtmux/libtmux-dotnet-docs',
  cxx: '~/work/libtmux/libtmux-cxx-docs',
  swift: '~/work/libtmux/libtmux-swift-docs',
}

export const expand = (p) => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : p)

/**
 * Python's workspace manager and MCP server are packages of other
 * repositories; every other port keeps its products beside the library.
 * The overrides are the names `gen-api-model.mjs` reads for the same checkouts.
 */
const PRODUCT_CHECKOUTS = {
  'py/workspace': { variable: 'LIBTMUX_DOCS_WORKSPACE_PY', fallback: '~/work/python/tmuxp' },
  'py/mcp': { variable: 'LIBTMUX_DOCS_MCP_PY', fallback: '~/work/python/libtmux-mcp' },
}

/**
 * A source-bound CI build supplies its selected checkout through an override.
 * A product's file is read from the checkout of the repository that holds it.
 */
export function checkoutFor(owner, product) {
  const own = product ? PRODUCT_CHECKOUTS[`${owner}/${product}`] : undefined
  if (own) return expand(process.env[own.variable] || own.fallback)
  return checkoutOverride(owner) ?? expand(CHECKOUTS[owner] || '')
}

/**
 * Parse `file="examples/x.py"`, `region="name"` and the excerpt attributes
 * `excerpt`, `from` and `to` out of a fence's meta.
 * @param {string | null | undefined} meta
 * @returns {{ file?: string, region?: string, excerpt?: string, from?: string, to?: string }}
 */
export function parseMeta(meta) {
  return parseFenceAttributes(meta)
}

/**
 * The excerpt a fence asks for, if any. A malformed one fails the build with
 * the page's path, like a missing source.
 */
function excerptOf(meta, pagePath) {
  try {
    return excerptRequest(meta)
  } catch (error) {
    throw failure(error, pagePath)
  }
}

function failure(error, pagePath) {
  return error instanceof ExcerptError ? new Error(`${pagePath ?? 'page'}: ${error.message}`) : error
}

/**
 * The text of an excerpt fence and the source lines it quotes. A page source
 * is a titled block of the same page, which is the program its native run and
 * hash check cover; a file source is read from the port's revision-bound cache.
 */
function readExcerpt(owner, request, blocks, pagePath) {
  const { source } = request
  const label = `${pagePath ?? 'page'}: excerpt of ${source.name}`
  try {
    if (source.kind === 'file' && !owner) throw new ExcerptError(`${label}: file= needs a fence in a port's language`)
    const text = source.kind === 'page'
      ? pageSource(blocks, source.name, label)
      : readFence(owner, { file: source.name }, pagePath)
    return locateExcerpt(text, request, label)
  } catch (error) {
    if (error instanceof ExcerptError) throw new Error(error.message)
    throw error
  }
}

/** Every fenced block of a Markdown body with its info string and text. */
function fencedBlocks(body) {
  const blocks = []
  let fence
  for (const line of body.split('\n')) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!fence && marker && !(marker[1][0] === '`' && marker[2].includes('`'))) {
      fence = { marker: marker[1][0], length: marker[1].length, meta: /^\S*(.*)$/.exec(marker[2].trimStart())[1], lines: [] }
    } else if (fence && marker && marker[1][0] === fence.marker
      && marker[1].length >= fence.length && !marker[2].trim()) {
      blocks.push({ meta: fence.meta, value: fence.lines.join('\n') })
      fence = undefined
    } else if (fence) fence.lines.push(line)
  }
  return blocks
}

/** The Markdown twin uses the same prose ownership and source reader as HTML. */
export function resolvePortCode(body, port, authoredPort, link = (href) => href) {
  const out = []
  let fence
  const selected = resolvePortBody(body, authoredPort || port)
  const blocks = fencedBlocks(selected)
  for (const line of selected.split('\n')) {
    const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
    if (!fence && marker && !(marker[1][0] === '`' && marker[2].includes('`'))) {
      const [, language = '', metadata = ''] = /^(\S*)(.*)$/.exec(marker[2].trimStart())
      const owner = LANG_TO_PORT[language.toLowerCase()]
      const dropping = Boolean(port && owner && owner !== port && authoredPort !== port)
      const meta = parseMeta(metadata)
      const excerpt = dropping ? undefined : excerptOf(meta, 'Markdown export')
      fence = { marker: marker[1][0], length: marker[1].length, dropping, replaced: Boolean(excerpt || (meta.file && owner)) }
      if (dropping) continue
      // The anchors name lines of the source; the export carries the lines.
      const info = excerpt ? [language, withoutAttributes(metadata, EXCERPT_ATTRIBUTES)].filter(Boolean).join(' ') : undefined
      out.push(info === undefined ? line : line.slice(0, line.length - marker[2].length) + info)
      if (excerpt) out.push(readExcerpt(owner, excerpt, blocks, 'Markdown export').text)
      else if (fence.replaced) out.push(readFence(owner, meta, 'Markdown export'))
    } else if (fence && marker && marker[1][0] === fence.marker
      && marker[1].length >= fence.length && !marker[2].trim()) {
      if (!fence.dropping) out.push(line)
      fence = undefined
    } else if (!fence?.dropping && !fence?.replaced) {
      out.push(fence ? line : rewriteMarkdownLinks(line, link))
    }
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n')
}

/** Rewrite authored destinations while preserving labels and literal inline code. */
export function rewriteMarkdownLinks(text, link) {
  return text
    .replace(/(`+).*?\1|(\]\()(<[^<>\n]*>|[^\s)]+)(?=[\s)])/g, (all, code, prefix, href) => code ? all : `${prefix}${destination(href)}`)
    .replace(/^( {0,3}\[[^\]]+\]:\s*)(<[^<>\n]*>|\S+)/gm, (_all, prefix, href) => `${prefix}${destination(href)}`)
  function destination(href) {
    return href.startsWith('<') && href.endsWith('>') ? `<${link(href.slice(1, -1))}>` : link(href)
  }
}

/**
 * Slice a file between `# region: name` / `# endregion` style markers, so a
 * page can quote one function out of a longer tested example. The comment
 * leader varies by language, so match the marker text rather than the syntax.
 */
function sliceRegion(source, region) {
  const lines = source.split('\n')
  const start = lines.findIndex((l) => new RegExp(`region:\\s*${region}\\b`).test(l))
  if (start === -1) return null
  const end = lines.findIndex((l, i) => i > start && /endregion\b/.test(l))
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n')
}

/** The last path segment of a source file, for a frame header. */
const baseName = (path) => path.slice(path.lastIndexOf('/') + 1)

/**
 * The info string with each attribute the author left out filled in. An
 * author's own `title`, `frame`, `role` or `lines` always wins.
 * @param {string | null | undefined} meta
 * @param {Record<string, string>} defaults
 */
function withFrameAttributes(meta, defaults) {
  const given = parseMeta(meta)
  const added = Object.entries(defaults).filter(([name]) => given[name] === undefined)
    .map(([name, value]) => `${name}="${value}"`)
  return [meta?.trim(), ...added].filter(Boolean).join(' ')
}

/** The titles of the page's own blocks that an excerpt quotes: each is a complete program. */
function quotedTitles(blocks) {
  const titles = new Set()
  for (const block of blocks) {
    try {
      const request = excerptRequest(parseMeta(block.meta))
      if (request?.source.kind === 'page') titles.add(request.source.name)
    } catch {
      // The block's own visit reports a malformed excerpt with the page path.
    }
  }
  return titles
}

/** The key a complete program is quoted by: its title on the page, or the cached file of a port. */
const programKey = (owner, source) => (source.kind === 'page' ? `page:${source.name}` : `file:${owner}:${source.name}`)

export function remarkPortCode() {
  const port = process.env.LIBTMUX_DOCS_PORT || ''
  const processor = this

  return (tree, file) => {
    const removals = []
    // A language-owned guide may also show its parent's API or build files.
    // Filter alternate examples only in the shared, cross-language prose.
    const authoredPort = file?.data?.astro?.frontmatter?.port
    const onExamplePage = /(?:^|\/)examples(?:\/|\.mdx?$)/.test(String(file?.path ?? '').replace(/^.*\/content\/docs\//, ''))
    const raw = String(file?.value ?? '')
    const { body: selected, portAt } = resolvePortContent(raw, authoredPort || port || undefined)
    // Parse the selected source before headings, highlighting or API linking.
    // The Markdown export uses the same selector, including nested regions.
    if (raw !== selected) tree.children = processor.parse(selected).children

    visit(tree, ['inlineCode', 'link', 'linkReference'], (node) => {
      const owner = portAt(node.position?.start.offset ?? -1)
      if (!owner) return
      node.data ??= {}
      node.data.hProperties = { ...node.data.hProperties, dataDocPort: owner }
    })

    // An excerpt quotes a titled block of its own page, wherever the block sits.
    const blocks = []
    visit(tree, 'code', (node) => { blocks.push({ meta: node.meta, value: node.value }) })
    const quoted = quotedTitles(blocks)

    // The lines of each complete program that the page's excerpts quote (record 0054): the program numbers them,
    // and each excerpt's range links to them. A file is a program of the page only when the page includes it whole.
    const cited = new Map()
    const programs = new Set()
    visit(tree, 'code', (node) => {
      const owner = LANG_TO_PORT[(node.lang || '').toLowerCase()]
      if (port && owner && owner !== port && authoredPort !== port) return
      const meta = parseMeta(node.meta)
      const excerpt = excerptOf(meta, file?.path)
      if (!excerpt) {
        if (meta.file && owner && !meta.region) programs.add(programKey(owner, { kind: 'file', name: meta.file }))
        return
      }
      const key = programKey(owner, excerpt.source)
      const { start, end } = readExcerpt(owner, excerpt, blocks, file?.path)
      cited.set(key, [...(cited.get(key) ?? []), { start, end }])
    })
    for (const title of quoted) programs.add(programKey(undefined, { kind: 'page', name: title }))

    visit(tree, 'code', (node, _index, parent) => {
      const lang = (node.lang || '').toLowerCase()
      const owner = LANG_TO_PORT[lang]
      const meta = parseMeta(node.meta)

      if (port && owner && owner !== port && authoredPort !== port) {
        removals.push([parent, node])
        return
      }

      const excerpt = excerptOf(meta, file?.path)
      if (excerpt) {
        const { text, start, end } = readExcerpt(owner, excerpt, blocks, file?.path)
        node.value = text
        // The frame names the file and the lines, and numbers the rows from the source's own count.
        node.meta = withFrameAttributes(withoutAttributes(node.meta, EXCERPT_ATTRIBUTES),
          parseFenceAttributes(excerptMeta({
            title: baseName(excerpt.source.name), ranges: [{ start, end }],
            // The range links to the complete program where the page shows one.
            program: programs.has(programKey(owner, excerpt.source)) ? baseName(excerpt.source.name) : undefined,
          })))
        return
      }

      // A fence may name a file in that port's checkout instead of carrying a
      // copy of it. Reading it at build time is what stops a snippet drifting
      // from the code its own repository tests.
      if (meta.file && owner) {
        node.value = readFence(owner, meta, file?.path)
        // A whole file, not a region of it, is a complete program.
        if (!meta.region) {
          const cite = citeMeta(cited.get(programKey(owner, { kind: 'file', name: meta.file })) ?? [])
          node.meta = withFrameAttributes(node.meta, { title: baseName(meta.file), frame: 'code', role: 'program', ...(cite ? { cite } : {}) })
        }
        return
      }

      // The block an excerpt quotes is the complete program, and an author may say so of any block.
      // An example page builds up to its program, so a file it shows whole is one too, build files aside.
      const wholeProgram = meta.title !== undefined
        && (quoted.has(meta.title) || (onExamplePage && isProgramFile(meta.title, lang)))
      if (wholeProgram || meta.role !== undefined) {
        const cite = meta.title === undefined ? undefined : citeMeta(cited.get(programKey(undefined, { kind: 'page', name: meta.title })) ?? [])
        node.meta = withFrameAttributes(node.meta, { frame: 'code', ...(meta.role === undefined ? { role: 'program' } : {}), ...(cite ? { cite } : {}) })
      }

    })

    for (const [parent, node] of removals) {
      const i = parent.children.indexOf(node)
      if (i !== -1) parent.children.splice(i, 1)
    }
  }
}

/**
 * @param {string} owner
 * @param {{ file?: string, region?: string }} meta
 * @param {string} [pagePath]
 * @returns {string}
 */
export function readFence(owner, meta, pagePath) {
  const cached = CACHE[exampleSourceKey(owner, meta.file)]
  // Assembly refreshes the cache with git show at the documented revision.
  // Reading a nearby working tree here would silently replace those bytes.
  let source = cached?.content
  if (process.env.LIBTMUX_DOCS_PORT === owner && process.env.LIBTMUX_DOCS_SOURCE_SHA
      && cached?.revision !== process.env.LIBTMUX_DOCS_SOURCE_SHA) {
    throw new Error(`${pagePath ?? 'page'}: ${owner}:${meta.file} does not match the selected source revision`)
  }

  if (source === undefined) {
    // Fail the build rather than ship a silently empty example: a missing
    // tested source is exactly the drift this is meant to catch.
    throw new Error(
      `${pagePath ?? 'page'}: cannot inline ${meta.file} for ${owner} — ` +
        'site/src/data/example-sources.json (run scripts/gen-example-sources.mjs)',
    )
  }

  if (meta.region) {
    const sliced = sliceRegion(source, meta.region)
    if (sliced === null) {
      throw new Error(
        `${pagePath ?? 'page'}: cannot inline ${meta.file} for ${owner} — region "${meta.region}" not found`,
      )
    }
    source = sliced
  }
  // A reader sees the program, not the comments the port's own tooling reads. The page's
  // complete program and its excerpts both come through here, so their line numbers agree.
  return stripBuildMarkers(source).replace(/\s+$/, '')
}
