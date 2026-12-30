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
  && /@media \(max-height: 480px\)[\s\S]*?html\[data-api-sections-measured\]\s*\.api-section-bar\s*\{\s*position:\s*relative;\s*\}/.test(apiCss)
  && /\.api-section-bar\[data-start\]\s*>\s*\.api-section-bar__btn\[data-dir='-1'\]/.test(apiCss)

const hasDistinctSidebarToggle = (markup: string) =>
  markup.includes('M6 2.5v11') && !markup.includes('M2 4h12M2 8h12M2 12h12')

const hasHighSpecSignatureArrowSuppression = (css: string) =>
  /html\s+:is\(\.api-bases,\s*\.gp-sphinx-api-signature\)\s+a\[data-external-link\]:not\(\[data-external-link-icon\]\)::after\s*\{\s*content:\s*none;\s*display:\s*none;\s*\}/.test(css)
  && /\.api-bases\s+\.api-badge\[data-link-preview\]:not\(:hover,\s*:focus-visible\)\s*>\s*\.api-badge__label/.test(css)

const hasBakedToolCornerBadge = (markup: string) =>
  /\.mcp-tool-card\s*\{[^}]*overflow:\s*hidden;/s.test(markup)
  && /\.mcp-tool-card\s+\.mcp-tier\.mcp-tool-card__tier\s*\{[^}]*border-width:\s*1px 0 0 1px;[^}]*border-radius:\s*var\(--radius-sm,\s*6px\)\s+0\s+0\s+0;/s.test(markup)

const hasCleanMcpReplay = (astro: string, css: string) => {
  const logClose = astro.indexOf('</div>', astro.indexOf('class="mcp-replay__log"'))
  const moreIdx = astro.indexOf('class="mcp-replay__more"')
  return logClose > 0
    && moreIdx > logClose
    && /\.mcp-replay__more\s*\{[^}]*position:\s*sticky;/s.test(css)
    && /\.mcp-tmux__screen--empty\s*\{[^}]*color:\s*var\(--term-muted\);/s.test(css)
    && /@media \(min-height: 30rem\) and \(max-height: 60rem\)\s*\{\s*\.mcp-replay\s*\{\s*--mcp-stage:\s*clamp\(/s.test(css)
}

const hasScopedProductHeroFontAdjust = (astro: string) => {
  const containerBlock = /\.port-hero--product\s*\{[^}]*\}/.exec(astro)?.[0] ?? ''
  const titleBlock = /\.port-hero--product\s+\.port-hero__title\s*\{[^}]*\}/.exec(astro)?.[0] ?? ''
  return !containerBlock.includes('font-size-adjust') && titleBlock.includes('font-size-adjust')
}

const stripComments = (source: string) =>
  source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('redesign UI invariants', () => {
  it('keeps kind badges undecorated when adjacent symbol links are hovered', () => {
    const apiCss = read('src/styles/api.css')
    expect(hasNonUnderlinedBadges(apiCss)).toBe(true)
    const broken = apiCss.replace(/(\.api-nav__kind,\s*\.api-badge,\s*\.api-badge__label\s*\{[^}]*)text-decoration:\s*none;/s, '$1')
    expect(hasNonUnderlinedBadges(broken)).toBe(false)
  })

  it('never places header external links inside a modal dialog', () => {
    const header = read('src/components/SiteHeader.astro')
    const links = read('src/components/HeaderLinks.astro')
    expect(hasExternalLinksInModal(header)).toBe(false)
    expect(hasExternalLinksInModal(links)).toBe(false)
    expect(hasExternalLinksInModal('<dialog><a data-header-action href="https://example.com">GitHub</a></dialog>')).toBe(true)
  })

  it('applies zero-specificity optical centering while excluding truncated picker labels and suppressing double select carets', () => {
    const globalCss = read('src/styles/global.css')
    expect(hasSafeOpticalCentering(globalCss)).toBe(true)
    expect(globalCss).toMatch(/\.site-header\s*:is\(\.page-port-name,\s*\.page-port-short-name\)[\s\S]*?line-height:\s*1\.3;[\s\S]*?padding-block:\s*1px;/)
    expect(hasSafeOpticalCentering(globalCss.replace(':not(.page-port-name)', ''))).toBe(false)
    expect(hasSafeOpticalCentering(globalCss.replace('::picker-icon { display: none; }', ''))).toBe(false)
  })

  it('keeps god-object groups accessible without JS, supports Compact density, and preserves Detailed print layout', () => {
    const memberList = read('src/components/api/ApiMemberList.astro')
    const apiCss = read('src/styles/api.css')
    expect(memberList).toContain("aria-expanded={startCollapsed ? 'false' : 'true'}")
    expect(memberList).toContain('data-member-density')
    expect(memberList).toContain('data-groups-toggle-all')
    expect(memberList).toContain('title={m.name}')
    expect(memberList).not.toMatch(/data-groups-toggle-all[^>]*aria-pressed=/)
    expect(apiCss).toMatch(/@media screen\s*\{\s*\.api-member-budget\[data-density='compact'\]/)
    expect(apiCss).toMatch(/\.api-member-budget\[data-density='compact'\]\s+\.api-member-list\s*>\s*li\s*>\s*span:first-child\s*\{[^}]*grid-template-columns:\s*auto minmax\(0,\s*1fr\);/s)
    expect(apiCss).toMatch(/@media print\s*\{[\s\S]*?html\[data-js\]\s*\.api-member-group\[data-collapsed\]\s*>\s*\.api-member-list\s*\{\s*display:\s*block;\s*\}/)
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
    expect(notes.slice(3).some((n) => n.type === 'caution' || n.type === 'danger')).toBe(true)
  })

  it('wires Duo 1114x720 Source split as a hinge-safe non-inert two-column layout with footer clearance and back aria-label', () => {
    expect(PANE_COLUMN_FROM_REM).toBe(72)
    expect(PANE_DUO_SPLIT_MEDIA).toBe('(min-width: 1080px) and (max-width: 1200px) and (max-height: 780px)')
    const sourceCss = read('src/styles/source.css')
    const sourcePane = read('src/components/api/SourcePane.astro')
    const browserTs = read('src/lib/source-pane-browser.ts')
    expect(hasSafeDuoSplit(sourceCss, browserTs)).toBe(true)
    expect(sourcePane).toMatch(/data-pane-back\s+aria-label="Back to previous source view"/)
    expect(sourceCss).toContain('max(var(--api-header-height, 0px), var(--topnav-height, 3.25rem))')
    expect(sourceCss).toContain('env(safe-area-inset-bottom)')
    expect(hasSafeDuoSplit(sourceCss, browserTs.replaceAll('PANE_DUO_SPLIT_MEDIA', 'REMOVED'))).toBe(false)
  })

  it('reserves arrow clearance and short-landscape positioning on overflowing section bars', () => {
    const apiCss = read('src/styles/api.css')
    expect(hasSafeSectionBar(apiCss)).toBe(true)
    const broken = apiCss.replace(/(\.api-section-bar\[data-overflow\]\s*\{[^}]*)padding-inline:\s*2\.25rem;/s, '$1')
    expect(hasSafeSectionBar(broken)).toBe(false)
  })

  it('prevents duplicate header menus >= 48rem and uses a distinct sidebar-panel toggle icon', () => {
    const base = read('src/layouts/BaseLayout.astro')
    const docs = read('src/layouts/DocsLayout.astro')
    const apiRef = read('src/components/api/ApiReference.astro')
    const header = read('src/components/SiteHeader.astro')
    const navButtons = read('src/components/docs/DocumentationNavigationButtons.astro')
    expect(base).toContain('hasContext?: boolean')
    expect(base).toContain("documentationContext={hasContext || Astro.slots.has('context')}")
    expect(docs).toContain('hasContext={hasContext}')
    expect(apiRef).toContain('hasContext={Boolean(model)}')
    expect(header).toMatch(/documentationContext && 'site-header__menu--overflow'/)
    expect(hasDistinctSidebarToggle(navButtons)).toBe(true)
    expect(hasDistinctSidebarToggle(apiRef.slice(apiRef.indexOf('api-nav-toggle'), apiRef.indexOf('api-nav-toggle') + 600))).toBe(true)
    expect(hasDistinctSidebarToggle('<path d="M2 4h12M2 8h12M2 12h12" />')).toBe(false)
  })

  it('scopes the header maturity pill to port pages', () => {
    const header = read('src/components/SiteHeader.astro')
    const globalCss = read('src/styles/global.css')
    expect(header).toContain('{port && status && !isTmux && (')
    expect(globalCss).toMatch(/body:has\(\.product-notice\)\s+\.site-header\s+\.surface-current__badge\s*\{\s*display:\s*none;\s*\}/)
    expect(header.replace('{port && status && !isTmux && (', '{status && !isTmux && (')).not.toContain('{port && status && !isTmux && (')
  })

  it('names the release stage once in the header: the pill gives way to the picker\'s own badge', () => {
    expect(read('src/styles/global.css')).toMatch(/\.site-header:has\(\.surface-current__badge\) \.site-header__maturity \{ display: none; \}/)
    expect(read('src/components/docs/SurfacePicker.astro')).toContain('surface-current__badge')
  })

  it('names the product in full until the header has room for one line: badge, long name and spare room give way', () => {
    const rule = (file: string, query: string) => read(file).split(`@media (${query}) {`).slice(1).map((part) => part.split('@media')[0]).join('')
    const context = rule('src/components/docs/DocumentationContext.astro', 'max-width: 55.999rem')
    expect(context).toMatch(/\.surface-current__badge\) \{ display: none; \}/)
    expect(context).toMatch(/\.surface-current small\) \{ display: block;/)
    const picker = rule('src/components/docs/SurfacePicker.astro', 'max-width: 55.999rem')
    expect(picker).toMatch(/\.surface-name-full \{ display: none; \}\s*\.surface-name-short \{ display: inline; \}/)
    expect(rule('src/components/PagePortSwitcher.astro', 'max-width: 63.999rem')).toContain(':global(.site-header-language) .page-port-label-sizer { display: none; }')
    expect(rule('src/styles/global.css', '35rem < width < 42rem')).toMatch(/\.site-header-context-inline \.surface-picker > summary > :is\(\.surface-artwork, \.tmux-logo\) \{ display: none; \}/)
  })

  it('gives an API page its full width before its content arrives, so the column never moves', () => {
    expect(read('src/styles/api.css')).toMatch(/\.api-reference-layout \{ width: 100%; max-width: [^;]+; margin-inline: auto; \}/)
  })

  it('lines the content up with the header and the footer on a wide screen', () => {
    expect(read('src/styles/global.css')).toMatch(/\.site-header__bar \{[^}]*max-width: var\(--content-max/)
    expect(read('src/components/SiteFooter.astro')).toContain(`max-w-[${read('src/styles/tokens.css').match(/--content-max: ([\d.]+rem);/)![1]}]`)
    expect(read('src/layouts/DocsLayout.astro')).toContain('max-w-[var(--content-max)]')
    for (const [file, page] of [['api', 'api-reference-layout'], ['source', 'lm-source']]) {
      expect(read(`src/styles/${file}.css`), page).toMatch(new RegExp(`\\.${page} \\{[^}]*max-width: var\\(--content-max\\);`))
    }
  })

  it('keeps the way up on screen in every drawer, on the close button\'s row', () => {
    const css = read('src/styles/api-tree.css')
    expect(css).toMatch(/\.api-nav__head:has\(\+ \.sidebar-head\) \{\s*position: absolute;/)
    expect(css).not.toMatch(/\.sidebar-head[^{]*\{[^}]*display: none/)
  })

  it('keeps McpReplay continuation bar sticky outside the log with readable empty-terminal contrast and fold clamping', () => {
    const astro = read('src/components/mcp/McpReplay.astro')
    const css = read('src/styles/mcp-replay.css')
    expect(hasCleanMcpReplay(astro, css)).toBe(true)
    expect(hasCleanMcpReplay(astro, css.replace('color: var(--term-muted);', 'color: var(--color-muted);'))).toBe(false)
    expect(hasCleanMcpReplay(astro, css.replace('position: sticky;', 'position: static;'))).toBe(false)
  })

  it('bakes MCP tool tier badges flush into the bottom-right corner', () => {
    const protocol = read('src/components/mcp/ProtocolReference.astro')
    expect(hasBakedToolCornerBadge(protocol)).toBe(true)
    expect(hasBakedToolCornerBadge(protocol.replace('border-width: 1px 0 0 1px;', 'border-width: 1px;'))).toBe(false)
  })

  it('uses unique HeaderPicker placements, scoped SurfacePicker status IDs, and zero non-comment em dashes in install-matrix', () => {
    const header = read('src/components/SiteHeader.astro')
    const surfacePicker = read('src/components/docs/SurfacePicker.astro')
    const headerPicker = read('src/components/HeaderPicker.astro')
    expect(header).toContain('placement="bar"')
    expect(header).toContain('placement="menu"')
    expect(header).not.toContain('data-header-ext-menu')
    expect(header).not.toContain('placement="ext"')
    expect(headerPicker).toContain("placement: 'bar' | 'menu'")
    expect(surfacePicker).toContain("solutionsOnly ? `${port ?? 'tmux'}-` : ''")
    const installMatrixCode = stripComments(read('src/lib/install-matrix.ts'))
    expect(installMatrixCode).not.toContain('\u2014')
  })

  it('suppresses external-link arrows inside signatures and base chips with sufficient specificity and scopes product hero font-size-adjust', () => {
    const apiCss = read('src/styles/api.css')
    const hero = read('src/components/DocumentationHero.astro')
    expect(hasHighSpecSignatureArrowSuppression(apiCss)).toBe(true)
    expect(hasHighSpecSignatureArrowSuppression(apiCss.replace('html :is(.api-bases, .gp-sphinx-api-signature)', '.api-bases'))).toBe(false)
    expect(hasScopedProductHeroFontAdjust(hero)).toBe(true)
    expect(hasScopedProductHeroFontAdjust(hero.replace('.port-hero--product {', '.port-hero--product { font-size-adjust: ch-width 0.5;'))).toBe(false)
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

  it('slots What it does into CoreShowcase and styles slotted h2 headings explicitly inside not-prose', () => {
    const coreHome = read('src/components/CoreHome.astro')
    const coreShowcase = read('src/components/CoreShowcase.astro')
    expect(coreHome).toMatch(/<CoreShowcase port=\{port\}>\s*<h2 id="what-it-does" slot="heading">What it does<\/h2>\s*<\/CoreShowcase>/)
    expect(coreShowcase).toMatch(/\.core-showcase__head > :global\(h2\)\s*\{[^}]*font-size:\s*1\.5rem;/s)
    expect(coreShowcase).toContain('.core-showcase__head > :global(:is(.landing-task, h2)) { flex: none; }')
  })

  it('keeps player scrubber, step beads, active line wash, and changed tmux panes on neutral base colors', () => {
    const tokensCss = read('src/styles/tokens.css')
    const mcpReplayCss = read('src/styles/mcp-replay.css')
    const corePlayerCss = read('src/styles/core-player.css')
    expect(tokensCss).toMatch(/:root\s*\{[^}]*--player-accent:\s*var\(--text-color\);/s)
    expect(tokensCss).toMatch(/html\[data-theme-mode="dark"\]\s*\{[^}]*--player-accent:\s*var\(--text-color\);/s)
    expect(tokensCss).not.toMatch(/--player-accent:\s*var\(--(?:brand-solid|color-link)/)
    expect(mcpReplayCss).toMatch(/\.mcp-tile__pane\.is-changed\s*\{[^}]*var\(--term-text\)/s)
    expect(mcpReplayCss).not.toContain('var(--color-accent)')
    expect(corePlayerCss).toMatch(/\.ec-line\.is-current\s*\{[^}]*var\(--text-color\)/s)
  })

  it('adopts prototype API sidebar surface, bare monospace counts, monospace symbols, soft tinted marks, and icon Tools trigger', () => {
    const apiTreeAstro = read('src/components/api/ApiTree.astro')
    const apiTreeCss = read('src/styles/api-tree.css')
    const kindMarksCss = read('src/styles/kind-marks.css')
    expect(apiTreeAstro).toMatch(/<summary title="Sidebar tools" aria-label="Sidebar tools">[\s\S]*?fill="var\(--api-tools-bg\)"[\s\S]*?<\/summary>/)
    expect(apiTreeAstro).not.toMatch(/<span class="sr-only">Tools<\/span>/)
    expect(apiTreeCss).toMatch(/\.api-nav-column\s*\{[^}]*background:\s*var\(--surface-subtle\);/s)
    expect(apiTreeCss).toMatch(/\.api-nav__count\s*\{[^}]*background:\s*transparent;[^}]*font-family:\s*var\(--font-mono/s)
    expect(apiTreeCss).toMatch(/\.api-nav__leaf\[data-api-kind\] > \.api-nav__label\s*\{[^}]*font-family:\s*var\(--font-mono/s)
    expect(apiTreeCss).toMatch(/\.api-nav__item:not\(\[data-api-kind\]\) > \.api-nav__row > \.api-nav__label\s*\{\s*font-weight:\s*600;/)
    expect(apiTreeCss).toMatch(/\.api-nav__layouts \[aria-checked='true'\] \.api-nav__choice::before\s*\{[^}]*var\(--surface-elevated\)/s)
    expect(apiTreeCss).toMatch(/\.api-nav__close\s*\{\s*width:\s*var\(--touch-target\);\s*height:\s*var\(--touch-target\);/)
    expect(apiTreeCss).toContain('env(safe-area-inset-top)')
    expect(kindMarksCss).not.toMatch(/:is\(\.api-nav,\s*\.api-member-list/)
  })

  it('keeps active section bar tab neutral without stale port-accent override', () => {
    const apiCss = read('src/styles/api.css')
    expect(apiCss).toMatch(/\.api-section-links a\[aria-current='location'\],\s*\.api-section-links a\[aria-current='true'\]\s*\{[^}]*background:\s*var\(--selection-bg\);[^}]*color:\s*var\(--text-color\);/s)
    expect(apiCss).not.toMatch(/\.api-section-links a\[aria-current="location"\]\s*\{\s*color:\s*var\(--color-link\);/s)
  })

  it('merges DocumentationContext into SiteHeader on A-Z symbol index and tmux catalog', () => {
    const symbols = read('src/pages/reference/symbols/[letter].astro')
    const catalog = read('src/components/tmux/Catalog.astro')
    for (const [name, src] of [['symbols/[letter].astro', symbols], ['Catalog.astro', catalog]] as const) {
      expect(src, name).not.toContain('slot="context"')
      expect(src, name).toContain('site-header-context-inline')
      expect(src, name).toContain('hasContext')
    }
  })

  it('suppresses double native select carets and matches height on AgentPrompt select', () => {
    const prompt = read('src/components/widgets/AgentPrompt.astro')
    expect(prompt).toMatch(/\.lm-agent-prompt__select\s*\{[^}]*appearance:\s*none;[^}]*min-height:\s*2\.25rem;/s)
    expect(prompt).toMatch(/\.lm-agent-prompt__select::picker-icon\s*\{\s*display:\s*none;\s*\}/s)
    expect(prompt).toMatch(/<RerollButton size="lg"/)
  })

  it('expands folded API sidebar members inline at the same level with Show fewer', () => {
    const treeTs = read('src/components/api/api-tree.ts')
    const treeCss = read('src/styles/api-tree.css')
    expect(treeTs).toContain('async function expandMore(')
    expect(treeTs).toContain('function collapseMore(')
    expect(treeTs).toContain("row.append(label('Show fewer'))")
    expect(treeTs).toContain('Could not load the remaining members. Try again.')
    expect(treeTs).toMatch(/case ' ':[\s\S]*?expandMore\(nav, item\)/)
    expect(treeTs).toMatch(/if \(item\.dataset\.lazy\?\.startsWith\('more:'\)\) continue/)
    expect(treeCss).toMatch(/\[data-lazy\^='more:'\], \[data-more-collapse\]\) > \.api-nav__row \{[^}]*cursor:\s*pointer;/)
  })

  it('expands CorePlayer code height when stacked preview is hidden and collapses inactive showcase panels', () => {
    const corePlayerCss = read('src/styles/core-player.css')
    const coreShowcase = read('src/components/CoreShowcase.astro')
    const corePlayer = read('src/components/core/CorePlayer.astro')
    expect(corePlayerCss).toMatch(/@container core-player \(width >= 36rem\) and \(width < 48rem\)[\s\S]*?clamp\(25rem,\s*calc\(100dvh - 19rem\),\s*34rem\)/)
    expect(coreShowcase).toMatch(/\.core-showcase__panel\s*\{[^}]*height:\s*0;\s*overflow:\s*hidden;\s*pointer-events:\s*none;/s)
    expect(coreShowcase).toContain('min(calc(34rem - var(--home-toolbar-row, 0rem)), clamp(20.5rem, calc(100dvh - 26rem), 29.5rem))')
    expect(corePlayer).toContain("document.documentElement.toggleAttribute('data-core-preview', hidden)")
    expect(corePlayer).toContain("pre.toggleAttribute('data-later-lines'")
    expect(corePlayerCss).toContain('.frame:has(> pre[data-later-lines])::after')
    expect(corePlayerCss).not.toContain('.core-hang:has(+ pre[data-later-lines])')
  })

  it('neutralizes remaining port-accent selections across TOC, workspace, search, home pills, installers, and prose inline code', () => {
    const toc = read('src/components/TableOfContents/TableOfContentsList.astro')
    const wsShowcase = read('src/styles/workspace-showcase.css')
    const wsPicker = read('src/styles/workspace-picker.css')
    const panels = read('src/styles/panels.css')
    const globalCss = read('src/styles/global.css')
    const homePort = read('src/components/landing/HomePort.astro')
    const search = read('src/components/SearchPanel.astro')
    const pkgInstall = read('src/components/widgets/package-install.css')
    const mcpInstall = read('src/components/widgets/mcp-install.css')
    expect(toc).toMatch(/\.isMobile a\[aria-current='true'\][\s\S]*?color:\s*var\(--text-color\);/)
    expect(toc).not.toContain('var(--theme-primary)')
    expect(wsShowcase).not.toContain('var(--theme-primary')
    expect(wsPicker).not.toContain('var(--theme-primary')
    expect(panels).not.toContain('var(--theme-primary')
    expect(globalCss).toMatch(/\.topnav-chip\[aria-current='page'\]\s*\{[^}]*color:\s*var\(--text-color\);/s)
    expect(globalCss).toMatch(/\.prose code:not\(pre code\)\s*\{[^}]*text-\[var\(--text-color\)\]/s)
    expect(homePort).toMatch(/\.home-lang-pill\[aria-pressed='true'\]\s*\{[^}]*background:\s*var\(--selection-bg\);/s)
    expect(search).toMatch(/\.search-panel__seg button\[aria-pressed='true'\]\s*\{[^}]*background:\s*var\(--surface-elevated\);/s)
    expect(pkgInstall).not.toMatch(/--lm-pkg-install-accent:\s*var\(--(?:brand-solid|color-link)/)
    expect(mcpInstall).not.toMatch(/--lm-mcp-install-accent:\s*var\(--(?:brand-solid|color-link)/)
  })

  it('suppresses external-link arrows inside parameter and JSON Schema signatures', () => {
    const apiCss = read('src/styles/api.css')
    expect(apiCss).toMatch(/html :is\(\.api-parameter-signature, \.api-type, \.mcp-schema-type, \.mcp-parameters\) a\[data-external-link\]:not\(\[data-external-link-icon\]\)::after\s*\{\s*content:\s*none;\s*display:\s*none;\s*\}/)
  })

  it('uses semantic tokens without literal rgb/rgba shadows in aside.css and PageActions.astro', () => {
    const asideCss = read('src/styles/aside.css')
    const pageActions = read('src/components/PageActions.astro')
    expect(asideCss).toContain('--lm-aside-bg: var(--st-info-bg);')
    expect(asideCss).toContain('--lm-aside-bg: var(--st-warn-bg);')
    expect(asideCss).not.toMatch(/rgba?\(/)
    expect(pageActions).toContain('box-shadow: var(--shadow-md);')
    expect(pageActions).not.toMatch(/rgba?\(/)
  })

  it('clears stale expandMore error messages on retry and says entries for bucket errors', () => {
    const treeTs = read('src/components/api/api-tree.ts')
    expect(treeTs).toContain("if (status?.textContent?.startsWith('Could not load')) status.textContent = ''")
    expect(treeTs).toContain("'Could not load the remaining entries. Try again.'")
  })

  it('keeps light-mode aside titles and icons on semantic fg ink for WCAG contrast', () => {
    const asideCss = read('src/styles/aside.css')
    expect(asideCss).toContain('--lm-aside-title: var(--lm-aside-fg);')
    expect(asideCss).not.toContain('--lm-aside-title: var(--lm-aside-color);')
    expect(asideCss).toMatch(/\.lm-aside__icon--inline\s*\{\s*color:\s*var\(--lm-aside-fg\);/)
    expect(asideCss).toMatch(/\.lm-aside__icon--solid\s*\{[^}]*background:\s*var\(--lm-aside-fg\);/s)
  })

  it('avoids contradictory oneOf no-arguments text and duplicate empty copy in ProtocolReference', () => {
    const proto = read('src/components/mcp/ProtocolReference.astro')
    expect(proto).toContain('const hasCompositeInput = Boolean(schema && (schema.oneOf?.length || schema.anyOf?.length || schema.allOf?.length))')
    expect(proto).toContain('{fields.length === 0 && !hasCompositeInput && <p>No named arguments.</p>}')
    expect(proto).not.toContain('{!entries.length && <p class="mt-6">')
  })

  it('keeps SearchPanel fold border contrast, mobile segment sizing, and coarse touch targets', () => {
    const search = read('src/components/SearchPanel.astro')
    expect(search).toMatch(/\.search-panel__fold-summary\s*\{[^}]*border:\s*1px solid var\(--control-border\);/s)
    expect(search).toMatch(/@media \(pointer: coarse\), \(width < 30rem\)\s*\{\s*\.search-panel__seg button\s*\{\s*min-height:\s*var\(--touch-target\);/)
    expect(search).toMatch(/@media \(max-width: 29\.999rem\)\s*\{\s*\.search-panel__seg button\s*\{/)
  })

  it('removes literal rgb() and port-accent from AgentPrompt and aligns TaskPicker select styling', () => {
    const agent = read('src/components/widgets/AgentPrompt.astro')
    const taskPicker = read('src/components/widgets/TaskPicker.astro')
    expect(agent).not.toMatch(/rgba?\(/)
    expect(agent).toContain('--lm-agent-prompt-accent: var(--st-ok-fg);')
    expect(taskPicker).toMatch(/\.task-native select\s*\{[^}]*border:\s*1px solid var\(--control-border\);[^}]*border-radius:\s*var\(--radius-sm,\s*6px\);[^}]*var\(--select-caret-svg\)/s)
    expect(taskPicker).toContain('.task-native select::picker-icon { display: none; }')
  })

  it('neutralizes active code tabs and hides collapsed TOC sublists from Tab order', () => {
    const codeTabs = read('src/components/CodeTabs.astro')
    const toc = read('src/components/TableOfContents/TableOfContentsList.astro')
    expect(codeTabs).toMatch(/\.code-tab\[aria-selected='true'\]\s*\{[^}]*color:\s*var\(--text-color\);/s)
    expect(toc).toMatch(/class="toc-chevron"[\s\S]*?aria-hidden="true"/)
    expect(toc).toMatch(/li\[data-has-children="true"\] > ul\s*\{[^}]*visibility:\s*hidden;/s)
    expect(toc).toMatch(/li\[data-has-children="true"\]:focus-within > ul/)
  })

  it('covers MCP tier filter and API section bar in forced-colors mode, adds port search breadcrumb, and discloses extra PageEnd items', () => {
    const a11y = read('src/styles/a11y-print.css')
    const searchPage = read('src/pages/search.astro')
    const pageEnd = read('src/components/docs/PageEnd.astro')
    expect(a11y).toContain('.mcp-tier-filter__option:has(:checked) span,')
    expect(a11y).toContain("[data-api-section-link][aria-current='location'],")
    expect(searchPage).toContain('portHomeUrl(port, version)')
    expect(pageEnd).toContain('<details class="page-end__more">')
    expect(pageEnd).toContain('+{group.items.length - 4} more')
  })

  it('adds scroll-fade cue on overflowing CorePlayer side pane and removes footer opacity dimming', () => {
    const corePlayerCss = read('src/styles/core-player.css')
    const corePlayer = read('src/components/core/CorePlayer.astro')
    const footer = read('src/components/SiteFooter.astro')
    expect(corePlayerCss).toContain('.home-example-stage > .core-player__side[data-side-more] > .core-player__results')
    expect(corePlayerCss).toMatch(/@media \(forced-colors: active\)[\s\S]*?\.home-example-stage > \.core-player__side\[data-side-more\] > \.core-player__results[\s\S]*?mask-image:\s*none;/)
    expect(corePlayerCss).not.toMatch(/\.home-example-stage > \.core-player__side\[data-side-more\]\s*\{[^}]*mask-image/)
    expect(corePlayer).toContain("side.toggleAttribute('data-side-more'")
    expect(corePlayer).toContain("side.querySelectorAll('.core-player__tmux, .core-player__results')")
    expect(footer).not.toContain("'opacity-80'")
    expect(footer).toContain('text-[var(--color-foreground-muted)]')
  })

  it('links replay tooltip with aria-describedby, keeps it hoverable, and dismisses on Escape', () => {
    const replay = read('src/lib/replay-player.ts')
    const replayCss = read('src/styles/mcp-replay.css')
    const corePlayerCss = read('src/styles/core-player.css')
    expect(replay).toContain("track.setAttribute('aria-describedby', tip.id)")
    expect(replay).toContain("track?.removeAttribute('aria-describedby')")
    expect(replay).toContain("if (target === track && event.key !== 'Escape') showTip(step)")
    expect(replayCss).not.toMatch(/\.mcp-replay__tip\s*\{[^}]*pointer-events:\s*none/)
    expect(corePlayerCss).toMatch(/@container core-player \(width < 48rem\)[\s\S]*?\.mcp-replay__tip\s*\{[^}]*top:\s*calc\(100% \+ 0\.25rem\)/)
  })

  it('gives SourcePane dialog semantics on overlay, loading state, focus fallback, and rAF code-frame resize sync', () => {
    const sourcePane = read('src/components/api/SourcePane.astro')
    const sourceBrowser = read('src/lib/source-pane-browser.ts')
    const codeFrame = read('src/plugins/ec-code-frame.mjs')
    expect(sourcePane).toContain('id="lm-source-pane"')
    expect(sourceBrowser).toContain("trigger.setAttribute('aria-controls', pane.id)")
    expect(sourceBrowser).toContain("pane.setAttribute('aria-modal', 'true')")
    expect(sourceBrowser).toContain("loading.setAttribute('data-pane-loading', '')")
    expect(sourceBrowser).toContain("announce('The source did not load.')")
    expect(sourceBrowser).toContain("body.removeAttribute('aria-busy')")
    expect(codeFrame).toContain('requestAnimationFrame(() => {')
  })

  it('keeps API hub counts aligned, collapsible ARIA truthful, PageEnd list roles and Show less, and Workspace format synced', () => {
    const apiRef = read('src/components/api/ApiReference.astro')
    const memberList = read('src/components/api/ApiMemberList.astro')
    const pageEnd = read('src/components/docs/PageEnd.astro')
    const proto = read('src/components/mcp/ProtocolReference.astro')
    const wsPicker = read('src/lib/workspace-picker.ts')
    expect(apiRef).toContain('const coreSymbolsOf = (m: ApiModel)')
    expect(apiRef).toContain("core.filter((s) => s.doc?.summary).length")
    expect(memberList).toContain("aria-expanded={startCollapsed ? 'false' : 'true'}")
    expect(pageEnd).toContain('role="list"')
    expect(pageEnd).toContain('role="listitem"')
    expect(pageEnd).toContain('Show less')
    expect(pageEnd).not.toContain('flex-direction: column-reverse')
    expect(proto).toContain('compositeSummary')
    expect(wsPicker).toContain('input.ws-config__radio')
  })

  it('wraps CommandSupport table, uses US/WRITING.md copy, scopes call-graph markers, and stabilizes api-section-bar', () => {
    const cmdSupport = read('src/components/tmux/CommandSupport.astro')
    const tmuxUsage = read('src/components/tmux/TmuxUsage.astro')
    const apiTree = read('src/lib/api-tree.ts')
    const symbolMd = read('src/lib/symbol-markdown.ts')
    const demoSearch = read('src/pages/demo/widgets/search.astro')
    const rel = read('src/components/api/ApiRelationships.astro')
    const behavior = read('src/components/api/BehaviorFacts.astro')
    const apiCss = read('src/styles/api.css')
    expect(cmdSupport).toContain('class="command-support-wrap"')
    expect(tmuxUsage).toContain('>Programming language</th>')
    expect(apiTree).not.toContain('${label} — ${child.label}')
    expect(symbolMd).not.toContain(' — ${path.edges')
    expect(demoSearch).not.toContain('</code> — {note}')
    expect(rel).toContain('let graphSeq = 0')
    expect(rel).toContain('const arrowId = `cg-arrow-${++graphSeq}`')
    expect(behavior).toContain('Behavior of ${symbol.name}')
    expect(apiCss).toMatch(/\.api-section-bar\s*\{[^}]*position:\s*relative;/)
  })

  it('uses accurate port import statements, resets graph arrowheads, and joins allOf with &', () => {
    const apiRef = read('src/components/api/ApiReference.astro')
    const portImports = read('src/lib/port-imports.ts')
    const rel = read('src/components/api/ApiRelationships.astro')
    const proto = read('src/components/mcp/ProtocolReference.astro')
    expect(apiRef).toContain("from '../../lib/port-imports'")
    expect(portImports).toContain('github.com/libtmux/libtmux-go/tmux')
    expect(portImports).toContain('io.github.libtmux.')
    expect(portImports).toContain("qname.includes('._internal.')")
    expect(rel).toContain("e.setAttribute('marker-end', `url(#${arrowId})`)")
    expect(proto).toContain("const compositeJoin = schema?.allOf?.length")
  })

  it('unifies AgentPrompt sibling control surfaces, MCP tier border/link styles, PageEnd disclosure chevron, and SearchPanel touch targets', () => {
    const agent = read('src/components/widgets/AgentPrompt.astro')
    const taskPicker = read('src/components/widgets/TaskPicker.astro')
    const proto = read('src/components/mcp/ProtocolReference.astro')
    const pageEnd = read('src/components/docs/PageEnd.astro')
    const search = read('src/components/SearchPanel.astro')
    const sourceCss = read('src/styles/source.css')
    expect(agent).toMatch(/\.lm-agent-prompt \.task-picker \.doc-picker > summary\s*\{[^}]*background:\s*var\(--surface-subtle\);/s)
    expect(agent).not.toMatch(/\.lm-agent-prompt \.lm-reroll\s*\{[^}]*background:\s*var\(--surface-subtle\);/s)
    expect(agent).toMatch(/\.lm-agent-prompt__select\s*\{[^}]*background:\s*var\(--surface-subtle\)/s)
    expect(taskPicker).toMatch(/\.task-native select\s*\{[^}]*background:\s*var\(--surface-subtle\)/s)
    expect(proto).toMatch(/\.mcp-tier-filter__option span\s*\{[^}]*border:\s*1px solid var\(--control-border\);/s)
    expect(proto).toMatch(/\.api-reference-content > p a,\s*\.api-reference-content > details p a\s*\{[^}]*color:\s*var\(--color-link\);[^}]*text-decoration:\s*underline;/s)
    expect(pageEnd).toContain('class="page-end__more-chevron"')
    expect(search).toContain('@media (pointer: coarse), (width < 30rem)')
    expect(search).not.toContain('@media (max-width: 22rem)')
    expect(sourceCss).toContain('.lm-pane__head [data-pane-back] { min-height: var(--touch-target); }')
  })

  it('keeps the header maturity pill quiet and hover borders neutral across cards and controls', () => {
    const header = read('src/components/SiteHeader.astro')
    const globalCss = read('src/styles/global.css')
    const apiRef = read('src/components/api/ApiReference.astro')
    const docCard = read('src/components/DocCard.astro')
    const pageEnd = read('src/components/docs/PageEnd.astro')
    const apiRel = read('src/components/api/ApiRelationships.astro')
    const reroll = read('src/components/RerollButton.astro')
    expect(header).not.toContain('site-header__maturity-dot')
    expect(globalCss).toMatch(/\.site-header__maturity\s*\{[^}]*border:\s*1px solid var\(--border-subtle\);[^}]*background:\s*var\(--surface-subtle\);[^}]*color:\s*var\(--color-foreground-muted\);/s)
    expect(globalCss).not.toMatch(/\.site-header__maturity\s*\{[^}]*--st-warn-/s)
    expect(apiRef).not.toContain('hover:border-[var(--brand-border)]')
    expect(docCard).not.toContain('--brand-border')
    expect(pageEnd).not.toMatch(/:hover[^}]*border-color:\s*var\(--color-link\)/)
    expect(apiRel).not.toMatch(/\.api-call-network__side li a:hover\s*\{[^}]*--brand-border/)
    expect(reroll).toContain('var(--lm-reroll-from)')
    expect(reroll).toContain('var(--lm-reroll-to)')
    // The owner's dice is the emoji, as in social-embed; a drawn outline has replaced it once.
    expect(reroll).toContain('<span class="lm-reroll__die" aria-hidden="true">🎲</span>')
    expect(reroll).not.toContain('<svg')
    expect(readFileSync(new URL('../../.github/DESIGN.md', import.meta.url), 'utf8')).toContain('## Reroll button')
  })

  it('keeps focus rings neutral and scopes the scheme switcher focus ring to :focus-visible', () => {
    const globalCss = read('src/styles/global.css')
    expect(globalCss).toContain('--focus-ring-color: var(--text-secondary);')
    expect(globalCss).not.toContain('--focus-ring-color: var(--theme-primary);')
    expect(globalCss).toContain('--input-focus-border: var(--text-secondary);')
    expect(globalCss).toContain('.scheme-switch__option:has(:focus-visible)')
    expect(globalCss).not.toContain('.scheme-switch__option:focus-within')
  })

  it('centers icon-only header controls, isolates coarse-pointer hit targets, preserves nowrap scoping, and neutralizes widget hue', () => {
    const globalCss = read('src/styles/global.css')
    const header = read('src/components/SiteHeader.astro')
    const homePage = read('src/pages/index.astro')
    const apiRel = read('src/components/api/ApiRelationships.astro')
    const docCard = read('src/components/DocCard.astro')
    expect(globalCss).toMatch(/@media \(max-width: 69\.999rem\)\s*\{\s*\.site-header__search-label\s*\{\s*display:\s*none;\s*\}\s*\.site-header__search\s*\{\s*width:\s*2rem;\s*padding:\s*0;\s*gap:\s*0;\s*justify-content:\s*center;\s*\}/s)
    expect(globalCss).toMatch(/@media \(max-width: 79\.999rem\)\s*\{\s*\.site-header__menu-label\s*\{\s*display:\s*none;\s*\}\s*\.site-header__menu-button\s*\{\s*width:\s*2rem;\s*padding:\s*0;\s*gap:\s*0;\s*justify-content:\s*center;\s*\}/s)
    expect(globalCss).toMatch(/@media \(max-width: 79\.999rem\)\s*\{\s*\.site-header__destinations\s*:is\([^)]*\)\s*\{\s*display:\s*none;\s*\}\s*\.site-header__destinations \.header-link\s*\{\s*width:\s*2rem;\s*padding:\s*0;\s*gap:\s*0;\s*justify-content:\s*center;\s*\}/s)
    expect(globalCss).toMatch(/@media \(pointer: coarse\)\s*\{\s*\.site-header__destinations\s*\{\s*gap:\s*10px;\s*margin-right:\s*0;\s*\}\s*\.site-header__destinations \.header-link\s*\{\s*min-width:\s*2\.25rem;\s*\}/s)
    expect(globalCss).toContain('.site-header :is(.site-header__search, .scheme-cycle, .site-header__menu-button, .header-link, .header-picker > summary)::before,')
    expect(globalCss).toContain('@media (max-width: 40rem), (pointer: coarse) {')
    expect(globalCss).toMatch(/@media \(width > 35rem\)\s*\{\s*\.site-header__bar:has\(\.site-header-context-inline\)\s*\{\s*flex-wrap:\s*nowrap;\s*\}/s)
    expect(globalCss).not.toMatch(/@media \(width > 35rem\)\s*\{\s*\.site-header__bar\s*\{\s*flex-wrap:\s*nowrap;\s*\}/s)
    expect(globalCss).toContain('.site-header__bar:has(.site-header-context-inline) .site-header-language { flex: 0 1 auto; min-width: 0; max-width: 100%; }')
    expect(globalCss).toContain('.site-header-context-inline { flex: 0 1 auto; min-width: 0; max-width: 100%; }')
    expect(globalCss).toMatch(/\.site-header \.header-link \.registry-icon--pypi\s*\{[^}]*width:\s*1\.125rem;\s*height:\s*1\.125rem;\s*object-fit:\s*contain;/s)
    expect(header).toContain('aria-label="Menu: more navigation"')
    expect(homePage).not.toContain('--brand-border')
    expect(apiRel).not.toMatch(/--brand-(?:border|soft|color)/)
    expect(apiRel).toMatch(/\.api-call-network__edge\.is-lit\)\s*\{\s*stroke:\s*var\(--text-color\);/)
    expect(apiRel).toMatch(/\.api-call-network__marker\.is-lit\)\s*\{\s*fill:\s*var\(--text-color\);/)
    expect(docCard).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.doc-card\s*\{\s*transition:\s*none;\s*\}/s)
  })

  it('starts every left column at the same edges, under the header and in both drawers', () => {
    const layout = read('src/layouts/DocsLayout.astro')
    const tree = read('src/styles/api-tree.css')
    const head = read('src/components/docs/SidebarHead.astro')
    // A product's API pages share the guide shell: its gutter would push their column in from the header's edge.
    expect(layout).toMatch(/@media \(min-width: 56rem\) \{[^{}]*\.docs-reference-navigation \{[^}]*padding-inline-start: 0;/)
    // The guide column pins where it starts, .5rem under the header, as `.api-nav` does with its own padding.
    expect(layout).toContain('class="sticky top-[calc(var(--topnav-height)+.5rem)]')
    expect(tree).toMatch(/\.api-nav \{\s*position: sticky;[^}]*--api-nav-gutter: 0\.75rem;\s*padding: 0\.5rem var\(--api-nav-gutter\) 1\.5rem;/)
    // Both drawers draw the row 2rem tall; a finger gets its room from the hit areas, not from a taller row.
    expect(head).not.toContain('min-height: var(--touch-target)')
    expect(tree).toMatch(/\.api-nav__head:has\(\+ \.sidebar-head\) \.api-nav__close \{ position: relative; width: 2rem; height: 2rem; \}/)
  })

  it('sizes a header language icon in one rule, so the order of the built stylesheets cannot change it', () => {
    const size = 'width: var(--home-launcher-icon-size, 1.5rem); height: var(--home-launcher-icon-size, 1.5rem);'
    expect(read('src/components/PagePortSwitcher.astro')).toContain(`.page-port-icon > img { ${size}`)
    // A second rule of the same weight in the launcher's sheet won on the local server and lost in the published build.
    expect(read('src/components/HomeLauncher.astro')).not.toContain('.page-port-icon > img')
  })
})
