/**
 * What a build documents, and how release tags compare.
 *
 * A port has one published tree, built from its default branch. The only other
 * build is a pull request's preview.
 */
import { portTree } from './ports.ts'

export type VersionKind =
  /** The default branch, published at `/<port>/`. */
  | 'trunk'
  /** A pull request's preview. Never indexed, deleted when it closes. */
  | 'pr'

/** Whether search engines may list a page. */
export function robotsFor(kind: VersionKind, indexable: boolean): string {
  if (kind === 'pr') return 'noindex, nofollow'
  return indexable ? 'index, follow' : 'noindex, follow'
}

/** A port page's own address, which is its canonical one. */
export function canonicalUrl(origin: string, portSlug: string, version: string, pagePath: string): string {
  const clean = pagePath.replace(/^\/+/, '').replace(/\/+$/, '')
  return `${origin.replace(/\/$/, '')}/${portTree(portSlug, version)}${clean ? `${clean}/` : ''}`
}

/**
 * How a port writes its version tags.
 *
 * Python follows PEP 440, Ruby and Lua use their registries' native tag
 * forms, and the other ports follow SemVer. These grammars disagree about
 * more than punctuation: PEP 440 writes a suffix with no separator
 * (`v0.11.0b0`) and has post-releases, which come *after* the release they
 * follow. A single grammar cannot serve both, and reading a PEP 440 tag with
 * the SemVer one yields NaN for the patch number.
 */
export type TagGrammar = 'semver' | 'pep440' | 'rubygems' | 'luarocks' | 'cabal'

interface Grammar {
  re: RegExp
  /** Where a suffix sits relative to a bare release. Higher is newer. */
  rank: (pre: string | null) => number
}

const GRAMMARS: Record<TagGrammar, Grammar> = {
  semver: {
    re: /^v(\d+)\.(\d+)\.(\d+)(?:-([\w.]+))?$/,
    rank: (pre) => (pre === null ? 0 : -1),
  },
  pep440: {
    // `rc` and `dev` are permitted by PEP 440 and unused here; matching them
    // costs nothing and avoids a silent drop if one is ever tagged.
    re: /^v(\d+)\.(\d+)\.(\d+)((?:a|b|rc)\d+|post\d+|dev\d+)?$/,
    rank: (pre) => {
      if (pre === null) return 0
      if (pre.startsWith('post')) return 1
      if (pre.startsWith('dev')) return -2
      return -1
    },
  },
  rubygems: {
    re: /^v(\d+)\.(\d+)\.(\d+)(?:\.((?:alpha|beta|rc)\.\d+))?$/,
    rank: (pre) => (pre === null ? 0 : -1),
  },
  luarocks: {
    re: /^v(\d+)\.(\d+)\.(\d+)((?:alpha|beta|rc)\d+)?$/,
    rank: (pre) => (pre === null ? 0 : -1),
  },
  cabal: {
    // Cabal's versionDigitParser rejects leading zeros and components longer than nine digits.
    re: /^v((?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8}))*)$/,
    rank: () => 0,
  },
}

export interface ParsedTag {
  nums: number[]
  /** The suffix, or null for a bare release. */
  pre: string | null
}

/** A tag slug read under one port's grammar, or null when it is not a tag. */
export function parseTag(name: string, grammar: TagGrammar): ParsedTag | null {
  const m = GRAMMARS[grammar].re.exec(name)
  if (!m) return null
  if (grammar === 'cabal') return { nums: m[1].split('.').map(Number), pre: null }
  const [, major, minor, patch, pre] = m
  return { nums: [Number(major), Number(minor), Number(patch)], pre: pre ?? null }
}

/** The library version in a repository tag, excluding sibling package releases. */
export function releaseTag(tag: string, port: { tagGrammar: TagGrammar; tagPrefix?: string }): string | null {
  if (port.tagPrefix && !tag.startsWith(port.tagPrefix)) return null
  const version = port.tagPrefix ? tag.slice(port.tagPrefix.length) : tag
  const name = version.startsWith('v') ? version : `v${version}`
  return parseTag(name, port.tagGrammar) ? version : null
}

/**
 * Newest-first precedence for two tag slugs.
 *
 * Rank settles precedence before the suffix is compared at all, so a
 * post-release outranks its own release and a prerelease does not. Numeric
 * collation then breaks ties inside one rank: `alpha.10` after `alpha.9`,
 * `post1` after `post0`.
 */
export function compareTags(a: string, b: string, grammar: TagGrammar = 'semver'): number {
  const pa = parseTag(a, grammar)
  const pb = parseTag(b, grammar)
  if (!pa || !pb) return pa ? -1 : pb ? 1 : 0
  for (let i = 0; i < Math.min(pa.nums.length, pb.nums.length); i += 1) {
    const d = pb.nums[i] - pa.nums[i]
    if (d !== 0) return d
  }
  if (pa.nums.length !== pb.nums.length) return pb.nums.length - pa.nums.length
  const { rank } = GRAMMARS[grammar]
  const ra = rank(pa.pre)
  const rb = rank(pb.pre)
  if (ra !== rb) return rb - ra
  if (pa.pre === pb.pre) return 0
  return (pb.pre ?? '').localeCompare(pa.pre ?? '', undefined, { numeric: true })
}

function packageVersion(version: string, grammar: TagGrammar): { tag: string; revision: number } {
  // PyPI spells a post-release `0.48.0.post0`; the repository tags it `v0.48.0post0`.
  if (grammar === 'pep440') version = version.replace(/\.(?=(?:post|dev)\d+$)/, '')
  if (grammar === 'luarocks') {
    const match = /^(.*)-(\d+)$/.exec(version)
    if (match) {
      return { tag: match[1].startsWith('v') ? match[1] : `v${match[1]}`, revision: Number(match[2]) }
    }
  }
  return { tag: version.startsWith('v') ? version : `v${version}`, revision: 0 }
}

/** Newest-first precedence for versions reported by a package registry. */
export function comparePackageVersions(a: string, b: string, grammar: TagGrammar): number {
  const pa = packageVersion(a, grammar)
  const pb = packageVersion(b, grammar)
  const base = compareTags(pa.tag, pb.tag, grammar)
  return base === 0 ? pb.revision - pa.revision : base
}

/**
 * The newest release tag whose version the package registry already carries.
 *
 * A port tags first and publishes minutes later, so the newest tag can name a
 * version no registry serves yet. An install command built from that tag
 * points at nothing, and a registry refreshed in that window goes stale when
 * the package lands. Only a published version's tag qualifies; a LuaRocks
 * revision suffix does not count against the match. With no published versions
 * (a port installed from git) the newest tag stands.
 */
export function newestPublishedTag(
  tags: readonly string[],
  port: { tagGrammar: TagGrammar; tagPrefix?: string },
  published: readonly string[] | null,
): string | null {
  const releases = tags
    .map((name) => ({ name, version: releaseTag(name, port) }))
    .filter((entry): entry is { name: string; version: string } => entry.version !== null)
  const candidates = published && published.length > 0
    ? releases.filter((entry) => {
        const tag = packageVersion(entry.version, port.tagGrammar).tag
        return published.some(
          (version) => compareTags(packageVersion(version, port.tagGrammar).tag, tag, port.tagGrammar) === 0,
        )
      })
    : releases
  if (candidates.length === 0) return null
  const newest = [...candidates].sort((a, b) => compareTags(
    packageVersion(a.version, port.tagGrammar).tag,
    packageVersion(b.version, port.tagGrammar).tag,
    port.tagGrammar,
  ))[0]
  return newest.name
}

/** Whether a package registry version is one the port's grammar reads. */
export function isPackageVersion(version: string, grammar: TagGrammar): boolean {
  return parseTag(packageVersion(version, grammar).tag, grammar) !== null
}

/** Whether a package registry version precedes its matching final release. */
export function packageVersionIsPrerelease(version: string, grammar: TagGrammar): boolean {
  const parsed = parseTag(packageVersion(version, grammar).tag, grammar)
  if (!parsed?.pre) return false
  return !parsed.pre.startsWith('post')
}

/** A port's release tags, newest first. */
export function releaseTags(tags: readonly string[], port: { tagGrammar: TagGrammar; tagPrefix?: string }): string[] {
  const slugOf = (tag: string) => { const version = releaseTag(tag, port)!; return version.startsWith('v') ? version : `v${version}` }
  return tags.filter((tag) => releaseTag(tag, port) !== null).sort((a, b) => compareTags(slugOf(a), slugOf(b), port.tagGrammar))
}

/**
 * The build's own identity, from the environment.
 *
 * CI sets these; `pnpm dev` falls back to a local trunk build so the site is
 * browsable without any env at all.
 */
export function buildTarget(env: Record<string, string | undefined>): { version: string; kind: VersionKind } {
  return { version: env.LIBTMUX_DOCS_VERSION ?? 'latest', kind: env.LIBTMUX_DOCS_VERSION_KIND === 'pr' ? 'pr' : 'trunk' }
}

/** Which of a port's trees this build links to: its own for the port it renders, the published one for the others. */
export function linkedVersionFor(port: string, env: Record<string, string | undefined> = process.env): string {
  return port === env.LIBTMUX_DOCS_PORT ? buildTarget(env).version : 'latest'
}
