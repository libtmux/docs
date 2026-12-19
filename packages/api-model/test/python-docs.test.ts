import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { pythonDocBody } from '../src/doc/python.ts'
import { parsePythonDoc } from '@libtmux/api-model/reference'
import { docSummaryText, referencesIn, tokenizeDoc } from '../src/doc/roles.ts'
import { extractPython } from '../src/languages/python.ts'
import { readInventory } from '../src/inventory.ts'
import { SymbolIndex } from '../src/link.ts'

// Exact ast.get_docstring(QueryList) at public libtmux 9fdd083a (also v0.62.0).
const queryList = readFileSync(new URL('./fixtures/python-querylist-docstring.txt', import.meta.url), 'utf8')
const sessions = [...queryList.matchAll(/^>>>[^\n]*(?:\n[^\n]+)*/gm)].map((match) => match[0])

describe('Python docstring structure', () => {
  it('keeps every source doctest and its output in place without an Examples heading', () => {
    expect(createHash('sha256').update(queryList).digest('hex')).toBe('245583d7072b64ceb8b722252375b3ba3537e06070e8fabbe1425059f4393cf1')
    expect(sessions).toHaveLength(22)
    const doc = parsePythonDoc(queryList).doc
    const blocks = [...doc.body!.matchAll(/```python\n([\s\S]*?)\n```/g)].map((match) => match[1])
    expect(blocks).toEqual(sessions)
    expect(doc.summary).toBe('Filter list of object/dictionaries. For small, local datasets.')
    expect(doc.body).toContain('*Experimental, unstable*.')
    expect(doc.body!.indexOf('**With dictionaries**')).toBeLessThan(doc.body!.indexOf(blocks[0]))
    expect(doc.body!.indexOf('**With objects**')).toBeGreaterThan(doc.body!.indexOf(blocks[0]))
    expect(doc.examples).toBeUndefined()
  })

  it('preserves nested lists, references, notes and literal indentation', () => {
    const doc = parsePythonDoc('Summary.\n\n- :class:`Server`\n\n  - :attr:`Server.sessions`\n\nA literal::\n\n    first\n      second\n\nAfter.\n\nNotes\n-----\n*Still experimental*.\n\n>>> 2 + 2\n4').doc
    expect(doc.body).toContain('- :class:`Server`\n\n  - :attr:`Server.sessions`')
    expect(doc.body).toContain('A literal:\n\n```text\nfirst\n  second\n```')
    expect(doc.body).toContain('### Notes\n\n*Still experimental*.\n\n```python\n>>> 2 + 2\n4\n```')
  })

  it('keeps code directives and longer fences literal, including directive-looking source', () => {
    const body = pythonDocBody('.. code-block:: python\n   :linenos:\n\n   # comment\n   print("hi")\n\nEnd.')
    expect(body).toBe('```python\n# comment\nprint("hi")\n```\n\nEnd.')
    const doc = parsePythonDoc('Summary.\n\n.. code-block:: text\n\n   .. note:: literal\n   ```\n\n.. warning:: A real warning.').doc
    expect(doc.body).toContain('````text\n.. note:: literal\n```\n````')
    expect(doc.admonitions).toEqual([{ kind: 'warning', text: 'A real warning.' }])
  })

  it('keeps paragraphs and literal sessions inside their admonition', () => {
    const doc = parsePythonDoc('Summary.\n\n.. note:: First paragraph.\n\n    Second paragraph with :class:`Server`.\n\n    >>> value = [\n    ...     1,\n    ... ]\n    [1]\n\nAfter.').doc
    expect(doc.admonitions).toEqual([{ kind: 'note', text: 'First paragraph.\n\nSecond paragraph with :class:`Server`.\n\n```python\n>>> value = [\n...     1,\n... ]\n[1]\n```' }])
    expect(doc.body).toBe('After.')
  })

  it('keeps a bodiless rubric where it stands, as a heading line', () => {
    const doc = parsePythonDoc('Summary.\n\nLead.\n\n.. rubric:: What is on here\n\n**Connecting.** :meth:`Server.new`.\n\n.. rubric:: Escape hatch\n   :class: extra\n\nLast.').doc
    expect(doc.body).toBe('Lead.\n\n# What is on here\n\n**Connecting.** :meth:`Server.new`.\n\n# Escape hatch\n\nLast.')
    expect(doc.admonitions).toBeUndefined()
  })

  it('leaves a rubric that has a body, and the other directives, as they were', () => {
    const withBody = parsePythonDoc('Summary.\n\n.. rubric:: Titled\n\n   Indented body.\n\nAfter.').doc
    expect(withBody.body).toBe('After.')
    expect(withBody.admonitions).toEqual([{ kind: 'rubric', text: 'Titled\n\nIndented body.' }])
    const note = parsePythonDoc('Summary.\n\nLead.\n\n.. note:: A real note.\n\nAfter.').doc
    expect(note.body).toBe('Lead.\n\nAfter.')
    expect(note.admonitions).toEqual([{ kind: 'note', text: 'A real note.' }])
    expect(pythonDocBody('.. rubric::\n\nText.')).toBe('.. rubric::\n\nText.')
  })

  it('does not mistake an argumentless admonition for a literal introducer', () => {
    const doc = parsePythonDoc('Summary.\n\n.. warning::\n\n    Use :class:`Server`.\n\n    It owns the connection.').doc
    expect(doc.body).toBeUndefined()
    expect(doc.admonitions).toEqual([{ kind: 'warning', text: 'Use :class:`Server`.\n\nIt owns the connection.' }])
  })

  it('retains every directive in Notes without leaking reST markers or an empty heading', () => {
    const doc = parsePythonDoc('Summary.\n\nNotes\n-----\n.. versionchanged:: 2.0\n    New behavior.\n\n.. versionchanged:: 1.0\n    Earlier behavior.\n\n.. warning::\n    Check :class:`Server`.').doc
    expect(doc.changed).toBe('2.0 — New behavior.\n\n1.0 — Earlier behavior.')
    expect(doc.admonitions).toEqual([{ kind: 'warning', text: 'Check :class:`Server`.' }])
    expect(doc.body).toBeUndefined()
  })

  it('indexes real prose references without indexing literal roles or fence delimiters', () => {
    expect(referencesIn(':class:`Server`\n\n````text\n:class:`Imaginary`\n```\n````\n\n:class:`Window`')).toEqual([
      { role: 'class', target: 'Server' }, { role: 'class', target: 'Window' },
    ])
  })

  it('renders single emphasis without claiming globs, arithmetic or code', () => {
    expect(tokenizeDoc('*Experimental, unstable*.')).toEqual([
      { kind: 'emphasis', text: 'Experimental, unstable' }, { kind: 'text', text: '.' },
    ])
    for (const text of ['a * b and 2 * 3', 'glob *.py here', String.raw`\*literal\*`, '`*literal*`', '``*literal*``', '**Strong**']) {
      expect(tokenizeDoc(text).filter((span) => span.kind === 'emphasis'), text).toEqual([])
    }
    expect(docSummaryText('A *small* **local** `list`.', 'py')).toBe('A small local list.')
  })

  it('preserves embedded reST hyperlinks beside native roles and references', () => {
    const manual = 'https://libtmux.org/en/tmux/3.7c/manual/full/#CLIENTS_AND_SESSIONS'
    const command = 'http://example.org/new-session/?a=1&b=2#behavior'
    expect(tokenizeDoc(`Read \`Clients and sessions <${manual}>\`_ or \`new-session <${command}>\`__ before :class:\`Server\` and \`Window\`.`, 'py')).toEqual([
      { kind: 'text', text: 'Read ' },
      { kind: 'link', text: 'Clients and sessions', href: manual },
      { kind: 'text', text: ' or ' },
      { kind: 'link', text: 'new-session', href: command },
      { kind: 'text', text: ' before ' },
      { kind: 'ref', role: 'class', target: 'Server', label: 'Server' },
      { kind: 'text', text: ' and ' },
      { kind: 'ref', role: 'any', target: 'Window', label: 'Window' },
      { kind: 'text', text: '.' },
    ])
  })

  it('keeps embedded links through real Python citation extraction', async () => {
    const href = 'https://libtmux.org/en/tmux/3.7c/manual/new-session/'
    const [symbol] = await extract(`class Server:\n    """A server [server_manual]_.\n\n    References\n    ----------\n    .. [server_manual] Create with \`new-session\n       <${href}>\`_.\n    """\n`)
    expect(symbol.doc?.references).toEqual([{ name: 'server_manual', text: `Create with \`new-session <${href}>\`_.` }])
    expect(tokenizeDoc(symbol.doc!.references![0].text, 'py')).toEqual([
      { kind: 'text', text: 'Create with ' },
      { kind: 'link', text: 'new-session', href },
      { kind: 'text', text: '.' },
    ])
    expect(tokenizeDoc(symbol.doc!.summary!, 'py')).toContainEqual({ kind: 'citation', target: 'server_manual', label: '[server_manual]' })
  })

  it('keeps embedded hyperlink markup literal inside native double backticks', () => {
    const literal = '`manual <https://example.org/manual/>`_'
    expect(tokenizeDoc(`Print \`\`${literal}\`\` exactly.`, 'py')).toEqual([
      { kind: 'text', text: 'Print ' }, { kind: 'code', text: literal }, { kind: 'text', text: ' exactly.' },
    ])
  })

  it.each([
    [String.raw`https://example.org/a\_b`, 'https://example.org/a_b'],
    [String.raw`https://example.org/a\>b`, 'https://example.org/a>b'],
    [String.raw`https://example.org/a\<b`, 'https://example.org/a<b'],
    [String.raw`https://example.org/a\\_b`, String.raw`https://example.org/a\_b`],
    [String.raw`https://example.org/a\\_`, 'https://example.org/a_'],
    ['https://example.org/a b', 'https://example.org/ab'],
    [String.raw`https://example.org/a\ b`, 'https://example.org/a b'],
  ])('preserves the native reST destination for %s', (source, href) => {
    const [span] = tokenizeDoc('`manual <' + source + '>`_', 'py')
    expect(span).toEqual({ kind: 'link', text: 'manual', href })
    expect(new URL((span as { href: string }).href).href).toBe(new URL(href).href)
  })

  it('unescapes the native label without changing its destination', () => {
    expect(tokenizeDoc('`manual\\_name <https://example.org/a>`_', 'py')).toEqual([
      { kind: 'link', text: 'manual_name', href: 'https://example.org/a' },
    ])
  })

  it.each([
    'é`manual <https://example.org/a>`_',
    '`manual <https://example.org/a>`_é',
    '前`manual <https://example.org/a>`_',
    '`manual <https://example.org/a>`_後',
    '🙂`manual <https://example.org/a>`_',
    '`manual <https://example.org/a>`_🙂',
    '` manual <https://example.org/a>`_',
    '`manual < https://example.org/a>`_',
    '`manual <https://example.org/a >`_',
    '`manual<https://example.org/a>`_',
    '\\\\' + '`manual <https://example.org/a>`_',
    '`manual \\\\<https://example.org/a>`_',
    ')`manual <https://example.org/a>`_',
    '`manual <https://example.org/a>`_(',
    '.`manual <https://example.org/a>`_',
    '`manual <https://example.org/a>`_#',
  ])('keeps invalid native inline boundaries literal: %s', (source) => {
    expect(tokenizeDoc(source, 'py').filter((span) => span.kind === 'link')).toEqual([])
    expect(docSummaryText(source, 'py')).toBe(source)
  })

  it.each([['(', ')'], ['«', '»'], ['「', '」'], ['—', '。']])('keeps valid native punctuation around a link: %s %s', (before, after) => {
    const source = before + '`manual <https://example.org/a>`_' + after
    expect(tokenizeDoc(source, 'py').filter((span) => span.kind === 'link')).toEqual([
      { kind: 'link', text: 'manual', href: 'https://example.org/a' },
    ])
    expect(docSummaryText(source, 'py')).toBe(before + 'manual' + after)
  })

  it.each([
    '`unsafe <javascript:alert(1)>`_',
    '`unsafe <data:text/html,hello>`_',
    '`unsafe <file:///etc/passwd>`_',
    '`invalid <https://>`_',
    '`relative <https:manual>`_',
    '\\' + '`manual <https://example.org/manual/>`_',
    '`manual \\<https://example.org/manual/>`_',
    'prefix`manual <https://example.org/manual/>`_',
    '`manual <https://example.org/manual/>`_suffix',
  ])('does not turn unsupported or escaped reST markup into a hyperlink: %s', (text) => {
    expect(tokenizeDoc(text, 'py').filter((span) => span.kind === 'link')).toEqual([])
  })

  it.each(['go', 'rs', 'java', 'powershell', 'swift'])('does not interpret reST hyperlinks as %s markup', (port) => {
    expect(tokenizeDoc('`manual <https://example.org/manual/>`_', port).filter((span) => span.kind === 'link')).toEqual([])
  })
})

async function extract(source: string) {
  const dir = mkdtempSync(join(tmpdir(), 'python-doc-alias-'))
  try {
    const file = join(dir, 'example.py')
    writeFileSync(file, source)
    return await extractPython(file, 'example')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('Python parameter lists', () => {
  it('reads no parameter from a comment between parameters', async () => {
    const [symbol] = await extract('def search(\n    self,\n    *,\n    # Match the public keyword name\n    filter: str | None = None,  # noqa: A002\n    # Optional flags\n    limit: int = 1,\n) -> None:\n    pass\n')
    expect(symbol.signatures[0]!.params.map((param) => [param.name, param.keywordOnly])).toEqual([['self', undefined], ['filter', true], ['limit', true]])
  })
})

describe('source-scoped Python typing bindings', () => {
  it('resolves the real imported Generic while preserving the written type and type parameter', async () => {
    const [symbol] = await extract('import typing as t\nclass QueryList(list[T], t.Generic[T]):\n    pass\n')
    expect(symbol.extends).toEqual(['list[T]', 't.Generic[T]'])
    const index = new SymbolIndex([symbol], (entry) => `#${entry.id}`, 'py')
    // CPython's own inventory is what answers for `typing.Generic`; the site always attaches it.
    index.addInventory('https://docs.python.org/3/', readInventory(readFileSync(new URL('../../../site/src/data/inventories/python.inv', import.meta.url))).entries, ['py'], 'Python')
    const spans = index.linkType('t.Generic[T]', symbol)
    expect(spans.map((span) => span.text).join('')).toBe('t.Generic[T]')
    expect(spans.find((span) => span.text === 't.Generic')?.link?.href).toBe('https://docs.python.org/3/library/typing.html#typing.Generic')
    // `T` is the class's own variable, so it links to that declaration and nowhere else.
    expect(spans.find((span) => span.text === 'T')?.link?.href).toBe('#example.QueryList.type-parameter.T')
  })

  it('keeps aliases scoped to imports and invalidates rebound names', async () => {
    for (const prefix of ['', 'import other as t\n', 'import typing as t\nt = other\n', 'import typing as t\nimport other as t\n']) {
      const symbols = await extract(`${prefix}class QueryList(t.Generic[T]):\n    pass\n`)
      const symbol = symbols.at(-1)!
      const index = new SymbolIndex(symbols, (entry) => `#${entry.id}`, 'py')
      expect(index.resolve('t.Generic', 'class', symbol), prefix).toBeUndefined()
    }
    const symbols = await extract('from typing import Generic as G\nclass QueryList(G[T]):\n    pass\n')
    expect(symbols[0].imports).toEqual({ G: 'typing.Generic' })
  })
})
