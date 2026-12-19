import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  EXAMPLES, coreFreshness, recordingPath, staleLines, summary, tagForRelease, validateExceptions,
} from '../../scripts/check-core-freshness.mjs'
import { PORT_BY_SLUG } from '../src/lib/ports.ts'

const sha = (character: string) => character.repeat(40)
const example = (repo: string, revision: string) => ({ sourceRepository: repo, sourceRevision: revision })
const registry = (ports: Record<string, string | null>) => ({
  schema: 2, ports: Object.fromEntries(Object.entries(ports).map(([port, release]) => [port, { status: release ? 'release' : 'unpublished', release }])),
})
const csharpPin = {
  reason: 'PowerShell reads its .NET types from the C# model.',
  release: { pinnedBy: 'powershell', path: 'Directory.Packages.props', pattern: '<PackageVersion Include="LibTmux" Version="\\[([^\\]]+)\\]" />' },
}

/**
 * GitHub's compare status for `tag...revision`, from a table of the tags each
 * revision contains and how far behind each other tag it is.
 */
function fakeGitHub(contains: Record<string, string[]>, tags: Record<string, string[]>, files: Record<string, string> = {}) {
  const compared: string[] = []
  return {
    compared,
    tagsOf: async (repo: string) => tags[repo] ?? [],
    compare: async (repo: string, base: string, head: string) => {
      compared.push(`${repo} ${base}...${head.slice(0, 1)}`)
      return contains[head]?.includes(base) ? { status: 'ahead', behind_by: 0 } : { status: 'behind', behind_by: 7 }
    },
    readSource: async (repo: string, revision: string, path: string) => {
      const text = files[`${repo}@${revision}:${path}`]
      if (text === undefined) throw new Error(`no ${path} in ${repo} at ${revision}`)
      return text
    },
  }
}

describe('Core data freshness', () => {
  it('lists a port whose recorded revision lacks its newest stable release, naming both files', async () => {
    const github = fakeGitHub({ [sha('a')]: ['v0.1.2'] }, { 'libtmux/libtmux-ts': ['v0.1.2', 'v0.1.9'] })
    const rows = await coreFreshness({
      examples: { ts: example('libtmux/libtmux-ts', sha('a')) },
      recordings: { ts: { repo: 'libtmux/libtmux-ts', revision: sha('a') } },
      registry: registry({ ts: '0.1.9' }), ...github,
    })
    expect(rows).toMatchObject([{ port: 'ts', state: 'stale', release: '0.1.9' }])
    expect(staleLines(rows)).toEqual([`ts: ${EXAMPLES}, ${recordingPath('ts')} at ${sha('a').slice(0, 12)} trails v0.1.9 by 7 commits`])
    expect(github.compared).toEqual(['libtmux/libtmux-ts v0.1.9...a'])
  })

  it('checks a recording made at another revision on its own', async () => {
    const github = fakeGitHub({ [sha('a')]: ['v0.1.8'], [sha('b')]: [] }, { 'libtmux/libtmux-elixir': ['v0.1.8'] })
    const rows = await coreFreshness({
      examples: { elixir: example('libtmux/libtmux-elixir', sha('a')) },
      recordings: { elixir: { repo: 'libtmux/libtmux-elixir', revision: sha('b') } },
      registry: registry({ elixir: '0.1.8' }), ...github,
    })
    expect(staleLines(rows)).toEqual([`elixir: ${recordingPath('elixir')} at ${sha('b').slice(0, 12)} trails v0.1.8 by 7 commits`])
  })

  it('counts only stable releases: Ruby at v0.1.3 is current while v0.1.5.alpha.1 is tagged', async () => {
    const github = fakeGitHub({ [sha('c')]: ['v0.1.3'] }, { 'libtmux/libtmux-ruby': ['v0.1.3', 'v0.1.4.alpha.3', 'v0.1.5.alpha.1'] })
    const rows = await coreFreshness({
      examples: { ruby: example('libtmux/libtmux-ruby', sha('c')) },
      registry: { schema: 2, ports: { ruby: { status: 'release', version: '0.1.3', release: '0.1.3', tag: 'v0.1.5.alpha.1' } } },
      ...github,
    })
    expect(rows).toMatchObject([{ port: 'ruby', state: 'current' }])
    expect(github.compared).toEqual(['libtmux/libtmux-ruby v0.1.3...c'])
  })

  it('skips a port with no stable release without asking GitHub', async () => {
    const github = fakeGitHub({}, {})
    const rows = await coreFreshness({ examples: { cxx: example('libtmux/libtmux-cxx', sha('d')) }, registry: registry({ cxx: null }), ...github })
    expect(rows).toMatchObject([{ port: 'cxx', state: 'unreleased' }])
    expect(github.compared).toEqual([])
  })

  it('reads a release tag under the port\'s own prefix and grammar', () => {
    expect(tagForRelease(['libtmux-mcp@v0.4.7', 'libtmux@v0.4.7', 'v0.4.7'], PORT_BY_SLUG.rs, '0.4.7')).toBe('libtmux@v0.4.7')
    expect(tagForRelease(['v0.1.1', 'v0.2.0alpha2'], PORT_BY_SLUG.lua, '0.1.1-1')).toBe('v0.1.1')
    expect(tagForRelease(['v0.002', 'v0.003'], PORT_BY_SLUG.perl, '0.003')).toBe('v0.003')
    expect(tagForRelease(['0.1.1', '0.1.2-alpha.2'], PORT_BY_SLUG.swift, '0.1.1')).toBe('0.1.1')
    expect(tagForRelease(['v0.1.0'], PORT_BY_SLUG.ts, '0.1.9')).toBeNull()
  })

  it('fails rather than guess when a release has no tag', async () => {
    const github = fakeGitHub({}, { 'libtmux/libtmux-ts': ['v0.1.2'] })
    await expect(coreFreshness({ examples: { ts: example('libtmux/libtmux-ts', sha('a')) }, registry: registry({ ts: '0.1.9' }), ...github }))
      .rejects.toThrow('libtmux/libtmux-ts has no tag for release 0.1.9')
  })

  describe('exceptions as data', () => {
    const examples = { csharp: example('libtmux/libtmux-dotnet', sha('e')), powershell: example('libtmux/libtmux-powershell', sha('f')) }
    const pins = (version: string) => ({ [`libtmux/libtmux-powershell@${sha('f')}:Directory.Packages.props`]:
      `<Project>\n  <ItemGroup>\n    <PackageVersion Include="LibTmux" Version="[${version}]" />\n    <PackageVersion Include="LibTmux.Workspace" Version="[9.9.9]" />\n  </ItemGroup>\n</Project>\n` })
    const tags = { 'libtmux/libtmux-dotnet': ['v0.1.2', 'v0.1.4'], 'libtmux/libtmux-powershell': ['v0.1.1'] }

    it('holds C# to the LibTmux release PowerShell pins at its recorded revision, not the newest', async () => {
      const github = fakeGitHub({ [sha('e')]: ['v0.1.2'], [sha('f')]: ['v0.1.1'] }, tags, pins('0.1.2'))
      const rows = await coreFreshness({ examples, registry: registry({ csharp: '0.1.4', powershell: '0.1.1' }), exceptions: { csharp: csharpPin }, ...github })
      expect(rows.find((row) => row.port === 'csharp')).toMatchObject({ state: 'current', release: '0.1.2', newest: '0.1.4', pinnedBy: 'powershell' })
      expect(github.compared).toContain('libtmux/libtmux-dotnet v0.1.2...e')
      expect(summary(rows)).toContain('csharp by exception, follows 0.1.2 as powershell pins it (newest 0.1.4)')
    })

    it('fails C# once PowerShell pins a release its Core data lacks', async () => {
      const github = fakeGitHub({ [sha('e')]: ['v0.1.2'], [sha('f')]: ['v0.1.1'] }, tags, pins('0.1.4'))
      const rows = await coreFreshness({ examples, registry: registry({ csharp: '0.1.4', powershell: '0.1.1' }), exceptions: { csharp: csharpPin }, ...github })
      expect(staleLines(rows)).toEqual([`csharp: ${EXAMPLES} at ${sha('e').slice(0, 12)} trails v0.1.4 by 7 commits (the release powershell pins; newest 0.1.4)`])
    })

    it('fails when the pinning file names no release', async () => {
      const github = fakeGitHub({}, tags, { [`libtmux/libtmux-powershell@${sha('f')}:Directory.Packages.props`]: '<Project />' })
      await expect(coreFreshness({ examples, registry: registry({ csharp: '0.1.4' }), exceptions: { csharp: csharpPin }, ...github }))
        .rejects.toThrow('pins no release')
    })

    it('keeps an excepted port out of the comparison and prints its reason', async () => {
      const github = fakeGitHub({}, {})
      const reason = 'Its native exporter needs an x86_64 machine.'
      const rows = await coreFreshness({
        examples: { haskell: example('libtmux/libtmux-haskell', sha('9')) },
        registry: registry({ haskell: '0.1.0' }), exceptions: { haskell: { reason, release: null } }, ...github,
      })
      expect(rows).toMatchObject([{ port: 'haskell', state: 'excepted', reason }])
      expect(github.compared).toEqual([])
      expect(summary(rows)).toContain(`haskell by exception, not checked: ${reason}`)
    })

    it.each([
      [{ lean: { reason: 'x', release: null } }, 'no Core data for this port'],
      [{ csharp: { release: null } }, 'an exception needs a reason'],
      [{ csharp: { reason: 'x', release: null, until: '2027-01-01' } }, 'unknown fields until'],
      [{ csharp: { ...csharpPin, release: { ...csharpPin.release, pinnedBy: 'csharp' } } }, 'pinnedBy names no other port'],
      [{ csharp: { ...csharpPin, release: { ...csharpPin.release, pattern: 'LibTmux' } } }, 'pattern captures no version'],
      [{ csharp: { ...csharpPin, release: '0.1.2' } }, 'release is null or { pinnedBy, path, pattern }'],
    ])('refuses a malformed exception %#', (exceptions, message) => {
      expect(() => validateExceptions(exceptions, examples)).toThrow(message)
    })
  })

  it('runs weekly and on demand, read-only, against the live registry state', () => {
    const workflows = new URL('../../.github/workflows/', import.meta.url)
    const workflow = readFileSync(new URL('core-freshness.yml', workflows), 'utf8')
    const code = workflow.split('\n').filter((line) => !/^\s*#/.test(line)).join('\n')
    const triggers = /^on:\n((?:[ \t]+.*\n|\n)+)/m.exec(code)?.[1] ?? ''
    expect([...triggers.matchAll(/^ {2}(\w+):/gm)].map(([, event]) => event)).toEqual(['schedule', 'workflow_dispatch'])
    expect(code).toMatch(/^permissions:\n {2}contents: read\n(?![ \t]+\w)/m)
    expect(code).not.toMatch(/\bsecrets\.|\bid-token\b/)
    expect(code).toMatch(/actions\/checkout@\S+ # v[\d.]+\n\s+with:\n\s+persist-credentials: false/)
    const resolve = code.indexOf('bash scripts/resolve-registry.sh "$RUNNER_TEMP/registry.published.json" "$RUNNER_TEMP/registry.json"')
    expect(resolve).toBeGreaterThan(-1)
    expect(code.indexOf('node scripts/check-core-freshness.mjs --registry "$RUNNER_TEMP/registry.json"')).toBeGreaterThan(resolve)
    for (const [, action] of code.matchAll(/uses:\s*(\S+)/g)) expect(action).toMatch(/@[0-9a-f]{40}$/)
  })

  it('validates the committed exceptions against the committed Core data', () => {
    const read = (path: string) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'))
    const exceptions = validateExceptions(read('scripts/core-freshness-exceptions.json'), read(EXAMPLES))
    expect(exceptions.csharp.release).toMatchObject({ pinnedBy: 'powershell' })
    expect(exceptions.haskell.release).toBeNull()
  })
})
