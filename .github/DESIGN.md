# Design

The libtmux.org design system decides how the site looks and behaves. It lives
in [libtmux/design](https://github.com/libtmux/design), a private repository
that also records why each choice was made. This page holds the decided patterns
that a change to this repository has to keep, with the code and the checks
behind each one. Record numbers refer to `records/` in that repository.

Colours, spacing and sizes are named custom properties in
[`tokens.css`](../site/src/styles/tokens.css) and the style sheets beside it.

## Badge tab

Every API declaration, tmux C entry and MCP tool, resource and prompt carries
its badges as a folder tab: the kind, then the package, the modifiers and links
to other references, then Source. An MCP tool has its tier between the kind and
Source.

- **Placement (record 0082).** The tab stands on the card's top edge at the
  right, in the gap above the card. Nothing of it enters the header, so the
  header has the height and line breaks of one without badges.
- **Narrow cards scroll (record 0107).** When the badges do not fit, the kind
  and Source keep their places and the badges between them scroll sideways.
  `+N` counts the badges past the edge, and pressing it shows the next ones. At
  the end it reads `‹ N` and returns to the start. A badge that the edge cuts
  fades. On screen, none of those badges is shortened, dropped or moved to a
  second row.
- **Small phones.** On a screen under 22rem wide, Source shows only its mark
  beside package, modifier and reference badges, and keeps its accessible name.
  Beside an MCP tier alone it keeps its word, because both fit. Under 20rem,
  which a zoomed phone reaches, the whole tab scrolls as one row.
- **Keyboard and screen readers.** The row between the kind and Source is not a
  Tab stop. Focus on a badge brings it into view, and every badge stays in the
  reading order. When `+N` goes away, its focus moves to Source, which has no
  preview card to open.
- **Touch.** Each link and `+N` has a target of `--touch-target`, which reaches
  up into the gap and never down into the header.
- **Without the script** the row still scrolls, with no `+N`. There and under
  20rem, the scroll position draws the fades. **Forced colours** have no fades.
  **On paper** the badges wrap upward from the card.

| Part | Where |
| ---- | ----- |
| Markup | [`BadgeTab.astro`](../site/src/components/api/BadgeTab.astro), used by `ApiEntry.astro` and `ProtocolReference.astro` |
| `+N` | [`badge-rail.ts`](../site/src/lib/badge-rail.ts) |
| Styles | `.api-corner`, `.api-rail` and `.api-tab-more` in [`api.css`](../site/src/styles/api.css) |
| Sizes | `--tab-height`, `--tab-air`, `--tab-gap` and `--tab-gap-touch` in `tokens.css` |
| Checks | `check-dev.mjs --folder-tab` ([CONTRIBUTING.md](CONTRIBUTING.md)) and `badge-tab.outer.test.ts` |

## Scrollbars

Every scrollbar is slim and takes the theme's colours (record 0109): the page,
the sidebar, the API tree, code, tables and panes.

- **Look.** The bar takes 8px and its thumb 4px, with no arrows and no track.
  The thumb has the outline colour of a control, and under the pointer the
  port's link colour, in light and in dark.
- **One stylesheet.** No component styles its own bar. One that shows its
  hidden content another way, such as the badge tab's `+N`, may hide it with
  `scrollbar-width: none`. Any other value brings back Chrome's wide bar with
  arrows, because Chrome then ignores the site's bar.
- **Code.** The copy button stands beside the bar, never over it. A box that
  scrolls its code sets `--code-scrollbar` to `--scrollbar-room`.
- **Firefox and touch screens** draw their own thin bar in the same colour. On
  a touch screen it lies over the page and takes no room. **Forced colours**
  keep the system's bar.

| Part | Where |
| ---- | ----- |
| Styles and sizes | [`scrollbars.css`](../site/src/styles/scrollbars.css) |
| Drawn slider of the workspace tabs | `.ws-layout__thumb` in [`workspace-picker.css`](../site/src/styles/workspace-picker.css) |
| Checks | `scrollbars.outer.test.ts` and `design-tokens.test.ts` |

## Header on small screens

Up to 35rem the header has two rows: the site's name and controls, then the
language, the product and the buttons that open the sidebar and the page's
contents (record 0130).

- **Buttons at the edge.** The second row's buttons end where the menu button
  above them ends, on every page and in every language. The names stand at the
  left, and each caret stays beside its name.
- **One button.** The buttons that open the sidebar and the contents look like
  the menu button on every page: 32px wide, and 36px on a touch screen. At
  20rem and below they stay 32px, so the names have room.
- **Whole names.** The language and the product are never cut short. When room
  runs out, the release badge goes first, then the word "Manager", the
  product's mark and the first slash. The menus still state all of them.
- **One height.** The row is as tall on every page, and stays so while the tmux
  version is being chosen. Its controls are drawn 32px tall; on a touch screen
  they answer a tap in the 44px around them.

| Part | Where |
| ---- | ----- |
| Rows and widths | `.site-header__ctx` and `.site-header-language` in [`global.css`](../site/src/styles/global.css) |
| Product, version and buttons | [`DocumentationContext.astro`](../site/src/components/docs/DocumentationContext.astro), [`SurfacePicker.astro`](../site/src/components/docs/SurfacePicker.astro) |
| Language | [`PagePortSwitcher.astro`](../site/src/components/PagePortSwitcher.astro) |
| Checks | `chrome-context.test.ts`, `redesign-invariants.test.ts` and `check-dev.mjs --documentation-navigation` |

## Reroll button

The random-pick dice button (`RerollButton.astro`) is an explicit exception to
the neutral-control rule. It keeps its indigo-to-purple gradient across every
port palette so readers can spot the randomize action immediately beside
neutral pickers and inputs.

- **Named tokens.** The gradient reads `--lm-reroll-from`, `--lm-reroll-to`,
  `--lm-reroll-hover-from` and `--lm-reroll-hover-to` from `tokens.css` in
  light and dark schemes, with no inline hex literals in the component.
- **The dice is the 🎲 emoji.** It stays an emoji, as in social-embed,
  whatever a rule against emoji in controls says. Never replace it with a
  drawn icon.
- **It rolls.** A click spins the dice and bounces the button, except for a
  reader who asks for reduced motion.
- **Fallbacks.** The button clears the touch target on coarse pointers, and
  falls back to a flat `ButtonText` outline with no gradient in
  `forced-colors: active`.

| Part | Where |
| ---- | ----- |
| Markup and styles | [`RerollButton.astro`](../site/src/components/RerollButton.astro) |
| Tokens | `--lm-reroll-from`, `--lm-reroll-to`, `--lm-reroll-hover-from`, `--lm-reroll-hover-to` in [`tokens.css`](../site/src/styles/tokens.css) |
| Checks | `design-tokens.test.ts` and `redesign-invariants.test.ts` |
