import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { GRACE_DAYS, staleCoreData } from '../../scripts/check-core-freshness.mjs'

const sha = (character: string) => character.repeat(40)
const now = Date.parse('2026-12-21')
const daysAgo = (days: number) => now - days * 86_400_000

/** One port's Core data beside a repository whose tags and revisions have the given ages in days. */
function stale(port: string, ages: Record<string, number>, sourceRevision: string, recording?: object) {
  return staleCoreData({
    examples: { [port]: { sourceRepository: `libtmux/libtmux-${port}`, sourceRevision } },
    recordings: { [port]: recording }, now,
    tagsOf: () => Object.keys(ages).filter((ref) => !/^(.)\1{39}$/.test(ref)),
    dateOf: (_repo: string, ref: string) => daysAgo(ages[ref]!),
  })
}

describe('Core data freshness', () => {
  it('names Core data older than a release that is out for the whole grace period', async () => {
    expect(await stale('ts', { 'v0.1.2': 50, 'v0.1.9': GRACE_DAYS, [sha('a')]: 60 }, sha('a')))
      .toEqual([`ts: home example at ${sha('a').slice(0, 12)} predates v0.1.9 of 2026-12-07`])
  })

  it('waits for a new release, but not for one that newer releases followed', async () => {
    expect(await stale('ts', { 'v0.1.9': GRACE_DAYS - 1, [sha('a')]: 60 }, sha('a'))).toEqual([])
    expect(await stale('ts', { 'v0.1.8': 20, 'v0.1.9': 1, [sha('a')]: 60 }, sha('a')))
      .toEqual([expect.stringContaining('predates v0.1.8')])
  })

  it('accepts data recorded at the release or after it', async () => {
    expect(await stale('ts', { 'v0.1.9': 20, [sha('a')]: 20 }, sha('a'))).toEqual([])
    expect(await stale('ts', { 'v0.1.9': 20, [sha('a')]: 19 }, sha('a'))).toEqual([])
  })

  it('reads each recording at its own revision, and at the default only where it names none', async () => {
    const ages = { 'v0.2.2': 20, [sha('a')]: 20, [sha('b')]: 60 }
    const recording = { revision: sha('b'), capabilities: { 'typed-graph': { revision: sha('a') } } }
    expect(await stale('elixir', ages, sha('a'), recording)).toEqual([])
    expect(await stale('elixir', ages, sha('b'), { ...recording, capabilities: { 'typed-graph': {} } }))
      .toEqual([expect.stringContaining('home example, typed-graph recording at bbbbbbbbbbbb predates v0.2.2')])
  })

  it('counts only final releases of the library itself', async () => {
    expect(await stale('ruby', { 'v0.1.3': 40, 'v0.1.5.alpha.3': 20, [sha('c')]: 30 }, sha('c'))).toEqual([])
    expect(await stale('rs', { 'libtmux@v0.4.7': 40, 'tmux-mcp@v0.4.8': 20, [sha('c')]: 30 }, sha('c'))).toEqual([])
    expect(await stale('haskell', { [sha('c')]: 30 }, sha('c'))).toEqual([])
    // A CPAN version is a decimal number: 0.010 follows 0.009, and a version with an underscore is a developer release.
    expect(await stale('perl', { 'v0.009': 40, 'v0.010': 20, 'v0.011_001': 15, [sha('c')]: 30 }, sha('c')))
      .toEqual([expect.stringContaining('predates v0.010')])
  })

  it('exits 1 for a stale port or one it cannot read, and still checks the others', () => {
    const directory = mkdtempSync(join(tmpdir(), 'libtmux-core-freshness-'))
    // Every repository has one release, tagged after the commits the committed data names when `tagged` is the later date.
    const check = (tagged: string, broken = 'none') => {
      writeFileSync(join(directory, 'git'), '#!/bin/sh\nprintf \'%s\\trefs/tags/v0.9.9\\n\' 0\n')
      chmodSync(join(directory, 'git'), 0o755)
      writeFileSync(join(directory, 'fetch.mjs'), `globalThis.fetch = async (url) => String(url).includes('${broken}')
        ? new Response('', { status: 502 })
        : Response.json({ commit: { author: { date: '2026-01-02' }, committer: { date: String(url).endsWith('/v0.9.9') ? '${tagged}' : '2026-01-02' } } })`)
      return spawnSync(process.execPath, ['--import', join(directory, 'fetch.mjs'), fileURLToPath(new URL('../../scripts/check-core-freshness.mjs', import.meta.url))],
        { encoding: 'utf8', env: { ...process.env, PATH: `${directory}:${process.env.PATH}` } })
    }
    try {
      const passing = check('2026-01-01')
      expect([passing.status, passing.stdout]).toEqual([0, expect.stringContaining('no Core data predates')])
      const failing = check('2026-01-03', 'libtmux-ruby')
      expect(failing.status).toBe(1)
      expect(failing.stdout).toContain('::error title=Core data freshness::ruby: not checked: libtmux/libtmux-ruby v0.9.9: HTTP 502\n')
      for (const port of ['py', 'ts']) expect(failing.stdout).toMatch(new RegExp(`^::error title=Core data freshness::${port}: home example.* predates v0\\.9\\.9 of 2026-01-03$`, 'm'))
      expect(check('2026-01-01', 'libtmux-ruby').status).toBe(1)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }
  })

  it('runs weekly and on demand, read-only', () => {
    const workflow = readFileSync(new URL('../../.github/workflows/core-freshness.yml', import.meta.url), 'utf8')
    expect(workflow).toMatch(/^on:\n {2}schedule:\n {4}- cron: '[^']+'\n {2}workflow_dispatch:\n\npermissions:\n {2}contents: read\n\n/m)
    expect(workflow).not.toMatch(/\bsecrets\.|\bid-token\b/)
    expect(workflow).toContain('- run: node scripts/check-core-freshness.mjs\n')
  })
})
