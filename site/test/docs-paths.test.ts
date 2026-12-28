import { describe, expect, it } from 'vitest'
import { docsPath, docsRedirects, docsRoutePath, isTmuxOrToolProse, proseHref, sourceGuideRedirects, workspaceRedirectPath } from '../src/lib/docs-paths'
import { PORTS } from '../src/lib/ports'
import { TOOLS } from '../src/lib/tools'

const pythonGuide = { id: 'ports/py/workspace/guides', data: { port: 'py', product: 'workspace' } }

describe('product document URLs', () => {
  it.each(['guides', 'topics', 'concepts', 'examples'])('shares native %s ownership with the canonical route', (section) => {
    for (const id of [section, `${section}/nested/page`]) {
      const entry = { id, data: {} }
      expect(isTmuxOrToolProse(entry)).toBe(true)
      expect(isTmuxOrToolProse(entry, 'go')).toBe(false)
      expect(isTmuxOrToolProse({ id, data: { port: 'go' } })).toBe(false)
    }
    expect(isTmuxOrToolProse({ id: '_staged/native/page', data: { route: `${section}/page` } })).toBe(true)
    expect(isTmuxOrToolProse({ id: `${section}/page`, data: { route: 'meta/parity' } })).toBe(false)
  })

  it.each(['guides', 'topics', 'concepts', 'examples'])('recognizes already canonical tmux %s routes', (section) => {
    for (const path of [`tmux/${section}`, `tmux/${section}/nested/page`]) {
      const staged = { id: '_staged/native/canonical', data: { route: path } }
      expect(docsRoutePath(staged)).toBe(path)
      expect(isTmuxOrToolProse(staged)).toBe(true)
      expect(isTmuxOrToolProse({ id: path, data: {} })).toBe(true)
      expect(isTmuxOrToolProse(staged, 'py')).toBe(false)
      expect(isTmuxOrToolProse({ ...staged, data: { ...staged.data, port: 'py' } })).toBe(false)
    }
  })

  it('keeps native reference and similarly named routes outside tmux prose', () => {
    for (const route of ['tmux', 'tmux/manual', 'tmux/latest/manual/full', 'tmux/reference',
      'tmux/guides-other/page', 'unknown/tmux/guides/page', 'tmux/tmux/guides/page']) {
      expect(isTmuxOrToolProse({ id: '_staged/native/control', data: { route } }), route).toBe(false)
    }
  })

  it('lets a tool own the names on its pages, whose inputs and options are not library symbols', () => {
    for (const { slug } of TOOLS) {
      expect(isTmuxOrToolProse({ id: slug, data: { supportedPorts: [] } }), slug).toBe(true)
      expect(isTmuxOrToolProse({ id: `${slug}/versions`, data: { supportedPorts: [] } }), slug).toBe(true)
      expect(isTmuxOrToolProse({ id: `ports/go/${slug}`, data: { port: 'go' } }), slug).toBe(false)
    }
  })

  it('keeps product routes and shared pages outside native tmux ownership', () => {
    expect(isTmuxOrToolProse(pythonGuide)).toBe(false)
    for (const id of ['', 'meta/parity', 'meta/third-party-notices', 'unknown/guides/page']) {
      expect(isTmuxOrToolProse({ id, data: { supportedPorts: [] } })).toBe(false)
    }
    expect(() => isTmuxOrToolProse({ id: 'guides/page', data: { route: '../guides/page' } })).toThrow('Invalid staged document route')
  })

  it.each(['', '/pr-42'])('keeps explicit port and versioned tmux references under %s', (prefix) => {
    for (const port of PORTS) {
      for (const path of [`/${port.slug}/`, `/${port.slug}/examples/capture-pane-output/?view=full#output`]) {
        expect(proseHref(path, prefix, 'go', 'pr-12')).toBe(`${prefix}${path}`)
      }
    }
    for (const path of ['/tmux/latest/manual/full/#FORMATS', '/tmux/3.5a/reference/?q=server#members']) {
      expect(proseHref(path, prefix, undefined, 'latest')).toBe(`${prefix}${path}`)
    }
    for (const path of ['/tmux/', '/tmux/guides/', '/tmux/latest/manual-notes/', '/constructor/', '/meta/third-party-notices/']) {
      expect(proseHref(path, prefix, undefined, 'latest')).toBe(`${prefix}${path}`)
    }
    expect(proseHref('/guides/attaching-to-tmux/', prefix, undefined, 'latest')).toBe(`${prefix}/tmux/guides/attaching-to-tmux/`)
    for (const path of ['https://example.com/py/', '//example.com/tmux/latest/manual/', '../guides/', '#example']) {
      expect(proseHref(path, prefix, undefined, 'latest')).toBe(path)
    }
  })

  it.each(['guides', 'topics', 'concepts', 'examples'])('mounts shared %s only inside tmux while keeping library routes', (section) => {
    for (const id of [section, `${section}/nested/page`]) {
      const entry = { id, data: {} }
      expect(docsRoutePath(entry)).toBe(`tmux/${id}`)
      expect(docsRoutePath(entry, 'go')).toBe(id)
      expect(docsRoutePath({ id, data: { port: 'go' } })).toBe(`go/${id}`)
      expect(proseHref(`/${id}/?example=one#target`, '/pr-42')).toBe(`/pr-42/tmux/${id}/?example=one#target`)
      expect(proseHref(`/tmux/${id}/`, '')).toBe(`/tmux/${id}/`)
    }
    expect(docsRoutePath({ id: 'meta/third-party-notices', data: {} })).toBe('meta/third-party-notices')
  })

  it('retires duplicate source overviews and absent product roots in the port that had them', () => {
    // The root build writes no port's pages.
    expect(sourceGuideRedirects(undefined)).toEqual([])
    expect(sourceGuideRedirects('julia')).toEqual([
      { path: 'guides/api-overview', target: 'reference' },
    ])
    expect(sourceGuideRedirects('fsharp')).toEqual([
      { path: 'guides/api-overview', target: 'reference' },
    ])
    expect(sourceGuideRedirects('erlang')).toEqual([
      { path: 'guides/overview', target: 'guides' },
      { path: 'guides/workspace-json', target: '' },
      { path: 'workspace', target: '' },
    ])
    expect(sourceGuideRedirects('ocaml')).toEqual([
      { path: 'guides/api', target: 'reference' },
    ])
    expect(sourceGuideRedirects('lisp')).toEqual([
      { path: 'guides/api', target: 'reference' },
      { path: 'guides/query-api', target: 'reference' },
      { path: 'guides/json-api', target: 'reference' },
      { path: 'workspace/api', target: 'workspace/reference' },
    ])
    // A product root the port stopped claiming leads to the language home, which is the build's base.
    expect(sourceGuideRedirects('lua')).toEqual([{ path: 'mcp', target: '' }, { path: 'workspace', target: '' }])
    expect(sourceGuideRedirects('haskell')).toEqual([{ path: 'workspace', target: '' }])
    expect(sourceGuideRedirects('py')).toEqual([])
  })
  it('uses the same path in root and per-port builds', () => {
    expect(docsRoutePath(pythonGuide, undefined)).toBe('py/workspace/guides')
    expect(docsRoutePath(pythonGuide, 'py')).toBe('workspace/guides')
    expect(docsPath(pythonGuide)).toBe('workspace/guides')
  })

  it('keeps shared core routes and rejects malformed product identities', () => {
    expect(docsRoutePath({ id: 'guides/queries', data: {} }, 'ts')).toBe('guides/queries')
    expect(() => docsPath({ ...pythonGuide, id: 'ports/ts/workspace/guides' })).toThrow('Invalid product document id')
  })

  it('uses an explicit staged source-guide route and projects its aliases below the port', () => {
    const staged = {
      id: '_staged/ruby/ownership/index',
      data: {
        port: 'ruby',
        route: 'guides/ownership-errors',
        aliases: ['guides/source/ownership-errors'],
      },
    }
    expect(docsPath(staged)).toBe('guides/ownership-errors')
    expect(docsRoutePath(staged, undefined)).toBe('ruby/guides/ownership-errors')
    expect(docsRoutePath(staged, 'ruby')).toBe('guides/ownership-errors')
    expect(docsRedirects([staged], undefined)).toEqual([
      {
        path: 'ruby/guides/source/ownership-errors',
        target: 'ruby/guides/ownership-errors',
      },
    ])
  })

  it('rejects aliases that collide with a canonical route or a reserved route', () => {
    const canonical = { id: 'guides/core', data: { port: 'ruby', route: 'guides/core' } }
    const staged = { id: '_staged/ruby/core/index', data: { port: 'ruby', route: 'guides/overview', aliases: ['guides/core'] } }
    expect(() => docsRedirects([canonical, staged], undefined)).toThrow('alias collides')
    expect(() => docsRedirects([staged], undefined, ['ruby/mcp'])).not.toThrow()
    expect(() => docsRedirects([staged], undefined, ['ruby/guides/core'])).toThrow('reserved route')
  })

  it('filters legacy aliases according to published pages, independently of CLI availability', () => {
    const nativePages = new Set(['workspace/guides/installation', 'workspace/examples/gallery'])
    for (const path of ['workspace/guides/automation/', 'workspace/examples/gallery/', 'workspace/cli/load/']) {
      expect(workspaceRedirectPath(path, nativePages), path).toBe(false)
    }
    expect(workspaceRedirectPath('workspace/guides/', nativePages)).toBe(true)
    expect(workspaceRedirectPath('workspace/guides/', new Set(['workspace/guides']))).toBe(false)
    expect(workspaceRedirectPath('workspace/api/builder/', nativePages)).toBe(true)
    expect(workspaceRedirectPath('workspace/api/builder/', new Set(['workspace/api/builder']))).toBe(false)
  })
})
