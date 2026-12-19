#!/usr/bin/env node
/**
 * Fail when a port's committed Core data trails the release readers install.
 *
 * A port's Core page (home example, recorded run, tmux-command evidence) is
 * committed here at one source revision: `sourceRevision` in
 * `site/src/data/home-examples.json` and `revision` in
 * `site/src/data/core-recordings/<port>.json`. A port release does not move
 * it. A revision is current when it contains the tag of the port's newest
 * stable registry release; each port that trails is listed with the revision
 * and the release.
 *
 * A prerelease never counts, because the install command names the newest
 * stable release. A port with no stable release is not checked. Deliberate
 * exceptions are data in `scripts/core-freshness-exceptions.json`.
 *
 * Usage: node scripts/check-core-freshness.mjs [--registry <path>]
 *
 *   --registry <path>  Registry state to compare with (default: the committed
 *                      file). The weekly workflow passes the state resolved
 *                      from the live registries by scripts/resolve-registry.sh.
 *
 * Env: GITHUB_TOKEN or GH_TOKEN, for the GitHub compare API's rate limit.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PORT_BY_SLUG } from '../site/src/lib/ports.ts'
import { newestPublishedTag } from '../site/src/lib/versions.ts'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const EXAMPLES = 'site/src/data/home-examples.json'
export const recordingPath = (port) => `site/src/data/core-recordings/${port}.json`
const SHA = /^[0-9a-f]{40}$/
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))

/** Check the exceptions file against the ports whose Core data it describes. */
export function validateExceptions(exceptions, examples) {
  for (const [port, exception] of Object.entries(exceptions)) {
    if (port === '$comment') continue
    const where = `core-freshness-exceptions.json: ${port}`
    if (!examples[port]) throw new Error(`${where}: no Core data for this port`)
    const { reason, release, ...rest } = exception ?? {}
    if (Object.keys(rest).length) throw new Error(`${where}: unknown fields ${Object.keys(rest).join(', ')}`)
    if (typeof reason !== 'string' || !reason.trim()) throw new Error(`${where}: an exception needs a reason`)
    if (release === null) continue
    const { pinnedBy, path, pattern, ...extra } = release ?? {}
    if (Object.keys(extra).length || typeof path !== 'string' || typeof pattern !== 'string') {
      throw new Error(`${where}: release is null or { pinnedBy, path, pattern }`)
    }
    if (pinnedBy === port || !examples[pinnedBy]) throw new Error(`${where}: pinnedBy names no other port with Core data`)
    if (new RegExp(`${pattern}|`).exec('').length < 2) throw new Error(`${where}: pattern captures no version`)
  }
  return Object.fromEntries(Object.entries(exceptions).filter(([port]) => port !== '$comment'))
}

/** The revisions a port's Core data was recorded at, each with the files that record it. */
export function recordedRevisions(port, example, recording) {
  const records = [{ repo: example.sourceRepository, revision: example.sourceRevision, file: EXAMPLES }]
  if (recording) records.push({ repo: recording.repo, revision: recording.revision, file: recordingPath(port) })
  const revisions = new Map()
  for (const { repo, revision, file } of records) {
    if (!SHA.test(revision ?? '')) throw new Error(`${port}: ${file} records no source revision`)
    const key = `${repo}@${revision}`
    if (!revisions.has(key)) revisions.set(key, { repo, revision, files: [] })
    revisions.get(key).files.push(file)
  }
  return [...revisions.values()]
}

/** The repository tag of a registry release: the port's tag grammar first, then the version spelled as a tag. */
export function tagForRelease(tags, port, release) {
  return newestPublishedTag(tags, port, [release]) ?? [`v${release}`, release].find((name) => tags.includes(name)) ?? null
}

/**
 * Compare every port's Core data with the release it must contain.
 *
 * `tagsOf(repo)` lists a repository's tags, `compare(repo, base, head)`
 * returns GitHub's `{ status, behind_by }` for `base...head`, and
 * `readSource(repo, revision, path)` returns a file's text at a revision.
 */
export async function coreFreshness({ examples, recordings = {}, registry, exceptions = {}, ports = PORT_BY_SLUG, tagsOf, compare, readSource }) {
  const held = validateExceptions(exceptions, examples)
  const tags = new Map()
  const rows = []
  for (const [slug, example] of Object.entries(examples)) {
    const port = ports[slug]
    if (!port) throw new Error(`${EXAMPLES}: ${slug} is not a port in ports.ts`)
    const revisions = recordedRevisions(slug, example, recordings[slug])
    const exception = held[slug]
    if (exception?.release === null) {
      rows.push({ port: slug, state: 'excepted', reason: exception.reason, revisions })
      continue
    }
    const newest = registry.ports?.[slug]?.release ?? null
    let release = newest
    if (exception) {
      const pinner = examples[exception.release.pinnedBy]
      const text = await readSource(pinner.sourceRepository, pinner.sourceRevision, exception.release.path)
      release = new RegExp(exception.release.pattern).exec(text)?.[1] ?? null
      if (!release) throw new Error(`${slug}: ${exception.release.path} in ${pinner.sourceRepository} at ${pinner.sourceRevision} pins no release`)
    }
    if (!release) {
      rows.push({ port: slug, state: 'unreleased', revisions })
      continue
    }
    const checked = []
    for (const recorded of revisions) {
      if (!tags.has(recorded.repo)) tags.set(recorded.repo, await tagsOf(recorded.repo))
      const tag = tagForRelease(tags.get(recorded.repo), port, release)
      if (!tag) throw new Error(`${slug}: ${recorded.repo} has no tag for release ${release}`)
      const { status, behind_by: behind } = await compare(recorded.repo, tag, recorded.revision)
      if (!['identical', 'ahead', 'behind', 'diverged'].includes(status)) throw new Error(`${slug}: unexpected comparison status ${status}`)
      checked.push({ ...recorded, tag, current: status === 'identical' || status === 'ahead', behind })
    }
    rows.push({
      port: slug, state: checked.every((entry) => entry.current) ? 'current' : 'stale', release, newest,
      ...(exception ? { reason: exception.reason, pinnedBy: exception.release.pinnedBy } : {}),
      revisions: checked,
    })
  }
  return rows
}

/** One line per port that trails, naming the files, the revision and the release. */
export function staleLines(rows) {
  return rows.filter((row) => row.state === 'stale').flatMap((row) => row.revisions.filter((entry) => !entry.current).map((entry) =>
    `${row.port}: ${entry.files.join(', ')} at ${entry.revision.slice(0, 12)} trails ${entry.tag}` +
    `${entry.behind ? ` by ${entry.behind} commit${entry.behind === 1 ? '' : 's'}` : ''}` +
    `${row.pinnedBy ? ` (the release ${row.pinnedBy} pins; newest ${row.newest ?? 'none'})` : ''}`))
}

export function summary(rows) {
  const names = (state) => rows.filter((row) => row.state === state).map((row) => row.port)
  const stale = staleLines(rows)
  const lines = ['### Core data freshness', '']
  lines.push(stale.length ? `${names('stale').length} port(s) trail their newest stable release:` : 'Every checked port contains its newest stable release.')
  lines.push('', ...stale.map((line) => `- ${line}`))
  for (const row of rows.filter((entry) => entry.reason)) {
    const follows = row.pinnedBy ? `, follows ${row.release} as ${row.pinnedBy} pins it (newest ${row.newest ?? 'none'})` : ', not checked'
    lines.push(`- ${row.port} by exception${follows}: ${row.reason}`)
  }
  lines.push('', `Current: ${names('current').join(', ') || 'none'}`, `No stable release: ${names('unreleased').join(', ') || 'none'}`, '')
  return lines.join('\n')
}

const github = async (path) => {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN
  const response = await fetch(`https://api.github.com/${path}`, {
    headers: { accept: 'application/vnd.github+json', 'user-agent': 'libtmux-docs check-core-freshness.mjs', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`GitHub ${path}: HTTP ${response.status}`)
  return response.json()
}

const live = {
  tagsOf: (repo) => execFileSync('git', ['ls-remote', '--tags', '--refs', `https://github.com/${repo}.git`], { encoding: 'utf8' })
    .split('\n').filter(Boolean).map((line) => line.split('refs/tags/')[1]),
  compare: (repo, base, head) => github(`repos/${repo}/compare/${encodeURIComponent(base)}...${head}?per_page=1`),
  async readSource(repo, revision, path) {
    const response = await fetch(`https://raw.githubusercontent.com/${repo}/${revision}/${path}`, { signal: AbortSignal.timeout(30_000) })
    if (!response.ok) throw new Error(`${repo}@${revision}:${path}: HTTP ${response.status}`)
    return response.text()
  },
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const at = args.indexOf('--registry')
  if (args.length !== (at < 0 ? 0 : 2) || (at >= 0 && !args[at + 1])) throw new Error('usage: check-core-freshness.mjs [--registry <path>]')
  const examples = json(join(root, EXAMPLES))
  const recordings = Object.fromEntries(Object.keys(examples).filter((port) => existsSync(join(root, recordingPath(port))))
    .map((port) => [port, json(join(root, recordingPath(port)))]))
  const rows = await coreFreshness({
    examples, recordings,
    registry: json(at < 0 ? join(root, 'site/src/data/registry.json') : resolve(args[at + 1])),
    exceptions: json(join(root, 'scripts/core-freshness-exceptions.json')),
    ...live,
  })
  const text = summary(rows)
  console.log(text)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`)
  for (const line of staleLines(rows)) console.log(`::error title=Core data trails a release::${line}`)
  process.exit(rows.some((row) => row.state === 'stale') ? 1 : 0)
}
