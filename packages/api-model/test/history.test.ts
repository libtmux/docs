import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { applyHistory, liftSymbolNotes, liftVersionNotes, parseMarkdownDocFull, type ApiSymbol } from '../src/index.ts'
import { parseXmlDoc } from '../src/doc/csharp.ts'
import { parsePythonDoc } from '../src/doc/python.ts'

const symbol = (id: string, extra: Partial<ApiSymbol> = {}): ApiSymbol =>
  ({ id, name: id, kind: 'function', modifiers: [], signatures: [], source: { file: 'a', line: 1 }, ...extra }) as ApiSymbol

describe('version notes in a doc comment', () => {
  it.each([
    ['versionadded: 0.5.0'],
    ['versionadded:: 0.5.0'],
    ['.. versionadded:: 0.5.0'],
    ['versionadded: v0.5.0.'],
  ])('reads %s as its own paragraph and takes it out of the text', (note) => {
    expect(liftVersionNotes({ summary: 'Split a pane.', body: `More.\n\n${note}\n\nLast.` }))
      .toEqual({ summary: 'Split a pane.', body: 'More.\n\nLast.', since: '0.5.0' })
  })

  it('keeps what a change note says, newest first as written', () => {
    expect(liftVersionNotes({ summary: 'S.', body: 'versionchanged: 0.6 Takes a size\nin cells.\n\nversionchanged: 0.5 Renamed.' }))
      .toEqual({ summary: 'S.', body: undefined, changed: '0.6: Takes a size in cells.\n\n0.5: Renamed.' })
  })

  it('reads a note that is the whole comment', () => {
    expect(liftVersionNotes({ summary: 'versionadded: 1.0' })).toEqual({ summary: '', since: '1.0' })
  })

  // Raku's `#|` comment has no blank lines: every line joins one paragraph.
  it('reads a note on a line of its own inside a paragraph, once when the text repeats', () => {
    const text = 'Lists the clients.\nversionadded: 0.5.0\nversionchanged: 0.6.0 Takes a size\nin cells.'
    expect(liftVersionNotes({ summary: text, body: text }))
      .toEqual({ summary: 'Lists the clients.', body: 'Lists the clients.', since: '0.5.0', changed: '0.6.0: Takes a size in cells.' })
  })

  it.each([
    ['several blank lines before it', 'More.\n\n\nversionadded: 0.5.0\n\n\nLast.', 'More.\n\nLast.'],
    ['the line after a fence', '```\nls\n\n\npwd\n```\nversionadded: 0.5.0', '```\nls\n\n\npwd\n```'],
    ['a line of its own before a fence', 'Run it.\nversionadded: 0.5.0\n```\nls\n```', 'Run it.\n```\nls\n```'],
  ])('reads a note with %s', (_, body, rest) => {
    expect(liftVersionNotes({ summary: 'S.', body })).toEqual({ summary: 'S.', body: rest, since: '0.5.0' })
  })

  // Doxygen, POD and odoc join the lines of a paragraph with spaces.
  it('reads two notes an exporter joined into one line', () => {
    expect(liftVersionNotes({ summary: 'S.', body: 'versionadded: 1.2.0 versionchanged: 1.3.0 Waits for the pane. versionchanged: 1.4.0 Accepts versionadded: 0.5 too.' }))
      .toEqual({ summary: 'S.', body: undefined, since: '1.2.0', changed: '1.3.0: Waits for the pane.\n\n1.4.0: Accepts versionadded: 0.5 too.' })
  })

  it('leaves code in a body alone, blank lines and all', () => {
    const doc = { summary: 'S.', body: '```text\nWaits.\n\nversionadded: 1.2.0\n```' }
    expect(liftVersionNotes(doc)).toBe(doc)
  })

  it('keeps the blank lines between text and code when it takes a note out', () => {
    expect(liftVersionNotes({ summary: 'S.', body: 'Run it:\n\n~~~sh\nls\n\nversionadded: 1.2.0\n~~~\n\nversionadded: 0.5.0\n\nLast.' }))
      .toEqual({ summary: 'S.', body: 'Run it:\n\n~~~sh\nls\n\nversionadded: 1.2.0\n~~~\n\nLast.', since: '0.5.0' })
  })

  it('leaves a wrapped sentence and an indented example alone', () => {
    const doc = { summary: 'Reads the note\nversionadded: 0.5 is the form to write.', body: 'For example:\n\n    versionadded: 0.5.0\n\nWrite it on its own line:\nversionadded: 0.5.0\nand nothing else.' }
    expect(liftVersionNotes(doc)).toBe(doc)
  })

  it('reads a note on one of several signatures, which says it as a sentence', () => {
    const read = liftSymbolNotes(symbol('from_env', { signatures: [
      { raw: 'from_env()', params: [], doc: { summary: 'Reads the environment.', body: 'versionadded: 0.9.0' } },
      { raw: 'from_env(x)', params: [], doc: { summary: 'Reads one.', body: 'versionchanged: 1.0.0 Takes a name.' } },
    ] }))
    expect(read.signatures.map(({ doc }) => doc?.body)).toEqual(['Added in 0.9.0.', 'Changed in 1.0.0: Takes a name.'])
    expect(applyHistory([read], [])).toEqual([])
    expect(read.added).toBe('0.9.0')
  })

  it('takes an only signature’s note for the name’s own, and an overload’s for no more than the overload', () => {
    const noted = { raw: 'f()', params: [], doc: { summary: 'S.', body: 'versionadded: 0.9.0' } }
    const one = liftSymbolNotes(symbol('one', { signatures: [noted] }))
    const two = liftSymbolNotes(symbol('two', { signatures: [{ raw: 'f(x)', params: [] }, noted] }))
    applyHistory([one, two], [['0.5.0', ['one', 'two']]])
    expect([one.added, one.signatures[0]!.doc!.body]).toEqual(['0.9.0', undefined])
    expect([two.added, two.signatures[1]!.doc!.body]).toEqual(['0.5.0', 'Added in 0.9.0.'])
  })

  it.each(['1.2.0/1.3.0', '1.2.0)', '1.2.0(beta)', '1.2.0!', '1.2.0~rc1', '1.2.0,see Pane'])('leaves a note with the unreadable version %s in the text', (version) => {
    const doc = { summary: 'S.', body: `versionadded: ${version}` }
    expect(liftVersionNotes(doc)).toBe(doc)
    expect(liftVersionNotes({ summary: 'S.', body: `versionadded: 1.1.0 versionchanged: ${version}` }).since).toBe(`1.1.0: versionchanged: ${version}`)
  })

  it('leaves the words alone inside a sentence, and a comment without notes unchanged', () => {
    const doc = { summary: 'S.', body: 'Write versionadded: 0.5 in the comment.\n\nversionadded without a version' }
    expect(liftVersionNotes(doc)).toBe(doc)
  })

  it('does not replace a note the language’s own tag already gave', () => {
    expect(liftVersionNotes({ summary: 'S.', since: '0.4', body: 'versionadded: 0.5' }).since).toBe('0.4')
  })
})

describe('version notes in a Markdown comment', () => {
  it('reads @since, which used to be dropped', () => {
    expect(parseMarkdownDocFull('Split a pane.\n\n@param size cells\n@since 0.5.0\n@return the pane', 'java').doc.since).toBe('0.5.0')
  })

  it('reads a note after the examples', () => {
    const { doc } = parseMarkdownDocFull('Split.\n\n# Examples\n\n```\nsplit()\n```\n\nversionadded: 0.5.0\nversionchanged: 0.6.0 Takes a size.', 'rust')
    expect(doc).toMatchObject({ since: '0.5.0', changed: '0.6.0: Takes a size.' })
    expect(doc.examples).toHaveLength(1)
  })

  it('leaves a wrapped sentence whole, in the text and in a tag', () => {
    const { doc, params } = parseMarkdownDocFull('Reads the note\nversionadded: 0.5 is the form and\nreturns it.\n\n@param size The size, as in\nversionadded: 0.5 of the guide.', 'java')
    expect(doc).toMatchObject({ summary: 'Reads the note versionadded: 0.5 is the form and returns it.' })
    expect(doc.since).toBeUndefined()
    expect(params.get('size')).toBe('The size, as in versionadded: 0.5 of the guide.')
  })

  it.each(['Split.\n', 'Split.\n\n```\nsplit()\n```\n', 'Split.\n\n@param size How big.\n', '@since 0.5.0\n'])('reads a note on the line after %j', (before) => {
    expect(parseMarkdownDocFull(`${before}versionchanged: 0.6.0 Takes a size.`, 'java').doc.changed).toBe('0.6.0: Takes a size.')
  })

  it('leaves a note inside code alone', () => {
    const { doc } = parseMarkdownDocFull('S.\n\n```\nversionadded: 0.5.0\n```', 'rust')
    expect(doc.since).toBeUndefined()
    expect(doc.examples?.[0]?.code).toBe('versionadded: 0.5.0')
  })
})

describe('the release a name first appeared in', () => {
  const history = [['0.1.0', ['Pane', 'Pane.split', 'Old.gone']], ['0.2.0', ['Pane.resize']]] as [string, string[]][]

  it('takes the comment’s note, then the release history, then the type it belongs to', () => {
    const symbols = [
      symbol('Pane'), symbol('Pane.resize', { parent: 'Pane' }),
      symbol('Pane.zoom', { parent: 'Pane', doc: { summary: 'Zoom.', since: 'v0.3.0' } }),
      symbol('Window', { doc: { summary: 'W.', since: '0.3.0' } }), symbol('Window.name', { parent: 'Window' }),
    ]
    expect(applyHistory(symbols, history)).toEqual([])
    expect(symbols.map((s) => s.added)).toEqual(['0.1.0', '0.2.0', '0.3.0', '0.3.0', '0.3.0'])
  })

  it('matches the public name before the declaration’s own', () => {
    const symbols = [symbol('internal.pane.Pane', { publicId: 'Pane' })]
    applyHistory(symbols, history)
    expect(symbols[0]!.added).toBe('0.1.0')
  })

  it('says nothing about a name older than the first tag, and asks for no note', () => {
    const symbols = [symbol('Pane'), symbol('Pane.split', { parent: 'Pane' }), symbol('Pane._socket', { parent: 'Pane' })]
    expect(applyHistory(symbols, [[null, ['Pane']], ['0.2.0', ['Pane.split']]])).toEqual([])
    expect(symbols.map((s) => s.added)).toEqual([undefined, '0.2.0', undefined])
  })

  it('names what is new and has no note, once per new type', () => {
    const symbols = [
      symbol('Pane'), symbol('Pane.zoom', { parent: 'Pane' }), symbol('Window'), symbol('Window.name', { parent: 'Window' }),
      symbol('Pane.inherited', { parent: 'Pane', inheritedFrom: 'Base' }), symbol('helper', { apiScope: 'supporting' }),
    ]
    expect(applyHistory(symbols, history)).toEqual(['Pane.zoom', 'Window'])
    expect(symbols[1]!.added).toBeUndefined()
  })

  it('dates a member no comment can describe from the change note that names it on its type', () => {
    const owner = symbol('Error', { doc: { summary: 'S.', changed: '1.2.0: Adds `brand_new` and `other`.\n\n1.1.0: Renames `old`.' } })
    const field = symbol('Error.brand_new', { name: 'brand_new', parent: 'Error' })
    const silent = symbol('Error.unsaid', { name: 'unsaid', parent: 'Error' })
    expect(applyHistory([owner, field, silent], [['1.0.0', ['Error']]])).toEqual(['Error.unsaid'])
    expect(field.added).toBe('1.2.0')
  })

  it.each(['row', '#row', '#row{}', 'probe:row'])('finds an Erlang record its module’s change note calls `%s`', (said) => {
    const record = symbol('probe:#row{}', { name: '#row{}', kind: 'struct', parent: 'probe' })
    applyHistory([symbol('probe', { doc: { summary: 'S.', changed: `1.2.0: Adds \`${said}\`.` } }), record], [['1.0.0', ['probe']]])
    expect(record.added).toBe('1.2.0')
  })

  // A Java record's component has only its line in the record's `@param`.
  it('dates a member from its type’s change note only when the note adds it', () => {
    const owner = symbol('Pane', { doc: { summary: 'S.', changed: '0.3.0: Splits in the background; `kill` waits.\n\n0.4.0: Adds `size` and `zoom`.' } })
    const members = ['kill', 'size', 'zoom'].map((name) => symbol(`Pane.${name}`, { name, kind: 'method', parent: 'Pane', doc: { summary: 'S.' } }))
    expect(applyHistory([owner, ...members], history)).toEqual(['Pane.kill'])
    expect(members.map((member) => member.added)).toEqual([undefined, '0.4.0', '0.4.0'])
  })

  it('leaves a name from before the first tag undated, though an overload has a note', () => {
    const two = symbol('two', { signatures: [{ raw: 'f()', params: [] }, { raw: 'f(x)', params: [], doc: { summary: 'S.', since: '0.9.0' } }] })
    expect(applyHistory([two], [[null, ['two']]])).toEqual([])
    expect(two.added).toBeUndefined()
  })

  // tmuxp 1.84.0 and libtmux-mcp 0.1.0a22 are documented beside libtmux 0.70.0, in one history file.
  it.each([
    ['tmuxp.exc.InvalidWorkspaceBuilder', '1.73.0'],
    ['tmuxp.shell.detect_best_shell', '1.6.1'],
    ['tmuxp.cli.startup', undefined],
    ['libtmux_mcp.main', '0.1.0a0'],
    ['libtmux_mcp.models.CaptureSinceResult', '0.1.0a10'],
    ['libtmux.Pane.split', '0.33.0b0'],
  ])('dates Python’s %s by the releases of its own package', (name, added) => {
    const recorded = JSON.parse(readFileSync(new URL('../../../site/src/data/api-history/py.json', import.meta.url), 'utf8'))
    const python = symbol(name)
    expect(applyHistory([python], recorded)).toEqual([])
    expect(python.added).toBe(added)
  })

  it('reads the version alone from a tag that says more', () => {
    const one = symbol('a', { doc: { summary: '', since: '0.4.0, reworked in 0.5' } })
    applyHistory([one], [])
    expect(one.added).toBe('0.4.0')
  })
})

describe('version notes where a language’s own format holds them', () => {
  it.each([
    ['in the summary', '<summary>\nSplits.\n\nversionadded: 1.2.0\n</summary>'],
    ['on the summary’s last line', '<summary>\nSplits.\nversionadded: 1.2.0\n</summary>'],
    ['in a paragraph of the summary', '<summary>Splits. <para>versionadded: 1.2.0</para></summary>'],
    ['on the line after the summary', '<summary>Splits.</summary>\nversionadded: 1.2.0'],
    ['a blank line after the summary', '<summary>Splits.</summary>\n\nversionadded: 1.2.0'],
    ['after a parameter', '<summary>Splits.</summary>\n<param name="x">versionadded: 9.9.9</param>\nversionadded: 1.2.0'],
    ['in a paragraph after the summary', '<summary>Splits.</summary>\n<para>versionadded: 1.2.0</para>'],
    ['in the remarks', '<summary>Splits.</summary>\n<remarks>versionadded: 1.2.0</remarks>'],
  ])('reads one %s of an XML comment', (_, comment) => {
    expect(liftVersionNotes(parseXmlDoc(comment).doc)).toMatchObject({ summary: 'Splits.', body: undefined, since: '1.2.0' })
  })

  it('keeps the code and links a change note after the summary names', () => {
    expect(parseXmlDoc('<summary>Splits.</summary>\nversionchanged: 1.3.0 Adds <c>Size</c> and <see cref="Pane"/> for layouts.').doc.changed)
      .toBe('1.3.0: Adds <c>Size</c> and <see cref="Pane"/> for layouts.')
  })

  it.each([
    ['.. versionadded:: 1.2.0\n\n.. versionchanged:: 1.3.0\n\n   Takes a size.'],
    ['versionadded: 1.2.0\nversionchanged: 1.3.0 Takes a size.'],
  ])('reads %j after the sections of a docstring', (note) => {
    for (const section of ['Parameters\n----------\nsize : int\n    How big.', 'Examples\n--------\n>>> split()\n1', 'See Also\n--------\nPane.split']) {
      const { doc } = parsePythonDoc(`Split.\n\n${section}\n\n${note}\n`)
      expect(doc).toMatchObject({ summary: 'Split.', since: '1.2.0', changed: '1.3.0: Takes a size.' })
      expect(JSON.stringify([doc.examples, doc.seeAlso])).not.toContain('version')
    }
  })
})
