import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { AstroIntegration } from 'astro'
import { parse, parseFragment, type DefaultTreeAdapterMap } from 'parse5'

type Node = DefaultTreeAdapterMap['node']
type Element = DefaultTreeAdapterMap['element']

const PRODUCTION_ORIGIN = 'https://libtmux.org'
/** Elements that `installExternalLinks` treats as a link's icon, not its label. */
const MEDIA = new Set(['svg', 'img', 'picture', 'canvas'])
/** A page with no absolute or protocol-relative `href` has nothing to mark. */
const MAYBE_EXTERNAL = /\bhref\s*=\s*["']?\s*(?:https?:)?\/\//i

// An SVG link's `xlink:href` has the local name `href` too, but `getAttribute('href')` does not read it.
const attribute = (element: Element, name: string) => element.attrs.find((attr) => attr.name === name && !attr.prefix)?.value
const hasAttribute = (element: Element, name: string) => element.attrs.some((attr) => attr.name === name && !attr.prefix)
const isElement = (node: Node): node is Element => 'tagName' in node
const childrenOf = (node: Node) => ('childNodes' in node ? node.childNodes : [])

/** An element the runtime strips before it reads a link's label. */
function isDecoration(element: Element): boolean {
  return MEDIA.has(element.tagName) || hasAttribute(element, 'hidden') || attribute(element, 'aria-hidden') === 'true'
    || (attribute(element, 'class')?.split(/\s+/).some((name) => name === 'sr-only' || name === 'visually-hidden') ?? false)
}

function hasMedia(node: Node): boolean {
  return childrenOf(node).some((child) => isElement(child) && (MEDIA.has(child.tagName) || hasMedia(child)))
}

function labelText(node: Node): string {
  return childrenOf(node).map((child) => {
    if (isElement(child)) return isDecoration(child) ? '' : labelText(child)
    return 'value' in child && child.nodeName === '#text' ? child.value : ''
  }).join('')
}

/** The same rule as `iconOnly` in `public/_shell/external-links.js`: a link with an icon and no visible text. */
function isIconOnly(link: Element): boolean {
  return hasMedia(link) && labelText(link).trim() === ''
}

/** The attribute text to insert after the link's last attribute, and where; none when the link needs nothing. */
function markLink(link: Element, internal: ReadonlySet<string>): [number, string] | undefined {
  const href = attribute(link, 'href')
  const attrs = link.sourceCodeLocation?.attrs
  if (href === undefined || !attrs) return
  let url: URL
  try { url = new URL(href, PRODUCTION_ORIGIN) } catch { return }
  if (!/^https?:$/.test(url.protocol) || internal.has(url.origin)) return
  const added = (hasAttribute(link, 'data-external-link') ? '' : ` data-external-link="${url.hostname}"`)
    + (!hasAttribute(link, 'data-external-link-icon') && isIconOnly(link) ? ' data-external-link-icon' : '')
  if (!added) return
  return [Math.max(...Object.values(attrs).map((location) => location.endOffset)), added]
}

const RAW_TEXT_TAGS = new Set(['script', 'style', 'textarea', 'title', 'xmp', 'noembed', 'noframes', 'iframe'])

function isAsciiWhitespace(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d
}

function isTagNameBoundary(code: number): boolean {
  return Number.isNaN(code) || isAsciiWhitespace(code) || code === 0x2f || code === 0x3e
}

function findTagEnd(html: string, from: number): number {
  let quote = 0
  for (let i = from; i < html.length; i++) {
    const code = html.charCodeAt(i)
    if (quote !== 0) {
      if (code === quote) quote = 0
    } else if (code === 0x22 || code === 0x27) {
      quote = code
    } else if (code === 0x3e) {
      return i
    }
  }
  return -1
}

function findRawTextClose(html: string, tagName: string, from: number): number {
  let pos = from
  while (pos < html.length) {
    const lt = html.indexOf('</', pos)
    if (lt < 0) return html.length
    const nameStart = lt + 2
    const nameEnd = nameStart + tagName.length
    if (html.slice(nameStart, nameEnd).toLowerCase() === tagName && isTagNameBoundary(html.charCodeAt(nameEnd))) {
      const gt = html.indexOf('>', nameEnd)
      return gt < 0 ? html.length : gt + 1
    }
    pos = lt + 2
  }
  return html.length
}

/**
 * Extract `<a ...>...</a>` slices whose start tag contains `//`, or `null` when
 * complex markup (unclosed `<a>`, nested `<svg>` around `<a>`, comments/rawtext
 * inside `<a>`) warrants a full document parse.
 */
function findCandidateAnchorSlices(html: string): { start: number; slice: string }[] | null {
  const slices: { start: number; slice: string }[] = []
  let svgDepth = 0
  let pos = 0
  while (pos < html.length) {
    const lt = html.indexOf('<', pos)
    if (lt < 0) break
    const next = html.charCodeAt(lt + 1)
    if (next === 0x21) {
      if (html.startsWith('<!--', lt)) {
        const end = html.indexOf('-->', lt + 4)
        if (end < 0) break
        pos = end + 3
      } else {
        const end = html.indexOf('>', lt + 2)
        if (end < 0) break
        pos = end + 1
      }
      continue
    }
    if (next === 0x2f) {
      const gt = html.indexOf('>', lt + 2)
      if (gt < 0) break
      if (svgDepth > 0 && html.slice(lt + 2, lt + 5).toLowerCase() === 'svg' && isTagNameBoundary(html.charCodeAt(lt + 5))) {
        svgDepth--
      }
      pos = gt + 1
      continue
    }
    let nameEnd = lt + 1
    while (nameEnd < html.length) {
      const code = html.charCodeAt(nameEnd)
      if ((code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39) || code === 0x2d) {
        nameEnd++
      } else {
        break
      }
    }
    if (nameEnd === lt + 1 || !isTagNameBoundary(html.charCodeAt(nameEnd))) {
      pos = lt + 1
      continue
    }
    const tagName = html.slice(lt + 1, nameEnd).toLowerCase()
    const gt = findTagEnd(html, nameEnd)
    if (gt < 0) return null
    if (tagName === 'plaintext') break
    if (RAW_TEXT_TAGS.has(tagName)) {
      pos = findRawTextClose(html, tagName, gt + 1)
      continue
    }
    if (tagName === 'svg') {
      if (html.charCodeAt(gt - 1) !== 0x2f) svgDepth++
      pos = gt + 1
      continue
    }
    if (tagName !== 'a') {
      pos = gt + 1
      continue
    }
    const openTag = html.slice(lt, gt + 1)
    if (!openTag.includes('//')) {
      pos = gt + 1
      continue
    }
    if (svgDepth > 0) return null
    // Find the matching </a>, falling back on unclosed or nested edge cases.
    let scan = gt + 1
    let closeEnd = -1
    while (scan < html.length) {
      const innerLt = html.indexOf('<', scan)
      if (innerLt < 0) return null
      if (html.startsWith('<!--', innerLt)) return null
      if (html.charCodeAt(innerLt + 1) === 0x2f) {
        if (html.slice(innerLt + 2, innerLt + 3).toLowerCase() === 'a' && isTagNameBoundary(html.charCodeAt(innerLt + 3))) {
          const innerGt = html.indexOf('>', innerLt + 3)
          if (innerGt < 0) return null
          closeEnd = innerGt + 1
          break
        }
        const innerGt = html.indexOf('>', innerLt + 2)
        if (innerGt < 0) return null
        scan = innerGt + 1
        continue
      }
      const c1 = html.charCodeAt(innerLt + 1)
      if ((c1 === 0x61 || c1 === 0x41) && isTagNameBoundary(html.charCodeAt(innerLt + 2))) return null
      const innerGt = findTagEnd(html, innerLt + 1)
      if (innerGt < 0) return null
      scan = innerGt + 1
    }
    if (closeEnd < 0) return null
    slices.push({ start: lt, slice: html.slice(lt, closeEnd) })
    pos = closeEnd
  }
  return slices
}

/**
 * Mark the links that leave the site, in the HTML itself.
 *
 * The glyph rule in `public/_shell/external-links.css` matches `a[data-external-link]`, and
 * `installExternalLinks` sets that attribute once the page has parsed. A link the parser has already
 * painted then grows its glyph and pushes the text after it. Writing the attributes into the built
 * HTML puts the glyph in the first layout. The runtime still adds the title and description, and
 * marks links that arrive later, using the same origin and icon-only rules.
 *
 * `site` is the build's own origin. `https://libtmux.org` is always internal too, so a preview
 * published under a path prefix does not mark links to the production site. Only the attributes are
 * inserted; the rest of the page is returned byte for byte, and a marked page is returned unchanged.
 */
export function markExternalLinks(html: string, site: string = PRODUCTION_ORIGIN): string {
  if (!MAYBE_EXTERNAL.test(html)) return html
  const internal = new Set([new URL(site).origin, PRODUCTION_ORIGIN])
  // Keyed by offset: the parser may clone an element it reconstructs, and both copies share one start tag.
  const edits = new Map<number, string>()
  const candidates = findCandidateAnchorSlices(html)
  if (candidates !== null) {
    if (candidates.length === 0) return html
    let fallback = false
    for (const { start, slice } of candidates) {
      const fragment = parseFragment(slice, { sourceCodeLocationInfo: true })
      const link = fragment.childNodes[0]
      if (!link || !isElement(link) || link.tagName !== 'a') {
        fallback = true
        break
      }
      const edit = markLink(link, internal)
      if (edit) edits.set(start + edit[0], edit[1])
    }
    if (!fallback) {
      if (edits.size === 0) return html
      const pieces: string[] = []
      let from = 0
      for (const [offset, text] of [...edits].sort((a, b) => a[0] - b[0])) {
        pieces.push(html.slice(from, offset), text)
        from = offset
      }
      pieces.push(html.slice(from))
      return pieces.join('')
    }
    edits.clear()
  }
  const tree = parse(html, { scriptingEnabled: false, sourceCodeLocationInfo: true })
  const visit = (node: Node) => {
    if (isElement(node) && node.tagName === 'a') {
      const edit = markLink(node, internal)
      if (edit) edits.set(edit[0], edit[1])
    }
    if ('content' in node) visit(node.content)
    childrenOf(node).forEach(visit)
  }
  visit(tree)
  if (edits.size === 0) return html
  const pieces: string[] = []
  let from = 0
  for (const [offset, text] of [...edits].sort((a, b) => a[0] - b[0])) {
    pieces.push(html.slice(from, offset), text)
    from = offset
  }
  pieces.push(html.slice(from))
  return pieces.join('')
}

/** Mark every built page under `directory`, and return how many changed. */
export function markExternalLinksIn(directory: string, site?: string): number {
  let marked = 0
  for (const page of (readdirSync(directory, { recursive: true }) as string[]).filter((file) => file.endsWith('.html'))) {
    const path = join(directory, page)
    const html = readFileSync(path, 'utf8')
    const next = markExternalLinks(html, site)
    if (next === html) continue
    writeFileSync(path, next)
    marked++
  }
  return marked
}

/** Mark the links that leave the site on every page of the build, so the glyph is in the first paint. */
export function externalLinks(): AstroIntegration {
  let site = PRODUCTION_ORIGIN
  return {
    name: 'libtmux:external-links',
    hooks: {
      'astro:config:done': ({ config }) => {
        site = config.site ?? PRODUCTION_ORIGIN
      },
      'astro:build:done': ({ dir, logger }) => {
        logger.info(`${markExternalLinksIn(fileURLToPath(dir), site)} pages carry the external-link marker in their HTML`)
      },
    },
  }
}
