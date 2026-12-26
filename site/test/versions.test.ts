import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  canonicalUrl,
  comparePackageVersions,
  compareTags,
  isPackageVersion,
  newestPublishedTag,
  packageVersionIsPrerelease,
  parseTag,
  releaseTag,
  releaseTags,
} from '../src/lib/versions'

/**
 * The order a port's release tags are listed in.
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

describe('releaseTags', () => {
  it('lists a port\'s own releases newest first, under the names its repository gives them', () => {
    expect(releaseTags(['tmux-mcp@v0.2.0', 'libtmux@v1.0.0-alpha.10', 'v1.x', 'libtmux@v1.0.0', 'libtmux@v1.0.0-alpha.9'], { tagGrammar: 'semver', tagPrefix: 'libtmux@' }))
      .toEqual(['libtmux@v1.0.0', 'libtmux@v1.0.0-alpha.10', 'libtmux@v1.0.0-alpha.9'])
    expect(releaseTags(['0.1.0-alpha.9', '0.1.0-alpha.10'], { tagGrammar: 'semver' })).toEqual(['0.1.0-alpha.10', '0.1.0-alpha.9'])
  })

  it('orders PEP 440 suffixes under that grammar', () => {
    // Python writes the suffix with no separator, and a post-release comes after the release it follows. Both shapes are real tags in that repo.
    expect(releaseTags(['v0.15.0a1', 'v0.15.0', 'v0.15.0post0', 'v0.15.0b2'], { tagGrammar: 'pep440' }))
      .toEqual(['v0.15.0post0', 'v0.15.0', 'v0.15.0b2', 'v0.15.0a1'])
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

describe('the addresses the Sphinx tree of a port declares', () => {
  // The settings reach Sphinx as `-D`, so what is checked is the one string that crosses the boundary: no legacy host,
  // and the canonical agrees with `canonicalUrl` for an Astro page.
  it.each(['latest', 'pr-42'])('are its own at %s', (version) => {
    const build = readFileSync(new URL('../../scripts/build-site.sh', import.meta.url), 'utf8')
    const functions = ['port_tree', 'sphinx_url_settings'].map((name) => new RegExp(`^${name}\\(\\) \\{\\n[\\s\\S]*?^\\}\\n`, 'm').exec(build)![0]).join('')
    const output = execFileSync('bash', ['-euc', `${functions}sphinx_url_settings py`],
      { encoding: 'utf8', env: { ...process.env, port_version: version, site_origin: 'https://libtmux.org/', site_root: '' } })
    const own = canonicalUrl('https://libtmux.org', 'py', version, 'api')
    expect(own).toBe(version === 'latest' ? 'https://libtmux.org/py/api/' : 'https://libtmux.org/pr-py-42/api/')
    expect(output.trim().split('\n')).toEqual(['html_baseurl', 'ogp_canonical_url', 'site_url', 'ogp_site_url'].map((name) => `${name}=${own}`))
  })
})
