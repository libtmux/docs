import { describe, expect, it } from 'vitest'
import {
  capabilityState,
  compareTmuxVersions,
  isTmuxVersion,
  validateManifest,
  workaroundState,
  type CapabilityEntry,
  type CapabilityManifest,
} from '../src/tmux-capabilities.ts'

describe('tmux version order', () => {
  it('sorts versions the way tmux prints them', () => {
    const printed = ['next-3.8', '3.8-rc', '3.8-rc2', '3.8-rc10', '3.8', '3.8a', '3.8b', 'next-3.9', '3.9']
    expect([...printed].reverse().sort(compareTmuxVersions)).toEqual(printed)
  })

  it.each(['3.8-rc0', '3.8-rc1', '3.8-rc01', '3.8a-rc', '3.08', 'v3.8', '3', 'next-3.8a', ''])('refuses %j, which tmux never prints', (version) => {
    expect(isTmuxVersion(version)).toBe(false)
    expect(() => compareTmuxVersions(version, '3.8')).toThrow(TypeError)
  })
})

describe('cell states', () => {
  const entry = (extra: Partial<CapabilityEntry>): CapabilityEntry => ({
    id: 'control-mode', name: 'Control mode', summary: 'Attach.', since: '3.7', handling: 'refuse', error: 'VersionError', apis: [], commands: [], ...extra,
  })

  it('computes what a library does on each release from since, except and handling', () => {
    const refuse = entry({ except: ['3.7a'] })
    expect(['3.6b', '3.7', '3.7a', '3.7b'].map((release) => capabilityState(refuse, release))).toEqual(['refused', 'supported', 'refused', 'supported'])
    expect(capabilityState(entry({ handling: 'fallback' }), '3.6')).toBe('fallback')
    expect(capabilityState(entry({ handling: 'repair' }), '3.6')).toBe('repaired')
    const exact = entry({ clientDaemonPairs: [['3.7', '3.7'], ['3.7c', '3.7'], ['3.8', '3.8']] })
    expect(['3.6b', '3.7', '3.7c', '3.8', '3.8a'].map((release) => capabilityState(exact, release))).toEqual(['refused', 'supported', 'refused', 'supported', 'refused'])
    expect(workaroundState({ releases: ['3.4'], handling: 'repair' }, '3.4')).toBe('workaround')
    expect(workaroundState({ releases: ['3.4'], handling: 'refuse' }, '3.4')).toBe('refused')
    expect(workaroundState({ releases: ['3.4'], handling: 'refuse' }, '3.5')).toBe('supported')
  })
})

describe('validateManifest', () => {
  const valid: CapabilityManifest = {
    schema: 'libtmux-capabilities/1',
    port: 'go',
    floor: { minimum: '3.3a' },
    capabilities: [{ id: 'control-mode', name: 'Control mode', summary: 'Attach.', since: '3.7', handling: 'refuse', error: 'VersionError', apis: ['Server.Attach'], commands: [{ command: 'attach-session', flags: ['-f'] }] }],
    workarounds: [{ id: 'run-shell-output', name: 'run-shell output', summary: 'Copy mode.', releases: ['3.3a'], handling: 'repair', apis: [], commands: [] }],
  }

  it('accepts a complete manifest', () => {
    expect(validateManifest(valid)).toEqual({ manifest: valid, errors: [] })
  })

  it('reports every problem at once, without throwing on a field of the wrong type', () => {
    const broken = {
      ...valid,
      floor: { minimum: '3.3.1' },
      capabilities: [{ ...valid.capabilities[0], id: 'Control Mode', clientDaemonPairs: '3.7', except: '3.7a', error: undefined, commands: [{ command: 'attach-session', flags: ['--force'] }] }],
      workarounds: [{ ...valid.workarounds[0], releases: [] }, { ...valid.workarounds[0], id: 'other', releases: 'all' }],
    }
    const { manifest, errors } = validateManifest(broken)
    expect(manifest).toBeUndefined()
    expect(errors).toEqual([
      'floor.minimum: not a version tmux prints: "3.3.1"',
      'capabilities[0].id: expected a kebab-case id',
      'capabilities[0].except: expected an array of releases',
      'capabilities[0].clientDaemonPairs: expected an array of [client, server] releases',
      'capabilities[0].error: a refusal names its error type',
      'capabilities[0].commands[0].flags: expected single-letter flags such as "-b"',
      'workarounds[0].releases: expected at least one release',
      'workarounds[1].releases: expected an array of releases',
    ])
  })
})
