import { newCheckContext } from './browser-context.mjs'
import assert from 'node:assert/strict'
import { PNG } from 'pngjs'

/**
 * The Core player's step beads sit on the border at the code's start (record
 * 0106). Measured from the pixels of real pages, not from the CSS.
 *
 * On each page in PAGES, at each width in WIDTHS, on a fine pointer in each
 * scheme in SCHEMES and on a coarse pointer in light, in the page, in full
 * screen and expanded (full screen refused): every bead and pill on screen is
 * measured at rest, with a bead lit, with that bead under the pointer (fine
 * pointer only) and keyboard focus, and with a shared-line pill lit. Each one's
 * painted centre is within half a pixel of the painted border column, its paint
 * ends before the code's first character and its first ink, and its middle is
 * level with its line's. The focus ring is not measured. No line of the program
 * wraps, and the code's first character starts the frame's standard padding
 * inside the border. Each marker's target is as wide as its pointer needs, no
 * two targets overlap, the outermost and innermost pixels of each target return
 * its marker, and no ancestor clips a target or a painted marker. Full screen
 * and expanded put the border, the lit bead and the code in the same place.
 *
 * The border is what turns transparent with the edge colour, a marker is what
 * the rail paints, and the ink is what the code's text paints, each the
 * difference between two screenshots. Negative controls then break each thing
 * the gate holds and require it to notice, by the problem it names.
 */
const defaultVersion = (port) => JSON.parse(process.env.LIBTMUX_DOCS_PORT_DEFAULTS || '{}')[port] ?? 'latest'
const PAGES = [
  { label: 'landing', path: '/' },
  { label: 'Go Core', get path() { return `/go/${defaultVersion('go')}/core/` } },
]
const WIDTHS = [390, 1440]
const SCHEMES = ['light', 'dark']
const MODES = { normal: 'in the page', fullscreen: 'full screen', expanded: 'expanded' }
const CENTRE_TOLERANCE = 0.5
const LINE_TOLERANCE = 1
// The frame's standard 0.75rem start padding: the code's first character starts this far inside the border.
const CODE_PADDING = 12
const CODE_TOLERANCE = 1
// The narrowest target a fine and a coarse pointer may get, from the touch-target scale.
const TARGET_WIDTH = { fine: 24, coarse: 44 }
// A pixel differs between two screenshots by more than this channel sum, and a column or row counts once it holds two
// such pixels. A layer that has just been hidden can leave a pixel at its edge a few levels off for a frame or two.
const DIFFERS = 24
const AT_LEAST = 2
// Transparent rather than hidden, so a bead under the pointer keeps its hover while the rail is out of the picture.
const HIDE_RAIL = '.expressive-code .core-hang { opacity: 0 !important; }'
const HIDE_INK = '.expressive-code pre, .expressive-code pre * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }'
const HIDE_EDGE = '.home-example-player, .home-example-player * { --color-edge: transparent !important; }'
const HIDE_FOCUS_RING = '.expressive-code .core-step:focus-visible { outline-color: transparent !important; }'

const settle = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

async function screenshot(page, clip, css = []) {
  const tags = []
  for (const content of css) tags.push(await page.addStyleTag({ content }))
  await settle(page)
  await page.waitForTimeout(100)
  const png = PNG.sync.read(await page.screenshot({ clip, animations: 'disabled', caret: 'hide' }))
  for (const tag of tags) await tag.evaluate((node) => node.remove())
  return png
}

/** Where two screenshots of one clip differ: a count of differing pixels per column, and the box of the columns and rows that differ. */
function difference(a, b, clip, rows = [0, a.height]) {
  const columns = Array.from({ length: a.width }, () => 0)
  const lines = Array.from({ length: a.height }, () => 0)
  for (let y = Math.max(0, rows[0]); y < Math.min(a.height, rows[1]); y++) {
    for (let x = 0; x < a.width; x++) {
      const i = (a.width * y + x) * 4
      if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) <= DIFFERS) continue
      columns[x]++
      lines[y]++
    }
  }
  const first = (counts) => counts.findIndex((count) => count >= AT_LEAST)
  const last = (counts) => counts.findLastIndex((count) => count >= AT_LEAST)
  if (first(columns) < 0) return { columns }
  return { columns, left: clip.x + first(columns), right: clip.x + last(columns) + 1, top: clip.y + first(lines), bottom: clip.y + last(lines) + 1 }
}

/**
 * A border is a run of columns that changes on nearly every row of the clip when the edge colour goes. The run nearest
 * `near` is the one measured, so another edge in the clip, such as a card's border beside the code's, is not averaged in.
 */
function border(bare, edgeless, clip, near) {
  const runs = []
  difference(bare, edgeless, clip).columns.forEach((count, x) => {
    if (count < bare.height * 0.9) return
    const run = runs.at(-1)
    if (run && run.end === x) { run.end = x + 1; run.weight += count; run.sum += count * (clip.x + x + 0.5) } else runs.push({ end: x + 1, weight: count, sum: count * (clip.x + x + 0.5) })
  })
  return runs.map((run) => run.sum / run.weight).sort((a, b) => Math.abs(a - near) - Math.abs(b - near))[0]
}

/**
 * Light a step on the player on screen. A bead: the last step with its line to itself before the first shared line, or
 * the last but one where no line is shared, so visited and upcoming markers, and an upcoming pill, lie near it. A pill:
 * the first step on a shared line. Its line is then centred in the code's view, as far as the code scrolls, so the same
 * step is measured at the same place however the code was scrolled before.
 */
async function light(page, kind) {
  const chosen = await page.evaluate((kind) => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    const view = player && [...player.querySelectorAll('.home-example-view')].find(visible)
    const rail = view?.querySelector('.expressive-code .core-hang')
    if (!rail) return { missing: true }
    const beads = [...rail.querySelectorAll(':scope > .core-hang__in > .core-step')]
    const shared = rail.querySelector(':scope > .core-hang__in > .core-step-group > .core-step')
    const step = kind === 'pill' ? shared : (shared ? beads.filter((bead) => Number(bead.dataset.n) < Number(shared.dataset.n)).at(-1) : beads.at(-2)) ?? beads[0]
    step?.click()
    return { n: step?.dataset.n, line: step && Number(step.dataset.line) }
  }, kind)
  if (!chosen.n) return chosen
  await page.waitForFunction((n) => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    const view = player && [...player.querySelectorAll('.home-example-view')].find(visible)
    return view?.querySelector(`.core-hang .core-step.is-current[data-n="${n}"]`)
  }, chosen.n, { timeout: 5000 })
  await page.evaluate((line) => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    const pre = [...player.querySelectorAll('.home-example-view')].find(visible).querySelector('.expressive-code pre')
    const preBox = pre.getBoundingClientRect()
    const row = pre.querySelectorAll('.ec-line')[line - 1].getBoundingClientRect()
    const top = Math.max(0, preBox.top)
    const bottom = Math.min(innerHeight, preBox.top + pre.clientHeight)
    pre.scrollTop += (row.top + row.bottom) / 2 - (top + bottom) / 2
  }, chosen.line)
  await settle(page)
  return chosen
}

/**
 * The player's mode, the code's rows on screen, where the element with the border starts, and each marker on screen:
 * every bead, and each shared line's pill, named by the state it is drawn in, with its box and its line's middle.
 */
async function onScreen(page) {
  return page.evaluate(() => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    const view = player && [...player.querySelectorAll('.home-example-view')].find(visible)
    const rail = view?.querySelector('.expressive-code .core-hang')
    if (!rail) return { missing: true }
    const pre = view.querySelector('.expressive-code pre')
    const lines = pre.querySelectorAll('.ec-line')
    const preBox = pre.getBoundingClientRect()
    const top = Math.max(0, preBox.top)
    const bottom = Math.min(innerHeight, preBox.top + pre.clientHeight)
    const edge = player.matches(':fullscreen, [data-expanded]') ? player.querySelector(':scope > .home-example-stage > .home-example-code') : player
    const markers = []
    for (const marker of rail.querySelectorAll(':scope > .core-hang__in > :is(.core-step, .core-step-group)')) {
      const box = marker.getBoundingClientRect()
      if (box.top < top || box.bottom > bottom) continue
      const line = lines[Number(marker.dataset.line) - 1]?.getBoundingClientRect()
      let what
      let lit = false
      if (marker.matches('.core-step-group')) {
        lit = Boolean(marker.querySelector(':scope > .core-step.is-current'))
        const state = marker.querySelector(':scope > .core-step.is-rest') ? 'resting' : marker.querySelector(':scope > .core-step:not(.is-visited)') ? 'upcoming' : 'visited'
        what = lit ? 'the lit pill' : `the ${state} pill on line ${marker.dataset.line}`
      } else {
        lit = marker.matches('.is-current')
        const held = [marker.matches(':hover') && 'hovered', marker.matches(':focus-visible') && 'focused'].filter(Boolean).join(', ')
        const state = marker.matches('.is-rest') ? 'resting' : marker.matches('.is-visited') ? 'visited' : 'upcoming'
        what = lit ? `the ${held ? `${held} ` : ''}lit bead` : `step ${marker.dataset.n}'s ${held ? `${held}, ` : ''}${state} bead`
      }
      markers.push({ what, lit, top: box.top, bottom: box.bottom, line: line && (line.top + line.bottom) / 2 })
    }
    const mode = document.fullscreenElement === player ? 'full screen' : player.hasAttribute('data-expanded') ? 'expanded' : 'in the page'
    return { mode, edge: edge.getBoundingClientRect().left, rows: { top, bottom }, markers, rest: !rail.querySelector('.core-step.is-current') }
  })
}

/**
 * Where the code's first character starts (a range over the first character of the first line that is not indented),
 * and the inner edge of the border at the code's start. Both are layout positions: a painted border snaps to whole pixels, and text does not.
 */
async function codeStart(page) {
  return page.evaluate(() => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    const pre = [...player.querySelectorAll('.home-example-view')].find(visible).querySelector('.expressive-code pre')
    const edge = player.matches(':fullscreen, [data-expanded]') ? player.querySelector(':scope > .home-example-stage > .home-example-code') : player
    const lines = [...pre.querySelectorAll('.ec-line')]
    const index = lines.findIndex((line) => /^\S/.test(line.textContent))
    if (index < 0) return null
    const walker = document.createTreeWalker(lines[index], NodeFilter.SHOW_TEXT, { acceptNode: (node) => node.data.length ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP })
    const range = document.createRange()
    const text = walker.nextNode()
    range.setStart(text, 0)
    range.setEnd(text, 1)
    return { x: range.getBoundingClientRect().left + pre.scrollLeft, edge: edge.getBoundingClientRect().left + parseFloat(getComputedStyle(edge).borderInlineStartWidth), line: index + 1 }
  })
}

/** The program's lines that wrap: each line box taller than one row of the code, the height of its shortest line. */
async function wrapped(page) {
  return page.evaluate(() => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    const pre = [...player.querySelectorAll('.home-example-view')].find(visible).querySelector('.expressive-code pre')
    const heights = [...pre.querySelectorAll('.ec-line')].map((line) => line.getBoundingClientRect().height)
    const row = Math.min(...heights.filter((height) => height > 0))
    return heights.flatMap((height, index) => height > row * 1.5 ? [{ line: index + 1, rows: Math.round(height / row) }] : [])
  })
}

/**
 * Measure every marker on screen from one pair of screenshots, with the rail and without it: each painted centre against
 * the border, each paint's end against the code's first ink and first character (`known.code`), and each painted middle
 * against its line's. The border and the ink are measured here unless this state's are known already. `css` is applied
 * to both screenshots.
 *
 * @param {import('playwright').Page} page
 * @param {{ border?: number, ink?: number, code?: number }} [known]
 * @param {string[]} [css]
 */
async function measureMarkers(page, known = {}, css = []) {
  const seen = await onScreen(page)
  const clip = { x: Math.max(0, Math.floor(seen.edge) - 28), y: Math.floor(seen.rows.top), width: 80, height: Math.floor(seen.rows.bottom) - Math.floor(seen.rows.top) }
  const drawn = await screenshot(page, clip, css)
  const bare = await screenshot(page, clip, [...css, HIDE_RAIL])
  const ink = 'ink' in known ? known.ink : difference(bare, await screenshot(page, clip, [...css, HIDE_RAIL, HIDE_INK]), clip).left
  const edge = 'border' in known ? known.border : border(bare, await screenshot(page, clip, [...css, HIDE_RAIL, HIDE_EDGE]), clip, seen.edge)
  const problems = []
  if (!('border' in known) && edge === undefined) problems.push('no border is painted at the code\'s start')
  if (!('ink' in known) && ink === undefined) problems.push('no code ink beside the rail')
  const markers = seen.markers.map(({ what, lit, top, bottom, line }) => {
    const paint = difference(drawn, bare, clip, [Math.floor(top) - clip.y, Math.ceil(bottom) - clip.y])
    const result = { what, lit, paint: paint.left === undefined ? undefined : [paint.left, paint.right] }
    if (!result.paint) { problems.push(`${what} is not painted`); return result }
    if (edge !== undefined) {
      const centre = (paint.left + paint.right) / 2
      result.offset = centre - edge
      if (Math.abs(result.offset) > CENTRE_TOLERANCE) problems.push(`${what}'s painted centre at ${centre} is ${result.offset.toFixed(2)}px off the border at ${edge}`)
    }
    if (ink !== undefined) {
      result.gap = ink - paint.right
      if (paint.right > ink) problems.push(`${what}'s paint reaches the code's first ink (paint ends at ${paint.right}, ink starts at ${ink})`)
    }
    if (known.code !== undefined && paint.right > known.code) problems.push(`${what}'s paint reaches the code's first character (paint ends at ${paint.right}, the code starts at ${known.code.toFixed(1)})`)
    if (line !== undefined) {
      const middle = (paint.top + paint.bottom) / 2
      result.drop = middle - line
      if (Math.abs(result.drop) > LINE_TOLERANCE) problems.push(`${what}'s painted middle at ${middle} is ${result.drop.toFixed(2)}px off its line's at ${line.toFixed(2)}`)
    }
    return result
  })
  return { problems, border: edge, ink, markers, mode: seen.mode, rest: seen.rest }
}

/** Each marker on screen: its target's box and what the target's outermost and innermost pixels return. And what clips a target or a painted marker. */
async function targets(page, paints) {
  return page.evaluate((paints) => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    const view = [...player.querySelectorAll('.home-example-view')].find(visible)
    const pre = view.querySelector('.expressive-code pre')
    const rail = view.querySelector('.expressive-code .core-hang')
    const preBox = pre.getBoundingClientRect()
    const top = Math.max(0, preBox.top)
    const bottom = Math.min(innerHeight, preBox.top + pre.clientHeight)
    const name = (element) => element ? `${element.tagName.toLowerCase()}${element.className && typeof element.className === 'string' ? `.${element.className.trim().split(/\s+/).join('.')}` : ''}` : 'nothing'
    const reached = []
    for (const marker of rail.querySelectorAll(':scope > .core-hang__in > :is(.core-step, .core-step-group)')) {
      const box = marker.getBoundingClientRect()
      if (box.top < top || box.bottom > bottom) continue
      // A step's target is its ::after; a closed group's is the steps that lie under its pill.
      const target = marker.matches('.core-step-group') ? marker.querySelector(':scope > .core-step').getBoundingClientRect() : (() => {
        const after = getComputedStyle(marker, '::after')
        const left = box.left + parseFloat(after.left)
        return { left, right: left + parseFloat(after.width), top: box.top + parseFloat(after.top), bottom: box.bottom - parseFloat(after.bottom) }
      })()
      const y = box.top + box.height / 2
      const at = (x) => document.elementFromPoint(x, y)
      const outer = at(target.left + 0.5)
      const inner = at(target.right - 0.5)
      reached.push({
        n: marker.dataset.n ?? `${marker.dataset.sharedCount} on line ${marker.dataset.line}`,
        left: target.left, right: target.right, top: target.top, bottom: target.bottom,
        outer: outer && marker.contains(outer) ? null : name(outer), inner: inner && marker.contains(inner) ? null : name(inner),
      })
    }
    // What must not be cut: every target, and each marker's paint.
    const spans = [...reached.map((target) => ({ what: `step ${target.n}'s target`, left: target.left, right: target.right })), ...paints]
    const clips = []
    for (let element = rail; element && element !== document.documentElement.parentNode; element = element.parentElement) {
      const style = getComputedStyle(element)
      const box = element.getBoundingClientRect()
      const cuts = []
      if (style.overflowX !== 'visible' || /paint|strict|content/.test(style.contain)) {
        cuts.push({ how: `overflow-x: ${style.overflowX}`, left: box.left + parseFloat(style.borderLeftWidth), right: box.right - parseFloat(style.borderRightWidth) })
      }
      if (style.clipPath !== 'none') {
        const inset = /^inset\(([^)]*)\)$/.exec(style.clipPath)?.[1].split(/\s+/).map(parseFloat)
        const [t, r = t, , l = r] = inset ?? [0]
        cuts.push({ how: `clip-path: ${style.clipPath}`, left: box.left + l, right: box.right - r })
      }
      for (const cut of cuts) {
        for (const span of spans) {
          if (span.left < cut.left - 0.01 || span.right > cut.right + 0.01) clips.push(`${name(element)} (${cut.how}) clips ${span.what}: ${span.left.toFixed(1)}-${span.right.toFixed(1)} is outside ${cut.left.toFixed(1)}-${cut.right.toFixed(1)}`)
        }
      }
    }
    return { reached, clips, coarse: matchMedia('(pointer: coarse)').matches }
  }, paints)
}

/** What is wrong with the targets on screen: too narrow, overlapping, not returning their marker, or clipped. */
async function targetProblems(page, paints) {
  const { reached, clips, coarse } = await targets(page, paints)
  const least = TARGET_WIDTH[coarse ? 'coarse' : 'fine']
  const problems = []
  for (const target of reached) {
    const width = target.right - target.left
    if (width < least - 0.01) problems.push(`step ${target.n}'s target is ${width.toFixed(1)}px wide, under the ${least}px a ${coarse ? 'coarse' : 'fine'} pointer needs`)
    if (target.outer) problems.push(`the outermost pixel of step ${target.n}'s target, at ${target.left.toFixed(1)}, returns ${target.outer} instead of the marker`)
    if (target.inner) problems.push(`the innermost pixel of step ${target.n}'s target, at ${target.right.toFixed(1)}, returns ${target.inner} instead of the marker`)
  }
  reached.forEach((a, i) => reached.slice(i + 1).forEach((b) => {
    const across = Math.min(a.right, b.right) - Math.max(a.left, b.left)
    const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
    if (across > 0.01 && down > 0.01) problems.push(`step ${a.n}'s target overlaps step ${b.n}'s by ${down.toFixed(1)}px`)
  }))
  return { problems: [...problems, ...clips], reached }
}

/**
 * Put the pointer on the lit bead (where the pointer can hover) and give it keyboard focus, as a reader previewing a step
 * or tabbing to the markers does. It returns whether the bead took each state, so a state the gate could not reach is named.
 */
async function hold(page) {
  const lit = await page.evaluate(() => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    const bead = [...player.querySelectorAll('.home-example-view')].find(visible).querySelector('.core-hang .core-step.is-current')
    const box = bead.getBoundingClientRect()
    return { x: box.left + box.width / 2, y: box.top + box.height / 2, hover: matchMedia('(hover: hover)').matches }
  })
  // A key press first, so the focus that follows is drawn as keyboard focus.
  await page.keyboard.press('Shift')
  if (lit.hover) await page.mouse.move(lit.x, lit.y)
  const held = await page.evaluate(() => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    const bead = [...player.querySelectorAll('.home-example-view')].find(visible).querySelector('.core-hang .core-step.is-current')
    bead.focus({ preventScroll: true })
    return { hovered: bead.matches(':hover'), focused: bead.matches(':focus-visible') }
  })
  await settle(page)
  return { ...held, hover: lit.hover }
}

async function letGo(page) {
  await page.mouse.move(0, 0)
  await page.evaluate(() => document.activeElement?.blur())
  await settle(page)
}

/**
 * Measure one state of the player on screen: every marker at rest, with a bead lit, with that bead under the pointer and
 * focused, and with a shared-line pill lit. Every problem is a sentence that names what is wrong.
 */
async function measureRail(page) {
  const first = await onScreen(page)
  if (first.missing) return { problems: ['no player with a rail is on screen'] }
  const where = first.mode
  const problems = new Set()
  const add = (label, list) => { for (const problem of list) problems.add(`${where}${label ? `, ${label}` : ''}: ${problem}`) }
  const measured = { mode: where, passes: { rest: 0, lit: 0, held: 0, pill: 0 }, offsets: [], gaps: [], drops: [] }
  const count = (name, pass) => {
    for (const marker of pass.markers) {
      measured.passes[name]++
      if (marker.offset !== undefined) measured.offsets.push(Math.abs(marker.offset))
      if (marker.gap !== undefined) measured.gaps.push(marker.gap)
      if (marker.drop !== undefined) measured.drops.push(Math.abs(marker.drop))
    }
  }
  const spans = (pass) => pass.markers.filter((marker) => marker.paint).map((marker) => ({ what: marker.what, left: marker.paint[0], right: marker.paint[1] }))
  let targetCount = 0
  let outermost = Infinity
  const readTargets = async (label, paints, { none = false } = {}) => {
    const { problems: found, reached } = await targetProblems(page, paints)
    if (!reached.length && !none) found.push('no marker is on screen')
    add(label, found)
    targetCount += reached.length
    outermost = Math.min(outermost, ...reached.map((target) => target.left))
  }

  const lines = await wrapped(page)
  if (lines.length) add('', [`line ${lines[0].line} wraps onto ${lines[0].rows} rows${lines.length > 1 ? `, and ${lines.length - 1} more of the program's lines wrap` : ''}`])
  const start = await codeStart(page)
  if (!start) add('', ['no line of the code starts unindented'])
  else {
    measured.code = start.x - start.edge
    if (Math.abs(measured.code - CODE_PADDING) > CODE_TOLERANCE) add('', [`the code's first character starts at ${start.x.toFixed(1)}, ${measured.code.toFixed(1)}px inside the border, where the frame's standard padding puts it ${CODE_PADDING}px in (line ${start.line})`])
  }

  // As the mode opens. In the page at a narrow width the program's first steps can lie below the code's view, so no marker need be on screen.
  const rest = await measureMarkers(page, { code: start?.x })
  const opening = rest.rest ? 'at rest' : 'as it opens'
  add(opening, rest.problems)
  count('rest', rest)
  await readTargets(opening, spans(rest), { none: true })
  const known = { border: rest.border, code: start?.x }

  const alone = await light(page, 'bead')
  if (!alone.n) return { problems: [...problems, `${where}: no step has its line to itself, so none can be lit alone`] }
  const label = `with step ${alone.n} lit`
  const beads = await measureMarkers(page, known)
  const bead = beads.markers.find((marker) => marker.lit)
  if (!bead) return { problems: [...problems, `${where}, ${label}: its marker is not on screen`] }
  add(label, beads.problems)
  count('lit', beads)
  Object.assign(measured, { step: alone.n, border: rest.border, bead: bead.paint, ink: beads.ink, offset: bead.offset, gap: bead.gap })
  await readTargets(label, spans(beads))

  // The same bead under the pointer and with keyboard focus. Its dot is measured, not the focus ring drawn around its line.
  const held = await hold(page)
  const heldLabel = `with step ${alone.n} lit${held.hover ? ', under the pointer' : ''} and focused`
  if (held.hover && !held.hovered) add(heldLabel, [`step ${alone.n}'s bead did not take the pointer's hover`])
  if (!held.focused) add(heldLabel, [`step ${alone.n}'s bead did not take keyboard focus`])
  const touched = await measureMarkers(page, { ...known, ink: beads.ink }, [HIDE_FOCUS_RING])
  await letGo(page)
  add(heldLabel, touched.problems)
  count('held', touched)
  measured.hovered = held.hovered
  measured.focused = held.focused

  // A line that holds several steps draws one pill, the widest marker and so the nearest to the code.
  const shared = await light(page, 'pill')
  if (shared.n) {
    const pillLabel = `with step ${shared.n} lit`
    const pills = await measureMarkers(page, known)
    const pill = pills.markers.find((marker) => marker.lit)
    if (!pill) add(pillLabel, ['its pill is not on screen'])
    else {
      add(pillLabel, pills.problems)
      count('pill', pills)
      Object.assign(measured, { pill: pill.paint, pillOffset: pill.offset, pillGap: pill.gap })
      await readTargets(pillLabel, spans(pills))
    }
  }
  return { problems: [...problems], measured: { ...measured, targets: targetCount, outermost } }
}

async function openPage(page, base, path) {
  await page.goto(`${base}${path}`, { waitUntil: 'load' })
  await page.waitForFunction(() => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    return player?.querySelector('[data-core-plan][data-live]') && player.querySelector('.core-hang .core-step')
  }, null, { timeout: 60000 })
  await page.evaluate(() => document.fonts.ready)
}

/** Bring the player on screen in a mode: in the page, or through its full screen button. */
async function enter(page, mode) {
  await page.evaluate(() => {
    const visible = (element) => { const box = element.getBoundingClientRect(); return box.width > 0 && box.height > 0 }
    const player = [...document.querySelectorAll('.home-example-player')].find(visible)
    player.scrollIntoView({ block: 'start' })
    scrollBy(0, -60)
  })
  if (mode !== 'normal') {
    await page.locator('.home-example-player:visible [data-action="fullscreen"]').first().click()
    await page.waitForFunction((mode) => mode === 'fullscreen' ? document.fullscreenElement?.matches('.home-example-player') : document.querySelector('.home-example-player[data-expanded]'), mode)
  }
  await settle(page)
}

async function leave(page, mode) {
  if (mode === 'normal') return
  await page.locator('.home-example-player:visible [data-action="fullscreen"]').first().click()
  await page.waitForFunction(() => !document.fullscreenElement && !document.querySelector('.home-example-player[data-expanded]'))
}

/** A context for one pointer, width and scheme; refusing full screen makes the button expand the player instead. */
async function open(browser, base, { width, scheme, coarse, expanded }) {
  const context = await newCheckContext(browser, base, {
    viewport: { width, height: 900 }, colorScheme: scheme, reducedMotion: 'reduce',
    ...(coarse ? { hasTouch: true, isMobile: true } : {}),
  })
  if (expanded) await context.addInitScript(() => { Element.prototype.requestFullscreen = function () { return Promise.reject(new Error('refused')) } })
  const page = await context.newPage()
  page.setDefaultTimeout(process.env.CI ? 20000 : 10000)
  page.setDefaultNavigationTimeout(60000)
  return { context, page }
}

/** Where full screen and expanded put the border, the lit bead or the code's first ink in different places. */
function disagreement(full, expanded) {
  const names = { border: 'border', bead: 'lit bead', ink: 'code\'s first ink' }
  const apart = Object.keys(names).filter((key) => JSON.stringify(full[key]) !== JSON.stringify(expanded[key]))
  if (apart.length) return `full screen and expanded disagree on the ${apart.map((key) => `${names[key]} (${JSON.stringify(full[key])} and ${JSON.stringify(expanded[key])})`).join(', ')}`
}

/** Each fault the gate holds against, and the problem it must name for it. */
const CONTROLS = [
  { fault: 'a padding on the code view', css: '.home-example-player .home-example-stage > .home-example-code > .home-example-view { padding-inline-start: 4px !important; }', names: /off the border/ },
  { fault: 'a margin on the code frame', css: '.home-example-player .home-example-stage > .home-example-code > .home-example-view .expressive-code { margin-inline-start: 4px !important; }', names: /off the border/ },
  { fault: 'the rail back at its old 0.25rem inset', css: '.expressive-code .core-hang { inset-inline-start: 0.25rem !important; }', names: /off the border/ },
  { fault: 'a card that clips', css: '.home-example-player { overflow: hidden !important; }', names: /\(overflow-x: hidden\) clips/ },
  { fault: 'a full-screen code column that clips', mode: 'fullscreen', css: '.home-example-player:fullscreen .home-example-stage > .home-example-code { overflow: hidden !important; }', names: /\(overflow-x: hidden\) clips/ },
  { fault: 'the card\'s border back in full screen', mode: 'fullscreen', agree: true, css: '.home-example-player:fullscreen { border: var(--mcp-edge) solid var(--color-edge) !important; }', names: /full screen and expanded disagree/ },
  { fault: 'a full-screen code column without its border', mode: 'fullscreen', css: '.home-example-player:fullscreen .home-example-stage > .home-example-code { border-inline-start-width: 0 !important; }', names: /no border is painted/ },
  { fault: 'the code\'s padding cut to 0.25rem', css: '.home-example-player .home-example-stage > .home-example-code > .home-example-view .expressive-code { --ec-codePadInl: 0.25rem !important; }', names: /lit bead's paint reaches the code's first ink/ },
  { fault: 'the code\'s padding back at 1.5rem', css: '.home-example-player .home-example-stage > .home-example-code > .home-example-view .expressive-code { --ec-codePadInl: 1.5rem !important; }', names: /the code's first character starts .* inside the border/ },
  { fault: 'the code pushed 0.75rem right by a margin', css: '.expressive-code pre > code { margin-inline-start: 0.75rem !important; }', names: /the code's first character starts .* inside the border/ },
  { fault: 'a halo four times as wide', css: '.expressive-code .core-step.is-current::before { box-shadow: 0 0 0 12px color-mix(in srgb, var(--player-accent) 25%, transparent) !important; }', names: /lit bead's paint reaches the code's first ink/ },
  { fault: 'a shared-line pill 8px wider', css: '.home-example-player { --core-pill-extra: 14px !important; }', names: /lit pill('s painted centre .* off the border|'s paint reaches the code)/ },
  { fault: 'a bead 3px below its line', css: '.expressive-code .core-hang__in { translate: 0 3px !important; }', names: /off its line/ },
  { fault: 'a target shrunk to 0.5rem', css: '.home-example-player { --core-hit: 0.5rem !important; }', names: /target is .*px wide, under the 24px/ },
  { fault: 'targets reaching 0.5rem into the next line', css: '.expressive-code .core-step::after { inset-block: -0.5rem !important; }', names: /target overlaps step/ },
  { fault: 'every bead but the lit one 0.5rem into the code', css: '.expressive-code .core-step:not(.is-current)::before { translate: 0.5rem 0 !important; }', names: /step \d+'s [\w, ]*bead's painted centre .* off the border/ },
  { fault: 'a bead under the pointer 0.5rem into the code', css: '.expressive-code .core-step:hover::before { translate: 0.5rem 0 !important; }', names: /hovered, focused lit bead's painted centre .* off the border/ },
  { fault: 'a wider rail and a pill that fills it, centred and over the code', css: '.home-example-player { --gutter-w: 23px !important; --core-pill-extra: 14px !important; }', names: /lit pill's paint reaches the code's first character/ },
  { fault: 'a lit pill 3px below its line', css: '.expressive-code .core-step-group:has(> .core-step.is-current)::before { translate: 0 3px !important; }', names: /lit pill's painted middle .* off its line/ },
  { fault: 'a code view that clips by clip-path', css: '.home-example-player .home-example-stage > .home-example-code > .home-example-view { clip-path: inset(0) !important; }', names: /\(clip-path: inset\(0px\)\) clips/ },
  { fault: 'program lines that wrap', css: '.home-example-player .expressive-code pre, .home-example-player .expressive-code pre > code, .home-example-player .expressive-code .ec-line, .home-example-player .expressive-code .ec-line .code { white-space: pre-wrap !important; overflow-wrap: anywhere !important; }', names: /line \d+ wraps onto/ },
  { fault: 'a rail clipped 0.25rem past its edge, on a coarse pointer', coarse: true, css: '.expressive-code .core-hang { clip-path: inset(0 -14rem 0 -0.25rem) !important; }', names: /outermost pixel .* returns/ },
  { fault: 'the rail at its old 0.25rem inset on a coarse pointer only', coarse: true, css: '@media (pointer: coarse) { .expressive-code .core-hang { inset-inline-start: 0.25rem !important; } }', names: /lit bead's painted centre .* off the border/ },
  { fault: 'a focused bead 0.5rem into the code, on a coarse pointer', coarse: true, css: '.expressive-code .core-step:focus-visible::before { translate: 0.5rem 0 !important; }', names: /focused lit bead's painted centre .* off the border/ },
]

async function negativeControls(browser, base, expanded) {
  const caught = []
  const [width, scheme, entry] = [WIDTHS[0], SCHEMES[0], PAGES[0]]
  for (const coarse of [false, true]) {
    const { context, page } = await open(browser, base, { width, scheme, coarse })
    try {
      await openPage(page, base, entry.path)
      for (const control of CONTROLS.filter((entry) => Boolean(entry.coarse) === coarse)) {
        const mode = control.mode ?? 'normal'
        const run = `the ${entry.label} page at ${width}, ${scheme}, ${coarse ? 'coarse' : 'fine'} pointer, ${MODES[mode]}`
        await enter(page, mode)
        const before = await measureRail(page)
        assert.deepEqual(before.problems, [], `The rail is not in place on ${run} before the control for ${control.fault}: ${before.problems.join('; ')}`)
        const tag = await page.addStyleTag({ content: control.css })
        await settle(page)
        const after = await measureRail(page)
        if (control.agree) after.problems.push(disagreement(after.measured, expanded) ?? 'full screen and expanded agree')
        await tag.evaluate((node) => node.remove())
        await settle(page)
        await leave(page, mode)
        const named = after.problems.find((problem) => control.names.test(problem))
        assert(named, `The rail gate did not notice ${control.fault} on ${run}: ${after.problems.length ? after.problems.join('; ') : 'no problem found'}`)
        caught.push(`${control.fault}: ${named}`)
      }
    } finally { await context.close() }
  }
  return caught
}

export async function checkPlayerRail(browser, base) {
  const results = []
  const failures = []
  let reference
  for (const coarse of [false, true]) {
    for (const width of WIDTHS) {
      for (const scheme of coarse ? SCHEMES.slice(0, 1) : SCHEMES) {
        for (const modes of [['normal', 'fullscreen'], ['expanded']]) {
          const { context, page } = await open(browser, base, { width, scheme, coarse, expanded: modes[0] === 'expanded' })
          try {
            for (const entry of PAGES) {
              for (const mode of modes) {
                // A fresh load, so every mode opens at rest.
                await openPage(page, base, entry.path)
                await enter(page, mode)
                const { problems, measured } = await measureRail(page)
                await leave(page, mode)
                const run = `${entry.label} at ${width}, ${scheme}, ${coarse ? 'coarse' : 'fine'} pointer`
                results.push({ run, ...measured })
                // The controls compare a fault in full screen with the first page expanded at the first width and scheme.
                if (!coarse && width === WIDTHS[0] && scheme === SCHEMES[0] && entry === PAGES[0] && mode === 'expanded') reference = measured
                failures.push(...problems.map((problem) => `${run}, ${problem}`))
              }
            }
          } finally { await context.close() }
        }
      }
    }
  }
  for (const full of results.filter((result) => result.mode === 'full screen' && result.offset !== undefined)) {
    const expanded = results.find((result) => result.run === full.run && result.mode === 'expanded')
    const apart = expanded && disagreement(full, expanded)
    if (apart) failures.push(`${full.run}, ${apart}`)
  }
  assert.deepEqual(failures, [], `Player rail:\n${failures.join('\n')}`)
  const painted = results.filter((result) => result.offset !== undefined)
  const states = WIDTHS.length * (SCHEMES.length + 1) * 3
  assert.equal(painted.length, PAGES.length * states, `Only ${painted.length} states had a lit bead and a border to measure`)
  const pills = results.filter((result) => result.pillOffset !== undefined)
  assert(pills.length >= states, `Only ${pills.length} states had a shared-line pill to measure, short of one in each of ${states}`)
  const hovered = painted.filter((result) => result.hovered)
  assert.equal(hovered.length, PAGES.length * WIDTHS.length * SCHEMES.length * 3, `Only ${hovered.length} states had a bead under the pointer to measure`)
  const caught = await negativeControls(browser, base, reference)
  const all = (key) => painted.flatMap((result) => result[key])
  const passes = Object.fromEntries(['rest', 'lit', 'held', 'pill'].map((name) => [name, painted.reduce((total, result) => total + result.passes[name], 0)]))
  const targets = results.reduce((total, result) => total + result.targets, 0)
  console.log(`Player rail: ${painted.length} states (${PAGES.map((entry) => entry.label).join(' and ')} pages at ${WIDTHS.join(', ')} pixels, a fine pointer in ${SCHEMES.join(' and ')} and a coarse pointer in ${SCHEMES[0]}, in the page, full screen and expanded): `
    + `${Object.values(passes).reduce((a, b) => a + b)} beads and pills (${passes.rest} at rest, ${passes.lit} with a bead lit, ${passes.held} with that bead focused and, on a fine pointer, hovered, ${passes.pill} with a pill lit) at most ${Math.max(...all('offsets'))}px off the border, at least ${Math.min(...all('gaps'))}px clear of the code's first ink and at most ${Math.max(...all('drops')).toFixed(2)}px off their lines' middles, `
    + `a lit pill in ${pills.length} of them; no line of the program wraps, the code's first character at most ${Math.max(...painted.map((result) => Math.abs(result.code - CODE_PADDING))).toFixed(2)}px from the frame's ${CODE_PADDING}px padding, and full screen and expanded alike; `
    + `${targets} targets at least ${TARGET_WIDTH.fine} and ${TARGET_WIDTH.coarse}px wide on a fine and a coarse pointer, none overlapping, return their marker at both ends, and nothing clips them; `
    + `negative controls caught ${caught.length} of ${CONTROLS.length} PASS\n${caught.map((line) => `  ${line}`).join('\n')}`)
  return results
}
