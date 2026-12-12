import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import { afterEach, describe, expect, it } from 'vitest'
import { loadAstroTemplate, renderAstroTemplate, withoutScope } from './astro-templates'

const source = readFileSync(new URL('../src/components/DocCard.astro', import.meta.url), 'utf8')
/** The component's stylesheet without comments. */
const css = source.slice(source.indexOf('<style>')).replace(/\/\*[\s\S]*?\*\//g, '')

const windows: Window[] = []
afterEach(async () => {
  await Promise.all(windows.splice(0).map((window) => window.happyDOM.close()))
})

async function card(props: Record<string, unknown>) {
  const template = await loadAstroTemplate('components/DocCard.astro')
  const window = new Window()
  windows.push(window)
  window.document.body.innerHTML = withoutScope(await renderAstroTemplate(template, { props }))
  return window.document as unknown as Document
}

/** Card README: a bordered box for one destination, with a quiet external arrow when outbound. */
describe('card anatomy', () => {
  it('is a bordered box with a title and one line, and no external arrow when internal', async () => {
    const document = await card({ href: '/guides/', label: 'Guides', body: 'Task guides.' })
    const link = document.querySelector('a.doc-card')!
    expect(link.querySelector('h3')!.textContent!.trim()).toBe('Guides')
    expect(link.querySelector('.doc-card__body')!.textContent).toBe('Task guides.')
    expect(link.querySelector('.doc-card__external, .lm-corner, .lm-tab')).toBeNull()
    expect(link.getAttribute('target')).toBeNull()
  })

  it('places an external card\'s arrow at the top right and says the link opens a new tab', async () => {
    const document = await card({ href: 'https://pkg.go.dev/x', label: 'pkg.go.dev documentation', body: 'Go API.', external: true })
    const link = document.querySelector('a.doc-card')!
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener')
    const external = link.querySelector(':scope > .doc-card__external')!
    expect(external.getAttribute('aria-hidden')).toBe('true')
    expect(link.querySelector('.lm-corner, .lm-tab')).toBeNull()
    const title = link.querySelector('h3')!
    expect(title.textContent).not.toContain('↗')
    expect(title.querySelector('.sr-only')!.textContent).toBe(' (opens in a new tab)')
  })

  it('leaves an unlinked card a plain box', async () => {
    const document = await card({ label: 'Coming', body: 'Not published.' })
    expect(document.querySelector('article.doc-card.doc-card--unlinked')).not.toBeNull()
    expect(document.querySelector('.doc-card__external, .lm-corner, .lm-tab')).toBeNull()
  })
})

describe('a card the sidebar already lists', () => {
  it('carries a class that hides it from 64rem, and every other card does not', async () => {
    const listed = await card({ href: '/guides/', label: 'Guides', body: 'Task guides.', inSidebar: true })
    expect(listed.querySelector('a.doc-card')!.classList.contains('doc-card--in-sidebar')).toBe(true)
    const other = await card({ href: '/guides/', label: 'Guides', body: 'Task guides.' })
    expect(other.querySelector('a.doc-card')!.classList.contains('doc-card--in-sidebar')).toBe(false)
  })

  it('is hidden by a media query at 64rem, which is where the sidebar stops being a drawer, and the grid goes with its last card', () => {
    expect(css).toMatch(/@media \(min-width: 64rem\) \{\s*a\.doc-card\.doc-card--in-sidebar, li\.doc-card--in-sidebar \{ display: none; \}/)
    expect(css).toMatch(/\.doc-cards:not\(:has\(> :not\(\.doc-card--in-sidebar\)\)\) \{ display: none; \}/)
  })
})

describe('card rules', () => {
  it('drops corner-tab selectors while keeping padding and external-link suppression', () => {
    expect(css).toMatch(/\.doc-card\s*\{[^}]*position: relative;[^}]*--gutter: 1rem;/)
    expect(css).not.toMatch(/\.lm-corner|\.lm-tab/)
    expect(css).toMatch(/\.doc-card__external\s*\{[^}]*position: absolute;/)
    expect(css).toMatch(/\.doc-card\[data-external-link\]::after\s*\{\s*content: none;/)
  })

  it('draws no start-edge accent bar', () => {
    expect(css).not.toMatch(/border-inline-start|border-left:\s*[2-9]px/)
  })
})
