import { type TemplateResult, css, html, nothing } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";
import { scrollAncestors } from "@waitron/ui/src/reorder-table.js";
import { t } from "../i18n/t.js";
import { kitchenNoteIcon } from "./kitchen-note-icon.js";

/** A row's second line: its parts joined by " · ", or nothing when it has none. */
export function rowMore(
  parts: readonly (TemplateResult | string)[],
): TemplateResult | typeof nothing {
  return parts.length === 0
    ? nothing
    : html`<span class="row-more"
        >${parts.map((part, i) => (i === 0 ? part : html` · ${part}`))}</span
      >`;
}

export function rowNote(note: string | null | undefined): TemplateResult | typeof nothing {
  return note
    ? html`<span class="row-note"
        >${kitchenNoteIcon}<span
          ><span class="visually-hidden">${t("line.note.kitchen")}: </span>${note}</span
        ></span
      >`
    : nothing;
}

/** The text cells an order row draws — quantity, name, second line and price — shared by the new
 * dishes' rows and the sent ones. Each row's own sheet lays the cells out. */
export const rowTextStyles = css`
  .row-qty {
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }
  .row-text {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .row-name {
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-medium);
  }
  .sent-row .row-qty,
  .sent-row .row-name {
    font-weight: var(--wt-font-weight-normal);
  }
  .row-more {
    display: block;
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
    color: var(--wt-color-text-muted);
  }
  .row-note {
    display: flex;
    align-items: flex-start;
    gap: var(--wt-space-1);
    margin-block-start: var(--wt-space-1);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-normal);
    color: var(--wt-color-text);
  }
  .sent-row .row-note,
  .row-note > svg {
    color: var(--wt-color-text-muted);
  }
  .row-note > svg {
    flex: none;
    margin-block-start: 1px;
    width: var(--wt-font-size-md);
    height: var(--wt-font-size-md);
  }
  .row-note > span {
    min-inline-size: 0;
  }
  .row-note .visually-hidden {
    ${visuallyHiddenStyles}
  }
  .row-price {
    margin-inline-start: var(--wt-space-2);
    font-size: var(--wt-font-size-md);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
`;

export const OPEN_BORDER = css`2px`;
/** How far an opened row's box sits in from the row's edges. */
export const OPEN_MARGIN = css`var(--wt-space-2)`;
/** How far an opened row's box sits in from a closed row's end: its side margin and border. */
export const OPEN_INSET = css`calc(${OPEN_MARGIN} + ${OPEN_BORDER})`;
/** An opened row's lead column, narrowed by the box's margin so its quantity and name keep a
 * closed row's place, moved by the border alone. */
export const OPEN_LEAD = css`calc(var(--wt-tap-min) - ${OPEN_MARGIN})`;

/** An opened order row's box, new or sent: the declarations for the rule that opens it. */
export const openRowBox = css`
  margin: var(--wt-space-1) ${OPEN_MARGIN};
  border: ${OPEN_BORDER} solid var(--wt-color-primary);
  border-radius: var(--wt-radius-md);
  background: var(--wt-color-surface);
  box-shadow: none;
`;

/** The nearest ancestor of `element` that scrolls, across shadow roots, else the page. */
export function scrollAreaOf(element: Element): Element {
  const scroller = scrollAncestors(element).find((node): node is Element => {
    if (!(node instanceof Element)) return false;
    const { overflowY } = getComputedStyle(node);
    return (
      (overflowY === "auto" || overflowY === "scroll") && node.scrollHeight > node.clientHeight
    );
  });
  return scroller ?? document.scrollingElement ?? document.documentElement;
}

/** Scrolls `row` into view, and once more when that scroll ends if the row still scrolls in the
 * same area, unless a person touches or scrolls the area first or 1.5 s pass. What sits above a
 * dish just added can still change during the scroll (the box's price of the New order brings back
 * the set-menu switch), and Chromium can then end a smooth scroll where it first aimed although
 * scroll anchoring moved the row, leaving it under the dock. Revealing a row already shown moves
 * nothing. */
export function revealAddedRow(row: HTMLElement, current: () => boolean): void {
  const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
  const reveal = () => row.scrollIntoView({ block: "nearest", inline: "nearest", behavior });
  const area = scrollAreaOf(row);
  const target = area === document.scrollingElement ? document : area;
  const touches = ["wheel", "touchstart", "pointerdown", "keydown"];
  const listen = (on: boolean) => {
    const change = on ? "addEventListener" : "removeEventListener";
    target[change]("scrollend", settle);
    for (const kind of touches) target[change](kind, stop, { passive: true });
  };
  function stop() {
    clearTimeout(timer);
    listen(false);
  }
  function settle() {
    stop();
    if (current() && scrollAreaOf(row) === area) reveal();
  }
  const timer = setTimeout(stop, 1500);
  listen(true);
  reveal();
}

/** Where what `scroller` shows starts, in the viewport. */
export function areaTop(scroller: Element): number {
  return scroller === document.scrollingElement
    ? 0
    : scroller.getBoundingClientRect().top + scroller.clientTop;
}

/** Brings the foot of `aim`, an opened row's box or a part of it, above the bar at the foot of
 * `scroller`, the area the order scrolls in, by the clearance the aim's `scroll-margin-block-end`
 * holds. When a part is aimed at and the whole box fits above that clearance, the box's own foot
 * is brought there instead. Where the box is taller than the area above that clearance, the scroll
 * goes no further than `line`'s top at the area's top when `line` is given; when the box itself is aimed at,
 * a `line` that starts above the area's top is scrolled down to it. Without `line`, the aim's foot
 * wins. A box that fits and has rows drawn under it, `below` the last of them, brings their foot
 * there too, as far as it can without taking the box's top above the area's top. */
export function revealOpenBox(
  box: Element,
  scroller: Element,
  aim: Element = box,
  line?: Element,
  below?: Element,
): void {
  const page = scroller === document.scrollingElement;
  const top = areaTop(scroller);
  const foot = page ? innerHeight : top + scroller.clientHeight;
  const limit = foot - Number.parseFloat(getComputedStyle(aim).scrollMarginBlockEnd);
  const whole = box.getBoundingClientRect();
  const tall = whole.height > limit - top;
  const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
  if (aim === box && tall && line !== undefined) {
    const by = Math.min(Math.max(whole.bottom - limit, 0), line.getBoundingClientRect().top - top);
    if (by !== 0) scroller.scrollBy({ top: by, behavior });
    return;
  }
  if (below !== undefined && !tall) {
    const by = Math.max(
      whole.bottom - limit,
      Math.min(below.getBoundingClientRect().bottom - limit, whole.top - top),
    );
    if (by > 0) scroller.scrollBy({ top: by, behavior });
    return;
  }
  const fits = aim !== box && !tall;
  const over = (fits ? whole : aim.getBoundingClientRect()).bottom - limit;
  if (over <= 0) return;
  if (fits) scroller.scrollBy({ top: over, behavior });
  else if (aim === box) box.scrollIntoView({ block: "end", behavior });
  else
    scroller.scrollBy({
      top: line === undefined ? over : Math.min(over, line.getBoundingClientRect().top - top),
      behavior,
    });
}
