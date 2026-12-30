import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
vi.mock('astro:content', () => ({ getCollection: vi.fn(async () => []) }))
import { Window, type HTMLAnchorElement } from 'happy-dom'
import { installExternalLinks } from '../public/_shell/external-links.js'
import { buildDocumentationSurfaces, withLanguageHome } from '../src/lib/documentation-navigation'
import type { SidebarItem } from '../src/lib/sidebar'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'

const windows: Window[] = []
const disposals: (() => void)[] = []
afterEach(async () => {
  disposals.splice(0).forEach((dispose) => dispose())
  for (const win of windows.splice(0)) await win.happyDOM.abort()
  vi.unstubAllEnvs()
})

let template: unknown
beforeAll(async () => {
  template = await loadAstroTemplate('components/docs/SurfacePicker.astro', { real: ['components/docs/DocumentationIcon.astro'] })
})

const link = (label: string, href: string): SidebarItem => ({ type: 'link', label, href })

describe('the documentation picker marks an external reference once', () => {
  it('leaves the glyph to the shared link hint and keeps the link name', async () => {
    vi.stubEnv('LIBTMUX_DOCS_BASE', '/')
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    const core = [link('API reference', '/py/reference/'), link('Upstream reference', '/py/api/'),
      { type: 'link', label: 'docs.rs', href: 'https://docs.rs/libtmux', external: true } as SidebarItem]
    const html = await renderAstroTemplate(template, {
      url: 'https://libtmux.org/py/reference/',
      props: { surfaces: buildDocumentationSurfaces('py', 'latest', { core }), currentPath: '/py/reference/', port: 'py', version: 'latest' },
    })
    const win = new Window({ url: 'https://libtmux.org/py/reference/', settings: { disableJavaScriptEvaluation: true } })
    windows.push(win)
    win.document.write(html)
    disposals.push(installExternalLinks(win as unknown as typeof window))
    await win.happyDOM.waitUntilComplete()

    const external = win.document.querySelector<HTMLAnchorElement>('.surface-alternatives a[href="https://docs.rs/libtmux"]')!
    expect(external).not.toBeNull()
    // One indicator: the hint's glyph, which the stylesheet draws on a link that has text.
    expect(external.hasAttribute('data-external-link')).toBe(true)
    expect(external.hasAttribute('data-external-link-icon')).toBe(false)
    expect(external.textContent).not.toMatch(/[↗⇗]/)
    expect(external.querySelector('[aria-hidden="true"]:not(svg)')).toBeNull()
    // The name and the new-tab behavior remain.
    expect(external.textContent.replace(/\s+/g, ' ').trim()).toBe('docs.rs (opens in a new tab)')
    expect(external.getAttribute('target')).toBe('_blank')
    expect(external.getAttribute('rel')).toBe('noopener noreferrer')
    // The control: an internal alternative gets neither the hint nor an arrow.
    const internal = win.document.querySelector<HTMLAnchorElement>('.surface-alternatives a[href="/py/api/"]')!
    expect(internal.hasAttribute('data-external-link')).toBe(false)
    expect(internal.textContent).not.toMatch(/[↗⇗]|new tab/)
  })
})

describe('the documentation picker offers the language Home first', () => {
  it('shows Home on the language page and Core Library Home inside the library', async () => {
    vi.stubEnv('LIBTMUX_DOCS_BASE', '/')
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    const surfaces = withLanguageHome('rs', 'latest', buildDocumentationSurfaces('rs', 'latest', { core: [link('Guides', '/rs/guides/')] }))
    const render = async (currentPath: string) => {
      const html = await renderAstroTemplate(template, {
        url: `https://libtmux.org${currentPath}`, props: { surfaces, currentPath, port: 'rs', version: 'latest' },
      })
      const win = new Window()
      windows.push(win)
      win.document.write(html)
      return win.document
    }
    const text = (node: { textContent: string | null } | null) => node?.textContent?.replace(/\s+/g, ' ').trim()
    const language = await render('/rs/')
    expect(text(language.querySelector('.surface-current'))).toBe('Overview')
    // One row labelled Home: no group or chevron, equalized with sibling products.
    const home = language.querySelector('[data-surface-home]')!
    expect(home.querySelector('strong')?.textContent?.trim()).toBe('Home')
    expect(home.querySelector('details, .surface-chevron')).toBeNull()
    expect(home.querySelector('small')?.textContent).toMatch(/tmux/i)
    expect(home.querySelector('a[href="/rs/"]')?.getAttribute('aria-current')).toBe('location')
    expect(language.querySelector('[data-surface-entry]')).toBe(home)
    // The count is the number of products, not counting the Home row.
    expect(text(language.querySelector('.doc-picker-count'))).toBe(String(surfaces.filter((entry) => entry.id !== 'home').length))
    const core = await render('/rs/core/')
    expect(text(core.querySelector('.surface-current'))).toBe('Core Library')
    expect(core.querySelector('[data-surface-home] a')?.getAttribute('aria-current')).toBeNull()
    expect(core.querySelector('a[href="/rs/core/"][aria-current="location"]')).not.toBeNull()
  })
})

describe('the documentation picker states the maturity on every page of a product', () => {
  it('shows the trigger badge on a product home and on a section page', async () => {
    vi.stubEnv('LIBTMUX_DOCS_BASE', '/')
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    const surfaces = withLanguageHome('ts', 'latest', buildDocumentationSurfaces('ts', 'latest', { workspace: [
      { type: 'group', label: 'Guides', items: [link('A', '/ts/workspace/guides/a/'), link('B', '/ts/workspace/guides/b/')] },
    ] }))
    const picker = await loadAstroTemplate('components/docs/SurfacePicker.astro', { real: ['components/docs/DocumentationIcon.astro', 'components/StatusBadge.astro'] })
    const badge = async (currentPath: string) => {
      const html = await renderAstroTemplate(picker, {
        url: `https://libtmux.org${currentPath}`, props: { surfaces, currentPath, port: 'ts', version: 'latest' },
      })
      const win = new Window()
      windows.push(win)
      win.document.write(html)
      return win.document.querySelector('summary .surface-current__badge')
    }
    for (const path of ['/ts/workspace/', '/ts/workspace/guides/']) {
      expect((await badge(path))?.getAttribute('data-status'), path).toBe('concept')
    }
  })
  it('gives a phone the product\'s tab label, so a full language name fits beside it', async () => {
    vi.stubEnv('LIBTMUX_DOCS_BASE', '/')
    vi.stubEnv('LIBTMUX_DOCS_PORT', '')
    const surfaces = withLanguageHome('ts', 'latest', buildDocumentationSurfaces('ts', 'latest', { workspace: [link('A', '/ts/workspace/guides/a/')] }))
    const picker = await loadAstroTemplate('components/docs/SurfacePicker.astro', { real: ['components/docs/DocumentationIcon.astro', 'components/StatusBadge.astro'] })
    const names = async (currentPath: string) => {
      const win = new Window()
      windows.push(win)
      win.document.write(await renderAstroTemplate(picker, { url: `https://libtmux.org${currentPath}`, props: { surfaces, currentPath, port: 'ts', version: 'latest' } }))
      const label = win.document.querySelector('summary .surface-label')!
      return [label.querySelector('.surface-name-full')?.textContent, label.querySelector('.surface-name-short')?.textContent, label.textContent]
    }
    expect((await names('/ts/workspace/')).slice(0, 2)).toEqual(['Workspace Manager', 'Workspace'])
    // A name that is short already is written once.
    expect(await names('/ts/core/')).toEqual([undefined, undefined, 'Core Library'])
  })
})
