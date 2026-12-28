import { describe, expect, it, vi } from 'vitest'
import { editLink, pageFile } from '../src/lib/edit-links'
import { symbolSource } from '../src/lib/markdown-twins'

// The ports' own settings are not in this repository.
vi.mock('../src/lib/ports.ts', () => ({ PORT_BY_SLUG: { go: {}, elixir: { defaultBranch: 'main' } } }))

describe('where a page is edited', () => {
  it("is the port's own repository for a page the port wrote", () => {
    expect(pageFile('src/content/docs/ports/go/concepts/index.md'))
      .toEqual({ repo: 'libtmux/libtmux-go', ref: 'master', path: 'docs/pages/concepts/index.md' })
    expect(editLink('src/content/docs/ports/go/concepts/index.md'))
      .toBe('https://github.com/libtmux/libtmux-go/edit/master/docs/pages/concepts/index.md')
  })

  it("is the port's folder where one repository holds several ports", () => {
    expect(pageFile('src/content/docs/ports/kotlin/core/index.md').path).toBe('docs/pages/kotlin/core/index.md')
    expect(pageFile('src/content/docs/ports/csharp/core/index.md').path).toBe('docs/pages/csharp/core/index.md')
  })

  it("is on the port's default branch", () => {
    expect(pageFile('src/content/docs/ports/elixir/core/index.md')).toMatchObject({ repo: 'libtmux/libtmux-elixir', ref: 'main' })
  })

  it('is this repository for every other page', () => {
    expect(pageFile('src/content/docs/topics/panes.md'))
      .toEqual({ repo: 'libtmux/docs', ref: 'main', path: 'site/src/content/docs/topics/panes.md' })
  })
})

it('names the generator of a page whose data is not kept in Git', () => {
  const model = { port: 'go', symbols: [] } as unknown as Parameters<typeof symbolSource>[0]
  expect(symbolSource(model)).toEqual({ repo: 'libtmux/docs', ref: 'main', path: 'scripts/gen-api-model.mjs' })
})
