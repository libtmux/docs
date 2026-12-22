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
