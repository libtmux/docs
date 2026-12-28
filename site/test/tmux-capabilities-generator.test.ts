import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hasCapabilityPage, modelResolver, releaseListProblems, releasesFrom, unresolvedNames, verifyCommitted } from '../../scripts/lib/tmux-capabilities.mjs'

const readModel = (slug: string) => JSON.parse(readFileSync(new URL(`../src/data/api/${slug}.json`, import.meta.url), 'utf8'))
const entry = (error: string) => ({ capabilities: [{ id: 'control-mode', apis: [], error }], workarounds: [] })

describe('the ports with a capability page', () => {
  it('are the libraries, less those whose settings leave it out', () => {
    expect(hasCapabilityPage({})).toBe(true)
    expect(hasCapabilityPage({ parentLibrary: { slug: 'java' } }), 'a wrapper shares its library\'s').toBe(false)
    expect(hasCapabilityPage({ capabilityPage: false })).toBe(false)
  })
})

describe('capability name resolution', () => {
  // PowerShell raises .NET exceptions, which only the C# model holds.
  it('resolves a dependency name for the port that depends on it and for no other', () => {
    const name = 'LibTmux.TmuxVersionTooLowException'
    const powershell = modelResolver({ slug: 'powershell', dependencies: ['csharp'], readModel })
    expect(powershell.resolve(name)).toBe(name)
    expect(unresolvedNames('powershell', entry(name), powershell)).toEqual([])
    const go = modelResolver({ slug: 'go', readModel })
    expect(unresolvedNames('go', entry(name), go)).toEqual([`go: capability control-mode error names "${name}", which is not in the API model`])
  })
})

describe('committed capability entries', () => {
  const port = { slug: 'go', repo: 'libtmux/libtmux-go' }
  const model = readModel('go')
  const resolver = modelResolver({ slug: 'go', readModel })
  const method = model.symbols.find((symbol: { kind: string; publicId?: string }) => symbol.kind === 'method' && symbol.publicId).publicId
  const held = {
    repo: port.repo, revision: model.revision, floor: { minimum: '3.3a' }, workarounds: [],
    capabilities: [{ id: 'control-mode', name: 'Control mode', summary: 'Attach.', since: '3.7', handling: 'fallback', apis: [method], commands: [] }],
  }

  it('hold at the revision their API model is pinned to', () => {
    expect(verifyCommitted(port, held, { revision: model.revision, resolver })).toEqual([])
  })

  it('go stale when the pin moves past them, or when the model loses a name', () => {
    expect(verifyCommitted(port, held, { revision: 'moved', resolver })).toEqual([
      `go: committed entry was read at ${model.revision}, but its API model is pinned to moved`,
    ])
    const renamed = { ...held, capabilities: [{ ...held.capabilities[0], apis: ['tmux.Server.NoSuchMethod'] }] }
    expect(verifyCommitted(port, renamed, { revision: model.revision, resolver })).toEqual([
      'go: committed capability control-mode names "tmux.Server.NoSuchMethod", which is not in the API model',
    ])
  })
})

describe('release columns', () => {
  it('start at the lowest floor and reject lists that are out of order or below it', () => {
    expect(releasesFrom(['3.2a', '3.3a', '3.4'], ['3.3a', '3.4'])).toEqual(['3.3a', '3.4'])
    expect(releaseListProblems(['3.3a', '3.4'], ['3.3a'])).toEqual([])
    expect(releaseListProblems(['3.4', '3.3a', '3.2a', '3.3.1'], ['3.3a'])).toEqual([
      'releases: "3.3.1" is not a version tmux prints',
      'releases are not in ascending order',
      'release 3.2a is below the lowest floor 3.3a',
    ])
  })
})
