/**
 * A link to something inside a closed `<details>` opens it.
 *
 * Chromium expands a closed disclosure for a fragment link and for find in
 * page; Safari and older browsers scroll to nothing. A page that folds content
 * a link can name (the Workspace home's example gallery, record 0101) draws
 * this script inline after the disclosure, so the content is open before the
 * first paint and again whenever the address changes.
 *
 * The function is serialised into the page, so it reads nothing outside
 * itself.
 */
export function bindDisclosureLinks(selector: string, doc: Document = document, win: Window = window): void {
  const reveal = (): boolean => {
    let id = win.location.hash.slice(1)
    if (!id) return false
    try { id = decodeURIComponent(id) } catch { return false }
    const target = doc.getElementById(id)
    const disclosure = target?.closest<HTMLDetailsElement>(selector)
    if (!target || !disclosure || disclosure.open) return false
    disclosure.open = true
    return true
  }
  reveal()
  win.addEventListener('hashchange', () => {
    // The browser has already tried to scroll to a target it could not draw, so scroll again once it can.
    if (reveal()) doc.getElementById(decodeURIComponent(win.location.hash.slice(1)))?.scrollIntoView()
  })
}
