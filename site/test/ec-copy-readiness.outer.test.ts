import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { chromium, type Browser, type Page } from 'playwright'
import { createRenderer } from 'astro-expressive-code'
import { toHtml } from 'astro-expressive-code/hast'
import ecConfig from '../ec.config.mjs'

const command = "ruby -e '\n# quoted program\nputs \"ready\"\n'"
const read = (path: string) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8')
/** The layouts that place code frames in a box of their own. A component's rules lose the wrapper Astro reads. */
const layouts = [
  read('styles/tokens.css').match(/^ {2}--(?:touch-target|control-sm):.*$/gm)!.join('\n').replace(/^/, ':root {') + '}',
  read('styles/global.css').match(/^ {2}--(?:scrollbar-room|code-bar):.*$/gm)!.join('\n').replace(/^/, ':root {') + '}',
  read('styles/core-player.css'), read('styles/mcp-replay.css'), read('styles/workspace-showcase.css'),
  read('components/HomeExample.astro').match(/^ {2}\.home-example\[data-fixed\].*$/gm)!.join('\n').replace(/:global\(([^)]*)\)/g, '$1'),
  read('components/CodeTabs.astro').match(/<style[^>]*>([^]*)<\/style>/)![1],
].join('\n')
let browser: Browser
let server: Server
let origin: string
let releaseScript: () => void
let scriptReleased: Promise<void>
let body: string
let frames: string
let script: string

async function copiedText(page: Page, expected: string) {
  let actual = ''
  const deadline = performance.now() + 3000
  do {
    actual = await page.evaluate(() => navigator.clipboard.readText())
    if (actual === expected) return actual
    await new Promise(resolve => setTimeout(resolve, 20))
  } while (performance.now() < deadline)
  return actual
}

beforeAll(async () => {
  const renderer = await createRenderer(ecConfig)
  const rendered = await renderer.ec.render({ code: `$ ${command}\nready`, language: 'console' })
  body = toHtml(rendered.renderedGroupAst)
  script = renderer.jsModules.join('\n')
  const long = `const pane = session.active_window.split(${'"a long argument", '.repeat(12)})`
  const name = `${'WorkspaceExample'.repeat(8)}.java`
  const [lines, many] = [3, 40].map((count) => Array(count).fill(long).join('\n'))
  const plain = (code: string, meta = '') => ({ code, language: 'ts', meta })
  const mcp = ['<div class="mcp-result"><div class="mcp-result__body">', '</div></div>']
  const value = ['<div class="home-example-player"><div class="core-player__side"><div class="core-result__value">', '</div></div></div>']
  const kinds: Record<string, [block: { code: string; language: string; meta?: string }, layout?: string[]]> = {
    'title, several lines': [plain(lines!, `title="${name}"`)],
    'title, one line': [plain(long, `title="${name}"`)],
    'title and label': [plain(lines!, 'title="send-command-to-pane.ts" role="excerpt" lines="59-61"')],
    'title, capped': [plain(many!, `title="${name}" height="8"`)],
    'terminal, several lines': [{ code: `$ ${long}\n${long}`, language: 'console' }],
    'no title, several lines': [plain(lines!)],
    'no title, one line': [plain(long)],
    'no title, one line that wraps': [plain(long, 'wrap')],
    'no title, numbered': [plain(lines!, 'role="excerpt" lines="59-61"')],
    'no title, capped': [plain(many!, 'height="8"')],
    'no title, fixed height': [plain(many!), ['<div class="home-example" data-fixed><div class="home-example-view">', '</div></div>']],
    'tab, several lines': [plain(lines!), ['<div class="code-tab-panel">', '</div>']],
    'MCP result, several lines': [plain(lines!), mcp],
    'MCP result, one line': [plain(long), mcp],
    'player value, several lines': [plain(lines!, 'wrap'), value],
    'player value, one line': [plain(long, 'wrap'), value],
    'workspace panel': [plain(lines!), ['<div class="ws-config"><input class="ws-config__radio" type="radio" checked><div class="ws-config__tabs"><label>YAML</label></div><div class="ws-config__panel ws-config__panel--yaml">', '</div></div>']],
  }
  const drawn = await Promise.all(Object.entries(kinds).map(async ([kind, [block, layout = ['', '']]]) => {
    const { renderedGroupAst } = await renderer.ec.render(block)
    return `<div data-kind="${kind}">${layout[0]}${toHtml(renderedGroupAst)}${layout[1]}</div>`
  }))
  frames = drawn.join('')
  const styles = [renderer.baseStyles, renderer.themeStyles, ...rendered.styles].join('\n')
  server = createServer(async (request, response) => {
    if (request.url === '/copy.js') {
      await scriptReleased
      response.setHeader('Content-Type', 'text/javascript')
      response.end(script)
      return
    }
    response.setHeader('Content-Type', 'text/html')
    response.end(`<!doctype html><html data-theme-mode="light"><head><meta name="viewport" content="width=device-width"><style>${styles}</style>${request.url === '/frames' ? `<style>${layouts}</style>` : ''}</head><body>${request.url === '/frames' ? frames : body}<script type="module" src="/copy.js"></script></body></html>`)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('Expected local test server')
  origin = `http://127.0.0.1:${address.port}`
  browser = await chromium.launch({ headless: true })
})

afterAll(async () => {
  releaseScript?.()
  await browser?.close()
  await new Promise<void>(resolve => server?.close(() => resolve()))
})

describe('code copy readiness', () => {
  it('enables Copy after its delayed script and copies later inserted blocks', async () => {
    scriptReleased = new Promise(resolve => { releaseScript = resolve })
    const context = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] })
    try {
      const page = await context.newPage()
      await page.goto(origin, { waitUntil: 'commit' })
      const button = page.getByRole('button', { name: 'Copy to clipboard', exact: true })
      await button.waitFor({ state: 'visible' })
      expect(await button.isDisabled()).toBe(true)
      const pendingOpacity = await button.evaluate(element => getComputedStyle(element).opacity)
      releaseScript()
      await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('.copy button')?.disabled)
      await page.waitForTimeout(350)
      expect(await button.evaluate(element => getComputedStyle(element).opacity)).toBe(pendingOpacity)
      await page.evaluate(() => navigator.clipboard.writeText('unchanged'))
      await button.click()
      expect(await copiedText(page, command)).toBe(command)

      await page.evaluate(markup => {
        document.querySelector('.expressive-code')?.remove()
        document.body.insertAdjacentHTML('afterbegin', markup)
        document.dispatchEvent(new Event('astro:page-load'))
      }, body)
      await page.waitForFunction(() => !document.querySelector<HTMLButtonElement>('.copy button')?.disabled)
      await page.evaluate(() => navigator.clipboard.writeText('unchanged'))
      await button.click()
      expect(await copiedText(page, command)).toBe(command)
    } finally {
      releaseScript()
      await context.close()
    }
  })

  it('keeps unavailable Copy hidden without JavaScript while showing the code', async () => {
    const context = await browser.newContext({ javaScriptEnabled: false })
    try {
      const page = await context.newPage()
      await page.goto(origin, { waitUntil: 'commit' })
      const button = page.locator('.copy button')
      await button.waitFor({ state: 'attached' })
      expect(await button.isDisabled()).toBe(true)
      expect(await button.isVisible()).toBe(false)
      expect(await page.locator('pre').innerText()).toContain('puts "ready"')
    } finally {
      await context.close()
    }
  })
})

describe('Copy on a touch screen', () => {
  it('stands clear of the code, whole and centred, in every kind of frame and layout', async () => {
    scriptReleased = Promise.resolve()
    const context = await browser.newContext({ viewport: { width: 375, height: 700 }, isMobile: true, hasTouch: true })
    try {
      const page = await context.newPage()
      await page.goto(`${origin}/frames`)
      await page.waitForFunction(() => !document.querySelector('.copy button:disabled'))
      const measured = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('[data-kind]')].map((block) => {
        const button = block.querySelector<HTMLElement>('.copy button')!
        const frame = block.querySelector<HTMLElement>('.frame')!
        const pre = block.querySelector('pre')!
        const icon = getComputedStyle(button, '::after')
        const margin = parseFloat(icon.marginTop)
        const header = block.querySelector('.has-title .header')
        const label = header?.querySelector('.role')
        /** The part of a box that its scrolling and clipping ancestors leave in view. */
        const seen = (rect: DOMRect, from: Element) => {
          let [left, right, top, bottom] = [rect.left, rect.right, rect.top, rect.bottom]
          for (let box: Element | null = from; box && box !== block; box = box.parentElement) {
            if (getComputedStyle(box).overflowY === 'visible') continue
            const clip = box.getBoundingClientRect()
            ;[left, right, top, bottom] = [Math.max(left, clip.left), Math.min(right, clip.right), Math.max(top, clip.top), Math.min(bottom, clip.bottom)]
          }
          return { left, right, top, bottom }
        }
        const covered = [[0, 0], [90, 0], [1e5, 0], [0, 60], [0, 1e5]].filter(([left, top]) => {
          pre.scrollTo(left!, top!)
          const box = button.getBoundingClientRect()
          return [...block.querySelectorAll('.header .title, .header .role, pre .code')].some((line) => {
            const text = document.createRange()
            text.selectNodeContents(line)
            return [...text.getClientRects()].map((rect) => seen(rect, line)).some((rect) =>
              rect.right > box.left + margin && rect.left < box.right - margin && rect.bottom > box.top + margin && rect.top < box.bottom - margin)
          })
        })
        const box = button.getBoundingClientRect()
        const target = seen(box, button.parentElement!.offsetParent!)
        const ring = button.querySelector('div')!.getBoundingClientRect()
        const line = block.querySelector('.code')!.getBoundingClientRect()
        const middle = (rect: DOMRect) => rect.top + rect.height / 2
        const lineOnly = block.querySelectorAll('.ec-line').length === 1 && !block.querySelector('.header') && !block.querySelector('.wrap')
        return {
          kind: block.dataset.kind, covered,
          target: [target.right - target.left, target.bottom - target.top].map(Math.round),
          fill: getComputedStyle(button).backgroundColor, shown: Number(getComputedStyle(button).opacity) > 0,
          drawn: [ring.width, box.width - 2 * parseFloat(icon.marginLeft)].map(Math.round),
          iconInRing: Math.abs(middle(ring) - middle(box)) < 1 && icon.translate === 'none',
          numbersOnLines: !block.querySelector('.ln') || Math.abs(block.querySelector('.ln')!.getBoundingClientRect().top - block.querySelector('.ec-line')!.getBoundingClientRect().top) < 1,
          besideLine: !lineOnly || Math.abs(middle(line) - middle(box)) <= 1,
          strip: parseFloat(getComputedStyle(frame).paddingTop),
          stripFilled: getComputedStyle(frame).paddingTop === '0px' || getComputedStyle(frame).backgroundColor === getComputedStyle(pre).backgroundColor,
          // Which edges the frame and its pre draw between them, so none is missing or drawn twice.
          edges: ['Top', 'Right', 'Bottom', 'Left'].map((side) => [frame, pre].filter((element) => parseFloat(getComputedStyle(element).getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0).length).join(' '),
          // How far the title bar's text may run past the drawn square, and the padding its label keeps.
          bar: label ? [Math.round(header!.getBoundingClientRect().right - parseFloat(getComputedStyle(header!).paddingRight) - ring.left), getComputedStyle(label).paddingInline] : [],
          cap: block.querySelector('.cap') ? getComputedStyle(block.querySelector('.cap')!).borderTopWidth : '',
          lineRoom: [...block.querySelectorAll('.code')].slice(0, 2).map((line) => getComputedStyle(line).paddingRight),
        }
      }))
      const strips: Record<string, number> = {
        'no title, several lines': 18, 'no title, numbered': 18, 'tab, several lines': 18, 'MCP result, several lines': 28,
        'no title, capped': 34, 'no title, fixed height': 34,
      }
      expect(measured.length).toBe(17)
      for (const { kind, edges, cap, bar, lineRoom, ...copy } of measured) {
        // A title bar and a tab strip draw the top edge themselves; a player, MCP or workspace panel draws the whole box.
        const layout = /^(MCP|player|workspace)/.test(kind!) ? '0 0 0 0' : kind!.startsWith('no title') ? '1 1 1 1' : '0 1 1 1'
        expect(copy, kind).toEqual({
          covered: [], target: [44, 44], fill: 'rgba(0, 0, 0, 0)', shown: true, drawn: [32, kind === 'workspace panel' ? 16 : 17],
          iconInRing: true, numbersOnLines: true, besideLine: true, strip: strips[kind!] ?? 0, stripFilled: true,
        })
        expect(edges, kind).toBe(layout)
        if (kind === 'no title, capped') expect(cap).toBe('1px')
        if (kind === 'title and label') expect(bar).toEqual([0, '12px 0px'])
        expect(new Set(lineRoom), `${kind}: the first lines keep room for Copy where it stands in them, and only there`).toEqual(new Set([kind!.startsWith('player') ? '44px' : '16px']))
      }
      // After a key press a focused button draws the ring, round the drawn square and not the larger target.
      await page.keyboard.press('Tab')
      const rings = await page.locator('.copy button').evaluateAll((buttons) => buttons.map((button) => { (button as HTMLElement).focus(); const { outlineStyle, outlineOffset } = getComputedStyle(button); return `${outlineStyle} ${outlineOffset}` }))
      expect(rings).toEqual(measured.map(() => 'solid -6px'))
    } finally {
      await context.close()
    }
  })

  it('draws the icon in forced colours', async () => {
    const context = await browser.newContext({ forcedColors: 'active' })
    try {
      const page = await context.newPage()
      await page.goto(`${origin}/frames`)
      const [icon, text, canvas] = await page.evaluate(() => {
        const probe = document.body.appendChild(document.createElement('i'))
        const system = (color: string) => { probe.style.cssText = `forced-color-adjust: none; color: ${color}`; return getComputedStyle(probe).color }
        return [getComputedStyle(document.querySelector('.copy button')!, '::after').backgroundColor, system('ButtonText'), system('ButtonFace')]
      })
      expect(icon).toBe(text)
      expect(icon).not.toBe(canvas)
    } finally {
      await context.close()
    }
  })
})
