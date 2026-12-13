import { readFileSync } from 'node:fs'
import { Window } from 'happy-dom'
import { createComponent, renderTemplate } from 'astro/runtime/server/index.js'
import { afterEach, describe, expect, it } from 'vitest'
import { loadAstroTemplate, renderAstroTemplate } from './astro-templates'

/**
 * Zero layout shift on a port landing (design system, CorePlayer and ProductTabs: stepping, hovering,
 * switching views and tabs shift nothing). Each rule below is a change a script used to make after the first
 * paint, decided in the markup and the stylesheet instead. `scripts/check-landing-shift.mjs` measures the same
 * pages in a browser.
 */
const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
const showcase = read('components/CoreShowcase.astro')
const playerCss = read('styles/core-player.css')

const Code = createComponent((_result: unknown, props: { code: string }) => renderTemplate`<pre data-code>${props.code}</pre>`)
const windows: Window[] = []
afterEach(async () => { await Promise.all(windows.splice(0).map((window) => window.happyDOM.close())) })

async function renderShowcase(port: string) {
  const template = await loadAstroTemplate('components/CoreShowcase.astro', {
    stubs: {
      'components/HomeExample.astro': '---\n---\n<div data-home-example />',
      'components/core/CorePlayer.astro': '---\n---\n<div data-core-player />',
    },
    modules: { 'astro-expressive-code/components': { Code } },
  })
  const window = new Window()
  windows.push(window)
  window.document.body.innerHTML = await renderAstroTemplate(template, { url: `https://libtmux.org/${port}/latest/`, props: { port } })
  return window.document as unknown as Document
}

/** The rule block for `selector` inside `css`, comments removed; every rule that names it, joined. */
function rules(css: string, selector: string) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const found: string[] = []
  const pattern = /([^{}]+)\{([^{}]*)\}/g
  for (let match = pattern.exec(clean); match; match = pattern.exec(clean)) {
    if (match[1]!.split(',').some((part) => part.trim() === selector)) found.push(match[2]!)
  }
  return found.join(';')
}

it('keeps the result type and Dismiss beside their text while Plex loads', () => {
  const adjust = 'font-size-adjust: ch-width var(--plex-zero-width)'
  expect(rules(read('styles/tokens.css'), ':root')).toContain('--plex-zero-width: .6;')
  expect(rules(playerCss, '.core-result__title')).toContain(adjust)
  expect(rules(read('styles/global.css'), '.prerelease-notice--collapsible .prerelease-notice__text')).toContain(adjust)
})

describe('the capability list at a phone width', () => {
  /** True when the server draws the list open, which a phone's script then closes and the page below moves up. */
  const drawsOpen = (html: string) => /<details\b[^>]*\bcore-showcase__picker[^>]*\sopen(=|\s|>)/.test(html)

  it('is drawn closed, so the script has nothing to close after the first paint', async () => {
    const doc = await renderShowcase('rs')
    const picker = doc.querySelector('details.core-showcase__picker')!
    expect(picker, 'rs offers three programs, so it has a list').not.toBeNull()
    expect(picker.hasAttribute('open'), 'an open list is height a phone loses when the script closes it').toBe(false)
  })

  it('still lists the capabilities beside the program from 56rem, open or not', () => {
    const wide = showcase.slice(showcase.lastIndexOf('@media (min-width: 56rem)'))
    expect(rules(wide, '.core-showcase__picker::details-content')).toMatch(/content-visibility: visible/)
  })

  it('has a negative case: markup drawn open is what the check refuses', () => {
    expect(drawsOpen('<details class="core-showcase__picker" open><summary>x</summary></details>')).toBe(true)
    expect(drawsOpen('<details class="core-showcase__picker"><summary>x</summary></details>')).toBe(false)
  })
})

describe('the capability tabs', () => {
  it('reserve the semibold width, so moving the current tab changes no tab\'s width', async () => {
    const doc = await renderShowcase('rs')
    for (const label of doc.querySelectorAll('[data-capability-option] [data-text]')) {
      expect(label.getAttribute('data-text'), 'the ghost repeats the label').toBe(label.textContent)
    }
    expect(doc.querySelectorAll('[data-capability-option]').length).toBeGreaterThan(1)
    expect(doc.querySelectorAll('[data-capability-option] [data-text]'), 'every tab reserves').toHaveLength(doc.querySelectorAll('[data-capability-option]').length)
    const ghost = rules(showcase, '.core-showcase__label::after')
    expect(ghost).toMatch(/content: attr\(data-text\)/)
    expect(ghost).toMatch(/font-weight: 600/)
    expect(ghost).toMatch(/visibility: hidden/)
    expect(ghost).toMatch(/height: 0/)
  })
})

describe('the inset gutter, stacked results height, Copy, and narrow controls bar', () => {
  const replayCss = read('styles/mcp-replay.css')

  it('keeps zero gutter padding on pre and reserves stacked results height before hydration under html[data-js]', () => {
    expect(playerCss).not.toMatch(/pre \{[^}]*padding-inline-start/)
    expect(playerCss).toMatch(/\.core-hang \{[^}]*background:\s*transparent;/)
    // Every step's result shares one grid cell, so the area is as tall as its tallest step; nothing in it scrolls (record 0099).
    expect(playerCss).toMatch(/html\[data-js\] \.core-player__results > \.core-result \{\s*grid-area: 1 \/ 1;/)
    expect(playerCss).not.toMatch(/\.core-player__results \{[^}]*overflow-y:/)
    expect(playerCss, 'a short value is as tall as its Copy button, so it never scrolls').toMatch(/\.core-result__value \{[^}]*min-height:\s*var\(--core-copy-reach\);/)
    // Copy is an icon: its word is for assistive technology only, so "Copied" moves nothing and no sizer is needed.
    expect(playerCss).toMatch(/\.home-example-toolbar \.core-copy__label \{[^}]*clip-path:\s*inset\(50%\);/)
    expect(playerCss, 'on touch the Copy row is drawn as tall as the button the script puts in it').toMatch(/@media \(pointer: coarse\) \{[^}]*html\[data-js\] \.home-example-toolbar--copy \{ min-height: calc\(var\(--touch-target\) \+ 1px\); \}/)
    expect(replayCss, 'a narrow bar gives the rail its own row').toMatch(/@container \(width < 36rem\) \{\s*\.mcp-replay__rail \{[^}]*flex: 1 0 100%;[^}]*order: -1;/)
  })
})
