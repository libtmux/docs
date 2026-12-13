import { describe, expect, it, vi } from 'vitest'
import { boostExactMembers, leafOf, nameWords, namesMember, RANK_WINDOW } from '../src/lib/search-rank'

const result = (id: string, title: string, owner?: string, module?: string) => ({
  id,
  data: vi.fn(async () => ({ meta: { title, owner, module } })),
})

describe('naming a member by its owner and its name', () => {
  it('reads the words of a name or a query the way a reader says them', () => {
    expect(nameWords('CapturePaneRequest')).toEqual(['capture', 'pane', 'request'])
    expect(nameWords('Pane.Capture')).toEqual(['pane', 'capture'])
    expect(nameWords('new_session')).toEqual(['new', 'session'])
    expect(nameWords('HTTPServer')).toEqual(['http', 'server'])
    expect(leafOf('Pane.Capture', 'Pane')).toBe('Capture')
    expect(leafOf('open!', 'libtmux.core')).toBe('open!')
  })

  it('takes the owner and the name together as exactly the words of the query', () => {
    const query = nameWords('capture pane')
    expect(namesMember(query, 'Pane', 'Capture')).toBe(true)
    expect(namesMember(nameWords('Pane.Capture'), 'Pane', 'Capture')).toBe(true)
    expect(namesMember(query, 'Pane', 'CaptureBytes')).toBe(false)
    expect(namesMember(query, 'CapturePaneRequest', 'End')).toBe(false)
    expect(namesMember(nameWords('capture'), 'Pane', 'Capture')).toBe(false)
  })
})

describe('moving an exact member to the front', () => {
  const list = () => [
    result('a', 'CapturePaneRequest.End', 'CapturePaneRequest'),
    result('b', 'CapturePaneRequest'),
    result('c', 'Pane.CaptureBytes', 'Pane'),
    result('d', 'Pane.Capture', 'Pane'),
  ]
  const order = (found: { id: string }[]) => found.map((item) => item.id)

  it('puts Pane.Capture first for "capture pane" and keeps Pagefind\'s order for the rest', async () => {
    expect(order(await boostExactMembers('capture pane', list()))).toEqual(['d', 'a', 'b', 'c'])
    expect(order(await boostExactMembers('Pane.Capture', list()))).toEqual(['d', 'a', 'b', 'c'])
  })

  // Pagefind gives both signatures the same words. A reader who types
  // the question mark is looking for the result that permits absence.
  it.each(['Selection.one?', 'Tmux.Selection.one?', 'one?'])('keeps the question mark in %s', async (query) => {
    const found = [
      result('index', 'Lean API index'),
      result('required', 'Selection.one', 'Selection', 'Tmux'),
      result('optional', 'Selection.one?', 'Selection', 'Tmux'),
    ]
    const ranked = await boostExactMembers(query, found)
    expect(ranked[0]?.id).toBe('optional')
    await ranked[0]!.data()
    expect(found.every((item) => item.data.mock.calls.length === 1)).toBe(true)
  })

  it('prefers the spelling without a suffix when the caller leaves it off', async () => {
    const found = [result('optional', 'Selection.one?', 'Selection'), result('required', 'one', 'Selection')]
    expect(order(await boostExactMembers('Selection.one', found))).toEqual(['required', 'optional'])
    expect(order(await boostExactMembers('one selection', found))).toEqual(['optional', 'required'])
  })

  it('only gives a bare name with a suffix to the matching leaf', async () => {
    const found = [result('plain', 'open', 'Connection'), result('other', 'reopen!', 'Connection'), result('marked', 'open!', 'Connection')]
    expect(order(await boostExactMembers('open!', found))).toEqual(['marked', 'plain', 'other'])
  })

  it('prefers an indexed spelling only when the whole name matches', async () => {
    const guide = result('guide', 'Control mode')
    const declaration = {
      id: 'field',
      data: async () => ({ meta: { title: 'Report.result', owner: 'Report', alias: 'Control.Report.result' } }),
    }
    const hits = [guide, declaration]
    expect(order(await boostExactMembers('Control.Report.result', hits))).toEqual(['field', 'guide'])
    expect(order(await boostExactMembers('Unrelated.Report.result', hits))).toEqual(['guide', 'field'])
  })

  it('finds a type after its own members without expanding the read window', async () => {
    const method = result('method', 'Connection.fetch', 'Connection', 'Tmux')
    const field = result('field', 'Connection.token', 'Connection', 'Tmux')
    const type = {
      id: 'type',
      matchedMetaFields: ['leanName'],
      data: vi.fn(async () => ({ meta: { title: 'Connection', module: 'Tmux', leanName: 'tmux.connection' } })),
    }
    const hits = [method, field, type]
    const ranked = await boostExactMembers('Connection', hits, 1)
    expect(order(ranked)).toEqual(['type', 'method', 'field'])
    await ranked[0]!.data()
    expect(type.data).toHaveBeenCalledOnce()
    expect(method.data).not.toHaveBeenCalled()
    expect(field.data).not.toHaveBeenCalled()
    expect(order(await boostExactMembers('Tmux.Connection', hits, 1))).toEqual(['type', 'method', 'field'])
    expect(order(await boostExactMembers('connection', hits, 1))).toEqual(['type', 'method', 'field'])
    expect(order(await boostExactMembers('connect', hits, 1))).toEqual(['method', 'field', 'type'])
  })

  it('distinguishes a Lean structure from its accessor by case', async () => {
    const type = result('type', 'Control.Options', 'Control', 'Tmux')
    const field = result('field', 'Control.options', 'Control', 'Tmux')
    expect(order(await boostExactMembers('Control.options', [type, field]))).toEqual(['field', 'type'])
    expect(order(await boostExactMembers('Tmux.Control.Options', [field, type]))).toEqual(['type', 'field'])
  })

  it('leaves a plain word alone and reads nothing', async () => {
    const found = list()
    expect(order(await boostExactMembers('capture', found))).toEqual(['a', 'b', 'c', 'd'])
    expect(found.every((item) => item.data.mock.calls.length === 0)).toBe(true)
  })

  it('reads each result once, so painting it does not fetch it again', async () => {
    const found = list()
    const [first] = await boostExactMembers('capture pane', found)
    await first!.data()
    expect(found[3]!.data).toHaveBeenCalledTimes(1)
  })

  it('reads only the window and appends what lies beyond it', async () => {
    const many = Array.from({ length: RANK_WINDOW + 5 }, (_, i) => result(`r${i}`, `Other.Item${i}`, 'Other'))
    many.push(result('late', 'Pane.Capture', 'Pane'))
    const found = await boostExactMembers('capture pane', many)
    expect(order(found).at(-1)).toBe('late')
    expect(many.at(-1)!.data).not.toHaveBeenCalled()
    expect(many[0]!.data).toHaveBeenCalledOnce()
  })

  it('keeps a result whose data fails to load', async () => {
    const broken = { id: 'x', data: vi.fn(async () => { throw new Error('fragment') }) }
    expect(order(await boostExactMembers('capture pane', [broken, result('d', 'Pane.Capture', 'Pane')]))).toEqual(['d', 'x'])
  })
})
