import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { partitionApiNotes, type ApiNoteItem } from '../src/lib/api-notes'
import { PANE_COLUMN_FROM_REM, PANE_DUO_SPLIT_MEDIA } from '../src/lib/source-state'

const SITE_ROOT = join(import.meta.dirname, '..')
const read = (rel: string) => readFileSync(join(SITE_ROOT, rel), 'utf8')

const hasNonUnderlinedBadges = (css: string) =>
  /\.api-nav__kind,\s*\.api-badge,\s*\.api-badge__label\s*\{[^}]*text-decoration:\s*none;/s.test(css)

const hasExternalLinksInModal = (markup: string) =>
  /<dialog\b[\s\S]*?data-header-action|role=["']dialog["'][\s\S]*?data-header-action/i.test(markup)

const hasSafeOpticalCentering = (css: string) =>
  /:where\([^)]*\)\s*>\s*:where\(span:not\(\.doc-picker-label\):not\(\.page-port-name\):not\(\.page-port-short-name\):not\(\.api-nav__name\)/.test(css)
  && /text-box:\s*trim-both cap alphabetic/.test(css)
  && /@supports not \(text-box: trim-both cap alphabetic\)/.test(css)
  && /::picker-icon\s*\{\s*display:\s*none;\s*\}/.test(css)
  && /@media \(forced-colors: active\)[\s\S]*appearance:\s*auto;/.test(css)

const hasSafeDuoSplit = (sourceCss: string, browserTs: string) => {
  const overlayIdx = sourceCss.indexOf('@media (max-width: 71.99rem)')
  const duoIdx = sourceCss.indexOf('@media (min-width: 1080px) and (max-width: 1200px) and (max-height: 780px)')
  return overlayIdx >= 0
    && duoIdx > overlayIdx
    && sourceCss.includes('--duo-hinge-gap')
    && browserTs.includes('PANE_DUO_SPLIT_MEDIA')
}

const hasSafeSectionBar = (apiCss: string) =>
  /\.api-section-bar\[data-overflow\]\s*\{[^}]*position:\s*relative;[^}]*padding-inline:\s*2\.25rem;/s.test(apiCss)
  && /\.api-section-bar\[data-start\]\s*\{\s*padding-inline-start:\s*0;\s*\}/.test(apiCss)
  && /\.api-section-bar\[data-end\]\s*\{\s*padding-inline-end:\s*0;\s*\}/.test(apiCss)
  && /@media \(max-height: 480px\)[\s\S]*?html\[data-api-sections-measured\]\s*\.api-section-bar\[data-overflow\]\s*\{\s*position:\s*relative;\s*\}/.test(apiCss)
  && /\.api-section-bar\[data-start\]\s*>\s*\.api-section-bar__btn\[data-dir='-1'\]/.test(apiCss)

describe('redesign UI invariants', () => {
  it('keeps kind badges undecorated when adjacent symbol links are hovered', () => {
    const apiCss = read('src/styles/api.css')
    expect(hasNonUnderlinedBadges(apiCss)).toBe(true)
    // Negative control: removing the explicit text-decoration reset must fail.
    const broken = apiCss.replace(/(\.api-nav__kind,\s*\.api-badge,\s*\.api-badge__label\s*\{[^}]*)text-decoration:\s*none;/s, '$1')
    expect(hasNonUnderlinedBadges(broken)).toBe(false)
  })

  it('never places header external links inside a modal dialog', () => {
    const header = read('src/components/SiteHeader.astro')
    const links = read('src/components/HeaderLinks.astro')
    expect(hasExternalLinksInModal(header)).toBe(false)
    expect(hasExternalLinksInModal(links)).toBe(false)
    // Negative control: a modal wrapping a header action must fail.
    expect(hasExternalLinksInModal('<dialog><a data-header-action href="https://example.com">GitHub</a></dialog>')).toBe(true)
  })

  it('applies zero-specificity optical centering while excluding truncated picker labels and suppressing double select carets', () => {
    const globalCss = read('src/styles/global.css')
    expect(hasSafeOpticalCentering(globalCss)).toBe(true)
    expect(globalCss).toMatch(/\.site-header\s*:is\(\.page-port-name,\s*\.page-port-short-name\)[\s\S]*?line-height:\s*1\.3;[\s\S]*?padding-block:\s*1px;/)
    // Negative controls: dropping picker exclusion or ::picker-icon suppression must fail.
    expect(hasSafeOpticalCentering(globalCss.replace(':not(.page-port-name)', ''))).toBe(false)
    expect(hasSafeOpticalCentering(globalCss.replace('::picker-icon { display: none; }', ''))).toBe(false)
  })

  it('keeps god-object groups accessible without JS, supports Compact density, and preserves Detailed print layout', () => {
    const memberList = read('src/components/api/ApiMemberList.astro')
    const apiCss = read('src/styles/api.css')
    expect(memberList).toContain('aria-expanded="true"')
    expect(memberList).toContain('data-member-density')
    expect(memberList).toContain('data-groups-toggle-all')
    expect(memberList).not.toMatch(/data-groups-toggle-all[^>]*aria-pressed=/)
    expect(apiCss).toMatch(/@media screen\s*\{\s*\.api-member-budget\[data-density='compact'\]/)
    expect(apiCss).toMatch(/@media print\s*\{[\s\S]*?html\[data-js\]\s*\.api-member-group\[data-collapsed\]\s*>\s*\.api-member-list\s*\{\s*display:\s*block;\s*\}/)
    // Negative control: SSR aria-expanded="false" must be caught.
    expect(memberList.replace('aria-expanded="true"', 'aria-expanded="false"')).not.toContain('aria-expanded="true"')
  })

  it('keeps caution and danger notes visible in a 15-note mixed-severity ledger while collapsing excess routine notes', () => {
    const notes: ApiNoteItem[] = Array.from({ length: 15 }, (_, idx) => {
      if (idx === 5 || idx === 14) return { type: 'caution', title: 'Warning', text: `Critical warning ${idx}` }
      if (idx === 10) return { type: 'danger', title: 'Danger', text: `Critical danger ${idx}` }
      return { type: 'note', title: 'Note', text: `Routine note ${idx}` }
    })
    const { visibleNotes, extraNotes } = partitionApiNotes(notes)
    expect(visibleNotes.filter((n) => n.type === 'caution' || n.type === 'danger')).toHaveLength(3)
    expect(extraNotes.some((n) => n.type === 'caution' || n.type === 'danger')).toBe(false)
    expect(visibleNotes).toHaveLength(6)
    expect(extraNotes).toHaveLength(9)
    // Negative control: naive slicing hides critical warnings behind the fold.
    const naiveExtra = notes.slice(3)
    expect(naiveExtra.some((n) => n.type === 'caution' || n.type === 'danger')).toBe(true)
  })

  it('wires Duo 1114x720 Source split as a hinge-safe non-inert two-column layout after the overlay breakpoint', () => {
    expect(PANE_COLUMN_FROM_REM).toBe(72)
    expect(PANE_DUO_SPLIT_MEDIA).toBe('(min-width: 1080px) and (max-width: 1200px) and (max-height: 780px)')
    const sourceCss = read('src/styles/source.css')
    const browserTs = read('src/lib/source-pane-browser.ts')
    expect(hasSafeDuoSplit(sourceCss, browserTs)).toBe(true)
    // Negative control: omitting PANE_DUO_SPLIT_MEDIA leaves the docs column inert.
    expect(hasSafeDuoSplit(sourceCss, browserTs.replaceAll('PANE_DUO_SPLIT_MEDIA', 'REMOVED'))).toBe(false)
  })

  it('reserves arrow clearance and short-landscape positioning on overflowing section bars', () => {
    const apiCss = read('src/styles/api.css')
    expect(hasSafeSectionBar(apiCss)).toBe(true)
    // Negative control: removing inline padding on the bar wrapper lets arrows overlap tab labels.
    const broken = apiCss.replace(/(\.api-section-bar\[data-overflow\]\s*\{[^}]*)padding-inline:\s*2\.25rem;/s, '$1')
    expect(hasSafeSectionBar(broken)).toBe(false)
  })

  it('defines mode-aware hover polarity in tokens.css and avoids em dashes in touched UI scripts/components', () => {
    const tokensCss = read('src/styles/tokens.css')
    const globalCss = read('src/styles/global.css')
    expect(tokensCss).toContain('--brand-action-hover-mix: #000;')
    expect(tokensCss).toContain('--brand-action-hover-mix: #fff;')
    expect(tokensCss).toContain('--brand-action-hover-share: 8%;')
    expect(globalCss).toContain('var(--brand-action-hover-mix, var(--shadow-base))')
    for (const file of ['src/components/HomeLauncher.astro', 'src/components/landing/HomePort.astro', 'src/components/api/EquivalentsTable.astro', 'src/lib/api-notes.ts']) {
      expect(read(file)).not.toContain('\u2014')
    }
  })
})
