import { describe, expect, it } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  buildTarget,
  comparePackageVersions,
  compareTags,
  isPackageVersion,
  newestPublishedTag,
  packageVersionIsPrerelease,
  parseTag,
  registryVersion,
  releaseRockForBuild,
  releaseTag,
  selectBuildVersions,
  sortVersions,
  versionsFromGitRefs,
  type VersionEntry,
  type VersionManifest,
} from '../src/lib/versions'

it('keeps the production fallback manifest in sync with the seed generator', () => {
  const generated = execFileSync(process.execPath, [
    new URL('../../scripts/gen-versions.mjs', import.meta.url).pathname, '--seed',
  ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  const fallback = readFileSync(new URL('../public/versions.json', import.meta.url), 'utf8')
  expect(JSON.parse(fallback)).toEqual(JSON.parse(generated))
})

it('derives refs from an explicit source checkout instead of a local docs worktree', () => {
  const directory = mkdtempSync(join(tmpdir(), 'libtmux-version-source-'))
  try {
    const date = '2025-01-02T03:04:05+05:30'
    execFileSync('git', ['init', '-q', directory])
    execFileSync('git', ['-C', directory, 'config', 'user.name', 'Version Test'])
    execFileSync('git', ['-C', directory, 'config', 'user.email', 'version-test@example.invalid'])
    writeFileSync(join(directory, 'README.md'), 'source-bound fixture\n')
    execFileSync('git', ['-C', directory, 'add', 'README.md'])
    execFileSync('git', ['-C', directory, 'commit', '-qm', 'fixture'], {
      env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
    })
    execFileSync('git', ['-C', directory, 'branch', 'v9.x'])
    execFileSync('git', ['-C', directory, 'branch', 'v9.8.7'])

    const generated = execFileSync(process.execPath, [
      new URL('../../scripts/gen-versions.mjs', import.meta.url).pathname,
    ], {
      encoding: 'utf8',
      env: { ...process.env, LIBTMUX_DOCS_CHECKOUT_RUBY: directory },
    })
    const manifest = JSON.parse(generated) as VersionManifest
    expect(manifest.defaultVersion.ruby).toBe('latest')
    expect(manifest.ports.ruby).toEqual([
      { slug: 'latest', label: 'latest', kind: 'trunk', supported: true, published: date },
      { slug: 'v9.x', label: 'v9.x', kind: 'branch', supported: true, published: date },
    ])
    for (const entries of Object.values(manifest.ports)) {
      for (const { slug } of entries) expect(slug).toMatch(/^(?:latest|next|(?:[A-Za-z][\w.-]*[@/])?v?\d[\w.-]*)$/)
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

it('offers a Ruby release candidate without making it the default', () => {
  const { entries, defaultVersion } = versionsFromGitRefs('refs/tags/v9.8.7.rc.1', { tagGrammar: 'rubygems' })
  expect(defaultVersion).toBe('latest')
  expect(entries).toContainEqual({ slug: 'v9.8.7.rc.1', label: 'v9.8.7.rc.1', kind: 'tag', supported: true })
  expect(entries.find((entry) => entry.slug === 'next')?.resolvesTo).toBe('v9.8.7.rc.1')
})

it('defaults a port to its newest final release tag and emits no other alias than next', () => {
  const { entries, defaultVersion } = versionsFromGitRefs(
    ['refs/tags/v0.46.2\t2025-01-02T03:04:05+00:00', 'refs/tags/v0.47.0a1', 'refs/tags/v0.45.9'].join('\n'),
    { tagGrammar: 'pep440' },
  )
  expect(defaultVersion).toBe('v0.46.2')
  expect(entries.map((entry) => entry.slug)).toEqual(['latest', 'next', 'v0.47.0a1', 'v0.46.2', 'v0.45.9'])
  expect(entries.find((entry) => entry.slug === 'next')?.resolvesTo).toBe('v0.47.0a1')
  expect(entries.find((entry) => entry.slug === 'v0.46.2')?.published).toBe('2025-01-02T03:04:05+00:00')
})

it('keeps prefixed release tags when a branch has the same name', () => {
  const date = '2025-01-02T03:04:05+00:00'
  const { entries, defaultVersion } = versionsFromGitRefs([
    'refs/heads/libtmux@v1.2.3\t2025-02-03T04:05:06+00:00',
    `refs/tags/libtmux@v1.2.3\t${date}`,
    'refs/tags/libtmux@v1.3.0-alpha.1',
    'refs/tags/workspace@v2.0.0',
    'refs/tags/v1.x',
    `refs/heads/v2.x\t${date}`,
  ].join('\n'), { tagGrammar: 'semver', tagPrefix: 'libtmux@' })
  expect(defaultVersion).toBe('libtmux@v1.2.3')
  expect(entries).toEqual([
    { slug: 'latest', label: 'latest', kind: 'trunk', supported: true },
    { slug: 'next', label: 'next', kind: 'alias', resolvesTo: 'libtmux@v1.3.0-alpha.1', supported: true },
    { slug: 'libtmux@v1.3.0-alpha.1', label: 'libtmux@v1.3.0-alpha.1', kind: 'tag', supported: true },
    { slug: 'libtmux@v1.2.3', label: 'libtmux@v1.2.3', kind: 'tag', supported: true, published: date },
    { slug: 'v2.x', label: 'v2.x', kind: 'branch', supported: true, published: date },
  ])
})

// The bookkeeping the build sources, driven here rather than reassembled from
// the script's text.
const bookkeeping = fileURLToPath(new URL('../../scripts/version-bookkeeping.sh', import.meta.url))

describe('assembly version selection', () => {
  const candidate: VersionManifest = {
    schema: 1,
    ports: {
      py: [
        { slug: 'next', label: 'next', kind: 'alias', resolvesTo: 'v0.63.0a1', supported: true },
        { slug: 'latest', label: 'latest', kind: 'trunk', supported: true },
        { slug: 'v0.62.0', label: 'v0.62.0', kind: 'tag', supported: true },
      ],
      go: [{ slug: 'latest', label: 'latest', kind: 'trunk', supported: true }],
    },
    defaultVersion: { py: 'v0.62.0', go: 'latest' },
  }

  it('keeps alias metadata without inventing versions or mutating the candidate', () => {
    const original = structuredClone(candidate)
    const selected = selectBuildVersions(candidate, ['next'])
    expect(selected.ports).toEqual({ py: [candidate.ports.py[0]], go: [] })
    expect(selected.defaultVersion).toEqual({ py: 'next' })
    expect(candidate).toEqual(original)
  })

  it.each([
    ['latest', 'latest'],
    ['latest,v0.62.0', 'v0.62.0'],
  ])('sets rendered defaults from --versions %s before building', (selected, pythonDefault) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-build-versions-'))
    try {
      writeFileSync(join(directory, 'gen-versions.mjs'),
        "import { writeFileSync } from 'node:fs'; writeFileSync(process.argv[3], process.env.TEST_VERSION_MANIFEST);\n")
      const output = execFileSync('bash', ['-euc', `. ${bookkeeping}\nnode -e 'console.log(process.env.LIBTMUX_DOCS_PORT_DEFAULTS)'`], {
        encoding: 'utf8',
        env: {
          ...process.env, scratch: directory, script_dir: directory,
          repo_root: new URL('../../', import.meta.url).pathname,
          site_dir: new URL('../', import.meta.url).pathname,
          locale: 'en', versions_arg: selected,
          TEST_VERSION_MANIFEST: JSON.stringify(candidate),
          LIBTMUX_DOCS_PORT: 'py', LIBTMUX_DOCS_VERSION: 'v0.62.0', LIBTMUX_DOCS_VERSION_KIND: 'tag',
          LIBTMUX_DOCS_SOURCE_SHA: 'a'.repeat(40),
        },
      })
      expect(JSON.parse(output)).toEqual({ py: pythonDefault, go: 'latest' })
      const manifest = JSON.parse(readFileSync(join(directory, 'versions.json'), 'utf8')) as VersionManifest
      expect(manifest.ports.py.map((entry) => entry.slug)).toEqual(selected === 'latest' ? ['latest'] : ['latest', 'v0.62.0'])
      expect(manifest.defaultVersion).toEqual({ py: pythonDefault, go: 'latest' })
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  // Naming a slug the build never produced would mislabel which page is
  // canonical, so the absent key has to stop the build rather than default.
  it('refuses a default version for a port this build kept nothing of', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-build-versions-'))
    try {
      writeFileSync(join(directory, 'gen-versions.mjs'),
        "import { writeFileSync } from 'node:fs'; writeFileSync(process.argv[3], process.env.TEST_VERSION_MANIFEST);\n")
      const result = spawnSync('bash', ['-euc', `. ${bookkeeping}\ndefault_version_for go`], {
        encoding: 'utf8',
        env: {
          ...process.env, scratch: directory, script_dir: directory,
          repo_root: new URL('../../', import.meta.url).pathname,
          site_dir: new URL('../', import.meta.url).pathname,
          locale: 'en', versions_arg: 'next',
          TEST_VERSION_MANIFEST: JSON.stringify(candidate),
          LIBTMUX_DOCS_PORT: 'py', LIBTMUX_DOCS_VERSION: 'next', LIBTMUX_DOCS_VERSION_KIND: 'alias',
          LIBTMUX_DOCS_SOURCE_SHA: 'a'.repeat(40), LIBTMUX_DOCS_RESOLVES_TO: 'v0.63.0a1',
        },
      })
      expect(result.status).toBe(1)
      expect(result.stderr).toContain('kept none of its versions')
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('binds an alias to the exact source artifact it resolves to', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-build-alias-'))
    try {
      writeFileSync(join(directory, 'gen-versions.mjs'),
        "import { writeFileSync } from 'node:fs'; writeFileSync(process.argv[3], process.env.TEST_VERSION_MANIFEST);\n")
      execFileSync('bash', ['-euc', `. ${bookkeeping}`], {
        env: {
          ...process.env,
          scratch: directory,
          script_dir: directory,
          repo_root: new URL('../../', import.meta.url).pathname,
          site_dir: new URL('../', import.meta.url).pathname,
          locale: 'en',
          versions_arg: 'next',
          TEST_VERSION_MANIFEST: JSON.stringify(candidate),
          LIBTMUX_DOCS_PORT: 'ruby',
          LIBTMUX_DOCS_VERSION: 'next',
          LIBTMUX_DOCS_VERSION_KIND: 'alias',
          LIBTMUX_DOCS_SOURCE_SHA: 'a'.repeat(40),
          LIBTMUX_DOCS_RESOLVES_TO: 'v0.1.0.alpha.1',
        },
      })
      const manifest = JSON.parse(readFileSync(join(directory, 'versions.json'), 'utf8')) as VersionManifest
      expect(manifest.ports.ruby).toEqual([expect.objectContaining({
        slug: 'next',
        kind: 'alias',
        resolvesTo: 'v0.1.0.alpha.1',
        source: 'a'.repeat(40),
      })])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  // The settings reach Sphinx as `-D`, so what is checked is the one string
  // that crosses the boundary: no legacy host, and the canonical agrees with
  // `canonicalUrl` for an Astro page.
  it.each([
    ['latest', 'latest', 'latest', 'latest'],
    ['v0.62.0', 'latest', 'latest', 'v0.62.0'],
  ])('declares libtmux.org URLs for the Sphinx tree of %s with default %s', (version, defaultVersion, canonical, own) => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-sphinx-urls-'))
    try {
      writeFileSync(join(directory, 'gen-versions.mjs'),
        "import { writeFileSync } from 'node:fs'; writeFileSync(process.argv[3], process.env.TEST_VERSION_MANIFEST);\n")
      const output = execFileSync('bash', ['-euc', `. ${bookkeeping}\nsphinx_url_settings py ${version} ${defaultVersion}`], {
        encoding: 'utf8',
        env: {
          ...process.env, scratch: directory, script_dir: directory,
          repo_root: new URL('../../', import.meta.url).pathname,
          site_dir: new URL('../', import.meta.url).pathname,
          locale: 'en', versions_arg: 'latest', site_origin: 'https://libtmux.org',
          TEST_VERSION_MANIFEST: JSON.stringify({ schema: 1, ports: { py: [] }, defaultVersion: { py: 'latest' } }),
        },
      })
      expect(output.trim().split('\n')).toEqual([
        `html_baseurl=https://libtmux.org/en/py/${canonical}/api/`,
        `ogp_canonical_url=https://libtmux.org/en/py/${canonical}/api/`,
        `site_url=https://libtmux.org/en/py/${own}/api/`,
        `ogp_site_url=https://libtmux.org/en/py/${own}/api/`,
      ])
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })
})

/**
 * Ordering the switcher and the generated manifest both depend on.
 *
 * Every port but Python ships prereleases only, so prerelease precedence is
 * the common path here rather than an edge case.
 */
describe('compareTags', () => {
  const newestFirst = (tags: string[]) => [...tags].sort(compareTags)

  it('orders prerelease identifiers numerically', () => {
    const tags = ['v0.0.0-alpha.1', 'v0.0.0-alpha.2', 'v0.0.0-alpha.9', 'v0.0.0-alpha.10']
    expect(newestFirst(tags)).toEqual([
      'v0.0.0-alpha.10',
      'v0.0.0-alpha.9',
      'v0.0.0-alpha.2',
      'v0.0.0-alpha.1',
    ])
  })

  it('puts a release ahead of its own prereleases', () => {
    expect(newestFirst(['v1.0.0-alpha.3', 'v1.0.0', 'v1.0.0-beta.1'])[0]).toBe('v1.0.0')
  })

  it('orders by version number before prerelease', () => {
    expect(newestFirst(['v0.9.0', 'v0.62.0', 'v0.10.0'])).toEqual(['v0.62.0', 'v0.10.0', 'v0.9.0'])
  })

  it('is a total order — sorting twice changes nothing', () => {
    const tags = ['v0.1.0-alpha.7', 'v0.1.0', 'v0.0.1-alpha.10', 'v0.2.0']
    expect(newestFirst(newestFirst(tags))).toEqual(newestFirst(tags))
  })
})

describe('sortVersions', () => {
  const tags = (slugs: string[]): VersionEntry[] =>
    slugs.map((slug) => ({ slug, label: slug, kind: 'tag', supported: true }))

  it('orders crate-prefixed and bare tags without changing their source names', () => {
    expect(sortVersions(tags(['libtmux@v1.0.0-alpha.10', 'libtmux@v1.0.0']), 'semver', 'libtmux@').map((e) => e.slug))
      .toEqual(['libtmux@v1.0.0', 'libtmux@v1.0.0-alpha.10'])
    expect(sortVersions(tags(['0.1.0-alpha.9', '0.1.0-alpha.10'])).map((e) => e.slug))
      .toEqual(['0.1.0-alpha.10', '0.1.0-alpha.9'])
  })

  it('puts a release above its own prereleases', () => {
    // Numeric collation on the raw slug read `v1.0.0-alpha.3` as later than
    // `v1.0.0`: a longer string sharing a prefix. This function is what the
    // switcher renders, so the ordering has to be right here, not only in
    // compareTags.
    expect(sortVersions(tags(['v1.0.0-alpha.3', 'v1.0.0', 'v1.0.0-alpha.10'])).map((e) => e.slug)).toEqual([
      'v1.0.0',
      'v1.0.0-alpha.10',
      'v1.0.0-alpha.3',
    ])
  })

  it('orders PEP 440 suffixes under that grammar', () => {
    // Python writes the suffix with no separator, and a post-release comes
    // after the release it follows. Both shapes are real tags in that repo.
    expect(
      sortVersions(tags(['v0.15.0a1', 'v0.15.0', 'v0.15.0post0', 'v0.15.0b2']), 'pep440').map((e) => e.slug),
    ).toEqual(['v0.15.0post0', 'v0.15.0', 'v0.15.0b2', 'v0.15.0a1'])
  })

  it('ranks aliases before trunk before tags', () => {
    const entries: VersionEntry[] = [
      { slug: 'v0.1.0', label: 'v0.1.0', kind: 'tag', supported: true },
      { slug: 'latest', label: 'latest', kind: 'trunk', supported: true },
      { slug: 'next', label: 'next', kind: 'alias', supported: true },
    ]
    expect(sortVersions(entries).map((e) => e.slug)).toEqual(['next', 'latest', 'v0.1.0'])
  })
})

it('selects only a port library release and accepts Swift tag spelling', () => {
  const rust = { tagGrammar: 'semver' as const, tagPrefix: 'libtmux@' }
  expect(releaseTag('libtmux@v0.1.0-alpha.12', rust)).toBe('v0.1.0-alpha.12')
  expect(releaseTag('tmux-mcp@v0.1.0-alpha.13', rust)).toBeNull()
  expect(releaseTag('v0.1.0-alpha.12', rust)).toBeNull()
  expect(releaseTag('mcp/v0.0.1-alpha.11', { tagGrammar: 'semver' })).toBeNull()
  expect(releaseTag('0.1.0-alpha.5', { tagGrammar: 'semver' })).toBe('0.1.0-alpha.5')
})

describe('newestPublishedTag', () => {
  const rust = { tagGrammar: 'semver' as const, tagPrefix: 'libtmux@' }
  const tags = ['libtmux@v0.1.0-alpha.13', 'libtmux@v0.1.0-alpha.14', 'tmux-mcp@v0.1.0-alpha.15']

  it('waits for the package before recording a newer tag', () => {
    expect(newestPublishedTag(tags, rust, ['0.1.0-alpha.12', '0.1.0-alpha.13'])).toBe('libtmux@v0.1.0-alpha.13')
  })

  it('takes the newest tag once its package is published', () => {
    expect(newestPublishedTag(tags, rust, ['0.1.0-alpha.13', '0.1.0-alpha.14'])).toBe('libtmux@v0.1.0-alpha.14')
  })

  it('keeps the newest tag for a port installed from git', () => {
    expect(newestPublishedTag(tags, rust, null)).toBe('libtmux@v0.1.0-alpha.14')
    expect(newestPublishedTag(tags, rust, [])).toBe('libtmux@v0.1.0-alpha.14')
  })

  it('matches a LuaRocks revision to its tag', () => {
    const lua = { tagGrammar: 'luarocks' as const }
    expect(newestPublishedTag(['v0.1.0alpha1', 'v0.1.0alpha2'], lua, ['0.1.0alpha1-1'])).toBe('v0.1.0alpha1')
  })

  it('returns nothing when no published version has a tag', () => {
    expect(newestPublishedTag(tags, rust, ['0.0.9'])).toBeNull()
  })
})

describe('parseTag', () => {
  it('reads a PEP 440 suffix that SemVer cannot', () => {
    expect(parseTag('v0.11.0b0', 'pep440')).toEqual({ nums: [0, 11, 0], pre: 'b0' })
    // The SemVer grammar rejects it outright rather than mis-reading it — the
    // previous hyphen-splitting parser produced NaN for the patch number.
    expect(parseTag('v0.11.0b0', 'semver')).toBeNull()
  })

  it('reads a bare release under either grammar', () => {
    expect(parseTag('v1.2.3', 'semver')).toEqual({ nums: [1, 2, 3], pre: null })
    expect(parseTag('v1.2.3', 'pep440')).toEqual({ nums: [1, 2, 3], pre: null })
  })

  it('rejects a two-component version', () => {
    // Python has v0.3, v0.4 and v0.5 from before it used three components.
    expect(parseTag('v0.3', 'pep440')).toBeNull()
  })

  it('reads RubyGems and LuaRocks source-tag prereleases', () => {
    expect(parseTag('v0.1.0.alpha.1', 'rubygems')).toEqual({ nums: [0, 1, 0], pre: 'alpha.1' })
    expect(parseTag('v0.1.0alpha1', 'luarocks')).toEqual({ nums: [0, 1, 0], pre: 'alpha1' })
  })

  it('keeps package-manager revisions out of source-tag parsing', () => {
    expect(parseTag('v0.1.0alpha1-1', 'luarocks')).toBeNull()
  })
})

describe('compareTags across grammars', () => {
  it('ranks a post-release above its own release', () => {
    expect(compareTags('v0.15.0post0', 'v0.15.0', 'pep440')).toBeLessThan(0)
  })

  it('ranks a prerelease below its own release', () => {
    expect(compareTags('v0.15.0a1', 'v0.15.0', 'pep440')).toBeGreaterThan(0)
  })

  it('orders post-releases numerically among themselves', () => {
    expect(compareTags('v0.23.0post2', 'v0.23.0post1', 'pep440')).toBeLessThan(0)
  })

  it('orders Ruby and Lua prereleases numerically below their releases', () => {
    expect(compareTags('v0.1.0.alpha.10', 'v0.1.0.alpha.2', 'rubygems')).toBeLessThan(0)
    expect(compareTags('v0.1.0', 'v0.1.0.alpha.10', 'rubygems')).toBeLessThan(0)
    expect(compareTags('v0.1.0alpha10', 'v0.1.0alpha2', 'luarocks')).toBeLessThan(0)
    expect(compareTags('v0.1.0', 'v0.1.0alpha10', 'luarocks')).toBeLessThan(0)
  })
})

describe('Cabal version grammar', () => {
  it.each(['0', '0.1', '0.1.0', '0.1.0.0', '2.0.1.0.10'])('keeps every numeric component of %s', (version) => {
    expect(parseTag(`v${version}`, 'cabal')).toEqual({ nums: version.split('.').map(Number), pre: null })
    expect(releaseTag(`v${version}`, { tagGrammar: 'cabal' })).toBe(`v${version}`)
    expect(packageVersionIsPrerelease(version, 'cabal')).toBe(false)
  })

  it.each(['v', 'v01.0', 'v0.01', 'v0..1', 'v0.1.', 'v0.1-alpha.1', 'v0.1+build', 'v1000000000', 'v0.1 '])('rejects noncanonical or unsupported Cabal tag %s', (tag) => {
    expect(parseTag(tag, 'cabal')).toBeNull()
  })

  it('uses Cabal component ordering, including prefix length and numeric tails', () => {
    const versions = ['v0.1', 'v0.1.0', 'v0.1.0.0', 'v0.1.0.2', 'v0.1.0.10', 'v0.2']
    expect([...versions].sort((a, b) => compareTags(a, b, 'cabal'))).toEqual([...versions].reverse())
    expect(comparePackageVersions('0.1.0.10', '0.1.0.2', 'cabal')).toBeLessThan(0)
    expect(newestPublishedTag(['v0.1.0.2', 'v0.1.0.10'], { tagGrammar: 'cabal' }, ['0.1.0.2'])).toBe('v0.1.0.2')
  })
})

describe('package registry versions', () => {
  it('orders LuaRocks revisions without treating them as source tags', () => {
    expect(comparePackageVersions('0.1.0alpha1-10', '0.1.0alpha1-2', 'luarocks')).toBeLessThan(0)
    expect(comparePackageVersions('0.1.0-1', '0.1.0alpha10-4', 'luarocks')).toBeLessThan(0)
  })

  it('classifies prereleases under each package grammar', () => {
    expect(packageVersionIsPrerelease('0.1.0.alpha.1', 'rubygems')).toBe(true)
    expect(packageVersionIsPrerelease('0.1.0', 'rubygems')).toBe(false)
    expect(packageVersionIsPrerelease('0.1.0alpha1-1', 'luarocks')).toBe(true)
    expect(packageVersionIsPrerelease('0.1.0-2', 'luarocks')).toBe(false)
  })

  it('reads the spelling PyPI gives a post-release', () => {
    expect(isPackageVersion('0.48.0.post0', 'pep440')).toBe(true)
    expect(packageVersionIsPrerelease('0.48.0.post0', 'pep440')).toBe(false)
    expect(['0.48.0', '0.49.0', '0.48.0.post0'].sort((a, b) => comparePackageVersions(a, b, 'pep440'))).toEqual(['0.49.0', '0.48.0.post0', '0.48.0'])
    expect(newestPublishedTag(['v0.48.0', 'v0.48.0post0'], { tagGrammar: 'pep440' }, ['0.48.0', '0.48.0.post0'])).toBe('v0.48.0post0')
  })
})

describe('registryVersion', () => {
  const rust = { tagGrammar: 'semver' as const, tagPrefix: 'libtmux@' }
  const tag = { version: 'v0.1.0-alpha.15', kind: 'tag' as const }
  const next = { version: 'next', kind: 'alias' as const }

  it('names the version a release build\'s own crate declares, not the tag: one repository\'s crates carry their own', () => {
    expect(registryVersion(tag, '0.1.0-alpha.15', [], rust)).toBe('0.1.0-alpha.15')
    expect(registryVersion(tag, '0.1.0-alpha.16', [], rust)).toBe('0.1.0-alpha.16')
    expect(registryVersion({ version: 'v1.2.3', kind: 'tag' }, '1.2.4', [], rust)).toBe('1.2.4')
  })

  it('names the tag `next` resolves to when its version is published, and the newest otherwise', () => {
    expect(registryVersion(next, '0.1.1-alpha.2', ['0.1.1-alpha.2', '0.1.0'], rust)).toBe('0.1.1-alpha.2')
    expect(registryVersion(next, '0.1.1-alpha.3', ['0.1.1-alpha.2', '0.1.0'], rust)).toBe('latest')
    // A registry that carries nothing is not one that carries this.
    expect(registryVersion(next, '0.1.1-alpha.2', [], rust)).toBe('latest')
  })

  it.each([
    ['latest', 'trunk'], ['v0.x', 'branch'], ['pr-12', 'pr'], ['main', 'branch'],
  ] as const)('shows the registry\'s newest for the %s (%s) build, though its crate declares a version', (version, kind) => {
    expect(registryVersion({ version, kind }, '0.1.1-alpha.2', ['0.1.1-alpha.2'], rust)).toBe('latest')
  })

  it('shows the registry\'s newest when the crate declares no version', () => {
    expect(registryVersion(tag, undefined, ['0.1.0'], rust)).toBe('latest')
    expect(registryVersion(next, undefined, ['0.1.0'], rust)).toBe('latest')
  })
})

describe('releaseRockForBuild', () => {
  it.each(['0.1.1', '0.1.0alpha4', '0.1.0beta2', '0.1.0rc1'])('keeps the matching rock revision for tag %s', (version) => {
    const build = buildTarget({ LIBTMUX_DOCS_VERSION_KIND: 'tag', LIBTMUX_DOCS_VERSION: `v${version}` })
    expect(releaseRockForBuild(build, `${version}-1`)).toEqual({ tag: `v${version}`, version: `${version}-1` })
  })

  it('uses the alias target when latest points to a tag', () => {
    const build = buildTarget({
      LIBTMUX_DOCS_VERSION_KIND: 'alias', LIBTMUX_DOCS_VERSION: 'latest', LIBTMUX_DOCS_RESOLVES_TO: 'v0.1.1',
    })
    expect(releaseRockForBuild(build, '0.1.1-1')).toEqual({ tag: 'v0.1.1', version: '0.1.1-1' })
    expect(releaseRockForBuild({ ...build, resolvesTo: 'latest' }, '0.1.1-1')).toBeUndefined()
  })

  it.each(['trunk', 'branch', 'pr'] as const)('builds from source for %s even when the manifest declares a rock', (kind) => {
    expect(releaseRockForBuild({ kind, version: 'v0.1.1' }, '0.1.1-1')).toBeUndefined()
  })

  it('rejects stale package metadata or an unnumbered rock on a release page', () => {
    const build = { kind: 'tag' as const, version: 'v0.1.1' }
    for (const rock of ['0.1.0-1', '0.1.1', 'scm-1']) {
      expect(() => releaseRockForBuild(build, rock)).toThrow(/does not match release tag v0\.1\.1/)
    }
  })
})
