#!/usr/bin/env node
/**
 * Fail when a port's committed Core data is older than a release whose tagged
 * commit is two weeks old.
 *
 * A port's Core page is committed here at one source revision per example:
 * `sourceRevision` in `site/src/data/home-examples.json`, and each capability
 * of `site/src/data/core-recordings/<port>.json`. A port release does not move
 * them, and a port publish copies them as they stand.
 *
 * Releases are the final tags of the port's repository, dated by the commit they
 * name. The newest one that is GRACE_DAYS old must not be newer than a recorded
 * revision. The grace leaves time for the refresh in .github/RELEASE.md, and a
 * newer release does not restart it. Commit dates decide, not ancestry, because
 * a port's history can be rewritten after its data was recorded.
 *
 * A port that cannot be read is a failure too, reported beside the others.
 *
 * Usage: node scripts/check-core-freshness.mjs
 * Env:   GITHUB_TOKEN  needed: a run makes more calls than GitHub allows without one
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PORT_BY_SLUG } from '../site/src/lib/ports.ts'
import { packageVersionIsPrerelease, releaseTag, versionsFromGitRefs } from '../site/src/lib/versions.ts'

export const GRACE_DAYS = 14

/** The revisions a port's Core data names, each with what was taken from it. */
function recorded(example, recording) {
  const revisions = new Map([[example.sourceRevision, ['home example']]])
  for (const [name, capability] of Object.entries(recording?.capabilities ?? {})) {
    // The recording's own revision is the default for a capability that names none.
    const revision = capability.revision ?? recording.revision
    revisions.set(revision, [...(revisions.get(revision) ?? []), `${name} recording`])
  }
  return revisions
}

/** A port's final release tags, newest first. */
export function finalReleases(tags, port) {
  // A CPAN version is a decimal number, which no tag grammar reads; gen-registry.mjs orders them the same way.
  if (port.slug === 'perl') return tags.filter((tag) => /^v\d+\.\d+$/.test(tag)).sort((a, b) => b.slice(1) - a.slice(1))
  return versionsFromGitRefs(tags.map((tag) => `refs/tags/${tag}`).join('\n'), port).entries
    .filter(({ kind, slug }) => kind === 'tag' && !packageVersionIsPrerelease(releaseTag(slug, port), port.tagGrammar))
    .map(({ slug }) => slug)
}

/**
 * One line per recorded revision that a due release has overtaken, and one per port that could not be read. `dateOf`
 * gives a tag's or revision's commit date.
 */
export async function staleCoreData({ examples, recordings = {}, tagsOf, dateOf, now = Date.now() }) {
  const stale = []
  for (const [slug, { sourceRepository: repo, sourceRevision }] of Object.entries(examples)) {
    try {
      for (const tag of finalReleases(await tagsOf(repo), PORT_BY_SLUG[slug])) {
        const released = await dateOf(repo, tag)
        if (now - released < GRACE_DAYS * 86_400_000) continue
        for (const [revision, names] of recorded({ sourceRevision }, recordings[slug])) {
          if (await dateOf(repo, revision) < released) {
            stale.push(`${slug}: ${names.join(', ')} at ${revision.slice(0, 12)} predates ${tag} of ${new Date(released).toISOString().slice(0, 10)}`)
          }
        }
        break
      }
    } catch (error) {
      stale.push(`${slug}: not checked: ${error.message.split('\n')[0]}`)
    }
  }
  return stale
}

const cached = (read) => {
  const known = new Map()
  return (...key) => known.get(key.join()) ?? known.set(key.join(), read(...key)).get(key.join())
}
const tagsOf = cached((repo) => execFileSync('git', ['ls-remote', '--tags', '--refs', `https://github.com/${repo}.git`], { encoding: 'utf8' })
  .split('\n').filter(Boolean).map((line) => line.split('refs/tags/')[1]))
const dateOf = cached(async (repo, ref) => {
  const token = process.env.GITHUB_TOKEN
  const response = await fetch(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(ref)}`, {
    headers: { 'user-agent': 'libtmux-docs check-core-freshness.mjs', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    signal: AbortSignal.timeout(30_000),
  })
  if (!response.ok) throw new Error(`${repo} ${ref}: HTTP ${response.status}`)
  return Date.parse((await response.json()).commit.committer.date)
})

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = join(dirname(fileURLToPath(import.meta.url)), '../site/src/data')
  const read = (file) => (existsSync(join(data, file)) ? JSON.parse(readFileSync(join(data, file), 'utf8')) : undefined)
  const examples = read('home-examples.json')
  const recordings = Object.fromEntries(Object.keys(examples).map((slug) => [slug, read(`core-recordings/${slug}.json`)]))
  const stale = await staleCoreData({ examples, recordings, tagsOf, dateOf })
  for (const line of stale) console.log(`::error title=Core data freshness::${line}`)
  if (stale.length) process.exit(1)
  console.log(`check-core-freshness: no Core data predates a release whose commit is ${GRACE_DAYS} days old`)
}
