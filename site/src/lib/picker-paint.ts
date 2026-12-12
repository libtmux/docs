import { PORTS } from './ports'

/**
 * The CSS that paints the package picker in the reader's saved language.
 *
 * This lives apart from `PackageInstall.astro` for one reason: it has to be
 * in `<head>`. A `<style>` emitted beside the widget is parsed after it, so
 * the browser is free to paint the server-rendered default first — measured
 * under a throttled CPU, the picker painted `py` at 507ms and corrected
 * itself to the saved `swift` at 1050ms, half a second of the wrong language
 * on screen. The rules were correct; they simply arrived 45 KB too late in
 * the document.
 *
 * `ThemeScript` resolves the saved value onto `<html data-pkg-port>` before
 * any body markup is parsed, and these rules turn that attribute into the
 * painted state. Same shape as the theme gate above it, and as gp-sphinx's.
 *
 * Scoped by `[data-ports~="…"]` so a picker restricted to one language — the
 * port pages render `<PackageInstall ports={[port.slug]} />` — ignores a
 * document-level choice it does not offer and keeps its own default rather
 * than rendering an empty body.
 */
export function pickerPaintRules(): string {
  return '.home-language-icon{display:inline-flex;align-items:center;justify-content:center;flex:none;width:var(--home-launcher-icon-size,1.5rem);height:var(--home-launcher-icon-size,1.5rem)}'
    + '.home-language-icon img{display:none;width:var(--home-launcher-icon-size,1.5rem);height:var(--home-launcher-icon-size,1.5rem);object-fit:contain}'
    + '[data-home-port-name]{display:none}'
    + PORTS.map((p) => paintPort(p.slug, 'lm-pkg-install') + paintPort(p.slug, 'lm-agent-prompt') + paintPortManagers(p)
      + paintHomePort(p.slug)
      + `html[data-home-selected-port="${p.slug}"] .home-language-icon [data-home-default-icon]{display:none}`
      + `html[data-home-selected-port="${p.slug}"] .home-language-icon img[data-home-language-icon="${p.slug}"]{display:block}`).join('')
}

/** The homepage follows the head's selection before its launcher module loads. */
function paintHomePort(slug: string): string {
  const page = `html[data-home-ports][data-pkg-port="${slug}"]`
  const selected = `html[data-home-selected-port="${slug}"]`
  // Tailwind's base layer hides [hidden] with !important. Important layered
  // declarations outrank unlayered ones, so join that layer and win by
  // specificity while the selected panel still has its server-rendered flag.
  // Only the launcher's panels: the landing block is not one of them (below).
  return (
    `@layer base{${page} .home-launcher-solution[data-home-language]{display:none!important}` +
    `${page} .home-launcher-solution[data-home-language="${slug}"]{display:block!important}}` +
    // The page draws the default language's block; another is fetched. Until the loader has settled the first choice
    // (`data-home-settled`), a block that is not the chosen one is hidden but keeps its place, so nothing below it moves
    // and a deep link never paints the default. After that the block that is there stays until the new one replaces it.
    // Its descendants are hidden too, and by `!important`: a panel that sets `visibility: visible` for itself (the Core
    // showcase's selected one does) would paint through a hidden ancestor.
    // The place keeps the default's height, near the middle of the languages' (their installers differ by up to 400px),
    // so a language whose block is taller or shorter moves what follows it when it arrives.
    `${hiddenBlock(page, slug)}{visibility:hidden!important}` +
    `${selected} [data-home-unselected-name]{display:none}` +
    `${selected} [data-home-port-name="${slug}"]{display:inline}`
  )
}

/** The block, and everything in it, that is not `slug`'s, until the first choice has settled. */
function hiddenBlock(page: string, slug: string): string {
  const block = `${page} [data-home-landing]:not([data-home-settled]) > [data-home-language]:not([data-home-language="${slug}"])`
  return `${block},${block} *`
}

/** A port's library and each companion package keep their own saved manager. */
function paintPortManagers(port: (typeof PORTS)[number]): string {
  const companions = (port.packages ?? []).filter((entry) => entry.id !== 'core' && entry.installs)
  return (
    paintManagers(port.slug, port.installs.length) +
    companions.map((entry) => paintManagers(`${port.slug}-${entry.id}`, entry.installs!.length)).join('')
  )
}

/**
 * The rules that paint one port's saved package manager.
 *
 * The same correction as the language, one level down. `ThemeScript` puts
 * each saved manager on `<html data-pkg-manager-<scope>>`, and without
 * these rules the panel painted its first manager (npm) and then switched to
 * the saved one (bun) when the widget's script ran. Generated per index the
 * port actually has, so a value left over from a longer list matches nothing
 * and the server-rendered default stays, rather than hiding every command.
 */
function paintManagers(managerScope: string, count: number): string {
  if (count < 2) return ''
  return Array.from({ length: count }, (_, i) => i)
    .map((i) => {
      // The command blocks sit below the tabs inside the installer's surface, so the guard looks for
      // one anywhere in the panel: a saved index this panel has no block for matches nothing.
      const scope = `html[data-pkg-manager-${managerScope}="${i}"] .lm-pkg-install__panel[data-manager-scope="${managerScope}"]:has(.lm-pkg-install__cmd[data-manager="${i}"])`
      return (
        `${scope} .lm-pkg-install__cmd{display:none}` +
        `${scope} .lm-pkg-install__cmd[data-manager="${i}"]{display:block}` +
        `${scope} .lm-pkg-install__manager[aria-selected="true"]` +
        `{color:var(--color-foreground-muted);box-shadow:inset 0 -2px transparent}` +
        `${scope} .lm-pkg-install__manager[data-manager-value="${i}"]` +
        `{color:var(--text-color);box-shadow:inset 0 -2px var(--lm-pkg-install-accent)}`
      )
    })
    .join('')
}

/**
 * The rules for one port in one widget family.
 *
 * Both widgets remember the reader's language under the same key and both
 * server-render a panel per port, so both need the same three corrections
 * before first paint: hide every panel, show this port's, and move the tab
 * highlight off the server-rendered default onto this port. Generated per
 * family rather than written twice, because a family that drifts out of this
 * list does not fail, it just flickers, which is the bug this file exists to
 * prevent and the one nobody files.
 */
function paintPort(slug: string, family: string): string {
  const scope = `html[data-pkg-port="${slug}"] .${family}[data-ports~="${slug}"]`
  // The package picker keeps hidden panels in its grid so its height holds;
  // see PackageInstall.astro. It shows one with `inherit`, not `visible`: a
  // visible child paints through a hidden ancestor, so during the fonts gate
  // the saved panel painted alone before the rest of the page.
  const [hide, show] = family === 'lm-pkg-install'
    ? ['visibility:hidden', 'visibility:inherit']
    : ['display:none', 'display:block']
  return (
    `${scope} .${family}__panel{${hide}}` +
    `${scope} .${family}__panel[data-port="${slug}"]{${show}}` +
    `${scope} .${family}__tab[aria-selected="true"]` +
    `{color:var(--${family}-fg-muted);border-bottom-color:transparent;background:transparent}` +
    `${scope} .${family}__tab[data-tab-value="${slug}"]` +
    `{color:var(--${family}-accent);border-bottom-color:var(--${family}-accent);` +
    `background:var(--${family}-bg)}`
  )
}
