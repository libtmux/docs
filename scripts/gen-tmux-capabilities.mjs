#!/usr/bin/env node
/**
 * Which tmux releases each port's optional features need, from the
 * `capabilities.json` each port publishes, written to
 * `site/src/data/tmux-capabilities.json`.
 *
 * A port emits its manifest from the typed registry its library refuses
 * with, and its own drift test keeps the two equal. This script reads the
 * manifest at the revision the port's API model is pinned to (`git show`, so
 * the checkout's branch and working tree do not matter), validates it, and
 * resolves every API and error name in it through the API model. A name the
 * model lacks fails the run, so a renamed method cannot leave a capability
 * pointing at nothing, and no partial file is written. A port whose pinned
 * revision has no manifest has no entry until its pin moves.
 *
 * The release columns come from tmux's own refs: final tags, the version a
 * release branch names in `configure.ac`, and the `next-X.Y` master names.
 * They need a tmux checkout, given by `--source` or `LIBTMUX_TMUX_SOURCE`;
 * writing defaults to `~/study/c/tmux`, and `--check` compares them only when
 * one is given.
 *
 * Usage:
 *   node scripts/gen-tmux-capabilities.mjs [--port <slug>] [--source <tmux checkout>] [--out <path>] [--models <dir>] [--check | --source-bound]
 *
 *   --models <dir> Resolve names against the API models there, not site/src/data/api.
 *   --port <slug>  Rewrite that port's entry and keep the others as committed.
 *   --source-bound  Write the entry of a port build at LIBTMUX_DOCS_SOURCE_SHA, if its source has a manifest.
 *                   Use the committed tmux releases. A port build has only the library checkout.
 *   --check        Write nothing; exit 1 if the file is out of date. A port
 *                  whose checkout lacks its pinned revision is named and not
 *                  compared; its committed entry is still validated and every
 *                  name in it resolved against the committed API models, so
 *                  hosted CI, which clones this repository alone, still
 *                  catches a pin that moved past an entry and a name a model
 *                  lost. Writing refuses to drop an entry it cannot read.
 *
 * LIBTMUX_DOCS_CHECKOUT_<PORT> overrides a port's checkout. A wrapper library
 * (Kotlin, Scala, Clojure, F#) shares its parent's repository and manifest
 * and has no entry of its own. A port whose settings say `capabilityPage: false`
 * has none either.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PORTS } from '../site/src/lib/ports.ts'
import { validateManifest } from '../packages/api-model/src/tmux-capabilities.ts'
import { expandHome, resolveCheckout } from './lib/port-checkout.mjs'
import { repositoryAt } from './lib/manifest-packages.mjs'
import {
  TMUX_REPOSITORY,
  hasCapabilityPage,
  modelResolver,
  readManifestText,
  releaseListProblems,
  releasesFrom,
  resolveManifest,
  tmuxReleases,
  unresolvedNames,
  verifyCommitted,
} from './lib/tmux-capabilities.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const opts = { out: join(root, 'site/src/data/tmux-capabilities.json'), models: join(root, 'site/src/data/api'), check: false, port: undefined, source: process.env.LIBTMUX_TMUX_SOURCE }
const argv = process.argv.slice(2)
for (let i = 0; i < argv.length; i += 1) {
  if (argv[i] === '--out') opts.out = resolve(argv[++i])
  else if (argv[i] === '--models') opts.models = resolve(argv[++i])
  else if (argv[i] === '--port') opts.port = argv[++i]
  else if (argv[i] === '--source') opts.source = argv[++i]
  else if (argv[i] === '--source-bound') opts.sourceBound = true
  else if (argv[i] === '--check') opts.check = true
  else if (argv[i] === '-h' || argv[i] === '--help') {
    console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0])
    process.exit(0)
  } else throw new Error(`unrecognised argument: ${argv[i]}`)
}
let committed
if (existsSync(opts.out)) {
  try {
    committed = JSON.parse(readFileSync(opts.out, 'utf8'))
  } catch (error) {
    if (opts.check || opts.sourceBound) {
      console.error(`${opts.out} is not valid JSON: ${error.message}`)
      process.exit(1)
    }
  }
}
const heldBy = (slug) => committed?.ports?.[slug]
if (opts.sourceBound) {
  if (!opts.port || opts.check || !process.env.LIBTMUX_DOCS_SOURCE_SHA) {
    throw new Error('--source-bound needs --port and LIBTMUX_DOCS_SOURCE_SHA and cannot use --check')
  }
  if (!PORTS.some((port) => port.slug === opts.port)) throw new Error(`unknown port: ${opts.port}`)
  if (!Array.isArray(committed?.tmux?.releases) || !committed.ports) throw new Error(`missing committed capability data in ${opts.out}`)
  if (!hasCapabilityPage(PORTS.find((port) => port.slug === opts.port))) {
    console.log(`gen-tmux-capabilities: ${opts.port} has no capability page of its own`)
    process.exit(0)
  }
}
const owners = PORTS.filter(hasCapabilityPage)
if (opts.port && !owners.some((port) => port.slug === opts.port)) {
  throw new Error(`unknown port, or one with no capability page of its own: ${opts.port}`)
}
const selected = (slug) => !opts.port || slug === opts.port

const readModel = (slug) => JSON.parse(readFileSync(join(opts.models, `${slug}.json`), 'utf8'))
const resolvers = new Map()
const resolverFor = (port) => {
  if (!resolvers.has(port.slug)) resolvers.set(port.slug, modelResolver({ slug: port.slug, dependencies: port.apiDependencies, readModel }))
  return resolvers.get(port.slug)
}

/** What each port's manifest says at its pinned revision, and what could not be read. */
const read = {}
const unread = []
const unpublished = []
const errors = []
for (const port of owners.filter((entry) => selected(entry.slug))) {
  const { revision } = readModel(port.slug)
  if (opts.sourceBound && revision !== process.env.LIBTMUX_DOCS_SOURCE_SHA) {
    throw new Error(`${port.slug}: API model at ${revision} differs from source revision ${process.env.LIBTMUX_DOCS_SOURCE_SHA}`)
  }
  const checkout = resolveCheckout(port, { order: ['checkout'] })
  const repository = repositoryAt(checkout, revision)
  if (!repository.exists()) {
    unread.push({ slug: port.slug, note: `${port.slug}: no ${revision.slice(0, 12)} in ${checkout}` })
    continue
  }
  const text = readManifestText(repository)
  if (text === undefined) {
    unpublished.push(port.slug)
    continue
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    errors.push(`${port.slug}: capabilities.json is not valid JSON: ${error.message}`)
    continue
  }
  const { manifest, errors: invalid } = validateManifest(parsed)
  if (!manifest) {
    errors.push(...invalid.map((error) => `${port.slug}: ${error}`))
    continue
  }
  if (manifest.port !== port.slug) errors.push(`${port.slug}: manifest names port "${manifest.port}"`)
  const resolver = resolverFor(port)
  errors.push(...unresolvedNames(port.slug, manifest, resolver))
  read[port.slug] = { repo: port.repo, revision, ...resolveManifest(manifest, resolver) }
}
if (errors.length) {
  console.error(errors.join('\n'))
  process.exit(1)
}

/** The entry the file holds for a port once this run is done. */
const entryOf = (slug) => read[slug] ?? heldBy(slug)
const floorsOf = (slugs) => slugs.flatMap((slug) => entryOf(slug)?.floor?.minimum ?? [])
const sourceCheckout = opts.source ? expandHome(opts.source) : undefined
const haveSource = sourceCheckout !== undefined && existsSync(sourceCheckout)

if (opts.check) {
  const problems = []
  if (!committed) problems.push(`${opts.out} does not exist; run node scripts/gen-tmux-capabilities.mjs`)
  else {
    if (committed.schema !== 1) problems.push('schema: expected 1')
    for (const slug of Object.keys(committed.ports ?? {})) {
      const port = PORTS.find((entry) => entry.slug === slug)
      if (!port) problems.push(`${slug}: committed, but not a registered port`)
      else if (port.parentLibrary) problems.push(`${slug}: committed, but ${slug} is a wrapper library; its capabilities come from ${port.parentLibrary.slug}'s manifest`)
      else if (selected(slug)) problems.push(...verifyCommitted(port, committed.ports[slug], { revision: readModel(slug).revision, resolver: resolverFor(port) }))
    }
    for (const slug of Object.keys(read)) {
      if (!heldBy(slug)) problems.push(`${slug}: missing from the file; its pinned revision has a manifest`)
      else if (JSON.stringify(read[slug]) !== JSON.stringify(heldBy(slug))) problems.push(`${slug}: differs from its manifest at the pinned revision`)
    }
    for (const slug of unpublished) if (heldBy(slug)) problems.push(`${slug}: committed, but its pinned revision has no capabilities.json`)
    const floors = floorsOf(owners.map((port) => port.slug).filter((slug) => !unpublished.includes(slug)))
    const held = committed.tmux?.releases
    if (committed.tmux?.repo !== TMUX_REPOSITORY) problems.push(`tmux.repo: expected ${TMUX_REPOSITORY}`)
    if (haveSource) {
      const expected = releasesFrom(tmuxReleases(sourceCheckout), floors)
      if (JSON.stringify(expected) !== JSON.stringify(held)) problems.push(`releases differ from the tmux refs: the file has ${Array.isArray(held) ? held.join(', ') : 'none'}, the refs give ${expected.join(', ')}`)
    } else problems.push(...releaseListProblems(held, floors))
  }
  if (problems.length) {
    console.error(`${opts.out} is out of date or invalid. Run node scripts/gen-tmux-capabilities.mjs with every checkout present.`)
    console.error(problems.map((problem) => `  ${problem}`).join('\n'))
    process.exit(1)
  }
  const notes = [`gen-tmux-capabilities: ${opts.out} is current`,
    `  compared with the manifest at the pinned revision: ${Object.keys(read).join(', ') || 'none'}`]
  if (unpublished.length) notes.push(`  no manifest at the pinned revision, and no entry held: ${unpublished.join(', ')}`)
  if (unread.length) notes.push(`  not compared, pinned revision not in the checkout: ${unread.map(({ slug }) => slug).join(', ')}`)
  if (!haveSource) notes.push('  tmux releases checked by form and order only; pass --source <tmux checkout> to compare them with tmux\'s refs')
  console.log(notes.join('\n'))
} else {
  // A port this run cannot read keeps its entry only when the run is not about it.
  const blocked = unread.filter(({ slug }) => heldBy(slug) || opts.port)
  if (blocked.length) {
    console.error(`gen-tmux-capabilities: cannot read ${blocked.map(({ slug }) => slug).join(', ')}; refusing to write a file that drops a committed entry or skips the port asked for`)
    for (const { note } of blocked) console.error(`  ${note}`)
    process.exit(1)
  }
  const ports = {}
  for (const port of owners) {
    const entry = selected(port.slug) ? read[port.slug] : heldBy(port.slug)
    if (entry) ports[port.slug] = entry
  }
  const floors = Object.values(ports).map((entry) => entry.floor.minimum)
  const source = sourceCheckout ?? expandHome('~/study/c/tmux')
  if (floors.length && !opts.sourceBound && !existsSync(source)) {
    console.error(`gen-tmux-capabilities: no tmux checkout at ${source}; pass --source <checkout>`)
    process.exit(1)
  }
  // The releases are shared by every port, so a build of one without a manifest passes them on.
  const releases = floors.length ? releasesFrom(opts.sourceBound ? committed.tmux.releases : tmuxReleases(source), floors)
    : opts.sourceBound ? committed.tmux.releases : []
  writeFileSync(opts.out, `${JSON.stringify({ schema: 1, generated: 'scripts/gen-tmux-capabilities.mjs', tmux: { repo: TMUX_REPOSITORY, releases }, ports }, null, 2)}\n`)
  const gone = Object.keys(committed?.ports ?? {}).filter((slug) => !(slug in ports))
  console.log(`wrote ${opts.out}: ${Object.keys(ports).length} ports, ${releases.length} releases${gone.length ? `; no manifest at the pinned revision, so no entry for ${gone.join(', ')}` : ''}`)
  if (unread.length) console.log(`  not read, no pinned revision in the checkout and no entry held: ${unread.map(({ slug }) => slug).join(', ')}`)
}
