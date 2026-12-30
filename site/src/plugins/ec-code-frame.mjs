import { h, select } from 'astro-expressive-code/hast'
import { formatLines, lineNumbers, parseLines, rangeFragment, requestedCap, roleLabel } from '../lib/code-frame.mjs'

/**
 * Expressive Code plugin: what a code frame says about its code.
 *
 * - A role label after the file name: "Excerpt · lines 59–78" or "Complete
 *   program" (`role` and `lines` in the fence's info string).
 * - The source's own line numbers on an excerpt, so a reader can find the
 *   lines in the tested file. The numbers hang in a rail outside the frame, at a
 *   negative margin, and never in the code's padding (records 0055, 0058): the
 *   layout states its free margin in `--code-hang-room` and a frame whose rail
 *   needs more moves in by the difference. The rail is a sibling of the `<pre>`,
 *   so the pre's overflow does not clip it; it follows a capped frame's vertical
 *   scroll and stays put when the code scrolls sideways. Copy never has the
 *   numbers.
 * - On the complete program an excerpt of the page cites (`cite`), the same
 *   numbers from line 1. The excerpt's range links to its lines (`#L63-L72`),
 *   which highlight on arrival. A program nothing cites stays unnumbered,
 *   because it is for copying (record 0054).
 * - A line cap (`height="16"`), set by the frame's author for a long program or
 *   output: the frame stops at that many lines, scrolls inside, and a bar
 *   under it says how many it shows and offers the rest. A frame without one
 *   shows every line. Copy always copies every line, and print shows every
 *   line.
 * - No empty header: a frame with no file name draws no caption at all.
 * - `copy="off"` removes the frame's own Copy button, for a component that draws
 *   one of its own, so a frame has one copy control.
 *
 * The numbers, the label and the cap bar are chrome, so search skips them.
 *
 * `lib/code-frame.mjs` defines the info string and the rules; this draws them.
 */

/** A short, stable id for a frame's code, so a cap bar can name the code it controls. */
function frameId(code, groupIndex) {
  let hash = 0x811c9dc5
  for (let index = 0; index < code.length; index++) hash = Math.imul(hash ^ code.charCodeAt(index), 0x01000193)
  return `cap-${groupIndex ?? 0}-${(hash >>> 0).toString(36)}`
}

export function codeFrame() {
  /** @type {WeakMap<object, (number | undefined)[]>} */
  const numbered = new WeakMap()
  /** @type {WeakMap<object, Map<number, string>>} */
  const anchors = new WeakMap()

  /** The source line of each row: an excerpt's range, or every line of a program an excerpt cites. Empty when the frame shows no numbers. */
  function rowsOf(codeBlock) {
    let rows = numbered.get(codeBlock)
    if (!rows) {
      const role = codeBlock.metaOptions.getString('role')
      const count = codeBlock.getLines().length
      rows = (role === 'excerpt' ? lineNumbers(parseLines(codeBlock.metaOptions.getString('lines')), count)
        : role === 'program' && parseLines(codeBlock.metaOptions.getString('cite')).length ? lineNumbers([{ start: 1, end: count }], count)
          : undefined) ?? []
      numbered.set(codeBlock, rows)
    }
    return rows
  }

  /** The fragment each cited range starts at, so a link lands on its first row. A row has one id; the first range to start there takes it. */
  function anchorsOf(codeBlock) {
    let found = anchors.get(codeBlock)
    if (!found) {
      found = new Map()
      if (codeBlock.metaOptions.getString('role') === 'program') {
        for (const range of parseLines(codeBlock.metaOptions.getString('cite'))) {
          if (!found.has(range.start)) found.set(range.start, rangeFragment(range))
        }
      }
      anchors.set(codeBlock, found)
    }
    return found
  }

  return {
    name: 'code-frame',
    baseStyles: `
      /*
       * The copy button is a bare clipboard (record 0087) and is never dimmed: Expressive Code shows it at 0.75 opacity, on a
       * pointer device when the frame is hovered or focused and always on touch, which takes its icon under the contrast it
       * is drawn for. These are its own selectors, so nothing shows that was hidden.
       */
      @media (hover: none) { .copy button { opacity: 1; } }
      @media (hover: hover) {
        .frame:hover .copy button:not(:hover),
        .frame:focus-within :focus-visible ~ .copy button:not(:hover),
        .frame .copy .feedback.show ~ button:not(:hover) { opacity: 1; }
      }
      /*
       * The copy button stands beside the code's vertical scrollbar, never over it (record 0023). A box that scrolls its code
       * states the room the bar takes in --code-scrollbar (default 0), as a layout states --code-hang-room, and Expressive
       * Code's own offset grows by it. The room is fixed rather than measured, so the button is where it stays from the first
       * paint. A layout that places Copy elsewhere sets its own offset, which outranks this.
       */
      .frame .copy { inset-inline-end: calc(var(--ec-brdWd) + var(--ec-uiPadInl) / 2 + var(--code-scrollbar, 0px)); }
      /* Forced colours paint the icon's fill in the colour behind it. */
      @media (forced-colors: active) { .frame .copy button::after { background-color: ButtonText; } }
      /* The role label, after the file name. */
      .frame .header .role { align-self: center; padding-inline: 0.75rem; font-size: 0.8125rem; font-weight: 400; line-height: 1.3; color: var(--color-foreground-muted, var(--color-muted)); }
      .frame .header .role b { font-weight: 600; color: var(--text-color, inherit); }
      /*
       * On a touch screen Copy has a place of its own, clear of the code: the end of the title bar, else a strip above the
       * code, or the end of a single line. A layout that scrolls its code down sets --copy-strip to the whole --code-bar.
       */
      @media screen and (hover: none), screen and (pointer: coarse) {
        .frame {
          --copy-bar: var(--code-bar, 2.125rem);
          --copy-target: var(--touch-target, 2.75rem);
          --copy-rim: calc((var(--copy-target) - var(--control-sm, 2rem)) / 2);
          .copy { inset-block-start: calc((var(--copy-bar) - var(--copy-target)) / 2); inset-inline-end: 0; }
          .copy button { width: var(--copy-target); height: var(--copy-target); background: none; }
          .copy button div { inset: var(--copy-rim); }
          .copy button::after { margin: calc(var(--copy-rim) + 0.475rem); }
          .copy button:focus-visible { outline-offset: calc(-1 * var(--copy-rim)); }
          /* The bar's text ends at the drawn square. The space inside the square is the gap before the icon. */
          .header { padding-inline-end: calc(var(--copy-target) - var(--copy-rim)); }
          .header .role { padding-inline-end: 0; }
          /* Expressive Code ends the first line short of a Copy that stands over it. */
          pre .ec-line:nth-child(1) .code { padding-inline-end: var(--ec-codePadInl); }
        }
        .frame[data-cap] { --copy-strip: var(--copy-bar); }
        /* Without a bar the frame draws the box its pre draws elsewhere, so the code scrolls inside it and clear of Copy. */
        .frame:where(:not(.has-title, .is-terminal):has(> .copy)) {
          padding-block-start: var(--copy-strip, calc(var(--copy-bar) - var(--ec-codePadBlk)));
          border: var(--ec-brdWd) solid var(--ec-brdCol);
          background: var(--code-background);
          > pre { border: 0; }
          > .cap { border: 0; border-block-start: var(--ec-brdWd) solid var(--ec-brdCol); }
        }
        .frame:not(.has-title, .is-terminal):has(> .copy) > .rail { margin-block-start: 0; }
        .frame:where(:not(.has-title, .is-terminal):has(> .copy):not(:has(.ec-line:nth-child(2)))) {
          padding-block-start: 0;
          padding-inline-end: var(--copy-target);
          .copy { inset-block-start: calc((var(--ec-codeLineHt) * var(--ec-codeFontSize) + 2 * var(--ec-codePadBlk) - var(--copy-target)) / 2); }
        }
      }
      /* An excerpt is part of a program, so its header rule is dashed. */
      .frame[data-role='excerpt'] .header { background-image: none; border-bottom: 1px dashed var(--ec-frm-edTabBarBrdBtmCol); }
      /* The lines an excerpt's range link points at, on arrival. The first row also takes :target where a script has not run. */
      .ec-line[id] { scroll-margin-top: 5rem; }
      /* Where the page defines no target tint, the line takes the link colour at record 0079's shares: syntax inks stay at 4.5:1 on it. Dark is the resolved data-theme-mode or, before the theme script runs, the system preference, as in tokens.css. */
      .ec-line[data-hit], .ec-line:target { --hit-tint: 8%; background: var(--color-highlight-on-target, color-mix(in srgb, var(--color-link, currentColor) var(--hit-tint), transparent)); }
      html[data-theme-mode='dark'] .ec-line:is([data-hit], :target) { --hit-tint: 7%; }
      @media (prefers-color-scheme: dark) { html:not([data-theme-mode]):not([data-theme='light']) .ec-line:is([data-hit], :target) { --hit-tint: 7%; } }
      @media (forced-colors: active) { .ec-line[data-hit], .ec-line:target { outline: 2px solid Highlight; outline-offset: -2px; } }
      .frame .header .role a { color: var(--color-link, inherit); text-decoration: underline dotted; text-underline-offset: 0.2em; }
      .frame .header .role a:hover { text-decoration-style: solid; }
      /*
       * Every focus ring is the site's 2px --focus-ring-color ring (08 Responsive and accessible). Expressive Code resets the
       * browser's own, so the role links and the copy button would draw the UA's outline: auto, and a scrollable frame draws
       * its own 3px #005cc5 ring (2.33:1 in dark). A scrollable frame's ring sits inside its edge, where an ancestor cannot clip it.
       */
      .frame .header .role a:focus-visible, .copy button:focus-visible { outline: 2px solid var(--focus-ring-color, var(--color-link, currentColor)); outline-offset: 2px; }
      pre:focus-visible { outline: 2px solid var(--focus-ring-color, var(--color-link, currentColor)); outline-offset: -2px; }
      /*
       * The source's line numbers hang in a rail outside the frame at a negative margin, and never in the code's padding
       * (record 0058). A layout states the margin it leaves left of its frames in --code-hang-room (default 1rem); a frame
       * whose rail needs more moves in by the difference, so the numbers stay on the page. The rail is the width of the numbers
       * and a gap of 1.25 characters; the move counts them as 0.6em characters of the code's font, which the frame's own
       * font is not, plus a quarter rem. The rail is positioned where it would sit in flow, so it meets the top of the code
       * whatever the header's height.
       */
      .frame > .rail { position: absolute; z-index: 1; box-sizing: border-box; overflow: hidden; width: var(--ln-width, 2ch); inset-inline-start: calc(-1 * (var(--ln-width, 2ch) + 1.25ch)); color: var(--color-foreground-muted, var(--color-muted)); font-family: var(--ec-codeFontFml); font-size: var(--ec-codeFontSize); line-height: var(--ec-codeLineHt); font-variant-numeric: tabular-nums; user-select: none; -webkit-user-select: none; pointer-events: none; }
      .frame:has(> .rail) { margin-inline-start: max(0px, calc((var(--ln-digits, 2) + 1.25) * 0.6 * var(--ec-codeFontSize) + 0.25rem - var(--code-hang-room, 1rem))); }
      .frame:not(.has-title) > .rail { margin-block-start: var(--ec-brdWd); }
      .frame > .rail .rail-in { padding-block: var(--ec-codePadBlk); }
      .frame > .rail .ln { display: block; height: calc(var(--ec-codeLineHt) * var(--ec-codeFontSize)); text-align: end; }
      /* A cap on a long frame, where a script can lift it. Without one the frame shows every line. */
      @media (scripting: enabled) {
        .frame[data-cap] { scroll-margin-top: 4rem; --code-scrollbar: var(--scrollbar-room); }
        .frame[data-cap] pre { max-height: calc(var(--cap-lines) * var(--ec-codeLineHt) * var(--ec-codeFontSize) + 2 * var(--ec-codePadBlk)); overflow-y: auto; scrollbar-gutter: stable; border-end-start-radius: 0; border-end-end-radius: 0; }
        .frame[data-cap][data-expanded] pre { max-height: none; overflow-y: visible; }
        .frame[data-cap] > .rail { max-height: calc(var(--cap-lines) * var(--ec-codeLineHt) * var(--ec-codeFontSize) + 2 * var(--ec-codePadBlk)); }
        .frame[data-cap][data-expanded] > .rail { max-height: none; }
        .cap { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; padding: 0.375rem 0.75rem 0.375rem 1rem; border: var(--ec-brdWd) solid var(--ec-brdCol); border-top: 0; border-end-start-radius: calc(var(--ec-brdRad) + var(--ec-brdWd)); border-end-end-radius: calc(var(--ec-brdRad) + var(--ec-brdWd)); background: var(--color-surface, var(--color-background-secondary)); font-size: 0.8125rem; line-height: 1.5; color: var(--color-foreground-muted, var(--color-muted)); }
        .cap button { padding: 0.2rem 0.5rem; border: 1px solid var(--control-border, color-mix(in oklab, var(--text-color, currentColor) 60%, var(--background-color, transparent))); border-radius: 0.25rem; background: var(--background-color, transparent); color: var(--text-color, inherit); font: inherit; cursor: pointer; }
        .cap button:hover:not(:disabled) { color: var(--color-link, inherit); border-color: currentColor; }
        .cap button:focus-visible { outline: 2px solid var(--focus-ring-color, var(--color-link, currentColor)); outline-offset: 2px; }
        .cap button:disabled { cursor: progress; }
      }
      @media (scripting: none) { .cap { display: none; } }
      /* Print shows every line, wrapped, and drops the bar. */
      @media print {
        .frame[data-cap] pre { max-height: none !important; overflow: visible !important; }
        .cap { display: none !important; }
        .frame > .rail { display: none; }
        .frame:has(> .rail) { margin-inline-start: 0; }
        pre .ec-line .code { white-space: pre-wrap; overflow-wrap: anywhere; }
      }
    `,
    // Custom modules follow the built-in frame module in the same bundle.
    jsModules: [`(() => {
      // The rail of a capped frame follows the code's vertical scroll and ends where the code's visible rows end,
      // above the code's own scrollbar, which comes and goes with the width.
      function followCode(pre) {
        const rail = pre?.parentElement?.querySelector(':scope > .rail');
        if (!rail) return;
        rail.firstElementChild.style.transform = 'translateY(' + -pre.scrollTop + 'px)';
        if (pre.clientHeight) rail.style.height = pre.clientHeight + 'px';
      }
      const watched = new WeakSet();
      const scheduled = new WeakMap();
      function scheduleFollow(pre) {
        if (scheduled.has(pre)) return;
        const id = requestAnimationFrame(() => {
          scheduled.delete(pre);
          followCode(pre);
        });
        scheduled.set(pre, id);
      }
      function ready(root) {
        root.querySelectorAll?.('.expressive-code button[data-cap-pending]').forEach(button => {
          button.disabled = false;
          button.removeAttribute('data-cap-pending');
        });
        root.querySelectorAll?.('.frame[data-cap] pre').forEach(pre => {
          if (watched.has(pre)) return;
          watched.add(pre);
          followCode(pre);
          if (typeof ResizeObserver === 'function') new ResizeObserver(() => scheduleFollow(pre)).observe(pre);
        });
      }
      ready(document);
      new MutationObserver(records => {
        records.forEach(record => record.addedNodes.forEach(ready));
      }).observe(document.body, { childList: true, subtree: true });
      document.addEventListener('astro:page-load', () => ready(document));
      function setExpanded(button, open) {
        const frame = button.closest('.frame');
        frame.toggleAttribute('data-expanded', open);
        button.setAttribute('aria-expanded', String(open));
        button.textContent = open ? 'Show fewer lines' : 'Show all ' + button.getAttribute('data-total') + ' lines';
        // The bar says what the frame shows now: every line once it is open, the cap of them while it is not.
        const count = frame.querySelector('.cap-count');
        const total = button.getAttribute('data-total');
        if (count) count.textContent = open ? total + ' lines' : frame.getAttribute('data-cap') + ' of ' + total + ' lines';
        const pre = frame.querySelector('pre');
        if (!open && pre) pre.scrollTop = 0;
        followCode(pre);
        if (!open && frame.getBoundingClientRect().top < 0) frame.scrollIntoView({ block: 'start' });
      }
      // A scroll does not bubble, so the capture phase hears every frame's code from here.
      document.addEventListener('scroll', event => {
        const pre = event.target;
        if (pre instanceof Element && pre.matches('.frame[data-cap] pre')) followCode(pre);
      }, true);
      document.addEventListener('click', event => {
        const button = event.target.closest?.('.expressive-code button[data-cap-toggle]');
        if (button) setExpanded(button, button.getAttribute('aria-expanded') !== 'true');
      });
      // An excerpt's range links to #L63-L72: the lines of the complete program that range names are highlighted.
      function arrive(hash) {
        document.querySelectorAll('.ec-line[data-hit]').forEach(row => row.removeAttribute('data-hit'));
        const match = /^#L(\\d+)(?:-L?(\\d+))?$/.exec(hash);
        if (!match) return;
        const first = Number(match[1]);
        const last = Number(match[2] ?? match[1]);
        let target;
        document.querySelectorAll('.frame[data-role="program"]').forEach(frame => frame.querySelectorAll('.ec-line').forEach((row, at) => {
          const number = Number(frame.querySelector(':scope > .rail')?.querySelectorAll('.ln')[at]?.textContent);
          if (number >= first && number <= last) {
            row.setAttribute('data-hit', '');
            target ??= row;
          }
        }));
        if (!target) return;
        // A capped program shows the lines it was sent to.
        const more = target.closest('.frame')?.querySelector('button[data-cap-toggle]');
        if (more && !more.disabled && more.getAttribute('aria-expanded') !== 'true') setExpanded(more, true);
        target.scrollIntoView?.({ block: 'center' });
      }
      const here = () => arrive(location.hash);
      here();
      window.addEventListener('hashchange', here);
      window.addEventListener('popstate', here);
      document.addEventListener('astro:page-load', here);
      // The client router follows a link to a fragment of this page without a hashchange, so the link names where it leads.
      document.addEventListener('click', event => {
        const link = event.target.closest?.('a[href^="#L"]');
        if (link) arrive(link.getAttribute('href'));
      });
    })();`],
    hooks: {
      // A cited range's first row is where a range link lands.
      postprocessRenderedLine: ({ codeBlock, lineIndex, renderData }) => {
        const number = rowsOf(codeBlock)[lineIndex]
        const fragment = number === undefined ? undefined : anchorsOf(codeBlock).get(number)
        if (fragment) renderData.lineAst.properties.id = fragment
      },
      postprocessRenderedBlock: ({ codeBlock, renderData }) => {
        const figure = select('figure.frame', renderData.blockAst)
        const pre = select('pre', renderData.blockAst)
        if (!figure || !pre) return
        const role = codeBlock.metaOptions.getString('role')
        const ranges = parseLines(codeBlock.metaOptions.getString('lines'))

        // A frame with no file name has no header: Expressive Code always writes the element and hides it with CSS, which
        // leaves an empty caption in the markup. A terminal's bar carries its own label, so it is never empty.
        const bare = select('figcaption.header', figure)
        if (bare && bare.children.length === 0) figure.children.splice(figure.children.indexOf(bare), 1)

        // A component that draws its own Copy turns the frame's off, so the frame has one.
        if (codeBlock.metaOptions.getString('copy') === 'off') {
          const at = figure.children.indexOf(select('.copy', figure))
          if (at !== -1) figure.children.splice(at, 1)
        }

        const label = roleLabel(role, ranges)
        const header = select('figcaption.header', figure)
        if (label && header && select('.title', header)?.children.length) {
          // Where the page holds the complete program, the range leads to its lines.
          const program = codeBlock.metaOptions.getString('program')
          const detail = !label.detail ? []
            : [' \u00b7 ', program && ranges.length
              ? h('a', { href: `#${rangeFragment(ranges[0])}`, title: `${formatLines([ranges[0]]).replace(/^l/, 'L')} of the complete program ${program}` }, label.detail)
              : label.detail]
          header.children.push(h('span.role', { 'data-pagefind-ignore': '' }, [h('b', label.name), ...detail]))
          figure.properties.dataRole = role
        }

        // A frame whose rows the lines do not describe has no numbers at all; a blank row between ranges has an empty cell.
        const rows = rowsOf(codeBlock)
        if (rows.length) {
          const digits = String(Math.max(...rows.filter((row) => row !== undefined))).length
          figure.properties.style = [figure.properties.style, `--ln-width: ${digits}ch`, `--ln-digits: ${digits}`].filter(Boolean).join(';')
          const rail = h('div.rail', { 'aria-hidden': 'true', 'data-pagefind-ignore': '' }, [
            h('div.rail-in', rows.map((row) => h('span.ln', row === undefined ? [] : [String(row)]))),
          ])
          // Right before the code, so the rail's static position is the code's top edge.
          figure.children.splice(figure.children.indexOf(pre), 0, rail)
        }

        const total = codeBlock.getLines().length
        const cap = requestedCap({ height: codeBlock.metaOptions.getString('height'), role }, total)
        if (!cap) return
        const id = frameId(codeBlock.code, codeBlock.parentDocument?.positionInDocument?.groupIndex)
        figure.properties.dataCap = String(cap)
        figure.properties.style = [figure.properties.style, `--cap-lines: ${cap}`].filter(Boolean).join(';')
        pre.properties.id = id
        const bar = h('div.cap', { 'data-pagefind-ignore': '' }, [
          h('span.cap-count', `${cap} of ${total} lines`),
          h('button', {
            type: 'button', disabled: true, 'data-cap-pending': '', 'data-cap-toggle': '', 'data-total': String(total),
            'aria-expanded': 'false', 'aria-controls': id,
          }, `Show all ${total} lines`),
        ])
        // After the code, before Copy, so the bar sits inside the frame's border.
        const at = figure.children.indexOf(pre)
        figure.children.splice(at + 1, 0, bar)
      },
    },
  }
}
