import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { palettes } from '../src/lib/branding'

const read = (name: string) => readFileSync(new URL(`../src/styles/${name}`, import.meta.url), 'utf8')
const tokensCss = read('tokens.css')

type Rgb = [number, number, number]

const hex = (value: string): Rgb => {
  const [r, g, b] = [1, 3, 5].map((index) => Number.parseInt(value.slice(index, index + 2), 16))
  return [r!, g!, b!]
}
const channel = (value: number) => {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}
const luminance = ([r, g, b]: Rgb) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
/** WCAG contrast ratio of two colours. */
const ratio = (a: Rgb, b: Rgb) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (high! + 0.05) / (low! + 0.05)
}
/** `share` of `over` painted on `under`: what `color-mix(in oklab, over, transparent)` over a ground paints. */
const tint = (over: Rgb, share: number, under: Rgb): Rgb =>
  over.map((value, index) => Math.round(share * value + (1 - share) * under[index]!)) as Rgb

/** An `oklch(L C h)` colour as 8-bit sRGB, clipped to the gamut. */
const oklch = (value: string): Rgb => {
  const [l, c, h] = /oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/.exec(value)!.slice(1).map(Number) as [number, number, number]
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const [lp, mp, sp] = [l + 0.3963377774 * a + 0.2158037573 * b, l - 0.1055613458 * a - 0.0638541728 * b, l - 0.0894841775 * a - 1.291485548 * b].map((x) => x ** 3) as Rgb
  const linear = [4.0767416621 * lp - 3.3077115913 * mp + 0.2309699292 * sp,
    -1.2684380046 * lp + 2.6097574011 * mp - 0.3413193965 * sp,
    -0.0041960863 * lp - 0.7034186147 * mp + 1.707614701 * sp]
  return linear.map((x) => {
    const encoded = x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(x, 0) ** (1 / 2.4) - 0.055
    return Math.round(Math.min(1, Math.max(0, encoded)) * 255)
  }) as Rgb
}

/** The declarations of every rule whose selector is `selector`, by property. */
const rule = (css: string, selector: string): Record<string, string> => {
  const found: Record<string, string> = {}
  for (let start = css.indexOf(`${selector} {`); start > -1; start = css.indexOf(`${selector} {`, start + 1)) {
    const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('\n}', start))
    for (const [, name, value] of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) found[name!] = value!.trim()
  }
  expect(Object.keys(found), selector).not.toHaveLength(0)
  return found
}

const LIGHT = rule(tokensCss, '\n:root')
const DARK = rule(tokensCss, '\nhtml[data-theme-mode="dark"]')
const FALLBACK = rule(tokensCss.slice(tokensCss.indexOf('@media (prefers-color-scheme: dark)')), '  html:not([data-theme-mode]):not([data-theme="light"])')

/** The design system's values for the tokens this stylesheet declares: [light, dark]. */
const THEMED: Record<string, [string, string]> = {
  'control-border': ['#808998', '#5a6575'],
  scrim: ['rgba(16, 20, 28, 0.38)', 'rgba(2, 4, 8, 0.72)'],
  'diff-bg': ['#fef3c7', 'rgba(245, 158, 11, 0.18)'],
  'aside-note-ink': ['oklch(0.47 0.15 250)', 'oklch(0.82 0.09 250)'],
  'aside-tip-ink': ['oklch(0.46 0.12 130)', 'oklch(0.84 0.11 125)'],
  'aside-caution-ink': ['oklch(0.48 0.12 70)', 'oklch(0.85 0.12 85)'],
  'aside-danger-ink': ['oklch(0.48 0.16 20)', 'oklch(0.82 0.1 15)'],
  'mod-async-fg': ['#5b21b6', '#c4b5fd'],
  'mod-async-border': ['#c4b5fd', 'rgba(167, 139, 250, 0.40)'],
  'mod-abstract-fg': ['#4338ca', '#a5b4fc'],
  'mod-abstract-border': ['#a5b4fc', 'rgba(129, 140, 248, 0.40)'],
  'mod-classmethod-fg': ['#92400e', '#fcd34d'],
  'mod-classmethod-border': ['#fcd34d', 'rgba(251, 191, 36, 0.40)'],
  'mod-final-fg': ['#166534', '#86efac'],
  'mod-final-border': ['#86efac', 'rgba(74, 222, 128, 0.38)'],
  'mod-default-fg': ['#434c59', '#b4bfd0'],
  'mod-default-border': ['rgba(22, 26, 32, 0.22)', 'rgba(255, 255, 255, 0.22)'],
  'syntax-bg': ['#f4f2ec', '#05080c'],
  'syntax-fg': ['#161a20', '#eef2f7'],
  'syntax-keyword': ['#b91c1c', '#ff7b72'],
  'syntax-string': ['#025b8c', '#a5d6ff'],
  'syntax-comment': ['#556072', '#8290a6'],
  'syntax-function': ['#6d28d9', '#d2a8ff'],
  'syntax-constant': ['#1d4ed8', '#79c0ff'],
  'syntax-variable': ['#8f3f06', '#f2cc60'],
  'json-key': ['#1d4ed8', '#79c0ff'],
  'json-string': ['#0369a1', '#a5d6ff'],
  'json-number': ['#b45309', '#f2cc60'],
  'yaml-key': ['#15803d', '#7ee787'],
  'tmux-usage-tmux': ['#6d28d9', '#d2a8ff'],
  'tmux-usage-command': ['#15803d', '#7ee787'],
  'tmux-usage-flag': ['#5b21b6', '#67e8f9'],
  'tmux-usage-param': ['#92400e', '#f2cc60'],
  'tmux-usage-bracket': ['#556072', '#b4bfd0'],
  'current-row-bg': ['color-mix(in srgb, var(--text-color) 7%, transparent)', 'color-mix(in srgb, var(--text-color) 10%, transparent)'],
}
const HUES: Record<string, string> = {
  'aside-note': 'oklch(0.65 0.15 250)',
  'aside-tip': 'oklch(0.73 0.13 120)',
  'aside-caution': 'oklch(0.72 0.15 80)',
  'aside-danger': 'oklch(0.68 0.14 10)',
}
const FIXED: Record<string, string> = {
  'space-1': '4px', 'space-2': '8px', 'space-3': '12px', 'space-4': '16px', 'space-5': '20px', 'space-6': '24px', 'space-8': '32px', 'space-12': '48px',
  'radius-xs': '4px', 'topnav-height': '52px', 'context-height': '0px', 'sidebar-width': '16rem', 'outline-width': '13.5rem', 'content-max': '92.5rem', 'pane-width': '34rem',
  'measure-prose': '72ch', 'measure-reference': '100ch', 'code-columns-example': '80', 'code-columns-api': '60',
  'control-sm': '2rem', 'control-md': '2.5rem', 'control-lg': '3.5rem', 'touch-target': '2.75rem', 'row-compact': '1.75rem', 'row-default': '2.125rem',
  'kind-mark': '1.25rem', 'list-budget': '28rem', 'opacity-deprecated': '0.7',
  'z-context': '35', 'z-topnav': '40', 'z-drawer': '50', 'z-pane': '55', 'z-dialog': '60',
  'logo-primary': 'var(--brand-color)', 'logo-base': '#231f20',
  'bp-phone': '30rem', 'bp-tablet': '48rem', 'bp-nav': '64rem', 'bp-outline': '80rem',
}

describe('design tokens', () => {
  it('declares each themed token with the design system value in light, dark and the no-script dark fallback', () => {
    for (const [name, [light, dark]] of Object.entries(THEMED)) {
      expect(LIGHT[`--${name}`], `light ${name}`).toBe(light)
      expect(DARK[`--${name}`], `dark ${name}`).toBe(dark)
      expect(FALLBACK[`--${name}`], `fallback ${name}`).toBe(dark)
    }
    for (const [name, value] of Object.entries(HUES)) expect(LIGHT[`--${name}`], name).toBe(value)
  })

  it('declares each size, spacing, measure, layer and breakpoint token once, in both themes alike', () => {
    for (const [name, value] of Object.entries(FIXED)) expect(LIGHT[`--${name}`], name).toBe(value)
    expect(DARK['--space-1']).toBeUndefined()
  })

  it('points the form and button variables at the tokens instead of restating their values', () => {
    const global = read('global.css')
    expect(global).toContain('--input-border: var(--control-border);')
    expect(global).toContain('--button-height-sm: var(--control-sm);')
    expect(global).not.toMatch(/--input-border:\s*oklch/)
  })
})

/** The pairs a change in this slice paints, over every port's palette and both themes. */
describe('contrast of the shared chrome', () => {
  const modes = ['light', 'dark'] as const
  const grounds = (palette: (typeof palettes)[keyof typeof palettes], mode: (typeof modes)[number]) =>
    [['page', hex(palette[mode].background)], ['panel', hex(palette[mode].surface)]] as const

  it('keeps Rust members outside a Cargo build legible on every row background', () => {
    expect(LIGHT['--client-outside-build']).toBe('var(--color-muted)')
    for (const mode of modes) {
      const palette = palettes.rust[mode]
      for (const ground of [palette.background, palette.surface, palette.hover]) {
        expect(ratio(hex(palette.muted), hex(ground)), `${mode} on ${ground}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  it('keeps the control outline at 3:1 on the page and on a panel in every palette', () => {
    for (const [slug, palette] of Object.entries(palettes)) {
      for (const mode of modes) {
        const outline = hex(mode === 'light' ? THEMED['control-border']![0] : THEMED['control-border']![1])
        for (const [name, ground] of grounds(palette, mode)) {
          expect(ratio(outline, ground), `${slug} ${mode} on ${name}`).toBeGreaterThanOrEqual(3)
        }
      }
    }
  })

  // Navigation columns and drawers sit on the page ground, so that is the ground the current row is measured on.
  it('keeps the current row legible: primary text on its own tint, 10% light and 15% dark, in every palette', () => {
    for (const [slug, palette] of Object.entries(palettes)) {
      for (const mode of modes) {
        const primary = hex(palette[mode].link)
        const row = tint(primary, mode === 'light' ? 0.1 : 0.15, hex(palette[mode].background))
        expect(ratio(primary, row), `${slug} ${mode}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })

  // Chrome ignores the slim bar on an element with a scrollbar-width or scrollbar-color, so one stray rule brings its arrows back.
  it('styles scrollbars in one stylesheet, and elsewhere only hides them', () => {
    const src = new URL('../src/', import.meta.url)
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((path) => /\.(?:css|astro|mjs|js|ts)$/.test(path) && !/^(?:data|styles\/scrollbars\.css)/.test(path))
    const stray = files.flatMap((path) => [...readFileSync(new URL(path, src), 'utf8').replace(/\/\*[^]*?\*\//g, '')
      .matchAll(/scrollbar-(?:width|color)\s*:(?!\s*(?:none|auto)\b)[^;}]*|::-webkit-scrollbar[\w:-]*(?!\s*\{\s*display:\s*none)[^{]*\{/g)].map(([rule]) => `${path}: ${rule.trim()}`))
    expect(stray).toEqual([])
    expect(read('global.css')).toContain('@import "./scrollbars.css";')
  })

  // The `$` of a shell session is bold 13px text on the code frame: syntax-bg, white in light and #24292e in dark.
  it('keeps the shell prompt at 4.5:1 on the code frame in both themes, in the violet it had', () => {
    const [light, dark] = [...read('global.css').matchAll(/--lm-shell-prompt:\s*(#[0-9a-f]{6})/g)].map((match) => match[1]!)
    expect(light && dark, 'a light and a dark prompt colour').toBeTruthy()
    // The token ground, and the ground Expressive Code's GitHub themes draw (#f6f8fa and #1f2428, read from a rendered frame in Firefox).
    for (const ground of [THEMED['syntax-bg']![0], '#f6f8fa']) expect(ratio(hex(light!), hex(ground)), `light on ${ground}`).toBeGreaterThanOrEqual(4.5)
    for (const ground of [THEMED['syntax-bg']![1], '#1f2428']) expect(ratio(hex(dark!), hex(ground)), `dark on ${ground}`).toBeGreaterThanOrEqual(4.5)
    // The hue stays violet (about 271 degrees), as `#a855f7` and `#c084fc` were.
    const hueOf = ([r, g, b]: Rgb) => {
      const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)]
      return (r === max ? ((g - b) / (max - min)) % 6 : g === max ? (b - r) / (max - min) + 2 : (r - g) / (max - min) + 4) * 60 + (r === max && g < b ? 360 : 0)
    }
    for (const colour of [light!, dark!]) expect(hueOf(hex(colour))).toBeGreaterThan(265)
    for (const colour of [light!, dark!]) expect(hueOf(hex(colour))).toBeLessThan(278)
    // The control: the colour this replaced is below 4.5:1 on the white frame.
    expect(ratio(hex('#a855f7'), hex('#f6f8fa'))).toBeLessThan(4.5)
  })

  // The 12px selected label sits on a 16% wash of the text colour over the header ground (adoption plan step 50).
  it('keeps the selected scheme label at 4.5:1 on its wash in every palette and both themes, in the text colour, not the link colour', () => {
    const switchCss = read('global.css')
    const selected = switchCss.slice(switchCss.indexOf(".scheme-switch__option:has(input:checked)"), switchCss.indexOf("/* The attribute is the authority"))
    expect(selected).toMatch(/color:\s*var\(--topnav-text-color\)/)
    expect(selected).toMatch(/background:\s*var\(--surface-elevated\)/)
    const brand = read('brand.css')
    // Light is `html[data-brand="x"]`; dark is the same with `[data-theme-mode="dark"]`.
    const blocks = [...brand.matchAll(/^html\[data-brand="([^"]+)"\](\[data-theme-mode="dark"\])?[^{]*\{([^}]*)\}/gm)]
    const value = (body: string, name: string) => new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(body)?.[1]
    let checked = 0
    for (const [, slug, dark, body] of blocks) {
      const [ground, text, link] = ['topnav-background', 'topnav-text-color', 'topnav-link-color'].map((name) => hex(value(body!, name)!))
      const wash = tint(text!, 0.16, ground!)
      expect(ratio(text!, wash), `${slug} ${dark ? 'dark' : 'light'} text`).toBeGreaterThanOrEqual(4.5)
      checked++
      // The control: the link colour this replaced is below 4.5:1 in some palette's wash, or this loop could not fail.
      if (ratio(link!, wash) < 4.5) expect(ratio(text!, wash), `${slug} text beats link`).toBeGreaterThan(ratio(link!, wash))
    }
    expect(checked, 'a light and a dark block for each palette').toBe(Object.keys(palettes).length * 2)
  })

  // Record 0079. The tint is the link colour over the code background, under the syntax inks: GitHub light and dark, which tokens.css states.
  it('keeps every syntax ink at 4.5:1 on the Core player\'s current and hover tints, in every palette and both themes', () => {
    const css = read('core-player.css')
    const shares = {
      light: rule(css, '\n.home-example-view'),
      dark: rule(css, '\nhtml[data-theme-mode="dark"] .home-example-view'),
    }
    expect(rule(css.slice(css.indexOf('@media (prefers-color-scheme: dark)')), '\n  html:not([data-theme-mode]):not([data-theme="light"]) .home-example-view'), 'before the theme script runs, dark reads the same shares').toEqual(shares.dark)
    const tokens = { light: LIGHT, dark: DARK }
    /** The lowest ratio of any ink over any palette's tint, and where it is. */
    const lowest = (share: (mode: (typeof modes)[number]) => number) => {
      let worst: [number, string] = [Infinity, '']
      for (const [slug, palette] of Object.entries(palettes)) {
        for (const mode of modes) {
          const ground = tint(hex(palette[mode].link), share(mode), hex(tokens[mode]['--syntax-bg']!))
          for (const [name, ink] of Object.entries(tokens[mode]).filter(([key]) => /^--syntax-(?!bg$)/.test(key))) {
            const value = ratio(hex(ink), ground)
            if (value < worst[0]) worst = [value, `${slug} ${mode} ${name}`]
          }
        }
      }
      return worst
    }
    for (const state of ['current', 'hover']) {
      const [value, where] = lowest((mode) => Number.parseFloat(shares[mode][`--core-tint-${state}`]!) / 100)
      expect(value, `${state}: ${where}`).toBeGreaterThanOrEqual(4.5)
    }
    // A control: the 14% the owner set on 2026-11-14 must read as failing, or this loop could not fail.
    expect(lowest(() => 0.14)[0], 'the old current tint').toBeLessThan(4.5)
    expect(shares.light, 'light: current 8%, hover 5%').toEqual({ '--core-tint-hover': '5%', '--core-tint-current': '8%' })
    expect(shares.dark, 'dark: current 7%, hover 4%').toEqual({ '--core-tint-hover': '4%', '--core-tint-current': '7%' })
  })

  it('keeps the focus ring at 3:1 on the page and on a panel in every palette', () => {
    for (const [slug, palette] of Object.entries(palettes)) {
      for (const mode of modes) {
        for (const [name, ground] of grounds(palette, mode)) {
          expect(ratio(hex(palette[mode].link), ground), `${slug} ${mode} on ${name}`).toBeGreaterThanOrEqual(3)
        }
      }
    }
  })

  it('sets aside titles in an ink that clears 4.5:1 on the page and on the compact tint, light and dark', () => {
    for (const [slug, palette] of Object.entries(palettes)) {
      for (const mode of modes) {
        const [light, dark] = [0, 1] as const
        for (const type of ['note', 'tip', 'caution', 'danger']) {
          const ink = oklch(THEMED[`aside-${type}-ink`]![mode === 'light' ? light : dark])
          const hue = oklch(HUES[`aside-${type}`]!)
          const ground = hex(palette[mode].background)
          // The compact variant paints its hue at 7% over the page in light and 10% in dark.
          for (const [name, under] of [['page', ground], ['compact tint', tint(hue, mode === 'light' ? 0.07 : 0.1, ground)]] as const) {
            expect(ratio(ink, under), `${slug} ${mode} ${type} on ${name}`).toBeGreaterThanOrEqual(4.5)
          }
        }
      }
    }
  })

  // The port picker's label and differences are 11px muted text: on the panel, and on the row under the pointer.
  it('keeps the port picker\'s muted lines at 4.5:1 on the panel and on a hovered row, in every palette and in the base tokens', () => {
    const share = Number(/\.doc-picker-option\[href\]:hover small \{ color: color-mix\(in srgb, var\(--color-muted\) (\d+)%, var\(--text-color\)\)/.exec(read('documentation-picker.css'))?.[1]) / 100
    expect(share).toBeGreaterThan(0)
    const tokens = read('gp-sphinx-tokens.css')
    // The page ground and text colour the base tokens sit on are `--background-color` and `--text-color` in global.css.
    const base: Record<(typeof modes)[number], Record<string, string>> = { light: { ...rule(tokens, ':root'), ground: '#ffffff', text: '#000000' }, dark: { ...rule(tokens, "[data-theme-mode='dark']"), ground: '#131416', text: '#cfd0d0' } }
    const sets = [
      ...Object.entries(palettes).flatMap(([slug, palette]) => modes.map((mode) => [`${slug} ${mode}`, palette[mode].muted, palette[mode].hover, palette[mode].background, palette[mode].text] as const)),
      ...modes.map((mode) => [`base ${mode}`, base[mode]['--color-foreground-muted']!, base[mode]['--color-api-background-hover']!, base[mode]['ground']!, base[mode]['text']!] as const),
    ]
    for (const [name, muted, hover, panel, text] of sets) {
      expect(ratio(hex(muted), hex(panel)), `${name} on the panel`).toBeGreaterThanOrEqual(4.5)
      expect(ratio(tint(hex(muted), share, hex(text)), hex(hover)), `${name} on a hovered row`).toBeGreaterThanOrEqual(4.5)
    }
    // The base muted token now clears 4.5:1 on hovered rows in both themes directly; mixing toward text preserves even more headroom.
    for (const mode of modes) expect(ratio(hex(base[mode]['--color-foreground-muted']!), hex(base[mode]['--color-api-background-hover']!)), `base ${mode}`).toBeGreaterThanOrEqual(4.5)
  })

  it('fails the pairs this slice replaced, so the checks above can fail', () => {
    const light = palettes.go.light
    const oldInputBorder = oklch('oklch(0.8 0 0)')
    expect(ratio(oldInputBorder, hex(light.background))).toBeLessThan(3)
    const oldTitle = oklch(HUES['aside-caution']!)
    expect(ratio(oldTitle, tint(oldTitle, 0.07, hex(light.background)))).toBeLessThan(3)
    const accent = hex('#9aa0a6')
    expect(ratio(accent, tint(accent, 0.1, hex(light.background)))).toBeLessThan(4.5)
  })
})

/** Controls that an outline identifies read the control token, never the hairline that decorates a surface. */
describe('control outlines', () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  /** The declarations of every rule whose selector list contains `selector`. */
  const declarations = (text: string, selector: string) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&')
    const found = [...text.matchAll(new RegExp(`(?:^|[\\n,}])\\s*${escaped}[^{}]*\\{([^}]*)\\}`, 'g'))].map((match) => match[1]!)
    expect(found, selector).not.toHaveLength(0)
    return found.join('\n')
  }
  const CONTROLS: [string, string][] = [
    ['styles/documentation-picker.css', '.doc-picker > summary'],
    ['styles/documentation-picker.css', '.doc-picker-search input'],
    ['styles/api-tree.css', '.api-nav__owner-field'],
    ['styles/api-tree.css', '.api-nav__owner-search'],
    ['styles/api-tree.css', '.api-nav__more > summary'],
    ['styles/api-tree.css', '.api-nav__search input'],
    ['styles/api-tree.css', '.api-nav__filters'],
    ['styles/api-tree.css', '.api-nav__search-field > kbd'],
    ['components/docs/Sidebar.astro', '.section-search input'],
    ['components/SearchPanel.astro', '.search-panel__field'],
    ['components/widgets/TaskPicker.astro', '.task-native select'],
    ['components/widgets/AgentPrompt.astro', '.lm-agent-prompt__copy'],
    ['styles/global.css', '.scheme-switch'],
    ['styles/global.css', '.scheme-cycle'],
    ['components/widgets/install-surface.css', '.lm-install__cdtoggle'],
    ['styles/global.css', '.prerelease-notice__dismiss'],
    ['components/SearchPanel.astro', '.search-panel__more'],
    ['styles/api-tree.css', 'html[data-api-nav] .api-nav-toggle'],
    ['components/docs/DocumentationNavigationButtons.astro', '.toolbar-button'],
    ['components/StatusBadge.astro', 'button.status-badge'],
  ]

  it.each(CONTROLS)('%s %s is outlined in --control-border', (file, selector) => {
    const body = declarations(source(file), selector)
    expect(body).toMatch(/border:\s*1px solid var\(--control-border\)/)
  })

  it('names the control token to Tailwind for the header search chip', () => {
    expect(source('styles/global.css')).toContain('--color-control: var(--control-border);')
    expect(source('components/SiteHeader.astro')).toMatch(/site-header__search border border-control/)
  })

  it('fails a control that keeps the decorative hairline, so the check can fail', () => {
    const hairline = '.field { border: 1px solid var(--color-edge); }'
    expect(declarations(hairline, '.field')).not.toMatch(/var\(--control-border\)/)
  })

  /**
   * The preview toggle lives directly in the controls bar as a `.mcp-replay__button`: the controls' own class draws it
   * (size, fill, radius, colour, focus), and icon rules only flip which SVG pane icon shows when `[data-preview-hidden]` is set.
   */
  const PREVIEW_ICON = /display:\s*(?:none|block)\s*;/
  const iconRule = (text: string, selector: string) => declarations(text, selector)

  it('draws the preview toggle with .mcp-replay__button and only flips its pane icons on [data-preview-hidden]', () => {
    const css = source('styles/mcp-replay.css')
    expect(iconRule(css, "[data-action='preview'] .mcp-icon--pane-hidden")).toMatch(PREVIEW_ICON)
    expect(css).toContain("[data-action='preview'] .mcp-icon--pane-shown")
    expect(css).not.toMatch(/\.mcp-replay__sidehead/)
    expect(css).not.toMatch(/\.mcp-replay__show/)
    expect(source('styles/core-player.css')).not.toMatch(/\.core-show/)
  })

  it('sizes the controls bar cleanly from --mcp-track, --mcp-inset-block, and --mcp-edge', () => {
    const css = source('styles/mcp-replay.css')
    expect(css).toMatch(/--mcp-bar:\s*calc\(var\(--mcp-track\) \+ 2 \* var\(--mcp-inset-block\) \+ var\(--mcp-edge\)\);/)
    // The bar is --mcp-bar tall at least, so it matches the side head; the rail's slider is a 1.5rem hit area inside it.
    expect(css).toMatch(/\.mcp-replay__controls \{[^}]*min-height:\s*var\(--mcp-bar\);/)
    expect(css).toMatch(/\.mcp-replay__track \{[^}]*height:\s*1\.5rem;/)
  })

  /** Every copy button is a bare clipboard (record 0087): 2rem square, no border, no fill at rest, muted ink, the control hover fill on hover. */
  const isMinimalCopy = (body: string) =>
    /width:\s*2rem/.test(body) && /height:\s*2rem/.test(body) && /border:\s*0\s*;/.test(body) &&
    /background:\s*none/.test(body) && !/font-size/.test(body) && !/opacity:/.test(body)
  const hoverFill = (text: string, selector: string) => /background:\s*var\(--color-surface-hover\)/.test(declarations(text, `${selector}:hover`))

  const COPIES: [string, string][] = [
    ['components/widgets/mcp-install.css', '.lm-mcp-install__copy'],
    ['components/widgets/package-install.css', '.lm-pkg-install__copy'],
    ['styles/core-player.css', '.expressive-code .core-copy'],
  ]

  it.each(COPIES)('%s %s is a bare 2rem clipboard that fills on hover', (file, selector) => {
    const text = source(file)
    expect(isMinimalCopy(declarations(text, selector))).toBe(true)
    expect(hoverFill(text, selector)).toBe(true)
  })

  it('has a control: the outlined square record 0067 drew, and an outlined text button, are not minimal', () => {
    const outlined = '.copy { width: 1.875rem; height: 1.875rem; border: 1px solid var(--control-border); background: var(--lm-bg); }'
    expect(isMinimalCopy(declarations(outlined, '.copy'))).toBe(false)
    const textButton = '.copy { border: 0; background: none; font-size: 0.75em; padding: 0.3rem 0.5rem; }'
    expect(isMinimalCopy(declarations(textButton, '.copy'))).toBe(false)
  })
})

/** One current-row rule for the API tree, the docs and MCP protocol sidebars and the catalog tree. */
describe('the current row', () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  const RULE = /background:\s*var\(--current-row-bg\);\s*color:\s*var\(--text-color\);\s*font-weight:\s*600;/

  it('tints the tree row, its closed bucket and the leaf in --text-color at weight 600', () => {
    const tree = source('styles/api-tree.css')
    const start = tree.indexOf(".api-nav__leaf[aria-current='page'],\n.api-nav__row:has(> [aria-current='page']),")
    expect(start).toBeGreaterThan(-1)
    expect(tree.slice(start, tree.indexOf('}', start) + 1)).toMatch(RULE)
    expect(tree).not.toMatch(/theme-accent\) 18%/)
  })

  it('gives the docs sidebar, which the MCP protocol pages use, and the page outline the same rule', () => {
    expect(source('components/TableOfContents/TableOfContentsList.astro')).toMatch(/a\[aria-current='true'\] \{\s*color: var\(--text-color\);\s*background: var\(--current-row-bg\);\s*font-weight: 600;/)
    expect(source('components/docs/SidebarLink.astro')).toMatch(/\.sidebar-link\.active \{\s*color: var\(--text-color\);\s*background: var\(--current-row-bg\);\s*font-weight: 600;/)
    expect(source('components/docs/SidebarSection.astro')).toMatch(/> summary \{\s*background: var\(--current-row-bg\);\s*color: var\(--text-color\);\s*font-weight: 600;/)
  })

  it('draws no accent bar at the start edge of the MCP install prerequisite block', () => {
    expect(source('components/widgets/mcp-install.css')).not.toMatch(/border-left:\s*3px solid var\(--lm-mcp-install-accent\)/)
  })

  it('draws no start-edge bar on a current row', () => {
    const outline = source('components/TableOfContents/TableOfContentsList.astro')
    expect(outline).not.toMatch(/aria-current='true'\]::before/)
    expect(outline).not.toMatch(/rgb\(/)
  })
})

/** Records 0015 and 0047: only an aside's start edge carries a bar; a current or lit row is marked by tint, colour and weight. */
describe('the start edge of a row', () => {
  const api = readFileSync(new URL('../src/styles/api.css', import.meta.url), 'utf8')
  /** The declarations of every rule whose selector list contains `selector`, including its states. */
  const declarations = (text: string, selector: string) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\>]/g, '\\$&')
    const found = [...text.matchAll(new RegExp(`(?:^|[\\n,}])\\s*${escaped}[^{}]*\\{([^}]*)\\}`, 'g'))].map((match) => match[1]!)
    expect(found, selector).not.toHaveLength(0)
    return found.join('\n')
  }
  /** A border or an inset shadow on the start edge: how a bar is drawn without a pseudo-element. */
  const BAR = /border-(?:left|inline-start)(?:-color|-width)?\s*:|box-shadow:\s*inset\s+-?\d+(?:\.\d+)?px\s+0/

  it('draws no bar on an entry of the contents of an API page, a glossary or the tmux catalog; the current one is tinted', () => {
    const entry = declarations(api, ':is(.api-page-contents, .api-glossary-contents) a')
    expect(entry).not.toMatch(BAR)
    expect(declarations(api, ':is(.api-page-contents, .api-glossary-contents) a[aria-current="location"]')).toMatch(/background:\s*var\(--current-row-bg\);[^}]*color:\s*var\(--text-color\);[^}]*font-weight:\s*600;/)
  })

  it('marks a tree row or a member link lit by its twin with a tint, not a bar', () => {
    const lit = declarations(api, '.api-nav__row.is-cross-lit')
    expect(lit).not.toMatch(BAR)
    // The tint kind-palette-contrast.test.ts measures the link colour against.
    expect(lit).toMatch(/background:\s*color-mix\(in srgb,\s*var\(--color-link\)/)
  })

  it('has a control: the border and the inset shadow that drew the bars are caught', () => {
    expect('a { border-left: 2px solid transparent; }').toMatch(BAR)
    expect('a[aria-current] { border-left-color: var(--color-link); }').toMatch(BAR)
    expect('.row { box-shadow: inset 2px 0 0 var(--color-link); }').toMatch(BAR)
    expect('.row { box-shadow: 0 0 0 .15em red; border-radius: 2px; }').not.toMatch(BAR)
  })
})

describe('pickers, touch targets, focus and labels', () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

  it('gives every picker panel one inset: boxes on the padding, text and icons .5rem inside', () => {
    const picker = source('styles/documentation-picker.css')
    expect(picker).toContain('--picker-inset: .5rem;')
    for (const rule of ['.doc-picker-title', '.doc-picker-option', '.header-picker__heading', '.header-picker__footer']) {
      const start = picker.indexOf(`${rule} {`)
      expect(start, rule).toBeGreaterThan(-1)
      expect(picker.slice(start, picker.indexOf('}', start)), rule).toContain('var(--picker-inset)')
    }
    expect(picker).not.toContain('.header-picker__group > .header-picker__option')
    expect(source('components/docs/SurfacePicker.astro')).not.toMatch(/\.surface-picker-footer \{[^}]*margin:[^;]*-\.75rem/)
  })

  it('gives touch screens touch-target taps on the header, the sidebar head and the outline drawer without growing them', () => {
    const css = source('styles/global.css')
    const coarse = css.slice(css.indexOf('@media (pointer: coarse) {\n  .site-header'), css.indexOf('#mobile-toc li > a') + 120)
    expect(coarse).toContain('.sidebar-head__up::before { content: \'\'; position: absolute; inset: calc((100% - var(--touch-target)) / 2) -.25rem; }')
    expect(coarse).toContain('#mobile-toc li > a { display: flex; align-items: center; min-height: var(--touch-target); }')
  })

  it('gives touch screens touch-target taps on the page content: hit areas for small controls, full rows for lists (record 0071)', () => {
    const hit = 'content: \'\'; position: absolute; inset: calc((100% - var(--touch-target)) / 2) 0; }'
    const square = 'content: \'\'; position: absolute; inset: min(0px, calc((100% - var(--touch-target)) / 2)); }'
    const rules: Array<[string, string]> = [
      ['styles/global.css', '.prerelease-notice__more summary)::after { content: \'\'; position: absolute; inset: -.25rem -.25rem calc(.25rem + 100% - var(--touch-target)); }'],
      ['styles/global.css', '.inventory-help-link, footer .icons a)::after { ' + square],
      ['styles/global.css', ':is([data-breadcrumb-item], .crumb-collapsed > a, footer ul.flex a, [data-ci-examples] li a) { display: inline-flex; align-items: center; min-height: var(--touch-target); }'],
      ['styles/global.css', '.site-header .scheme-switch__option::before { ' + hit],
      ['plugins/ec-code-frame.mjs', '.copy button { width: var(--copy-target); height: var(--copy-target); background: none; }'],
      ['styles/api.css', '.api-member-chips button::after, .api-reference-eyebrow > a.api-badge::before { ' + hit],
      ['styles/api.css', '.heading-link::after { ' + square],
      ['styles/api.css', '.api-copy-name::before { inset: min(0px, calc((1lh - var(--touch-target)) / 2)); }'],
      ['styles/api.css', 'a.api-badge:is(.api-leg, .api-badge--mod) { overflow: visible; }'],
      ['styles/api.css', '.api-member-search > input { min-height: var(--touch-target); }'],
      ['styles/api.css', ':is(a.api-member-link, .api-guides-list a, .api-collection__limit a, .api-definition dd a, .tmux-usage__links a) { display: inline-flex; align-items: center; min-height: var(--touch-target); }'],
      ['components/api/EquivalentsTable.astro', '.api-eq-chipset button::after { ' + hit],
      ['components/docs/PageEnd.astro', ':is(.page-end__up a, .page-end__group li a) { display: inline-flex; align-items: center; min-height: var(--touch-target); }'],
      ['components/PortLinks.astro', '.port-link::before { ' + hit],
      ['components/widgets/install-surface.css', '.lm-install__seg button::after { ' + hit],
      ['components/RerollButton.astro', '.lm-reroll::after { ' + square],
      ['components/widgets/AgentPrompt.astro', '.lm-agent-prompt__copy::after { ' + square],
      ['styles/core-player.css', ':is(.home-example-toolbar, .expressive-code) .core-copy::after { ' + square],
      ['styles/mcp-replay.css', '.mcp-replay__track { height: var(--mcp-button); }'],
      ['styles/mcp-replay.css', '.mcp-replay__controls { row-gap: calc(var(--touch-target) - var(--mcp-button)); }'],
      ['styles/mcp-replay.css', '.mcp-replay__button:not(.mcp-replay__button--play):has(+ .mcp-replay__button) { margin-inline-end: calc(var(--touch-target) - var(--mcp-button) - var(--mcp-control-gap)); }'],
      ['styles/mcp-replay.css', ':is(.mcp-replay__button, .mcp-replay__track)::after { ' + square],
    ]
    for (const [file, rule] of rules) {
      const css = source(file)
      const at = css.indexOf(rule)
      expect(at, `${file}: ${rule}`).toBeGreaterThan(-1)
      const media = css.lastIndexOf('@media', at)
      expect(css.slice(media, css.indexOf('{', media)), `${file} is under coarse: ${rule}`).toContain('pointer: coarse')
    }
    // A link to another site draws its mark in `::after` (the shell's external-links.css), so its hit area must not.
    expect(source('components/PortLinks.astro')).not.toContain('.port-link::after')
    expect(source('styles/api.css')).not.toMatch(/a\.api-badge[^{]*::after/)
  })

  it('draws a picker row\'s differences in the caution ink, as the design system does', () => {
    expect(source('styles/documentation-picker.css')).toContain('.doc-picker-option .doc-picker-differences, .doc-picker-option[href]:hover .doc-picker-differences { color: var(--aside-caution-ink); font-weight: 500; }')
  })

  it('draws one rule above a page end that holds only the up row', () => {
    expect(source('components/docs/PageEnd.astro')).toContain('.page-end__up:first-child { padding-top: 0; border-top: 0; }')
  })

  it('keeps the member row head span first so its kind mark keeps its gap', () => {
    const list = source('components/api/ApiMemberList.astro')
    expect(list.indexOf('<span><ApiBadge label={kindOf(m)}')).toBeGreaterThan(-1)
    expect(list.indexOf('<span><ApiBadge label={kindOf(m)}')).toBeLessThan(list.indexOf('anchorsFor?.(m)'))
    expect(source('styles/kind-marks.css')).toContain('.api-member-list li > span:first-child) > .api-nav__kind:first-child')
  })

  it('draws port picker rows with 26px language icons in a panel as wide as its rows', () => {
    const switcher = source('components/PagePortSwitcher.astro')
    expect(switcher).toContain('.port-picker-panel[data-details] { --picker-width: 32rem; }')
    expect(switcher).not.toContain('.port-picker-panel { --picker-width: 32rem; }')
    expect(switcher).toMatch(/\.port-artwork \{[^}]*width: 1\.625rem; height: 1\.625rem;/)
    expect(switcher).toContain('src={withRoot(`/brand/languages/${entry.port}/icon.svg`)} width="26" height="26"')
    expect(switcher).not.toContain("branding(entry.port).asset('logo.svg')")
    expect(switcher).toContain('white-space: nowrap')
  })

  it('lifts rows to the touch target below the phone breakpoint', () => {
    for (const file of ['styles/api-tree.css', 'styles/documentation-picker.css']) {
      expect(source(file), file).toMatch(/@media [^{]*width < 30rem\)[^{]*\{[^@]*var\(--touch-target\)/)
    }
  })

  it('shows every focusable control the one ring, with no other colour for the tree', () => {
    expect(source('styles/global.css')).toMatch(/:where\(.*\):focus-visible \{\s*outline: 2px solid var\(--focus-ring-color\);\s*outline-offset: 2px;/)
    expect(source('styles/api-tree.css')).not.toMatch(/outline: 2px solid var\(--color-link\)/)
  })

  it('names the language controls for what they choose', () => {
    expect(source('components/PagePortSwitcher.astro')).toContain('choose a programming language, a tool or tmux documentation')
    expect(source('components/widgets/AgentPrompt.astro')).toContain('aria-label="Programming language"')
    for (const file of ['components/PagePortSwitcher.astro', 'components/widgets/AgentPrompt.astro']) {
      expect(source(file), file).not.toMatch(/aria-label="Language"|>Language</)
    }
  })

  it('says what the sidebar filter filters', () => {
    expect(source('components/docs/Sidebar.astro')).toContain('placeholder="Filter this section"')
  })
})

/** Labels are people's words, set in IBM Plex Sans (record 0031); mono stays for code, identifiers, paths and values. */
describe('labels in sans', () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

  it.each([
    ['components/api/RelationshipCollection.astro', '  .api-collection__kind { font'],
    ['styles/global.css', '.mcp-group > h2.api-index-summary {'],
  ])('%s sets %s in the sans face', (file, selector) => {
    const start = source(file).indexOf(selector)
    expect(start, selector).toBeGreaterThan(-1)
    const body = source(file).slice(start, source(file).indexOf('}', start))
    expect(body).toMatch(/var\(--font-sans[,)]|var\(--font-sans\)/)
    expect(body).not.toMatch(/mono/)
  })
})

/** "Back to top" covered about 30% of "Copy the prompt" at 476px (adoption plan step 51): below the phone breakpoint it sits 12px in and waits for two screens. */
describe('the Back to top button', () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
  const button = source('components/BackToTop.astro')

  it('takes its corner from the inset property, 2rem and 0.75rem below the phone breakpoint, and its size from the size property', () => {
    const global = source('styles/global.css')
    expect(global).toMatch(/:root \{\s*--back-to-top-size: 2\.875rem;\s*--back-to-top-inset: 2rem;\s*\}/)
    expect(global).toMatch(/@media \(max-width: 29\.999rem\) \{\s*:root \{\s*--back-to-top-inset: 0\.75rem;/)
    expect(button).toMatch(/right: var\(--back-to-top-inset\);/)
    expect(button, 'no fixed 2rem inset left in the classes').not.toMatch(/\b(?:bottom|right)-8\b/)
  })

  it('appears after two screens of scrolling on a phone, and after 300px elsewhere', () => {
    expect(button).toContain("import { below } from '../lib/breakpoints'")
    expect(button).toMatch(/matchMedia\(below\('phone'\)\)/)
    expect(button).toMatch(/pageYOffset > \(phone\.matches \? 2 \* window\.innerHeight : 300\)/)
  })

  it('leaves the home page\'s last block room for it: its size plus its inset below the phone breakpoint', () => {
    const home = source('pages/index.astro')
    expect(home).toContain('class="home-last mt-16"')
    expect(home).toMatch(/@media \(max-width: 29\.999rem\) \{\s*\.home-last \{ padding-bottom: calc\(var\(--back-to-top-size\) \+ var\(--back-to-top-inset\)\); \}/)
  })
})

describe('shared chrome reads tokens, not greys', () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

  it.each(['components/BackToTop.astro', 'components/MobileToC.astro', 'layouts/DocsLayout.astro', 'components/TableOfContents/TableOfContents.astro', 'components/TableOfContents/TableOfContentsList.astro', 'components/docs/Sidebar.astro', 'components/RerollButton.astro'])(
    '%s has no slate or gray palette utility and no rgb or hex grey literal', (file) => {
      expect(source(file)).not.toMatch(/(?:bg|text|border|ring|divide|from|via|to)-(?:slate|gray|zinc|neutral|stone)-\d{2,3}/)
      expect(source(file)).not.toMatch(/rgb\(\d+ \d+ \d+\)/)
    })

  it('paints every drawer overlay with the scrim token', () => {
    expect(source('layouts/DocsLayout.astro')).toContain('bg-[var(--scrim)]')
    expect(source('components/MobileToC.astro')).toContain('bg-[var(--scrim)]')
    expect(source('styles/api-tree.css')).toContain('background: var(--scrim);')
    expect(source('components/SearchModal.astro')).toContain('background: var(--scrim);')
  })

  it('draws the reroll button from named gradient tokens as a documented design exception without inline hex literals', () => {
    const css = source('components/RerollButton.astro')
    const tokens = source('styles/tokens.css')
    expect(css).toContain('linear-gradient(to right, var(--lm-reroll-from), var(--lm-reroll-to))')
    expect(css).toContain('var(--lm-reroll-hover-from)')
    expect(css).toContain('var(--lm-reroll-hover-to)')
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(tokens).toContain('--lm-reroll-from:')
    expect(tokens).toContain('--lm-reroll-to:')
  })
})

describe('muted text on API pages: a colour, never opacity', () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

  it('draws definition labels, signature separators and Default labels in the muted text colour', () => {
    const api = read('api.css')
    expect(api).toMatch(/\.api-definition dt \{[^}]*color: var\(--color-foreground-muted\);/)
    expect(api).not.toMatch(/\.api-definition dt \{[^}]*opacity/)
    expect(api).toMatch(/\.api-punct, \.api-type-label \{ color: var\(--color-foreground-muted\); \}/)
  })

  it.each(['components/api/ApiReference.astro', 'components/mcp/ProtocolReference.astro', 'components/tmux/Catalog.astro'])(
    '%s dims no member or type count, and no card summary, with opacity', (file) => {
      expect(source(file)).not.toMatch(/\bopacity-(?:60|80)\b/)
    })
})

describe('the dark signature header (record 0080)', () => {
  // The page ground and text of the default dark palette, and the approved dark name red.
  const ground = hex(/--background-color:\s*(#[0-9a-f]{6})/i.exec(read('brand.css').slice(read('brand.css').indexOf('dark')))![1]!)
  const text = hex('#e7edf3')
  const name = hex(/--color-api-name:\s*(#[0-9a-f]{6})/i.exec(read('vendor/gp-sphinx-api.css').slice(read('vendor/gp-sphinx-api.css').indexOf('--color-api-name: #ee5151') - 10))![1]!)
  const header = (share: number) => tint(text, share, ground)

  it('reads its share of the text colour from a token that dark sets to 3%', () => {
    const tokens = read('tokens.css')
    expect(tokens).toMatch(/:root \{[^}]*--signature-ground-share: 6%;/)
    expect(tokens.match(/--signature-ground-share: 3%;/g)).toHaveLength(2)
    expect(read('api.css')).toContain('var(--text-color) var(--signature-ground-share, 6%)')
  })

  it('keeps the approved name red at 4.5:1 on the 3% dark header ground', () => {
    expect(ratio(name, header(0.03))).toBeGreaterThanOrEqual(4.5)
    // On the prototype obsidian ground (#080b10), even 6% clears 4.5:1.
    expect(ratio(name, header(0.06))).toBeGreaterThanOrEqual(4.5)
  })
})

describe('badge and tab label floors (records 0051 and 0071)', () => {
  it('names the floor: 12px for a badge word', () => {
    expect(read('tokens.css')).toContain('--badge-word-floor: 12px;')
  })

  it('sizes the legend chip and the modifier badge so their .8em word reaches the badge floor', () => {
    const marks = read('kind-marks.css')
    expect(marks.match(/font: 600 max\(\.8125rem, calc\(var\(--badge-word-floor\) \/ \.8\)\)\/1/g)).toHaveLength(2)
  })

  it('draws a declaration\'s tab chips as the native 20px chip, so the kind word, Source and the modifier all reach the badge floor', () => {
    const api = read('api.css')
    const tab = api.slice(api.indexOf('The folder tab (design system'), api.indexOf('Source and the other ecosystem reference'))
    expect(read('tokens.css')).toContain('--tab-height: 20px;')
    // The chips take no size of their own, so each keeps the native chip's font and height; only the toolset badge is held to the tab's height.
    expect(tab).not.toMatch(/font-size|--leg-h|--corner/)
    expect(tab).toMatch(/:is\(\.api-corner, \.api-rail\) > \.mcp-tier \{[^}]*min-height: max\(var\(--tab-height\), round\(/)
  })

  it('holds the tab height to the native chip, whose height follows the badge word floor', () => {
    const marks = read('kind-marks.css')
    const tokens = read('tokens.css')
    const px = (name: string) => Number(new RegExp(`--${name}: (\\d*\\.?\\d+)px;`).exec(tokens)![1])
    // Both chip rules: height round(1.35em, 2px) of a font of max(.8125rem, floor / .8), at the 16px root.
    const [, factor, step] = /--leg-h: round\((\d*\.?\d+)em, (\d+)px\);/.exec(marks)!
    const [, least, share] = /font: 600 max\((\d*\.?\d+)rem, calc\(var\(--badge-word-floor\) \/ (\d*\.?\d+)\)\)\/1/.exec(marks)!
    const font = Math.max(Number(least) * 16, px('badge-word-floor') / Number(share))
    // CSS round() takes the nearest step and breaks a tie upward, as Math.round does.
    expect(px('tab-height')).toBe(Math.round(Number(factor) * font / Number(step)) * Number(step))
    // The toolset badge has a smaller font, so it names the chip's own to grow with the reader's text as the chip does.
    expect(read('api.css')).toContain(`min-height: max(var(--tab-height), round(${factor} * ${Number(least)}rem, ${step}px));`)
  })

  it('draws a parameter\'s "added" and deprecation labels at 12px, over the vendored 11px', () => {
    expect(read('api.css')).toContain('span.gp-sphinx-api-param-since, span.gp-sphinx-api-param-deprecated { font-size: max(0.75rem, 12px); }')
  })
})

describe('"In other ports" (record 0049)', () => {
  it('fills a hovered or focused name\'s kind mark with its family fill, not the table\'s neutral one', () => {
    const table = readFileSync(new URL('../src/components/api/EquivalentsTable.astro', import.meta.url), 'utf8')
    expect(table).toMatch(/\.api-eq-table \.api-elsewhere-value a:is\(:hover, :focus-visible\) > \.api-nav__kind \{\s*--mk-fill: var\(--mk-bg\);/)
  })
})

describe('inline code in 13px lists (records 0051 and 0071)', () => {
  const source = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')

  it('sets the tmux usage list\'s names at the list\'s own 13px and its other code at no less than 13px', () => {
    const usage = source('components/tmux/TmuxUsage.astro')
    expect(usage).toMatch(/\.tmux-usage \{ --name-scale: 1;[^}]*font-size: 0\.8125rem;/)
    expect(usage).toContain('.tmux-usage__item code { font-size: max(0.875em, 13px); }')
  })

  it('keeps the mark centred on the name at whatever scale the name takes', () => {
    const marks = read('kind-marks.css')
    expect(marks).toContain('top: calc(-1 * round(calc((var(--name-scale, .875) * 1cap - var(--mk-gh)) / 2), var(--mark-step)));')
    expect(marks).toContain('font-size: calc(var(--name-scale, .875) * 1em);')
  })

  it('floors the code in a doc comment\'s link at 12px', () => {
    expect(read('api.css')).toContain('.api-doc-link .api-literal { font-size: max(0.875em, 12px); }')
  })
})
