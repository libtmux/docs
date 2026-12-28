import { afterEach, describe, expect, it, vi } from 'vitest'
import { Window } from 'happy-dom'
import { loadAstroTemplate, renderAstroTemplate, withoutScope } from './astro-templates'
import { closeWindows, go, options, page, symbolOf, windows } from './api-page-fixtures'
import { API_MODELS } from '../src/lib/api-models'

vi.mock('astro:content', () => ({ getCollection: async () => [] }))
afterEach(closeWindows)
// The first test of a cold run compiles the real templates and loads the API models.
vi.setConfig({ testTimeout: 60_000 })

/**
 * The header of an API page against the design system (PageApiDetail; adoption steps 2 and 3).
 */
describe('the page header (PageApiDetail, adoption steps 2 and 3)', () => {
  it('shows the Rust import and feature once and keeps member counts in the comparison', async () => {
    const server = symbolOf(API_MODELS.rs, 'libtmux.tokio.server.Server')
    const client = (id: string) => ({ ...server, id, publicId: id, slug: id.replaceAll('.', '-') })
    const tokio = client('libtmux.tokio.Server')
    const blocking = client('libtmux.blocking.Server')
    const method = { ...symbolOf(API_MODELS.rs, 'libtmux.tokio.server.Server.new'), parent: tokio.id, id: `${tokio.id}.new` }
    const sources = API_MODELS.rs.sources!.map((source) => source.features?.includes('blocking')
      ? { ...source, features: ['blocking', 'tokio'] } : source)
    const model = { ...API_MODELS.rs, sources, symbols: [tokio, blocking, method] }
    const template = await loadAstroTemplate('components/api/ApiReference.astro', {
      ...options, real: [...options.real, 'components/api/ApiCopyLine.astro'],
    })
    const win = new Window()
    windows.push(win)
    const { document } = win
    document.body.innerHTML = withoutScope(await renderAstroTemplate(template, {
      url: `https://libtmux.org/rs/reference/${tokio.slug}/`, props: { model, owner: tokio },
    }))
    expect(document.querySelector('[data-api-copy-name]')?.getAttribute('data-api-copy-name')).toBe('use libtmux::tokio::Server;')
    const header = document.querySelector('.api-reference-eyebrow')!
    expect(header.querySelector('.api-client-switch [aria-current]')?.textContent).toBe('Tokio')
    expect(header.textContent).not.toContain('libtmux-rs')
    expect(header.querySelector('.api-cargo-requirement')).toBeNull()
    const note = document.querySelector('.api-reference-summary + .api-cargo-requirement')!
    expect(note.textContent?.replace(/\s+/g, ' ')).toContain('Needs Cargo feature tokio (off by default)')
    expect(note.querySelector('[data-api-build-subject="tokio"]')?.hasAttribute('data-outside')).toBe(true)
    expect(note.textContent).not.toContain('your build')
    expect(header.textContent).not.toContain('members')
    const details = document.querySelector('.api-source-details')!
    expect([...details.querySelectorAll('dt')].map((dt) => dt.textContent)).not.toContain('Path')
    expect(details.textContent).not.toMatch(/Features|members/)
    expect(details.textContent).toContain('libtmux::blocking::Server')
    document.body.innerHTML = withoutScope(await renderAstroTemplate(template, {
      url: `https://libtmux.org/rs/reference/${blocking.slug}/`, props: { model, owner: blocking },
    }))
    expect(document.querySelector('.api-cargo-requirement')?.textContent?.replace(/\s+/g, ' ')).toContain('Needs Cargo feature blocking (on by default)')
    expect(document.querySelector('[data-api-build-subject="blocking"]')?.hasAttribute('data-outside')).toBe(false)
  })

  it('calls the row of the declaring module what the language calls it', async () => {
    const rows = async (...args: Parameters<typeof page>) => [...(await page(...args)).querySelectorAll('dt')].map((dt) => dt.textContent)
    const php = API_MODELS.php as typeof go
    expect(await rows(symbolOf(php, 'LibTmux\\Server::snapshot'), php, 'php')).toContain('Namespace')
    expect(await rows(symbolOf(php, 'LibTmux\\Server::snapshot'), php, 'php')).not.toContain('Module')
    expect(await rows(symbolOf(go, 'tmux.Pane.Capture'))).toContain('Distribution')
  })

  it('states the version once, in the context strip: no `latest` badge beside the title', async () => {
    const document = await page(symbolOf(go, 'tmux.Pane.Capture'))
    expect(document.querySelector('.api-reference-version')).toBeNull()
    expect(document.querySelector('.api-reference-eyebrow')?.textContent).not.toMatch(/\blatest\b/)
    expect(document.querySelector('.api-reference-eyebrow .api-badge--mod')).toBeNull()
  })

  it('keeps the eyebrow out of search, weights the title, and indexes the owner as metadata', async () => {
    const document = await page(symbolOf(go, 'tmux.Pane.Capture'))
    expect(document.querySelector('.api-reference-eyebrow')?.getAttribute('data-pagefind-ignore')).toBe('all')
    expect(document.querySelector('h1')?.getAttribute('data-pagefind-weight')).toBe('10')
    expect(document.querySelector('[data-pagefind-meta="owner:Pane"]')).not.toBeNull()
    expect(document.querySelector('[data-pagefind-meta^="kind:"]')).not.toBeNull()
  })

  it('draws one outline: the section bar, and no right-hand "On this page" list', async () => {
    const document = await page(symbolOf(go, 'tmux.Pane.Capture'))
    expect(document.querySelectorAll('nav.api-section-links')).toHaveLength(1)
    expect(document.querySelector('nav[aria-label="On this page"]')).toBeNull()
    expect(document.querySelector('nav[aria-label="Related APIs"]')).toBeNull()
    // The element stays: it measures the sticky bars and marks the section in view.
    expect(document.querySelector('api-page-contents')).not.toBeNull()
    expect(document.querySelector('api-page-contents aside')).toBeNull()
  })

  it('keeps the right-hand list where there is no section bar, on the glossary', async () => {
    const template = await loadAstroTemplate('components/api/ApiReference.astro', { ...options, stubs: { ...options.stubs,
      'components/api/ApiGlossaryContent.astro': '<p>glossary</p>' } })
    const win = new Window()
    windows.push(win)
    win.document.body.innerHTML = withoutScope(await renderAstroTemplate(template, {
      url: 'https://libtmux.org/go/reference/glossary/', props: { model: go, glossary: true },
    }))
    expect(win.document.querySelector('nav[aria-label="On this page"]')).not.toBeNull()
  })
})

