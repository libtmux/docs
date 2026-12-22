/** "+N" in the folder tab (`BadgeTab.astro`): how many badges the row hides past its end, and the button that shows the next. */

/** How much of a badge under the row's edge fades. In a narrow row it is a quarter of the row, so that half stays clear. */
const FADE = 16
let page: AbortController | undefined

export function initBadgeRails() {
  // The page left behind would stay in memory with its listeners.
  page?.abort()
  page = new AbortController()
  for (const rail of document.querySelectorAll<HTMLElement>('.api-corner > .api-rail')) initBadgeRail(rail, page.signal)
}

function initBadgeRail(rail: HTMLElement, signal: AbortSignal) {
  const more = rail.nextElementSibling
  const tab = rail.parentElement
  if (!tab || !(more instanceof HTMLButtonElement) || !more.firstElementChild) return
  const count = more.firstElementChild
  const badges = [...rail.children]
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  const behavior = () => reducedMotion.matches ? 'auto' : 'smooth'
  const box = (element: Element) => element.getBoundingClientRect()
  // Browsers round a box's sides and a scroll position one at a time, so each comparison allows for a pixel or half of one.
  const past = () => badges.filter((badge) => box(badge).right > box(rail).right + 0.5)
  const before = () => badges.filter((badge) => box(badge).left < box(rail).left - 0.5)
  const furthest = () => rail.scrollWidth - rail.clientWidth
  const soft = () => Math.min(FADE, rail.clientWidth / 4)
  const atEnd = () => rail.scrollLeft >= furthest() - 1

  /** Fade a badge that runs under an edge, or hide it where less than the fade would show. */
  const fade = () => {
    const { left, right } = box(rail), depth = soft()
    for (const [side, at] of [['start', left], ['end', right]] as const) {
      const cut = badges.map(box).find((badge) => badge.left < at - 0.5 && badge.right > at + 0.5)
      const shown = !cut ? 0 : side === 'start' ? cut.right - left : right - cut.left
      rail.style.setProperty(`--cut-${side}`, `${shown < depth ? shown : 0}px`)
      rail.style.setProperty(`--fade-${side}`, `${shown < depth ? 0 : depth}px`)
    }
  }
  const update = () => {
    // The row has the button's room too when the button is not needed.
    const room = more.hidden ? 0 : box(more).width + parseFloat(window.getComputedStyle(tab).columnGap)
    const over = furthest() > room + 1
    // Source takes the focus of a button that goes away. The badges with a preview card would open it.
    if (!over && document.activeElement === more) tab.querySelector<HTMLElement>(':scope > .api-source-anchor')?.focus({ preventScroll: true })
    more.hidden = !over
    if (over) {
      const back = atEnd()
      const hidden = (back ? before() : past()).length
      count.textContent = back ? `‹ ${hidden}` : `+${hidden}`
      more.setAttribute('aria-label', `${count.textContent} ${back ? 'earlier' : 'more'} ${hidden === 1 ? 'badge' : 'badges'}, scroll to ${hidden === 1 ? 'it' : 'them'}`)
    }
    fade()
  }
  let frame = 0
  const schedule = () => { window.cancelAnimationFrame(frame); frame = window.requestAnimationFrame(update) }

  more.addEventListener('click', () => {
    // The next badge goes to the row's start. One that is there already and still runs past the end is wider than the row, and
    // shows its next part. What was faded at the end is then clear of the fade at the start.
    const [next] = past()
    const step = next ? box(next).left - box(rail).left : 0
    rail.scrollTo({ left: atEnd() ? 0 : rail.scrollLeft + (step > 1 ? step : rail.clientWidth - 2 * soft()), behavior: behavior() })
  }, { signal })
  rail.addEventListener('scroll', schedule, { passive: true, signal })
  // The browser may stop once a corner of the focused badge shows. One wider than the row shows its beginning.
  rail.addEventListener('focusin', ({ target }) => {
    if (target instanceof Element && target !== rail) target.scrollIntoView({ block: 'nearest', inline: box(target).width > rail.clientWidth ? 'start' : 'nearest', behavior: behavior() })
  }, { signal })
  const resized = new ResizeObserver(schedule)
  for (const element of [rail, ...badges]) resized.observe(element)
  signal.addEventListener('abort', () => { resized.disconnect(); window.cancelAnimationFrame(frame) }, { once: true })
  update()
}
