/**
 * The version axis.
 *
 * Every build targets exactly one version slug and bakes it into `base`
 * (see astro.config.ts). The switcher is client-side and reads the manifest
 * at /versions.json, which CI rewrites on publish — so a version published
 * after this build still shows up in this build's switcher.
 */

export type VersionKind =
  /** Default branch. Always built, always at /<port>/latest/. */
  | 'trunk'
  /** A released tag. Immutable once published. */
  | 'tag'
  /** A maintenance branch such as v0.x. Rebuilt on every push. */
  | 'branch'
  /** A pull-request preview. Never indexed, deleted when the PR closes. */
  | 'pr'
  /** An alias that resolves to one of the above. Built separately so its
   *  canonical URL is its own. */
  | 'alias'

/** Evidence written only after the version bytes were published or verified. */
export interface PublicationReceipt {
  /** Existing bytes without an older receipt are described as verification. */
  operation: 'published' | 'verified-existing'
  build: { url: string; sha256: string }
  artifact: { id: number; name: string; sha256: string }
  run: { url: string; attempt: number }
  publisher: { repository: string; sha: string }
  destination: { prefix: string; url: string }
}

export interface VersionEntry {
  /** URL segment: 'latest', 'next', 'v0.46.2', 'v0.x', 'pr-123'. */
  slug: string
  /** Label for the switcher. */
  label: string
  kind: VersionKind
  /** For kind 'alias', the slug it currently points at. */
  resolvesTo?: string
  /** ISO date of publication. */
  published?: string
  /** Original receipt is retained for identical immutable reruns. */
  publication?: PublicationReceipt
  /** End of life — drives the noindex + banner treatment. */
  eol?: boolean
  /** Whether this version is offered in the switcher at all. */
  supported: boolean
}

export interface VersionManifest {
  /** Manifest schema version, so the switcher can refuse what it can't read. */
  schema: 1
  /** Per-port version lists, keyed by port slug. */
  ports: Record<string, VersionEntry[]>
  /** Which slug /<port>/ redirects to. */
  defaultVersion: Record<string, string>
}

/** Select the versions being built before rendering links and canonicals. */
export function selectBuildVersions(manifest: VersionManifest, selected: readonly string[]): VersionManifest {
  const slugs = new Set(selected)
  const ports: VersionManifest['ports'] = {}
  const defaultVersion: VersionManifest['defaultVersion'] = {}
  for (const [port, entries] of Object.entries(manifest.ports)) {
    const kept = entries.filter((entry) => slugs.has(entry.slug))
    ports[port] = kept
    const existing = manifest.defaultVersion[port]
    const fallback = kept[0]?.slug
    if (fallback) defaultVersion[port] = kept.some((entry) => entry.slug === existing) ? existing : fallback
  }
  return { ...manifest, ports, defaultVersion }
}

/**
 * Robots policy per version kind.
 *
 * Only one version per port is indexable — the one `defaultVersion` names:
 * the newest final release tag, or `latest` while the port has none.
 * Everything else is either a duplicate of it (older tags, trunk) or noise
 * (PR previews), and indexing duplicates splits ranking across URLs that all
 * say the same thing.
 */
export function robotsFor(entry: VersionEntry, isDefault: boolean): string {
  if (entry.kind === 'pr') return 'noindex, nofollow'
  if (entry.eol) return 'noindex, follow'
  return isDefault ? 'index, follow' : 'noindex, follow'
}

/**
 * Canonical URL for a page.
 *
 * Non-default versions point their canonical at the same path under the
 * default version, which is the Read the Docs pattern: the old page stays
 * reachable and readable, but search engines are told where the live one is.
 * A page that does not exist in the default version canonicalises to itself
 * — callers pass `existsInDefault: false` for that case.
 */
export function canonicalUrl(
  origin: string,
  portSlug: string,
  versionSlug: string,
  defaultSlug: string,
  pagePath: string,
  existsInDefault = true,
): string {
  const target = existsInDefault ? defaultSlug : versionSlug
  const clean = pagePath.replace(/^\/+/, '').replace(/\/+$/, '')
  const tail = clean ? `${clean}/` : ''
  return `${origin.replace(/\/$/, '')}/${portSlug}/${target}/${tail}`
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
 * Lives here rather than beside the manifest generator because it is ordering,
 * and this module already owns ordering — the generator imports it for the
 * same reason it imports `sortVersions`, so the switcher and the manifest
 * cannot disagree about which release is newer.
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

/** Derive a port's manifest entries from fully qualified Git refs and their dates. */
export function versionsFromGitRefs(
  refs: string,
  port: { tagGrammar: TagGrammar; tagPrefix?: string },
  headDate?: string,
): { entries: VersionEntry[]; defaultVersion: string } {
  const tagsRef = 'refs/tags/'
  const headsRef = 'refs/heads/'
  const tags: { name: string; tag: string; date?: string; pre: string | null }[] = []
  const branches: { name: string; date?: string }[] = []
  for (const line of refs.split('\n').filter(Boolean)) {
    const [ref, date] = line.split('\t')
    if (ref.startsWith(tagsRef)) {
      const name = ref.slice(tagsRef.length)
      const version = releaseTag(name, port)
      const tag = version && (version.startsWith('v') ? version : `v${version}`)
      const parsed = tag && parseTag(tag, port.tagGrammar)
      if (tag && parsed) tags.push({ name, tag, date, pre: parsed.pre })
    } else if (/^refs\/heads\/v\d+\.x$/.test(ref)) {
      branches.push({ name: ref.slice(headsRef.length), date })
    }
  }
  tags.sort((a, b) => compareTags(a.tag, b.tag, port.tagGrammar))

  const defaultTag = tags.find((t) => t.pre === null)?.name
  const preTag = tags.find((t) => t.pre !== null)?.name
  const entries: VersionEntry[] = [
    { slug: 'latest', label: 'latest', kind: 'trunk', supported: true, ...(headDate ? { published: headDate } : {}) },
    ...(preTag ? [{ slug: 'next', label: 'next', kind: 'alias' as const, resolvesTo: preTag, supported: true }] : []),
    ...tags.map((t) => ({ slug: t.name, label: t.name, kind: 'tag' as const, supported: true, ...(t.date ? { published: t.date } : {}) })),
    ...branches.map((b) => ({ slug: b.name, label: b.name, kind: 'branch' as const, supported: true, ...(b.date ? { published: b.date } : {}) })),
  ]
  return { entries, defaultVersion: defaultTag ?? 'latest' }
}

/**
 * Sort newest-first for the switcher: aliases, then trunk, then tags, then
 * branches.
 *
 * Tags order by `compareTags`, not by their slug. Numeric collation on the
 * raw string has no notion of a prerelease, so it read `v1.0.0-alpha.3` as
 * later than `v1.0.0` — a longer string sharing a prefix — and listed a
 * prerelease above the release it precedes. This function is what the
 * switcher renders, so it is the ordering that has to be right.
 */
export function sortVersions(entries: VersionEntry[], grammar: TagGrammar = 'semver', tagPrefix?: string): VersionEntry[] {
  const rank: Record<VersionKind, number> = { alias: 0, trunk: 1, tag: 2, branch: 3, pr: 4 }
  const tagName = (slug: string) => {
    const version = releaseTag(slug, { tagGrammar: grammar, tagPrefix }) ?? slug
    return version.startsWith('v') ? version : `v${version}`
  }
  return [...entries].sort((a, b) => {
    if (rank[a.kind] !== rank[b.kind]) return rank[a.kind] - rank[b.kind]
    if (a.kind === 'tag' && b.kind === 'tag') return compareTags(tagName(a.slug), tagName(b.slug), grammar)
    return b.slug.localeCompare(a.slug, undefined, { numeric: true })
  })
}

/**
 * The build's own identity, from the environment.
 *
 * CI sets these; `pnpm dev` falls back to a local trunk build so the site is
 * browsable without any env at all.
 */
export function buildTarget(env: Record<string, string | undefined>) {
  const version = env.LIBTMUX_DOCS_VERSION ?? 'latest'
  const kind = (env.LIBTMUX_DOCS_VERSION_KIND ?? 'trunk') as VersionKind
  const isDefault = env.LIBTMUX_DOCS_IS_DEFAULT === 'true'
  const resolvesTo = env.LIBTMUX_DOCS_RESOLVES_TO
  return { version, kind, isDefault, ...(resolvesTo ? { resolvesTo } : {}) }
}

/** The tag slug a build documents: a tag tree's own, or the one its alias resolves to. */
export function releaseSlug(build: { version: string; kind: VersionKind; resolvesTo?: string }): string | undefined {
  return build.kind === 'tag' ? build.version : build.kind === 'alias' ? build.resolvesTo : undefined
}

/** The numbered Lua rock that matches a tag or an alias to a tag. */
export function releaseRockForBuild(
  build: { version: string; kind: VersionKind; resolvesTo?: string },
  declared: string | undefined,
): { tag: string; version: string } | undefined {
  const slug = releaseSlug(build)
  if (!slug) return undefined
  const tag = releaseTag(slug, { tagGrammar: 'luarocks' })
  if (!tag && build.kind === 'alias') return undefined
  if (!tag || typeof declared !== 'string') throw new Error('Lua release build requires a numbered rock version')
  const expected = tag.startsWith('v') ? tag : `v${tag}`
  const rock = packageVersion(declared, 'luarocks')
  if (rock.tag !== expected || rock.revision < 1 || declared.startsWith('v')) {
    throw new Error(`Lua rock version ${declared} does not match release tag ${slug}`)
  }
  return { tag: expected, version: declared }
}

/**
 * The package version a registry page should show for a docs build.
 *
 * A release build documents the version its own package declares: one repository publishes several packages with
 * versions of their own, so the docs slug names none of them. `next` resolves to the newest prerelease tag, and
 * its version is named only once the registry carries it, since a port tags before it publishes. Every other build,
 * `latest`, a maintenance branch or a pull request, shows the registry's newest.
 */
export function registryVersion(
  build: { version: string; kind: VersionKind },
  declared: string | undefined,
  published: readonly string[],
  port: { tagGrammar: TagGrammar; tagPrefix?: string },
): string {
  if (!declared) return 'latest'
  if (build.kind === 'tag') return declared
  const carried = published.length > 0 && newestPublishedTag([`${port.tagPrefix ?? ''}v${declared}`], port, published) !== null
  return build.version === 'next' && carried ? declared : 'latest'
}

/**
 * The version prefix another port's page lives under.
 *
 * A link that crosses ports — the concept map's equivalents, the prose
 * linker, a symbol index spanning all eight — names a port this build is not
 * rendering, so it cannot take the version from `buildTarget`. The assembly
 * passes every port's default in `LIBTMUX_DOCS_PORT_DEFAULTS`; a build
 * without it (`pnpm dev`, a bare `astro build`) targets each port's trunk.
 */
let portDefaults: Record<string, string> | undefined

export function defaultVersionFor(port: string): string {
  if (!portDefaults) {
    try {
      portDefaults = JSON.parse(process.env.LIBTMUX_DOCS_PORT_DEFAULTS || '{}') as Record<string, string>
    } catch {
      portDefaults = {}
    }
  }
  return portDefaults[port] ?? 'latest'
}

/**
 * The version a link from this build to `port`'s pages targets: this build's
 * own version for the port it renders, the assembly's default for the others.
 */
export function linkedVersionFor(port: string, env: Record<string, string | undefined> = process.env): string {
  if (port === env.LIBTMUX_DOCS_PORT) return buildTarget(env).version
  try {
    return (JSON.parse(env.LIBTMUX_DOCS_PORT_DEFAULTS || '{}') as Record<string, string>)[port] ?? 'latest'
  } catch {
    return 'latest'
  }
}
