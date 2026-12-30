import { readFileSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { pageBrand, PORTS, portHomeTitle, portTagline } from '../src/lib/ports'
import { branding, documentationTitle, jsonLd, palettes, SITE_NAME } from '../src/lib/branding'
import { nativeBrandHead } from '../../scripts/brand-native-pages.mjs'
import { SITE_BUILT, publishedHas, siteHas, sitePath } from './site-root'

const publicFile = (path: string) => fileURLToPath(new URL(`../public${path}`, import.meta.url))
const luminance = (hex: string) => {
  const c = [1, 3, 5].map((n) => Number.parseInt(hex.slice(n, n + 2), 16) / 255)
    .map((x) => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
  return c[0]! * .2126 + c[1]! * .7152 + c[2]! * .0722
}
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi! + .05) / (lo! + .05)
}

describe('route branding', () => {
  it('titles each port home page by repository and language', () => {
    expect(Object.fromEntries(PORTS.map((port) => [port.slug, portHomeTitle(port)]))).toEqual({
      perl: 'libtmux-perl: Perl-based tmux client', py: 'libtmux: Python-based tmux client', ruby: 'libtmux-ruby: Ruby-based tmux client',
      clojure: 'libtmux-clojure: Clojure-based tmux client',
      lua: 'libtmux-lua: Lua-based tmux client', ts: 'libtmux-ts: TypeScript-based tmux client',
      powershell: 'libtmux-powershell: PowerShell-based tmux client', julia: 'libtmux-julia: Julia-based tmux client',
      elixir: 'libtmux-elixir: Elixir-based tmux client', lisp: 'libtmux-lisp: Common Lisp-based tmux client',
      rs: 'libtmux-rs: Rust-based tmux client',
      haskell: 'libtmux-haskell: Haskell-based tmux client',
      lean: 'libtmux-lean: Lean-based tmux client',
      erlang: 'libtmux-erlang: Erlang-based tmux client',
      go: 'libtmux-go: Go-based tmux client', java: 'libtmux-java: Java-based tmux client',
      kotlin: 'libtmux-kotlin: Kotlin-based tmux client', scala: 'libtmux-scala: Scala-based tmux client',
      csharp: 'libtmux-dotnet: C#-based tmux client', fsharp: 'libtmux-fsharp: F#-based tmux client',
      cxx: 'libtmux-cxx: C++-based tmux client', swift: 'libtmux-swift: Swift-based tmux client',
      ocaml: 'libtmux-ocaml: OCaml-based tmux client',
      raku: 'libtmux-raku: Raku-based tmux client',
      php: 'libtmux-php: PHP-based tmux client',
    })
    expect(portTagline(PORTS.find((port) => port.slug === 'rs')!)).toBe('Rust-based tmux client')
    // The home title is its own scope: no context or site name follows it, for Julia's differing project name too.
    for (const port of PORTS) {
      expect(documentationTitle({ title: portHomeTitle(port), pagePath: '', portSlug: port.slug }))
        .toEqual({ title: portHomeTitle(port), social: portHomeTitle(port), context: '' })
    }
  })
  it('uses project titles independently of package names and shared source repositories', () => {
    const names = {
      perl: 'libtmux-perl', py: 'libtmux', ruby: 'libtmux-ruby', lua: 'libtmux-lua', ts: 'libtmux-ts',
      powershell: 'libtmux-powershell', julia: 'LibTmux.jl', elixir: 'libtmux-elixir',
      haskell: 'libtmux-haskell', lean: 'libtmux-lean', lisp: 'libtmux-lisp',
      erlang: 'libtmux-erlang',
      rs: 'libtmux-rs', go: 'libtmux-go', java: 'libtmux-java', kotlin: 'libtmux-kotlin',
      scala: 'libtmux-scala', csharp: 'libtmux-dotnet', fsharp: 'libtmux-fsharp',
      cxx: 'libtmux-cxx', swift: 'libtmux-swift', clojure: 'libtmux-clojure',
      ocaml: 'libtmux-ocaml',
      raku: 'libtmux-raku', php: 'libtmux-php',
    }
    expect(Object.fromEntries(PORTS.map((port) => [port.slug, branding(port.slug).projectName]))).toEqual(names)
    expect(branding('java', 'reference/libtmux-scala-cats').projectName).toBe('libtmux-scala')
    expect(branding('csharp', 'reference/LibTmux.FSharp').projectName).toBe('libtmux-fsharp')
    expect(branding().projectName).toBe('libtmux')
  })
  it('publishes the size and digest of every catalogued asset', () => {
    const catalog = JSON.parse(readFileSync(publicFile('/brand/catalog.json'), 'utf8')) as {
      fileCount: number
      assets: { files: { file: string; bytes: number; sha256: string }[] }[]
    }
    const files = catalog.assets.flatMap((asset) => asset.files)
    expect(files.length).toBeGreaterThan(0)
    expect(files).toHaveLength(catalog.fileCount)
    for (const file of files) {
      const bytes = readFileSync(publicFile(`/brand/${file.file}`))
      expect(bytes.length, file.file).toBe(file.bytes)
      expect(createHash('sha256').update(bytes).digest('hex'), file.file).toBe(file.sha256)
    }
  })
  it('defaults the shared site to the Python cog and follows reference languages', () => {
    expect(pageBrand()).toEqual({ language: 'python', variant: 'library' })
    expect(pageBrand(undefined, 'reference/ts/Server')).toEqual({ language: 'typescript', variant: 'library' })
    expect(pageBrand('java', 'reference/libtmux-scala-cats')).toEqual({ language: 'scala', variant: 'library' })
    expect(pageBrand('java', 'reference/libtmux-kotlin')).toEqual({ language: 'kotlin', variant: 'library' })
    expect(pageBrand('csharp', 'reference/LibTmux.FSharp')).toEqual({ language: 'fsharp', variant: 'library' })
  })
  it('uses product overlays without changing unrelated library pages', () => {
    expect(pageBrand('ts', 'mcp/tools/')).toEqual({ language: 'typescript', variant: 'mcp' })
    expect(pageBrand('go', 'workspace/reference/')).toEqual({ language: 'go', variant: 'workspace' })
    expect(pageBrand('ruby', 'topics/sessions/').variant).toBe('library')
    expect(pageBrand(undefined, 'mcp/').variant).toBe('mcp')
  })
  it('keeps the preview prefix on all artwork URLs', () => {
    expect(branding('rs', 'workspace/', '/pr-42/').asset('logo.svg'))
      .toBe('/pr-42/brand/rust/workspace/logo.svg')
  })
  it('ships raster and vector fallbacks for every palette and product', () => {
    for (const language of Object.keys(palettes)) for (const product of (PORTS.find((port) => port.logoLanguage === language)?.productAvailability?.mcp === 'excluded' ? ['library', 'workspace'] : ['library', 'mcp', 'workspace'])) {
      const owners = PORTS.filter((port) => port.logoLanguage === language)
      if (product !== 'library' && owners.length && owners.every((port) => port.productAvailability?.[product as 'mcp' | 'workspace'] === 'excluded')) continue
      const brand = { asset: (file: string) => `/brand/${language}/${product}/${file}` }
      for (const file of ['logo.svg', 'favicon.ico', 'logo-32.png', 'logo-512.png', 'apple-touch-icon-light.png', 'opengraph-light.png', 'twitter-light.png', 'site.webmanifest']) {
        expect(existsSync(publicFile(brand.asset(file))), brand.asset(file)).toBe(true)
      }
      const png = readFileSync(publicFile(brand.asset('opengraph-light.png')))
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630])
      const manifest = JSON.parse(readFileSync(publicFile(brand.asset('site.webmanifest')), 'utf8'))
      for (const icon of manifest.icons) {
        expect(existsSync(publicFile(brand.asset(icon.src))), icon.src).toBe(true)
      }
    }
  })
  it('ships a language icon, with its provenance, for every port the switcher lists', () => {
    for (const { slug } of PORTS) {
      const dir = `/brand/languages/${slug}`
      for (const file of ['icon.svg', 'provenance.json']) expect(existsSync(publicFile(`${dir}/${file}`)), `${slug}/${file}`).toBe(true)
      const provenance = JSON.parse(readFileSync(publicFile(`${dir}/provenance.json`), 'utf8'))
      const icon = readFileSync(publicFile(`${dir}/icon.svg`))
      expect(createHash('sha256').update(icon).digest('hex'), `${slug} icon digest`).toBe(provenance.sha256)
      const license = provenance.license?.localCopy
      if (license?.file) {
        // The publisher's whitespace is part of the recorded license bytes.
        const copy = readFileSync(publicFile(`${dir}/${license.file}`))
        if (license.sha256) expect(createHash('sha256').update(copy).digest('hex'), `${slug} license digest`).toBe(license.sha256)
      }
    }
  })
  it('shows Lean\'s square mark, which reads at picker sizes in its own colour on both pages', () => {
    const icon = readFileSync(publicFile('/brand/languages/lean/icon.svg'), 'utf8')
    const [, , width, height] = /viewBox="([^"]+)"/.exec(icon)![1]!.split(/\s+/).map(Number)
    expect(width! / height!).toBeGreaterThan(.8)
    expect(width! / height!).toBeLessThan(1.25)
    const ink = /fill="(#[0-9a-f]{6})"/i.exec(icon)![1]!
    for (const mode of ['light', 'dark'] as const) expect(contrast(ink, palettes.lean[mode].background), mode).toBeGreaterThanOrEqual(3)
    // A colour of its own: no page may invert it, as the pages do for Rust's black mark.
    for (const file of ['styles/documentation-picker.css', 'components/landing/HomePort.astro']) {
      expect(readFileSync(fileURLToPath(new URL(`../src/${file}`, import.meta.url)), 'utf8')).not.toContain('data-language-icon="lean"')
    }
  })
  it('keeps text and links readable on light and dark surfaces', () => {
    for (const [language, palette] of Object.entries(palettes)) for (const mode of ['light', 'dark'] as const) {
      expect(palette[mode].onSolid).toBe('#ffffff')
      expect(contrast(palette[mode].solid, palette[mode].onSolid), `${language} ${mode} filled surface`).toBeGreaterThanOrEqual(4.5)
      // The fill is the main button's only edge, so it has to stand out from the page and from a panel.
      for (const background of ['background', 'surface'] as const) {
        expect(contrast(palette[mode].solid, palette[mode][background]), `${language} ${mode} solid/${background}`).toBeGreaterThanOrEqual(3)
      }
      for (const foreground of ['text', 'muted', 'link'] as const) for (const background of ['background', 'surface', 'hover'] as const) {
        expect(contrast(palette[mode][foreground], palette[mode][background]), `${language} ${mode} ${foreground}/${background}`).toBeGreaterThanOrEqual(4.5)
      }
    }
  })
  it.each(['light', 'dark'] as const)('keeps %s surfaces and body text neutral across languages', (mode) => {
    for (const role of ['background', 'surface', 'hover', 'border', 'text', 'muted'] as const) {
      const colors = new Set(Object.values(palettes).map((palette) => palette[mode][role]))
      expect(colors.size, role).toBe(1)
      const [red, green, blue] = [1, 3, 5].map((i) => Number.parseInt([...colors][0]!.slice(i, i + 2), 16))
      const monotonic = (red! <= green! && green! <= blue!) || (red! >= green! && green! >= blue!)
      expect(monotonic, `${mode} ${role} stays on a warm or cool neutral ramp`).toBe(true)
      expect(Math.max(red!, green!, blue!) - Math.min(red!, green!, blue!), `${mode} ${role} stays low-chroma neutral`).toBeLessThanOrEqual(40)
    }
    expect(new Set(Object.values(palettes).map((palette) => palette[mode].link)).size).toBeGreaterThan(1)
  })
  it('escapes script delimiters while preserving JSON-LD values', () => {
    const value = { headline: '</script><script>alert(1)</script>' }
    const output = jsonLd(value)
    expect(output).not.toContain('<')
    expect(JSON.parse(output)).toEqual(value)
  })
})

describe('native metadata', () => {
  it('replaces the native Sphinx suffix with one project title', () => {
    const source = '<html><head><title>Servers - libtmux 0.62.0 documentation</title></head><body>Servers</body></html>'
    const options = { port: 'py', pagePath: 'api/libtmux.server/', root: '' }
    const html = nativeBrandHead(source, options)
    expect(html).toContain('<title>Servers | Python API reference | libtmux.org</title>')
    expect(html).toContain('<meta property="og:title" content="Servers | Python API reference">')
    expect(html).toContain('<meta name="twitter:title" content="Servers | Python API reference">')
    expect(nativeBrandHead(html, options)).toBe(html)
  })

  it.each(PORTS)('normalizes $slug page and social titles without changing canonical policy', (port) => {
    const source = '<html><head><title>Server &amp; &quot;Clients&quot; | libtmux</title><meta property="og:title" content="Old"><meta property="og:site_name" content="libtmux"><meta name="twitter:title" content="Old"><link rel="canonical" href="https://libtmux.org/unchanged/"><meta name="robots" content="noindex, follow"></head><body>Server</body></html>'
    const options = { port: port.slug, pagePath: 'reference/server/', root: '' }
    const html = nativeBrandHead(source, options)
    // The scheme measures the decoded title; the head keeps the generator's escaping.
    const social = `Server &amp; &quot;Clients&quot; | ${port.language} API reference`
    expect(html).toContain(`<title>${social} | ${SITE_NAME}</title>`)
    expect(html).toContain(`<meta property="og:title" content="${social}">`)
    expect(html).toContain(`<meta name="twitter:title" content="${social}">`)
    expect(html).toContain(`<meta property="og:site_name" content="${SITE_NAME}">`)
    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(html.match(/property="og:title"/g)).toHaveLength(1)
    expect(html).toContain('href="https://libtmux.org/unchanged/"')
    expect(html).toContain('content="noindex, follow"')
    expect(html).toContain(`"name":"${port.projectName}"`)
    expect(nativeBrandHead(html, options)).toBe(html)
  })
  it('uses current artwork for both native sidebar schemes without changing content images', () => {
    const source = '<html><head></head><body><img class="sidebar-logo only-light" src="old-light.svg"><img src="old-dark.svg" class="only-dark sidebar-logo" srcset="old-dark@2x.png 2x"/><img src="guide.png" alt="Example"></body></html>'
    const options = { port: 'py', pagePath: 'api/server/', root: '/pr-42' }
    const html = nativeBrandHead(source, options)
    expect(html.match(/src="\/pr-42\/brand\/python\/library\/logo.svg"/g)).toHaveLength(2)
    expect(html).not.toContain('old-')
    expect(html).toContain('<img src="guide.png" alt="Example">')
    expect(nativeBrandHead(html, options)).toBe(html)
  })
  it('replaces legacy image tags, preserves policy, and is idempotent', () => {
    const source = '<html lang="en"><head><title>Server</title><link rel="canonical" href="https://libtmux.org/pr-py-12/api/server/"><meta name="robots" content="noindex, follow"><link rel="icon" href="old.ico"><meta property="og:image" content="old.png"></head><body>Server API</body></html>'
    const options = { port: 'py', pagePath: 'api/server/', root: '/pr-42' }
    const html = nativeBrandHead(source, options)
    expect(html).toContain('data-brand="python"')
    expect(html).toContain('https://libtmux.org/pr-42/brand/python/library/opengraph-light.png')
    expect(html).toContain('<meta name="robots" content="noindex, follow">')
    expect(html).toContain('href="https://libtmux.org/pr-py-12/api/server/"')
    expect(html).not.toContain('old.png')
    expect(html).not.toContain('old.ico')
    expect(html).toContain('href="/pr-42/brand/python/library/site.webmanifest"')
    expect(html.match(/name="theme-color"/g)).toHaveLength(2)
    expect(html.match(/property="og:image"/g)).toHaveLength(1)
    expect(nativeBrandHead(html, options)).toBe(html)
  })
  it('names the default tree\'s sitemap, and none in a preview', () => {
    const source = '<html><head><link rel="sitemap" href="/old.xml"></head><body>Server</body></html>'
    const html = nativeBrandHead(source, { port: 'py', pagePath: 'api/server/', root: '', version: 'pr-12' })
    expect(html).toContain('<link rel="sitemap" type="application/xml" href="https://libtmux.org/pr-py-12/sitemap-index.xml">')
    expect(html).not.toContain('old.xml')
    expect(html.match(/rel="sitemap"/g)).toHaveLength(1)
    expect(nativeBrandHead(source, { port: 'py', pagePath: 'api/server/', root: '/pr-42' })).not.toContain('rel="sitemap"')
  })
  it('leaves redirect stubs alone', () => {
    const html = '<html><head><meta http-equiv="refresh" content="0;url=/reference/"></head></html>'
    expect(nativeBrandHead(html, { port: 'py', pagePath: '', root: '' })).toBe(html)
  })
})

describe.runIf(SITE_BUILT)('the logos of the built site', () => {
  it.each(PORTS.filter((port) => siteHas(`${port.slug}/index.html`)).map((port) => port.slug))('has %s name the shared logos and carry none', (slug) => {
    expect(siteHas(`${slug}/brand`)).toBe(false)
    const names = [...readFileSync(sitePath(slug, 'index.html'), 'utf8').matchAll(/["'](?:https:\/\/libtmux\.org)?(\/[^"']*\/?brand\/[^"'?#]+)["'?#]/g)].map(([, path]) => path!)
    expect(names.length).toBeGreaterThan(5)
    for (const name of new Set(names)) expect([name, name.startsWith('/brand/') && publishedHas(name)]).toEqual([name, true])
  })
})
