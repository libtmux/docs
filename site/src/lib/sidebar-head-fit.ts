import { layoutBeforeAppearance } from './page-readiness'

const MIN_PX = 11
const STEP = 0.25
const SAFETY = 0.985
const BINARY_SEARCH_STEPS = 12
const FIT_EPS = 0.01

export interface InlinePairInput {
  budget: number
  upText: string
  titleText: string
  maxUp: number
  maxTitle: number
  minPx?: number
  measureUp: (text: string, sizePx: number) => number
  measureTitle: (text: string, sizePx: number) => number
}

export interface InlinePairResult {
  upSize: number | null
  titleSize: number | null
}

function quantizeDown(px: number, floor: number): number {
  const stepped = Math.floor((px + FIT_EPS) / STEP) * STEP
  return Math.max(floor, stepped)
}

/**
 * Fit two inline labels into one horizontal budget by binary searching a shared
 * interpolation factor between their minimum and default CSS font sizes.
 * Returns null sizes when the CSS defaults already fit.
 */
export function fitInlinePair(input: InlinePairInput): InlinePairResult {
  const minPx = input.minPx ?? MIN_PX
  const maxUp = Math.max(minPx, input.maxUp)
  const maxTitle = Math.max(minPx, input.maxTitle)
  const safeBudget = input.budget * SAFETY
  if (!(input.budget > 0)) return { upSize: null, titleSize: null }

  const widthAt = (t: number) => {
    const upPx = minPx + t * (maxUp - minPx)
    const titlePx = minPx + t * (maxTitle - minPx)
    return input.measureUp(input.upText, upPx) + input.measureTitle(input.titleText, titlePx)
  }

  if (widthAt(1) <= safeBudget + FIT_EPS) return { upSize: null, titleSize: null }
  if (widthAt(0) > safeBudget + FIT_EPS) return { upSize: minPx, titleSize: minPx }

  let lo = 0
  let hi = 1
  for (let i = 0; i < BINARY_SEARCH_STEPS; i++) {
    const mid = (lo + hi) / 2
    if (widthAt(mid) <= safeBudget + FIT_EPS) lo = mid
    else hi = mid
  }

  const upSize = quantizeDown(minPx + lo * (maxUp - minPx), minPx)
  const titleSize = quantizeDown(minPx + lo * (maxTitle - minPx), minPx)
  if (upSize >= maxUp && titleSize >= maxTitle) return { upSize: null, titleSize: null }
  return { upSize, titleSize }
}

const parsePx = (value: string): number => Number.parseFloat(value) || 0

let canvasContext: CanvasRenderingContext2D | null | undefined

function getMeasureContext(): CanvasRenderingContext2D | null {
  if (canvasContext !== undefined) return canvasContext
  if (typeof document === 'undefined') return null
  const canvas = document.createElement('canvas')
  canvasContext = canvas.getContext('2d')
  return canvasContext
}

function measureWithStyle(style: CSSStyleDeclaration, text: string, sizePx: number): number {
  const ctx = getMeasureContext()
  if (!ctx || !text) return 0
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${sizePx}px ${style.fontFamily}`
  return ctx.measureText(text).width
}

function fitHead(head: HTMLElement): void {
  const up = head.querySelector<HTMLElement>('[data-sidebar-head-up]')
  const upLabel = up?.querySelector<HTMLElement>('span')
  const sep = head.querySelector<HTMLElement>('.sidebar-head__sep')
  const scope = head.querySelector<HTMLElement>('.sidebar-head__scope')
  const title = head.querySelector<HTMLElement>('[data-sidebar-head-title]')
  const badge = scope?.querySelector<HTMLElement>('.status-badge')
  const svg = up?.querySelector('svg')
  if (!up || !upLabel || !title || !scope) return

  const headWidth = head.clientWidth
  if (!(headWidth > 0)) return

  const prevUp = up.style.fontSize
  const prevTitle = title.style.fontSize
  up.style.removeProperty('font-size')
  title.style.removeProperty('font-size')

  const headStyle = getComputedStyle(head)
  const upStyle = getComputedStyle(up)
  const labelStyle = getComputedStyle(upLabel)
  const titleStyle = getComputedStyle(title)
  const scopeStyle = getComputedStyle(scope)

  const maxUp = parsePx(upStyle.fontSize)
  const maxTitle = parsePx(titleStyle.fontSize)
  const fixedWidth =
    parsePx(headStyle.paddingLeft)
    + parsePx(headStyle.paddingRight)
    + parsePx(upStyle.marginLeft)
    + parsePx(upStyle.marginRight)
    + parsePx(upStyle.paddingLeft)
    + parsePx(upStyle.paddingRight)
    + (svg ? svg.getBoundingClientRect().width + parsePx(upStyle.columnGap || upStyle.gap) : 0)
    + (sep ? sep.getBoundingClientRect().width : 0)
    + (badge ? badge.getBoundingClientRect().width + parsePx(scopeStyle.columnGap || scopeStyle.gap) : 0)
    + parsePx(headStyle.columnGap || headStyle.gap) * (sep ? 2 : 1)

  const budget = Math.max(0, headWidth - fixedWidth)
  const fitted = fitInlinePair({
    budget,
    upText: upLabel.textContent?.trim() ?? '',
    titleText: title.textContent?.trim() ?? '',
    maxUp,
    maxTitle,
    minPx: MIN_PX,
    measureUp: (text, sizePx) => measureWithStyle(labelStyle, text, sizePx),
    measureTitle: (text, sizePx) => measureWithStyle(titleStyle, text, sizePx),
  })

  const nextUp = fitted.upSize === null ? '' : `${fitted.upSize}px`
  const nextTitle = fitted.titleSize === null ? '' : `${fitted.titleSize}px`
  if (nextUp !== prevUp) {
    if (nextUp) up.style.fontSize = nextUp
    else up.style.removeProperty('font-size')
  } else if (prevUp) {
    up.style.fontSize = prevUp
  }
  if (nextTitle !== prevTitle) {
    if (nextTitle) title.style.fontSize = nextTitle
    else title.style.removeProperty('font-size')
  } else if (prevTitle) {
    title.style.fontSize = prevTitle
  }
}

let observer: ResizeObserver | undefined
let started = false

function fitAll(): void {
  const heads = [...document.querySelectorAll<HTMLElement>('[data-sidebar-head]')]
  for (const head of heads) fitHead(head)
  if (typeof ResizeObserver === 'undefined') return
  observer?.disconnect()
  observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target instanceof HTMLElement) fitHead(entry.target)
    }
  })
  for (const head of heads) observer.observe(head)
}

/**
 * Keep every SidebarHead on one row by shrinking its up and title labels when
 * needed. Runs before first paint and refits on resize, font load, and swaps.
 */
export function initSidebarHeadFit(): void {
  if (started) return
  started = true
  layoutBeforeAppearance(fitAll)
  document.addEventListener('astro:after-swap', fitAll)
  void document.fonts?.ready.then(fitAll)
}
