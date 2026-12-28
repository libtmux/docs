#!/usr/bin/env node
/**
 * Name, for every file a built tree cites, the last commit that changed it: source-commits.mjs TREE CHECKOUT
 *
 * A build names the commit it was made from. Half a port's pages cite its source, so a commit that touched none of it,
 * such as a new workflow, changed them all and every one was uploaded again. The commit that last changed a file holds
 * the same bytes, so its link shows the same lines and stays the same until the file changes.
 *
 * The generators and pages write a citation in a dozen places. This reads the finished tree instead, and knows a
 * citation by its commit, which only this repository's checkout has. build-provenance.json is written afterwards and
 * records the commit that was built.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const TEXT = /\.(?:html|md|json|txt|xml)$/
const LINK = /\/(?:blob|tree|raw|blame|edit)\/$/
const LINKED = /\/([^\s"'<>#?&\\|`)\]]+)/y
const KEY = /(?:"|&quot;)(?:ref|revision|extractedRevision)(?:"|&quot;):\s*(?:"|&quot;)$/
const FILE = /(?:"|&quot;)(?:path|file)(?:"|&quot;):\s*(?:"|&quot;)([^"&\\]+)(?:"|&quot;)/
/** Folders a port's documentation and workflows live in. What a reader installs is outside them. */
const APART = /^(?:docs|\.github)\//
/** The page that shows one source file: `reference/sources/<file>/`. */
const SOURCE_PAGE = /(?:^|\/)reference\/sources\/(.+?)(?:\/index\.html|\.md)$/

/**
 * What each commit on the checked-out branch changed, following first parents. A merge there changed what it brought
 * in, so at the commit this names, a file is what it is at the later one. In a shallow clone the oldest commit is
 * taken to have changed everything, which leaves a citation at or after it.
 */
export function sourceHistory(checkout) {
  const log = execFileSync('git', ['-C', checkout, '-c', 'log.showSignature=false', 'log', '--first-parent', '-m',
    '--name-only', '--no-renames', '-z', '--format=%x01%H'], { encoding: 'utf8', maxBuffer: 1 << 30 })
  const line = []
  const changes = new Map()
  const port = []
  const note = (path) => {
    const at = changes.get(path)
    if (!at) changes.set(path, [line.length - 1])
    else if (at.at(-1) !== line.length - 1) at.push(line.length - 1)
  }
  for (const entry of log.split('\0')) {
    const text = entry.replace(/^\n/, '')
    if (text.startsWith('\x01')) line.push(text.slice(1))
    else if (text) {
      if (!APART.test(text) && port.at(-1) !== line.length - 1) port.push(line.length - 1)
      for (let path = text; path; path = path.slice(0, Math.max(path.lastIndexOf('/'), 0))) note(path)
    }
  }
  const order = new Map(line.map((sha, index) => [sha, index]))
  return {
    head: line[0],
    order,
    /** The last commit up to `commit` that changed `path`, a file or a folder. */
    changed(commit, path) {
      const from = order.get(commit)
      return from === undefined ? undefined : line[changes.get(path)?.find((index) => index >= from)]
    },
    /** The last commit up to `commit` that changed the port itself: anything but its documentation and workflows. */
    port(commit) {
      const from = order.get(commit)
      return from === undefined ? undefined : line[port.find((index) => index >= from)]
    },
  }
}

/** Where each commit is: every run of 40 hexadecimal digits. One character in 40 is enough to rule out the rest. */
function* commits(text) {
  const hex = (at) => { const code = text.charCodeAt(at); return (code > 47 && code < 58) || (code > 96 && code < 103) }
  for (let end = 39; end < text.length;) {
    let before = end
    while (before > end - 40 && hex(before)) before -= 1
    if (before > end - 40) { end = before + 40; continue }
    let after = end + 1
    while (hex(after)) after += 1
    if (after === end + 1 && !hex(before)) yield end - 39
    end = after + 40
  }
}

/** The path cited with the commit at `at`: the rest of a link, or the file its JSON object names. */
function citedPath(text, at) {
  if (LINK.test(text.slice(Math.max(0, at - 8), at))) {
    LINKED.lastIndex = at + 40
    const path = LINKED.exec(text)?.[1]
    try { return path && decodeURIComponent(utf8(path)) } catch { return path }
  }
  if (!KEY.test(text.slice(Math.max(0, at - 40), at))) return undefined
  const path = FILE.exec(text.slice(text.lastIndexOf('{', at), text.indexOf('}', at)))?.[1]
  return path && utf8(path)
}

/** Files are read as one character for each byte, so that what is not replaced is written back as it was. */
const utf8 = (bytes) => Buffer.from(bytes, 'latin1').toString()

export function citeLastChanges(tree, checkout) {
  const { head, order, changed, port } = sourceHistory(checkout)
  const label = new RegExp(`(?<=@)${head.slice(0, 12)}(?![0-9a-f])`, 'g')
  const bare = new RegExp(`(?<![0-9a-f])${head}(?![0-9a-f])`, 'g')
  const counts = { cited: 0, files: 0, unknown: new Set() }
  const waiting = []
  let newest = port(head)
  const cite = (commit, path) => {
    let found = changed(commit, path)
    for (let end = path.length; !found && /[.,;:!/]/.test(path[end - 1] ?? ''); end -= 1) found = changed(commit, path.slice(0, end - 1))
    if (!found) { counts.unknown.add(path); return undefined }
    counts.cited += 1
    if (newest === undefined || order.get(found) < order.get(newest)) newest = found
    return found
  }
  for (const entry of readdirSync(tree, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || !TEXT.test(entry.name)) continue
    const file = join(entry.parentPath, entry.name)
    const before = readFileSync(file, 'latin1')
    const page = SOURCE_PAGE.exec(relative(tree, file).split(sep).join('/'))
    const own = page && changed(head, page[1])
    let [after, done, pathless] = ['', 0, false]
    for (const at of commits(before)) {
      const commit = before.slice(at, at + 40)
      if (!order.has(commit)) continue
      const path = citedPath(before, at)
      const found = path && cite(commit, path)
      if (!found && commit === head) pathless = true
      after += before.slice(done, at) + (found || (commit === head && own) || commit)
      done = at + 40
    }
    after += before.slice(done)
    const text = own ? after.replace(label, own.slice(0, 12)) : after
    if (!own && (pathless || label.test(text))) waiting.push({ file, before, text })
    else if (text !== before) { writeFileSync(file, text, 'latin1'); counts.files += 1 }
    label.lastIndex = 0
  }
  // A commit named without a file stands for the whole port, as in an install command. It is the port's last change, or
  // the newest one cited if that is later: at that one, every file is current.
  for (const { file, before, text } of waiting) {
    const after = newest ? text.replace(bare, newest).replace(label, newest.slice(0, 12)) : text
    if (after !== before) { writeFileSync(file, after, 'latin1'); counts.files += 1 }
  }
  return { ...counts, head, newest }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [tree, checkout] = process.argv.slice(2)
  if (!tree || !checkout) { console.error('usage: source-commits.mjs TREE CHECKOUT'); process.exit(2) }
  const { cited, files, unknown, head, newest } = citeLastChanges(tree, checkout)
  console.log(`source-commits: ${cited} citations in ${files} files name the commit that last changed what they cite; ` +
    `built from ${head.slice(0, 12)}, newest cited ${newest?.slice(0, 12) ?? 'none'}`)
  if (unknown.size) console.log(`source-commits: ${unknown.size} cited paths are not in this checkout: ${[...unknown].slice(0, 5).join(', ')}`)
}
