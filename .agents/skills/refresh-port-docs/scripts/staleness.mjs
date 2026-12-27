#!/usr/bin/env node
/**
 * How far each port's committed Core data trails the port itself.
 *
 *   node .agents/skills/refresh-port-docs/scripts/staleness.mjs [--ref <docs-ref>] [--probe]
 *
 * Reads `site/src/data/home-examples.json` and `site/src/data/registry.json`
 * at <docs-ref>, or from the working tree when no ref is given. Pass the docs
 * commit the port callers pin to see what libtmux.org serves now. One row per
 * port: the revision its Core example records, the tag on that revision, its
 * date, how many commits the port's default branch has gained since, the
 * version the install command names, the version the package registry
 * carries, the port commit libtmux.org's tree was built from, and the docs
 * commit that built it. An example pinned to the release its install names
 * is current even when the branch has moved on; compare `tag`, `installs` and
 * `released`. A `serves` commit older than the newest release means the
 * publish that release starts never ran or failed.
 *
 * The registry's version comes from https://libtmux.org/registry.json, which
 * the shell deploy refreshes on a schedule and can trail a release by hours.
 * `--probe` asks each package registry instead, through
 * `scripts/gen-registry.mjs`. The last two columns always come from each live
 * tree's `build-provenance.json`, whatever `--ref` names. Needs an
 * authenticated `gh`; it writes nothing in the repository.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PORTS } from '../../../../site/src/lib/ports.ts'

const args = process.argv.slice(2)
const probe = args.includes('--probe')
const ref = args.includes('--ref') ? args[args.indexOf('--ref') + 1] : undefined
if (args.includes('--ref') && !ref) throw new Error('--ref needs a docs commit or branch')
const root = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim()

function readData(file) {
  const text = ref
    ? execFileSync('git', ['-C', root, 'show', `${ref}:${file}`], { encoding: 'utf8', maxBuffer: 64 << 20 })
    : readFileSync(join(root, file), 'utf8')
  return JSON.parse(text)
}

/** `gh api`, or undefined when the request fails, as for a revision the repository lacks. */
function gh(path, jq) {
  try {
    return execFileSync('gh', ['api', path, '--jq', jq], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return undefined
  }
}

async function currentRegistry() {
  if (!probe) {
    const response = await fetch('https://libtmux.org/registry.json')
    if (!response.ok) throw new Error(`registry.json: HTTP ${response.status}`)
    return (await response.json()).ports
  }
  const dir = mkdtempSync(join(tmpdir(), 'libtmux-registry-'))
  try {
    const out = join(dir, 'registry.json')
    execFileSync('node', [join(root, 'scripts/gen-registry.mjs'), '--out', out], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] })
    return JSON.parse(readFileSync(out, 'utf8')).ports
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The source and docs revisions a port's live tree records, or dashes for a port that has published none. */
async function published(slug) {
  const response = await fetch(`https://libtmux.org/${slug}/build-provenance.json`)
  // A private bucket answers 403 for a missing object.
  if (response.status === 403 || response.status === 404) return ['-', '-']
  if (!response.ok) throw new Error(`${slug}/build-provenance.json: HTTP ${response.status}`)
  const record = await response.json()
  return [record.sources[0].sha.slice(0, 8), record.docs.sha.slice(0, 8)]
}

const examples = readData('site/src/data/home-examples.json')
const registry = readData('site/src/data/registry.json').ports
const current = await currentRegistry()
const branches = new Map()
function defaultBranch(repo) {
  if (!branches.has(repo)) branches.set(repo, gh(`repos/${repo}`, '.default_branch'))
  return branches.get(repo)
}
const tags = new Map()
/** Tag names by commit SHA. */
function tagsOf(repo) {
  if (!tags.has(repo)) {
    const listed = new Map()
    const lines = gh(`repos/${repo}/tags?per_page=100`, '.[] | "\\(.commit.sha) \\(.name)"') ?? ''
    for (const line of lines.split('\n').filter(Boolean)) {
      const [sha, name] = line.split(' ')
      listed.set(sha, [...(listed.get(sha) ?? []), name])
    }
    tags.set(repo, listed)
  }
  return tags.get(repo)
}

const rows = []
for (const port of PORTS) {
  const example = examples[port.slug]
  if (!example?.sourceRevision) continue
  const repo = example.sourceRepository ?? port.repo
  const branch = defaultBranch(repo)
  const tag = [...tagsOf(repo)].find(([sha]) => sha.startsWith(example.sourceRevision))?.[1].join(',') ?? '-'
  const recorded = gh(`repos/${repo}/commits/${example.sourceRevision}`, '.commit.committer.date[0:10]') ?? '?'
  const behind = branch ? gh(`repos/${repo}/compare/${example.sourceRevision}...${branch}`, '.ahead_by') : undefined
  rows.push([
    port.slug,
    example.sourceRevision.slice(0, 8),
    tag,
    recorded,
    behind ?? '?',
    registry[port.slug]?.version ?? '-',
    current[port.slug]?.version ?? '-',
    ...await published(port.slug),
  ])
}
rows.sort((a, b) => (Number(b[4]) || 0) - (Number(a[4]) || 0))
for (const row of [['port', 'core-revision', 'tag', 'recorded', 'commits-behind', 'installs', 'released', 'serves', 'docs'], ...rows]) {
  console.log(row.join('\t'))
}
