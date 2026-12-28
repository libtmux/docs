/**
 * Bind an elaborated API to a clean Lean source, a separately pinned extractor
 * and the exact bytes passed to the adapter. Replaying --check also catches
 * stale signatures, missing declarations and docstrings that have changed
 * without a source change, which file digests alone cannot detect.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse as parseToml } from 'smol-toml'
import { reviewedCompilers } from '../../packages/api-model/src/languages/lean.ts'
import { leanReleases, leanRules } from '../../packages/api-model/src/languages/lean-claims.ts'
import { LEAN_EXPORTER } from '../../site/src/lib/lean-revisions.ts'

/** Ranges come from Lean's UTF-16 coordinates. A GitHub line link must actually exist. */
function verifyRanges(checkout, symbols) {
  const sources = new Map()
  for (const { id, source } of symbols) {
    const { file, line, column, endLine, endColumn, selectionLine, selectionColumn } = source
    if (!sources.has(file)) sources.set(file, readFileSync(join(checkout, file), 'utf8').split('\n'))
    const lines = sources.get(file)
    if ([[line, column], [endLine, endColumn], [selectionLine, selectionColumn]].some(([n, col]) =>
      lines[n - 1] === undefined || lines[n - 1].length < col)) throw new Error(`${id}: stale source range in ${file}`)
  }
}

/** The exporter runs from its own checkout, where elan would otherwise pick that commit's compiler over the library's. */
export function leanReferenceEnvironment(library, head) {
  return {
    ELAN_TOOLCHAIN: readFileSync(join(library, 'lean-toolchain'), 'utf8').trim(),
    LIBTMUX_DOCS_SOURCE_SHA: head,
    LIBTMUX_DOCS_LEAN_EXPORTER_SHA: LEAN_EXPORTER,
  }
}

/** Check the selected revisions before running any code, then compare the artifact again. */
export function verifyLeanReference({ model, artifact, artifactPath, checkout, exporter, head }) {
  const { revision } = model.nativeProvenance.exporter
  if (revision !== LEAN_EXPORTER || (process.env.LIBTMUX_DOCS_LEAN_EXPORTER_SHA && process.env.LIBTMUX_DOCS_LEAN_EXPORTER_SHA !== revision)) {
    throw new Error('Lean exporter is not the reviewed revision')
  }
  for (const [dir, sha] of [[checkout, head], [exporter, revision]]) {
    const git = (...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim()
    if (git('rev-parse', 'HEAD') !== sha || git('status', '--porcelain', '--untracked-files=all') ||
      git('remote', 'get-url', 'origin').replace(/\.git$/, '') !== `https://github.com/${model.repo}`) {
      throw new Error(`Lean reference requires a clean public checkout at ${sha}`)
    }
  }
  const source = (file) => readFileSync(join(checkout, file), 'utf8')
  if (source('lean-toolchain').trim() !== `leanprover/lean4:v${artifact.compiler}`) throw new Error('Lean toolchain mismatch')
  const { name, version } = parseToml(source('lakefile.toml'))
  if (name !== 'libtmux' || typeof version !== 'string') throw new Error('Lean package identity mismatch')
  model.sources[0].version = version
  model.nativeProvenance.claims = artifact.claims
  if (!isDeepStrictEqual(artifact.claims, JSON.parse(source('capabilities.json')))) throw new Error('Lean claims differ from capabilities.json')
  const tests = source('scripts/tmux-versions.txt').trim().split('\n').map((line) => line.split(' ')[0])
  if (!isDeepStrictEqual(tests, ['3.3', ...leanReleases])) throw new Error('Lean capability columns differ from the release matrix')
  verifyRanges(checkout, model.symbols)
  execFileSync('lean', ['--run', 'scripts/Reference.lean', '--check', checkout], {
    cwd: exporter, stdio: 'inherit',
    env: { ...process.env, ...leanReferenceEnvironment(checkout, head) },
  })
  const bytes = readFileSync(artifactPath)
  if (!isDeepStrictEqual(artifact, JSON.parse(bytes))) throw new Error('Lean compiler artifact changed during verification')
  model.nativeProvenance.exporter.artifactSha256 = createHash('sha256').update(bytes).digest('hex')
}

/**
 * Resolve an authored link only when its label identifies a declaration
 * in that file. A shared short spelling never guesses between two owners.
 */
export function leanGuideSource(model, artifact, declarations) {
  if (model.revision !== artifact.source.revision || model.repo !== artifact.source.repository) {
    throw new Error('Lean guides and reference must come from the same commit')
  }
  const hashes = new Map(model.nativeProvenance.files.map(({ path, sha256 }) => [path, sha256]))
  for (const { path, content, workingCopy } of artifact.guides) {
    // A guide being edited has no digest yet. Only the local site reads one.
    if (!workingCopy && hashes.get(path) !== createHash('sha256').update(content).digest('hex')) {
      throw new Error(`Stale Lean guide ${path}`)
    }
  }
  const candidates = new Map()
  for (const { id, slug, source, name } of model.symbols) {
    for (const label of new Set([id, id.slice('Tmux.'.length), name])) {
      const key = `${source.file}\0${label}`
      candidates.set(key, candidates.has(key) ? null : [`reference/${slug}`])
    }
  }
  for (const [key, target] of candidates) if (target) declarations.set(key, target)
}

/**
 * The repository README can only pin an earlier revision. The site already
 * knows the revision that contains this very guide, so bind the Lake block
 * to it. Keep the entire Lean program and its expected output unchanged.
 *
 * The page starts at the recipes when the README leads with them, because its
 * install section names "the four programs above"; an older README starts at
 * the install section and puts its programs after it.
 */
export function leanReadme(source, revision) {
  const recipes = source.indexOf('## Quick recipes')
  const install = source.indexOf('## Install from Git')
  const body = source.slice(recipes >= 0 && recipes < install ? recipes : install)
  const pins = body.match(/^rev = "[0-9a-f]{40}"$/gm)
  if (install < 0 || pins?.length !== 1 ||
    !body.includes('git = "https://github.com/libtmux/libtmux-lean.git"')) {
    throw new Error('Missing Lean Git install block')
  }
  return body.replace(pins[0], `rev = "${revision}"`)
}

/**
 * Render small tables for narrow screens. The criteria are library decisions.
 * Unknown versions and the results of live CI have separate meanings.
 */
export function leanCompatibility(model) {
  const targets = new Map(model.symbols.map((symbol) => [symbol.id, symbol.slug]))
  const rules = leanRules(model.nativeProvenance.claims, new Set(targets.keys()))
  const link = (id) => '[`' + id + '`](../../reference/' + targets.get(id) + '/)'
  const lines = [
    '## Look up a daemon release', '',
    'These tables describe the checks in the [operation manifest](https://github.com/' +
      model.repo + '/blob/' + model.revision + '/capabilities.json). Allowed means the release passes this check.',
    'A request can still fail because of its arguments, the target or the connection.',
    'Unaffected means this particular workaround does not apply. Other releases remain unverified here.',
    'See [the qualification procedure](#qualify-the-library) for live test coverage.', '',
  ]
  for (let start = 0; start < rules.length; start += 3) {
    const group = rules.slice(start, start + 3)
    lines.push(`### ${group.map((row) => row.name).join(' · ')}`, '')
    for (const row of group) {
      lines.push(`- **${row.name}**. ${row.summary}`)
      // A badge and a full name can fill the line, leaving a separator on a line of its own.
      for (const id of row.apis) lines.push(`  - ${link(id)}`)
      if (row.error) lines.push(`  - Returns ${link(row.error)} on refusal`)
    }
    lines.push('', `| tmux | ${group.map((row) => row.name).join(' | ')} |`, '| --- |' + ' --- |'.repeat(group.length))
    for (const [i, version] of leanReleases.entries()) {
      lines.push(`| ${version} | ${group.map((rule) => rule.cells[i]).join(' | ')} |`)
    }
    lines.push('')
  }
  return '\n\n' + lines.join('\n')
}

/**
 * Keep every reader entry point on the commit from the compiler.
 * Moving a pin can reuse an identical example. If the program, compiler or
 * expected output changes, require the author to test and update the recipe.
 */
export function leanExamples(model, tree, recorded, page) {
  const { repo, revision } = model
  if (!/^[0-9a-f]{40}$/.test(tree) || !/^[0-9a-f]{40}$/.test(revision) || recorded.sourceRepository !== repo) {
    throw new Error('Invalid Lean example identity')
  }
  const hashes = new Map(model.nativeProvenance.files.map(({ path, sha256 }) => [path, sha256]))
  const programs = new Set([...hashes.keys()].filter((path) => /^Examples\/.+\.lean$/.test(path)))
  const seen = new Set()
  const urls = /https:\/\/github\.com\/libtmux\/libtmux-lean\/blob\/[0-9a-f]{40}\/(Examples\/[\w/]+\.lean)\b/g
  const pinned = page.replace(urls, (_, path) => {
    if (!programs.has(path)) throw new Error(`Missing Lean example ${path}`)
    if (seen.has(path)) throw new Error(`Found duplicate Lean example ${path}`)
    seen.add(path)
    return `https://github.com/${repo}/blob/${revision}/${path}`
  })
  if (seen.size !== programs.size || !seen.size) throw new Error('Incomplete Lean example index')

  const home = structuredClone(recorded)
  const file = (name) => home.files.find((entry) => entry.name === name)
  // A reviewed compiler has already run this program, so its version can follow the port's.
  const { compiler } = model.nativeProvenance.exporter
  if (reviewedCompilers.has(compiler)) {
    file('lean-toolchain').code = `leanprover/lean4:v${compiler}\n`
    home.prerequisites = home.prerequisites.replace(/\bLean \d+\.\d+\.\d+\b/, `Lean ${compiler}`)
  }
  for (const [path, text] of [
    ['Examples/Linked.lean', file('Main.lean')?.code],
    ['Examples/Linked.expected', home.expectedOutput],
    ['lean-toolchain', file('lean-toolchain')?.code],
  ]) {
    if (!text || createHash('sha256').update(text).digest('hex') !== hashes.get(path)) {
      throw new Error(`Retest the Lean homepage program and refresh ${path}`)
    }
  }
  const manifest = file('lakefile.toml')
  const requires = parseToml(manifest.code).require
  if (requires?.length !== 1 || requires[0].git !== `https://github.com/${repo}.git` ||
      requires[0].name !== 'libtmux' || requires[0].rev !== home.libraryRevision ||
      !/^rev = "[a-f0-9]{40}"$/m.test(manifest.code)) throw new Error('Invalid Lean homepage Lake dependency')
  manifest.code = manifest.code.replace(/^rev = "[a-f0-9]{40}"$/m, `rev = "${revision}"`)
  home.libraryRevision = home.sourceRevision = revision
  home.sourceTree = tree
  return { home, page: pinned }
}
