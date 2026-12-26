#!/usr/bin/env node
/*
 * Every reference page canonicalises to itself.
 *
 * `pagePath` was once composed from the symbol rather than from the
 * route, so every page in all eight ports declared a canonical without the
 * port segment, the same URL for any two ports sharing a symbol slug.
 *
 * Nothing caught it. The pages are noindex today, so no ranking moved; the
 * links in them all resolve, so check-links passed; and no test asserts a
 * canonical anywhere. It would have become live the moment `/reference/` was
 * promoted to indexable, which is the stated plan.
 *
 * Usage: node scripts/check-canonicals.mjs [site-dir]
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { referenceDirs } from './reference-trees.mjs'

const { PORTS: PORT_DEFS } = await import(`file://${join(dirname(fileURLToPath(import.meta.url)), '../site/src/lib/ports.ts')}`)
const PORTS = PORT_DEFS.map((p) => p.slug)

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const defaultSite = join(repoRoot, '_site')
const siteDir = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? defaultSite
const root = process.env.LIBTMUX_DOCS_ROOT || '/'

if (!existsSync(siteDir)) {
  console.error(`check-canonicals: no site at ${siteDir} — run ./scripts/build-site.sh`)
  process.exit(1)
}

// A tree mid-assembly answers this question wrongly in both directions. Same
// kernel-exact test as check-edge-extensions and site/test/site-root.ts; kept
// inline because every script here is self-contained.
const lock = join(repoRoot, '.build.lock')
if (siteDir === defaultSite && existsSync(lock)) {
  let held = false
  try {
    execFileSync('flock', ['-n', lock, 'true'], { stdio: 'ignore' })
  } catch {
    held = true
  }
  if (held) {
    console.error(`check-canonicals: an assembly holds .build.lock — ${siteDir} is being written.`)
    process.exit(1)
  }
}

const roots = PORTS.flatMap((port) => referenceDirs(siteDir, port, { products: true }))
if (!roots.length) {
  console.error(`check-canonicals: no reference tree under ${siteDir}`)
  process.exit(1)
}

const pages = []
const walk = (dir) => {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full)
    else if (entry === 'index.html') pages.push(full)
  }
}
for (const root of roots) walk(root)

const CANONICAL = /<link\s+rel="canonical"\s+href="([^"]+)"/i
const REFRESH = /<meta\s+http-equiv="refresh"\s+content="0;url=([^"]+)"/i
const wrong = []
let checked = 0
let redirects = 0

for (const file of pages) {
  const html = readFileSync(file, 'utf8')
  const found = html.match(CANONICAL)
  if (!found) {
    wrong.push({ file, want: '(a canonical)', got: 'none' })
    continue
  }
  // The canonical is a served URL; the path below is relative to the site root.
  // Strip a preview's prefix so the two describe the same thing. An address
  // outside the root stays whole, because its path alone can match this page's:
  // a preview naming production's copy of the same page.
  const pathname = new URL(found[1]).pathname
  const declared = pathname.startsWith(root) ? `/${pathname.slice(root.length)}` : found[1]
  // The page's own path, as served: the directory holding its index.html.
  const own = `${file.slice(siteDir.length, -'index.html'.length)}`
  const refresh = html.match(REFRESH)
  if (refresh) {
    // A retired declaration has no content to canonicalise. Its canonical,
    // no-JS redirect and fallback link must reach the same reference page.
    const destination = new URL(refresh[1], found[1])
    const fallback = html.match(/<a\s+href="([^"]+)"/i)
    const prefix = own.slice(0, own.indexOf('/reference/') + '/reference/'.length)
    const targetFile = join(siteDir, declared, 'index.html')
    const target = existsSync(targetFile) ? readFileSync(targetFile, 'utf8') : ''
    const targetCanonical = target.match(CANONICAL)
    const valid = /<meta\s+name="robots"\s+content="noindex"/i.test(html) &&
      destination.href === new URL(found[1]).href &&
      fallback && new URL(fallback[1], found[1]).href === destination.href &&
      declared !== own && declared.startsWith(prefix) && targetCanonical &&
      new URL(targetCanonical[1]).origin === destination.origin && !REFRESH.test(target)
    checked += 1
    if (valid) redirects += 1
    else wrong.push({ file, want: `${own} (a noindex redirect within ${prefix})`, got: declared })
    continue
  }
  checked += 1
  if (declared !== own) wrong.push({ file, want: own, got: declared })
}

if (wrong.length) {
  console.error(`check-canonicals: ${wrong.length} reference pages canonicalise somewhere other than themselves.`)
  for (const w of wrong.slice(0, 8)) {
    console.error(`  ${w.want}`)
    console.error(`    declares ${w.got}`)
  }
  if (wrong.length > 8) console.error(`  ... and more`)
  console.error(`\nReference content must canonicalise to its own address.`)
  console.error(`Retired declarations may redirect to an existing page in the same reference.`)
  process.exit(1)
}

console.log(`check-canonicals: ${checked} reference pages have valid canonicals (${redirects} redirects)`)
