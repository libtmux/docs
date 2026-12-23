import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { mentionedIn, seed } from '../src/db'
import mentionIndex from '../src/data/mentions.json'

vi.mock('../src/db/paths', async (original) => {
  const { fileURLToPath } = await import('node:url')
  return {
    ...await original<typeof import('../src/db/paths')>(),
    MODEL_DIR: fileURLToPath(new URL('./fixtures/api/', import.meta.url)),
  }
})

const temporary: string[] = []
afterAll(() => { for (const path of temporary) rmSync(path, { recursive: true, force: true }) })

/**
 * The backlink index: which prose mentions a symbol.
 *
 * Driven from a written index rather than the published one, so the rows under
 * test are known. A small API fixture keeps the test focused on
 * the two answers a symbol page renders: which pages mention it, and never
 * another port's.
 *
 * The rows come from `site/src/data/mentions.json`, computed before the build.
 * A render-time recorder was the obvious alternative and is the wrong one: it
 * observes nothing on a cached build and reports that as "no mentions", which
 * is indistinguishable from prose that genuinely stopped referring to the API.
 */
function mentionsFile(mentions: unknown[]): string {
  const dir = mkdtempSync(join(tmpdir(), 'libtmux-mentions-'))
  temporary.push(dir)
  const path = join(dir, 'mentions.json')
  writeFileSync(path, JSON.stringify({ mentions }))
  return path
}

describe('prose mention index', () => {
  it('follows the authored owner instead of guessing from a linked label', () => {
    const guide = '/julia/latest/mcp/source-guide/'
    for (const symbol of ['LibTmux.capture_pane', 'LibTmux.send_keys']) {
      expect(mentionIndex.mentions.some((row) => row.port === 'julia' && row.symbol === symbol && row.page === guide)).toBe(false)
    }
    expect(mentionIndex.mentions.some((row) => row.port === 'csharp'
      && row.symbol === 'LibTmux.Workspace.WorkspaceActionKind.CaptureResult'
      && row.page === '/powershell/latest/workspace/source-guide/')).toBe(true)
    // Perl's guides name a CPAN changelog file, a wire-format identifier and a filter criterion path in code spans; none is API.
    // Elixir's README lists `ProcessIdentity` among the Linux-only runtime; the module is `@moduledoc false`, so it has no page.
    // Lean's getting-started guide names a standard library type that the 4.37.0 manual has no entry for.
    const notApi: Record<string, Set<string>> = {
      perl: new Set(['Changes', 'libtmux.where/v1', 'pane.where.width.-gte']),
      elixir: new Set(['ProcessIdentity']),
      lean: new Set(['Std.Time.Millisecond.Offset']),
    }
    expect(mentionIndex.dangling.filter((row) => ['powershell', 'julia', 'elixir', 'perl', 'lean'].includes(row.port)
      && !notApi[row.port]?.has(row.text))).toEqual([])
    expect(mentionIndex.mentions.some((row) => row.port === 'perl'
      && row.symbol === 'LibTmux::Filter'
      && row.page === '/perl/latest/guides/filtering/')).toBe(true)
    // A bare name takes the owner an earlier link on the same page gave it, so it is neither unresolved nor a second backlink.
    const input = '/powershell/latest/guides/input/'
    expect(mentionIndex.mentions.filter((row) => row.page === input && row.symbol === 'LibTmux.PaneWaitOutcome.PaneExited')).toHaveLength(1)
    expect(mentionIndex.dangling.some((row) => row.page === input && row.text === 'PaneExited')).toBe(false)
  })

  it('sends readers from each Lean operation back to its runnable example', () => {
    // Each recipe names the operations its program demonstrates: a snapshot, a plan, a query and a control stream.
    const calls = mentionIndex.mentions.filter((row) => row.port === 'lean'
      && row.page === '/lean/latest/guides/getting-started/').map((row) => row.symbol)
    expect(calls).toEqual(expect.arrayContaining([
      'Tmux.withPrivateServer', 'Tmux.Snapshot', 'Tmux.Plan', 'Tmux.Query.panes', 'Tmux.Connection.supports', 'Tmux.Control.Delivery.bytes',
    ]))
  })

  it('connects the Lean proof guide to the theorem about command arguments', () => {
    expect(mentionIndex.mentions.some((row) => row.port === 'lean'
      && row.symbol === 'Tmux.Command.argv_roundTrip'
      && row.page === '/lean/latest/guides/proofs/')).toBe(true)
  })

  it('does not turn language types into unrelated API backlinks', () => {
    for (const [port, symbol, page] of [
      ['swift', 'JSONValue.bool(_:)', '/topics/socket-and-servers/'],
      ['csharp', 'LibTmux.ControlModeGuardKind.Error', '/topics/errors-and-exceptions/'],
    ]) {
      expect(mentionIndex.mentions.some((row) => row.port === port && row.symbol === symbol && row.page === page)).toBe(false)
    }
  })

  it('answers which pages mention a symbol', () => {
    const result = seed({
      mentionsPath: mentionsFile([
        {
          port: 'py',
          symbol: 'libtmux.Pane.capture_pane',
          page: '/topics/traversal/',
          title: 'Traversal',
          section: 'topics',
        },
        {
          port: 'py',
          symbol: 'libtmux.Pane.capture_pane',
          page: '/concepts/server-session-window-pane/',
          title: 'Server, session, window, pane',
          section: 'concepts',
        },
        { port: 'rs', symbol: 'pane.observe.Pane.capture', page: '/topics/traversal/' },
      ]),
    })

    expect(result.mentions, 'rows indexed').toBe(3)

    const found = mentionedIn('py', 'libtmux.Pane.capture_pane')
    expect(found.map((m) => m.page)).toEqual([
      '/concepts/server-session-window-pane/',
      '/topics/traversal/',
    ])
    expect(found[0].title).toBe('Server, session, window, pane')
  })

  it('does not answer for another port', () => {
    // Ids are unique within a port, never globally, so a mention keyed only by
    // symbol would attach Python's backlinks to Rust's page.
    seed({
      mentionsPath: mentionsFile([
        { port: 'py', symbol: 'libtmux.Pane.capture_pane', page: '/topics/traversal/' },
      ]),
    })
    expect(mentionedIn('rs', 'libtmux.Pane.capture_pane')).toEqual([])
  })
})
