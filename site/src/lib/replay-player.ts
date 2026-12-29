/**
 * The player of a recorded replay: the controls bar and the keys that step
 * through it, shared by the MCP worked example (`components/mcp/McpReplay.astro`)
 * and the Core API example (`components/core/CorePlayer.astro`).
 *
 * The player owns which step is current, the step a reader pinned, the step
 * under the pointer, and playing. A host draws what a step looks like, in its
 * `render`; the player draws the controls from `ReplayControls.astro`'s
 * markup: `[data-controls]` holding `[data-action]` buttons for play, back,
 * forward and fullscreen, the rail's slider (`[data-track]`) with one
 * `[data-mark]` segment per step, and `[data-count]`. Step `n` means the state
 * after the `n`th call, and step 0 the state before the first.
 *
 * Players open at rest on step 1 (when at least one step exists): the opening
 * step is shown, not chosen, the host highlights nothing, and the count reads
 * "Result · N steps". Clicking Play, Next, or step 1's own mark from rest
 * activates step 1, and Previous wraps to the last step before the end.
 * `bindPreview` adds the Hide preview and Show preview button.
 *
 * Full screen takes the browser's full screen, or fills the viewport
 * (`data-expanded`) where the browser refuses it. The player's own listeners
 * on the document end when the router swaps the page.
 */

const REDUCED = '(prefers-reduced-motion: reduce)'

export interface ReplayState {
  /** Calls made so far. */
  step: number
  /** The step the host draws: what the pointer is over, else the pinned step, else the current one. */
  shown: number
  pinned: number | null
  playing: boolean
  /** The player rests: `shown` is only the step it infers, so the host highlights no line or turn. A pin or a preview under the pointer ends it for the moment. */
  rest: boolean
  /** As `rest`, but a preview under the pointer does not end it. */
  resting: boolean
}

export interface ReplayOptions {
  /** How many steps there are now; a host whose steps change with a choice the reader makes calls `refresh`. */
  total: () => number
  /** Draw the state. `scroll` is true when a step has just been played and the host may scroll it into view. */
  render: (state: ReplayState, scroll: boolean) => void
  /** Whether a key pressed while `target` has focus belongs to the player; the body itself always does. */
  ownsKey?: (target: HTMLElement) => boolean
  /** The element that listens for keys, and that a reader tabs to. */
  body: HTMLElement
  /**
   * What the dot for `step` shows: the call, in code, and what it did. With
   * it, a dot under the pointer or focus shows a tooltip, and a pointer over
   * it previews that step as hovering the call's marker does.
   */
  tip?: (step: number) => { call?: string; text: string } | undefined
  /**
   * The pane a reader reads and selects in: the program, or the chat. An
   * autoplaying player pauses when a reader selects text in it, scrolls it or
   * touches it. Nothing in it changes the step; the host's own controls do.
   */
  content?: HTMLElement | null
  /** Play by itself once the player is on screen and still at rest. Off unless the instance opts in, and never under reduced motion. */
  autoplay?: boolean
  /**
   * Open at rest on `opening`, which is shown but not chosen. Ignored for a reader who asked for less motion when
   * `reducedOpening` names another place for them, and when there is no step to rest on. A host that opens on a
   * step a link names leaves it off, so that player is not at rest and does not autoplay.
   */
  rest?: boolean
  /**
   * The step the markup is drawn at and the player opens on: 0 is the state
   * before the first call, `'end'` the last. A page the script has not bound
   * draws this step, so binding changes nothing on screen. A function is read
   * again while the player rests, for a host whose payoff moves with a choice.
   */
  opening?: number | 'end' | (() => number)
  /** Where a reader who asked for less motion opens; `opening` by default. */
  reducedOpening?: number | 'end'
}

export interface ReplayPlayer {
  state: () => ReplayState
  /** Show the state after `step` calls and stop playing. */
  /** Step to the given one; pass `scroll = false` when triggered from a code line so the panel stays put. */
  go: (step: number, scroll?: boolean) => void
  /** Pin a step, or let go of it when it is pinned already. */
  togglePin: (step: number) => void
  hover: (step: number | null) => void
  clearPin: () => void
  /** Draw again, after `total` changed. */
  refresh: () => void
  /** Whether the reader asked for less motion. */
  reduced: boolean
  /** Whether the player is playing by itself, which a reader's selection, scroll or focus stops. */
  autoplaying: () => boolean
}

let tipSeq = 0

/**
 * Bind the controls inside `root`. Nothing is bound, and nothing returned, when
 * the page has no controls (a replay of requests only).
 */
export function bindReplay(root: HTMLElement, options: ReplayOptions): ReplayPlayer | undefined {
  const controls = root.querySelector<HTMLElement>('[data-controls]')
  if (!controls) return undefined
  const { body, render: draw } = options
  const play = root.querySelector<HTMLButtonElement>('[data-action="play"]')!
  const marks = [...root.querySelectorAll<HTMLElement>('[data-mark]')]
  const count = root.querySelector<HTMLElement>('[data-count]')!
  const interval = Number(root.dataset.interval) || 1600
  const reduced = window.matchMedia?.(REDUCED).matches ?? false
  const total = () => options.total()

  const doc = root.ownerDocument
  const track = root.querySelector<HTMLElement>('[data-rail] [data-track]')
  const tip = root.querySelector<HTMLElement>('[data-tip]')
  // The slider's words for a step: its number, and the call and what it did where the host says (`tip`).
  const named = (at: number) => (at === 0 ? undefined : options.tip?.(at))
  const valueText = (at: number, last: number) => {
    const content = named(at)
    const label = content ? [content.call, content.text].filter(Boolean).join(': ') : at === 0 ? 'before the first step' : marks[at - 1]?.dataset.label
    if (tip && !tip.hidden) return `Step ${at} of ${last}`
    return `Step ${at} of ${last}${label ? `: ${label}` : ''}`
  }

  const place = (at: ReplayOptions['opening'], fallback: number) => {
    const value = typeof at === 'function' ? at() : at
    return value === undefined ? fallback : value === 'end' ? total() : Math.min(value, total())
  }
  // At rest the player shows its payoff step (step 1 unless the host names one); a function follows the host's choices.
  let rest = options.rest === true && total() > 0 && !(reduced && options.reducedOpening !== undefined)
  const restStep = () => place(options.opening, 1)
  let step = rest ? restStep() : place(reduced ? options.reducedOpening ?? options.opening : options.opening, 0)
  let pinned: number | null = null
  let hover: number | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let playing = false
  // Once the reader has used a control, or has selected, scrolled or focused in, the replay does not start by itself.
  let touched = false
  // Set while the player plays because the instance asked for it; the reader's selection, scroll or focus ends it.
  let automatic = false

  const use = () => { touched = true; automatic = false; hover = null }
  const stop = () => { playing = false; automatic = false; if (timer) clearTimeout(timer); timer = undefined }
  const state = (): ReplayState => ({ step, shown: hover ?? pinned ?? step, pinned, playing, rest: rest && pinned === null && hover === null, resting: rest && pinned === null })

  function render(scroll = false) {
    const last = total()
    if (step > last) step = last
    if (pinned !== null && pinned > last) pinned = null
    if (last < 1) rest = false
    if (rest) step = restStep()
    marks.forEach((mark) => {
      const position = Number(mark.dataset.mark)
      mark.hidden = position > last
      // At rest the rest step's segment is a hollow ring: shown, not yet reached.
      mark.classList.toggle('is-done', rest ? position < step : position <= step)
      mark.classList.toggle('is-rest', rest && position === step)
      if (position === step) mark.setAttribute('aria-current', 'step')
      else mark.removeAttribute('aria-current')
    })
    track?.setAttribute('aria-valuemax', String(last))
    track?.setAttribute('aria-valuenow', String(step))
    track?.setAttribute('aria-valuetext', valueText(step, last))
    // At rest the count names the result and how many steps lead to it, in a slot reserved for it, so leaving rest moves nothing.
    if (rest) {
      const steps = doc.createElement('span')
      steps.className = 'mcp-replay__count-steps'
      steps.textContent = ` · ${last} steps`
      count.replaceChildren('Result', steps)
    } else count.textContent = `${step}/${last}`
    count.toggleAttribute('data-rest', rest)
    const ended = step >= last && !rest
    const playText = ended && !playing ? 'Replay' : playing ? 'Pause' : 'Play'
    play.setAttribute('aria-label', playText)
    // The button draws its icon from this state (see mcp-replay.css).
    play.dataset.state = playing ? 'pause' : ended ? 'replay' : 'play'
    const playLabel = play.querySelector<HTMLElement>('[data-play-label]')
    if (playLabel) playLabel.textContent = playText
    const current = state()
    root.classList.toggle('is-stepping', !current.rest)
    draw(current, scroll)
  }

  function tick() {
    timer = undefined
    if (!playing) return
    // A panel the reader switched away from, or a page the router swapped out, stops where it is.
    if (!root.isConnected || !(root.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true)) { stop(); render(); return }
    if (step >= total()) { stop(); render(); return }
    step += 1
    render(true)
    if (step >= total()) { stop(); render() } else timer = setTimeout(tick, interval)
  }
  // Play from rest at step 1 highlights step 1 and plays on; from a later rest payoff or the end it plays from step 1.
  function start() {
    use()
    if (rest) {
      rest = false
      if (step > 1) step = 1
    } else if (step >= total()) step = 0
    pinned = null
    playing = true
    render(true)
    timer = setTimeout(tick, interval)
  }
  function go(next: number, scroll = true) {
    use()
    stop()
    rest = false
    pinned = null
    step = Math.max(0, Math.min(total(), next))
    render(scroll)
  }
  function togglePin(frame: number) {
    use()
    stop()
    rest = false
    pinned = pinned === frame ? null : frame
    render()
  }

  root.setAttribute('data-live', '')
  controls.hidden = false
  const fullscreen = root.querySelector<HTMLElement>('[data-action="fullscreen"]')!
  // Listeners on the document and the window end with the page: the router swaps the body and keeps them otherwise.
  const lifetime = new AbortController()
  const { signal } = lifetime
  root.ownerDocument.addEventListener('astro:before-swap', () => { stop(); lifetime.abort() }, { once: true })

  // Next from a payoff starts the program from its first call; from a rest on step 1 it goes on to step 2.
  const stepForward = () => go(rest && step !== 1 ? 1 : step + 1)

  play.addEventListener('click', () => { if (playing) { stop(); render() } else start() })
  root.querySelector('[data-action="back"]')!.addEventListener('click', () => go(step - 1))
  root.querySelector('[data-action="forward"]')!.addEventListener('click', stepForward)
  // A tip above the rail names a step: "n · call what it did", one line, clamped to the rail's width and cut with an ellipsis.
  if (tip && !tip.id) tip.id = `mcp-replay-tip-${++tipSeq}`
  let tipTimer: ReturnType<typeof setTimeout> | undefined
  let tipHideTimer: ReturnType<typeof setTimeout> | undefined
  const hideTip = () => {
    clearTimeout(tipTimer)
    clearTimeout(tipHideTimer)
    if (tip) tip.hidden = true
    track?.removeAttribute('aria-describedby')
    track?.setAttribute('aria-valuetext', valueText(step, total()))
  }
  const scheduleHideTip = () => {
    clearTimeout(tipHideTimer)
    tipHideTimer = setTimeout(() => {
      if (doc.activeElement !== track) hideTip()
    }, 120)
  }
  const showTip = (at: number, delay = 0) => {
    clearTimeout(tipTimer)
    clearTimeout(tipHideTimer)
    if (!tip || !track) return
    const draw = () => {
      const content = named(at)
      const number = doc.createElement('b')
      number.textContent = `${at} · `
      const call = doc.createElement('code')
      call.textContent = content?.call ?? ''
      const text = doc.createElement('span')
      text.textContent = content ? ` ${content.text}` : at === 0 ? 'Before the first step' : ''
      tip.replaceChildren(number, ...(content?.call ? [call] : []), text)
      tip.hidden = false
      if (tip.id) track.setAttribute('aria-describedby', tip.id)
      track.setAttribute('aria-valuetext', valueText(at, total()))
      const rail = tip.parentElement!.getBoundingClientRect()
      const segment = marks[at - 1]?.getBoundingClientRect()
      const half = tip.offsetWidth / 2
      const centre = segment ? segment.left + segment.width / 2 - rail.left : 0
      tip.style.left = `${Math.max(half, Math.min(rail.width - half, centre))}px`
    }
    if (delay > 0) tipTimer = setTimeout(draw, delay)
    else draw()
  }
  // The rail is one slider: a press or a drag goes to the nearest step, so the gaps between segments are no dead zone.
  if (track) {
    const nearest = (x: number) => {
      const shown = marks.filter((mark) => !mark.hidden).length
      const box = track.getBoundingClientRect()
      if (shown === 0 || box.width === 0) return step
      if (x < box.left) return 0
      return Math.max(1, Math.min(shown, Math.ceil(((x - box.left) / box.width) * shown)))
    }
    // A touch screen fires no hover, so only a mouse previews the step under it.
    const canHover = window.matchMedia?.('(hover: hover)').matches ?? true
    let dragging = false
    track.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return
      dragging = true
      track.setPointerCapture?.(event.pointerId)
      track.focus({ preventScroll: true })
      go(nearest(event.clientX))
      showTip(step)
    })
    track.addEventListener('pointermove', (event) => {
      if (dragging) {
        const next = nearest(event.clientX)
        if (next !== step) go(next)
        showTip(step)
      } else if (canHover && event.pointerType === 'mouse') {
        const at = nearest(event.clientX)
        if (at !== hover) { hover = at; render(); showTip(at, 80) }
      }
    })
    const release = () => { dragging = false }
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) track.addEventListener(type, release)
    track.addEventListener('pointerleave', () => {
      if (dragging) return
      if (doc.activeElement !== track) scheduleHideTip()
      if (hover !== null) { hover = null; render() }
    })
    track.addEventListener('pointerenter', () => clearTimeout(tipHideTimer))
    tip?.addEventListener('pointerenter', () => clearTimeout(tipHideTimer))
    tip?.addEventListener('pointerleave', scheduleHideTip)
    // A click with no press before it (an assistive tool, a script) on a segment goes to that step.
    track.addEventListener('click', (event) => {
      const mark = (event.target as HTMLElement).closest<HTMLElement>('[data-mark]')
      if (mark && (rest || Number(mark.dataset.mark) !== step)) go(Number(mark.dataset.mark))
    })
    track.addEventListener('focus', () => showTip(step))
    track.addEventListener('blur', hideTip)
  }
  // The browser's full screen where it grants one; otherwise the player fills the viewport, and Escape or the button lets go.
  const expanded = () => doc.fullscreenElement === root || root.hasAttribute('data-expanded')
  const sync = () => {
    const on = expanded()
    fullscreen.setAttribute('aria-pressed', String(on))
    fullscreen.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen')
    doc.documentElement.toggleAttribute('data-player-expanded', root.hasAttribute('data-expanded'))
  }
  const expand = (on: boolean) => { root.toggleAttribute('data-expanded', on); sync() }
  fullscreen.addEventListener('click', () => {
    if (doc.fullscreenElement === root) { void doc.exitFullscreen?.().catch(() => {}); return }
    if (root.hasAttribute('data-expanded')) { expand(false); return }
    if (!doc.fullscreenEnabled || !root.requestFullscreen) { expand(true); return }
    root.requestFullscreen().then(sync, () => expand(true))
  })
  doc.addEventListener('fullscreenchange', sync, { signal })
  root.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && root.hasAttribute('data-expanded')) { expand(false); fullscreen.focus(); event.preventDefault() }
  })
  signal.addEventListener('abort', () => doc.documentElement.removeAttribute('data-player-expanded'))
  sync()
  // The arrows step and Home and End go to the first and last step from the stage, any control, the rail or the host's own
  // markers (`ownsKey`); inside the code's scroll box, a link or a disclosure they keep their own meaning. Space on the stage plays.
  root.addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const target = event.target as HTMLElement
    if (target !== body && !target.closest('[data-controls]') && !(options.ownsKey?.(target) ?? false)) return
    if (event.key === 'ArrowRight' || (event.key === 'ArrowUp' && target === track)) stepForward()
    else if (event.key === 'ArrowLeft' || (event.key === 'ArrowDown' && target === track)) go(step - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(total())
    else if (event.key === ' ' && target === body) { if (playing) { stop(); render() } else start() }
    else if (event.key === 'Escape' && tip && !tip.hidden) { hideTip() }
    else if (event.key === 'Escape' && pinned !== null) { pinned = null; hover = null; render() }
    else return
    if (target === track && event.key !== 'Escape') showTip(step)
    event.preventDefault()
  })

  const player: ReplayPlayer = {
    state, go, togglePin, reduced,
    hover: (next) => { hover = next; render() },
    clearPin: () => { pinned = null; hover = null; render() },
    refresh: () => render(),
    autoplaying: () => automatic,
  }

  render()
  // A stepping player (the default) stays at rest until the reader acts. An autoplay player opts in, and a reader who asked for less motion never gets it.
  if (!options.autoplay || reduced) return player

  // A reader's first control, a selection in the content, a wheel or a touch there, or focus into the player ends autoplay for good, even before it has started.
  const halt = () => {
    touched = true
    if (!automatic) return
    stop()
    render()
  }
  const content = options.content
  // A pointer press on a control also focuses it. That focus is not the stop: the click that follows is the reader's control, and pressing Pause must leave it paused.
  let pressing = false
  root.addEventListener('pointerdown', () => { pressing = true }, true)
  for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, () => { setTimeout(() => { pressing = false }, 0) }, { capture: true, signal })
  root.addEventListener('focusin', (event) => { if (!(pressing && (event.target as HTMLElement).closest('[data-controls]'))) halt() })
  // A step control stops the run in its own handler; a button that steps nothing (Hide preview, Copy) ends autoplay here.
  root.addEventListener('click', (event) => { if ((event.target as HTMLElement).closest('button')) halt() })
  for (const type of ['wheel', 'touchstart', 'touchmove', 'pointerdown']) content?.addEventListener(type, halt, { passive: true })
  const selected = () => {
    const selection = doc.getSelection()
    if (!root.isConnected) { lifetime.abort(); return }
    if (content && selection && !selection.isCollapsed && content.contains(selection.anchorNode)) halt()
  }
  doc.addEventListener('selectionchange', selected, { signal })

  const begin = () => {
    // A hidden panel can still intersect the viewport; it plays when the reader sees it.
    const shown = root.checkVisibility?.({ visibilityProperty: true, opacityProperty: true }) ?? true
    if (!shown || touched || playing || !rest) return
    automatic = true
    rest = false
    if (step > 1) step = 1
    playing = true
    render(true)
    timer = setTimeout(tick, interval)
  }
  if (typeof IntersectionObserver === 'undefined') begin()
  else {
    const watcher = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) { watcher.disconnect(); begin() }
    }, { threshold: 0.4 })
    watcher.observe(root)
  }
  return player
}

/**
 * The line a code pane scrolls to the top for a step, counted from 1 (record 0100): the first line of the blank-line-separated
 * block that holds the step when the block fits in `visible` lines, else the line above the step's, so the step sits one
 * line below the top. Near the end of the program the pane can scroll only as far as `latest`.
 */
export function topLineFor(lines: readonly string[], [first, last]: readonly [number, number], visible: number, latest = lines.length): number {
  let start = first
  while (start > 1 && lines[start - 2]?.trim()) start -= 1
  let end = last
  while (end < lines.length && lines[end]?.trim()) end += 1
  const above = Math.max(1, first - 1)
  const target = end - start + 1 <= visible ? start : last - above + 1 <= visible ? above : first
  let top = Math.min(target, latest)
  // A short tail can put the previous block's closing braces or final statement at the top.
  // Bring their context into view only while the full call still fits.
  const closes = (line: number) => /^(?:end|[})\]]+)[,;]?$/.test(lines[line - 1]?.trim() ?? '')
  while (top > 1 && top > last - visible + 1 && (closes(top) || (top < first && closes(top + 1)))) top -= 1
  return top
}

/**
 * The step a link names (`?step=3`), or undefined: the player then opens at rest. A link names one position, so it
 * counts only on a page with a single player of the host's kind (`selector`); with several there is no player it could mean.
 */
export function linkedStep(selector: string, doc: Document = document): number | undefined {
  if (doc.querySelectorAll(selector).length !== 1) return undefined
  const value = new URLSearchParams(doc.location.search).get('step')
  return value !== null && /^\d+$/.test(value) ? Number(value) : undefined
}

/** What the page remembers when storage throws (blocked, a private window, a full quota): the choice then holds until the page is left. */
const session = new Map<string, boolean>()
function hiddenBefore(key: string): boolean {
  try { return localStorage.getItem(key) === 'hidden' } catch { return session.get(key) ?? false }
}
function remember(key: string, hidden: boolean) {
  session.set(key, hidden)
  try {
    if (hidden) localStorage.setItem(key, 'hidden')
    else localStorage.removeItem(key)
  } catch { /* The choice still holds for this page. */ }
}

const ICON = (paths: string) => `<svg class="mcp-icon" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`
// A window with its right pane: shaded while the preview shows, empty while it is hidden.
const PANE_SHOWN = '<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M10 2.75v10.5"/><path d="M10 3.5h2.75a.75.75 0 0 1 .75.75v7.5a.75.75 0 0 1-.75.75H10z" fill="currentColor" stroke="none" opacity=".4"/>'
const PANE_HIDDEN = '<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M10 2.75v10.5"/>'
let previews = 0

export interface PreviewOptions {
  /** Where the choice is kept: `libtmux-docs.core-player-preview` or `libtmux-docs.replay-preview`. `hidden` is stored; absent means shown. */
  key: string
  /** The column that folds away: the tmux and the result, or the tmux. It gets an id when it has none. */
  column: HTMLElement
  /** In-place controls-bar toggle button (`[data-action="preview"]`); when supplied, no separate head row or show buttons are inserted. */
  toggle?: HTMLButtonElement | null
  /** Legacy head row that holds Hide preview when no in-place `toggle` is supplied. */
  head?: HTMLElement | null
  /** Legacy Show preview places when no in-place `toggle` is supplied. */
  places?: { parent: HTMLElement; before?: Element | null }[]
  /** Legacy Show preview class when no in-place `toggle` is supplied. */
  showClass?: string
  /** Optional listener invoked when the user toggles the preview state. */
  onChange?: (hidden: boolean) => void
}

/**
 * Hide preview (record 0081): the column folds away and the code or chat takes the full width at the same height.
 * With an in-place controls button (`toggle`), that button stays visible and switches its label and icon between
 * Hide preview and Show preview. Legacy callers passing `head` and `places` inject separate Hide/Show buttons.
 */
export function bindPreview(root: HTMLElement, { key, column, toggle, head, places = [], showClass = '', onChange }: PreviewOptions) {
  const doc = root.ownerDocument
  if (!column.id) column.id = `replay-preview-${++previews}`
  if (toggle) {
    toggle.setAttribute('aria-controls', column.id)
    const apply = (hidden: boolean) => {
      const label = hidden ? 'Show preview' : 'Hide preview'
      root.toggleAttribute('data-preview-hidden', hidden)
      toggle.setAttribute('aria-expanded', String(!hidden))
      toggle.setAttribute('aria-label', label)
      toggle.title = label
    }
    toggle.addEventListener('click', () => {
      const hidden = !root.hasAttribute('data-preview-hidden')
      apply(hidden)
      remember(key, hidden)
      onChange?.(hidden)
    })
    apply(hiddenBefore(key))
    return
  }
  const draw = (label: string, paths: string, className: string) => {
    const button = doc.createElement('button')
    button.type = 'button'
    button.className = className
    button.title = label
    button.setAttribute('aria-label', label)
    button.setAttribute('aria-controls', column.id)
    button.innerHTML = ICON(paths)
    return button
  }
  const hide = draw('Hide preview', PANE_SHOWN, 'mcp-replay__button')
  head?.append(hide)
  const shows = places.map(({ parent, before }) => { const button = draw('Show preview', PANE_HIDDEN, `mcp-replay__button ${showClass}`); parent.insertBefore(button, before ?? null); return button })
  const apply = (hidden: boolean) => {
    root.toggleAttribute('data-preview-hidden', hidden)
    for (const button of [hide, ...shows]) button.setAttribute('aria-expanded', String(!hidden))
  }
  // Focus follows the press: the pressed button is gone, and the other is the way back.
  const choose = (hidden: boolean) => {
    apply(hidden)
    remember(key, hidden)
    ;(hidden ? shows.find((show) => show.checkVisibility?.() ?? true) ?? shows[0] : hide)?.focus()
  }
  hide.addEventListener('click', () => choose(true))
  for (const show of shows) show.addEventListener('click', () => choose(false))
  apply(hiddenBefore(key))
}

/**
 * The screens of a `TmuxScreen` drawn with `client` inside `container`: a
 * button in a screen's status line, a window's label or another session's
 * name, shows that window there; `reset` shows every screen's client window
 * again, which the host calls when it moves to another call.
 */
export function bindClientViews(container: HTMLElement): { reset: () => void } {
  const show = (screen: HTMLElement, key: string) => {
    screen.querySelectorAll<HTMLElement>('[data-view]').forEach((view) => { view.hidden = view.dataset.view !== key })
    // The status line holds the shown window's session and its windows, and names every other session at its end.
    screen.querySelectorAll<HTMLElement>('[data-session-windows]').forEach((group) => { group.hidden = !group.dataset.sessionWindows!.split(' ').includes(key) })
    screen.querySelectorAll<HTMLElement>('[data-session-switch]').forEach((other) => { other.hidden = other.dataset.sessionSwitch!.split(' ').includes(key) })
    screen.querySelectorAll<HTMLButtonElement>('.mcp-tmux__window[data-show]').forEach((button) => {
      button.classList.toggle('is-current', button.dataset.show === key)
      button.setAttribute('aria-pressed', String(button.dataset.show === key))
    })
    screen.classList.toggle('is-peeking', key !== screen.dataset.clientView)
  }
  container.addEventListener('click', (event) => {
    const button = (event.target as HTMLElement).closest<HTMLButtonElement>('[data-show]')
    const screen = button?.closest<HTMLElement>('[data-client-view]')
    if (button?.dataset.show && screen) show(screen, button.dataset.show)
  })
  return { reset: () => container.querySelectorAll<HTMLElement>('[data-client-view]').forEach((screen) => show(screen, screen.dataset.clientView!)) }
}
