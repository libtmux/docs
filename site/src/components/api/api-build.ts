/**
 * The build menu's behaviour: which Cargo features the reader builds with,
 * kept per crate, and what that does to the page.
 *
 * A function of its own because `ApiBuildMenu.astro` serialises it into an
 * inline script, so the stored build is applied while the header is parsed
 * and not after first paint. It therefore names nothing outside itself.
 */
export function initializeApiBuild(menu: HTMLDetailsElement): void {
  const boxes = [...menu.querySelectorAll<HTMLInputElement>('[data-api-build-feature]')]
  const featureOf = (box: HTMLInputElement) => box.dataset.apiBuildFeature ?? ''
  const crate = menu.dataset.crate ?? ''
  const defaults = (menu.dataset.defaults ?? '').split(' ').filter(Boolean)
  const implies = JSON.parse(menu.dataset.implies ?? '{}') as Record<string, string[]>
  const key = `libtmux-docs.cargo-build.${crate}`
  const line = menu.querySelector<HTMLElement>('.api-copy-line > code')
  const copy = menu.querySelector<HTMLElement>('[data-api-copy-name]')

  // Preference storage is optional: a refusal leaves the default build.
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(key) ?? 'null')
    if (Array.isArray(saved)) for (const box of boxes) box.checked = saved.includes(featureOf(box))
  } catch { /* Keep the build the markup states. */ }

  const render = () => {
    const chosen = boxes.filter((box) => box.checked).map(featureOf)
    const enabled = new Set(chosen.flatMap((feature) => [feature, ...(implies[feature] ?? [])]))
    for (const element of document.querySelectorAll<HTMLElement>('[data-requires]')) {
      element.classList.toggle('is-outside-build', (element.dataset.requires ?? '').split(' ').some((feature) => feature && !enabled.has(feature)))
    }
    // The page's own subject never dims; its mark says when the build lacks the feature.
    for (const note of document.querySelectorAll<HTMLElement>('[data-api-build-subject]')) {
      note.toggleAttribute('data-outside', !enabled.has(note.dataset.apiBuildSubject ?? ''))
    }
    const keepsDefaults = defaults.every((feature) => chosen.includes(feature))
    const added = chosen.filter((feature) => !defaults.includes(feature))
    menu.toggleAttribute('data-custom', !keepsDefaults || added.length > 0)
    const version = JSON.stringify(menu.dataset.version ?? '')
    const list = (keepsDefaults ? added : chosen).map((feature) => JSON.stringify(feature)).join(', ')
    const text = keepsDefaults && added.length === 0 ? `${crate} = ${version}`
      : `${crate} = { version = ${version}, ${keepsDefaults ? '' : 'default-features = false, '}features = [${list}] }`
    if (line) line.textContent = text
    if (copy) copy.dataset.apiCopyName = text
  }

  for (const box of boxes) {
    box.disabled = false
    box.addEventListener('change', () => {
      try { window.localStorage.setItem(key, JSON.stringify(boxes.filter((entry) => entry.checked).map(featureOf))) } catch { /* See above. */ }
      render()
    })
  }
  // The panel fits the viewport below the summary (api.css reads --api-build-top), so opening it never scrolls the page.
  const fit = () => {
    if (!menu.isConnected) {
      window.removeEventListener('resize', fit)
      window.removeEventListener('scroll', fit)
      return
    }
    const summary = menu.querySelector<HTMLElement>(':scope > summary')
    if (menu.open && summary) menu.style.setProperty('--api-build-top', `${Math.ceil(summary.getBoundingClientRect().bottom)}px`)
  }
  menu.addEventListener('toggle', fit)
  window.addEventListener('resize', fit)
  window.addEventListener('scroll', fit, { passive: true })
  menu.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !menu.open) return
    event.preventDefault()
    menu.open = false
    menu.querySelector<HTMLElement>(':scope > summary')?.focus()
  })
  render()
  // Rows and marks after the header are parsed later.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', render, { once: true })
}
