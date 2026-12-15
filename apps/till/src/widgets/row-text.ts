import { type CSSResult, type TemplateResult, css, html, nothing } from "lit";
import { visuallyHiddenStyles } from "@waitron/ui";
import { scrollAncestors } from "@waitron/ui/src/reorder-table.js";
import { t } from "../i18n/t.js";
import { dotPartStyles, dotParts } from "./dot-parts.js";
import { kitchenNoteIcon } from "./kitchen-note-icon.js";

/** A row's second line: its parts joined by " · ", or nothing when it has none. */
export function rowMore(
  parts: readonly (TemplateResult | string)[],
): TemplateResult | typeof nothing {
  return parts.length === 0 ? nothing : html`<span class="row-more">${dotParts(parts)}</span>`;
}

export function kitchenNoteText(note: string): TemplateResult {
  return html`<span><span class="visually-hidden">${t("line.note.kitchen")}: </span>${note}</span>`;
}

export function rowNote(note: string | null | undefined): TemplateResult | typeof nothing {
  return note
    ? html`<span class="row-note">${kitchenNoteIcon}${kitchenNoteText(note)}</span>`
    : nothing;
}

/** Holds the width of the order's widest quantity, and no height, where the order has a unit
 * (`RowQuantities`); the declarations for a pseudo-element. */
export const quantityWidth = css`
  content: var(--row-quantities, "");
  display: block;
  height: 0;
  overflow: hidden;
  visibility: hidden;
  font-size: var(--wt-font-size-lg);
  font-weight: var(--wt-font-weight-bold);
  white-space: pre-line;
  overflow-wrap: anywhere;
`;
/** A row's quantity, with {@link quantityWidth} hidden beside it so its words stay out of the row's
 * name. `unit` says whether `quantity` ends in a unit, which can be any text, digits included. */
export const rowQuantity = (quantity: string, unit: boolean): TemplateResult =>
  html`<span class="row-qty" ?data-unit=${unit}
    >${quantity}<span class="row-sizer" aria-hidden="true"></span
  ></span>`;
/**
 * Blanks a count of one, which frame sm-ab 3 leaves off a set menu and its dishes; any other count
 * stays.
 */
export const setMenuCount = (quantity: string): string => (quantity === "1" ? "" : quantity);
export const quantitySizerStyles = css`
  .row-sizer {
    display: block;
  }
  .row-sizer::after {
    ${quantityWidth}
  }
`;

export const dishPickQuantityStyles = css`
  wt-dish-pick-row::part(quantity)::after {
    ${quantityWidth}
    content: var(--row-quantities, none);
    font: inherit;
  }
`;

/** An order row's quantity cell: at least a two-digit count's room, and a gap before the name. */
export const quantityCell = css`
  box-sizing: border-box;
  min-width: calc(var(--wt-space-5) + var(--wt-space-1));
  padding-inline-end: var(--wt-space-1);
  overflow-wrap: anywhere;
`;

/** Starts a dish's discount where the dish's name does in an order with a unit, and draws nothing
 * in any other: the declarations for a `till-bill-discount-row::before` in a row whose quantity
 * starts `start` in and whose columns beside its button come to `beside`. */
export const discountQuantity = (start: CSSResult, beside: CSSResult) => css`
  ${quantityWidth}
  ${quantityCell}
  content: var(--row-quantities, none);
  flex: none;
  max-width: calc(0.4 * (100% + var(--till-discount-start) + var(--wt-space-3) - (${beside})));
  margin-inline: calc(${start} - var(--till-discount-start)) calc(-1 * var(--wt-space-3));
`;

/** The text cells an order row draws — quantity, name, second line and price — and the columns they
 * sit in, shared by the new dishes' rows and the sent ones. */
export const rowTextStyles = css`
  ${dotPartStyles}
  ${quantitySizerStyles}

  .row-qty {
    font-size: var(--wt-font-size-lg);
    font-weight: var(--wt-font-weight-bold);
  }
  /* A unit's abbreviation can be long: the quantity wraps within its share so the name keeps room. */
  .draft-row-open,
  .sent-row-open {
    grid-template-columns: fit-content(40%) minmax(0, 1fr) auto;
  }
  .draft-row-open > .row-qty,
  .sent-row-open > .row-qty {
    ${quantityCell}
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

/** An order row's first column: a new row's grip, and the place a sent row keeps for one, so both
 * start their quantity on one line. */
export const GRIP_WIDTH = css`calc(var(--wt-space-6) + var(--wt-space-1))`;

/** The table order's room between the screen's edge and its rows: the screen's own padding
 * (table-order-screen-styles.ts), or on a phone the order pane's instead (table-order-layout.ts). */
export const ORDER_INLINE = css`var(--wt-space-4)`;
export const PHONE_ORDER_INLINE = css`var(--wt-space-2)`;

/** Where the table screen's sent row starts its quantity below a wide till, from the window's
 * edge: past the page's padding, the order's inline room and the grip column. */
const sentQuantityStart = (inline: CSSResult) =>
  css`calc(var(--wt-page-padding, 0px) + ${inline} + ${GRIP_WIDTH})`;
export const SENT_QUANTITY_START = sentQuantityStart(ORDER_INLINE);
export const PHONE_SENT_QUANTITY_START = sentQuantityStart(PHONE_ORDER_INLINE);

/** The wide table order's room between the order column's edges and its head and rows
 * (order-column-styles.ts). */
export const WIDE_ORDER_INLINE = css`var(--wt-space-3)`;
/** Where the wide table screen's sent row starts its quantity, from inside the order column's
 * border. */
export const WIDE_SENT_QUANTITY_START = css`calc(${WIDE_ORDER_INLINE} + ${GRIP_WIDTH})`;

/** How far the table order's bill ⋮ ends from the window's edge below a wide till. */
const orderEnd = (inline: CSSResult) => css`calc(var(--wt-page-padding, 0px) + ${inline})`;
export const ORDER_END = orderEnd(ORDER_INLINE);
export const PHONE_ORDER_END = orderEnd(PHONE_ORDER_INLINE);

export const OPEN_BORDER = css`2px`;
/** How far an opened row's box sits in from the row's edges. */
export const OPEN_MARGIN = css`var(--wt-space-2)`;
/** How far an opened row's box sits in from a closed row's end: its side margin and border. */
export const OPEN_INSET = css`calc(${OPEN_MARGIN} + ${OPEN_BORDER})`;

export const portionRowStyles = css`
  padding-inline-start: var(--wt-space-5);
  background: var(--wt-color-bg);
`;
export const openPortionRowStyles = css`
  margin-inline-start: calc(var(--wt-space-5) + ${OPEN_MARGIN});
  padding-inline-start: 0;
  background: var(--wt-color-surface);
`;
/** An opened row's lead column, narrowed by the box's margin so its quantity and name keep a
 * closed row's place, moved by the border alone. */
export const OPEN_LEAD = css`calc(var(--wt-tap-min) - ${OPEN_MARGIN})`;

/** Paints an order row's bottom line `bleed` past each side (`left` or `right` past that side, if
 * given), as far as the screen says the order area reaches beyond the list, and `fill` above it
 * there, without moving the row's box or words. It replaces the row's border styles, and an opened
 * row's `border` shorthand resets it, so its frame stays where it is. Forced colours keep a border
 * image's own colours, so each rule that uses it turns it off under `@media (forced-colors: active)`
 * (`border-image: none`, or `--draft-row-bleed: initial`), and the row draws only its own borders. */
export const rowLineBleed = (
  bleed: CSSResult,
  width: CSSResult = css`1px`,
  fill: CSSResult = css`transparent`,
  left: CSSResult = bleed,
  right: CSSResult = bleed,
) => css`
  border-image: linear-gradient(to top, var(--wt-color-border) 0 ${width}, ${fill} 0) 0 1 1 1 / 0
    ${right} ${width} ${left} / 0 ${right} 0 ${left};
`;

/** An opened row's ⋮ drawn in its narrowed end column, so its dots stay inside the box: the
 * declarations for its `::part(trigger)`, then for that part's `::after`, its tap area reaching on
 * over the border and margin to a closed row's full end column. */
export const endColumnMore = css`
  min-width: 0;
  width: calc(var(--wt-tap-min) - ${OPEN_INSET});
`;
export const endColumnMoreReach = css`
  content: "";
  position: absolute;
  inset-block: 0;
  inset-inline-start: 0;
  inset-inline-end: calc(-1 * ${OPEN_INSET});
`;
/** For a ⋮ ending on the box's border: its ring drawn inside, a gap clear of the border so the two
 * do not read as one band. */
export const moreRingInside = css`
  outline-offset: calc(-1 * (var(--wt-focus-offset) + var(--wt-space-1)));
`;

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

/** Reveal immediately for the next tap and follow changes until input or expiry, since scroll
 * anchoring can hold another part of the list in place. */
export function revealAddedRow(row: HTMLElement, current: () => boolean): void {
  const reveal = () =>
    row.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  let area = scrollAreaOf(row);
  const targetOf = (scroller: Element) =>
    scroller === document.scrollingElement ? document : scroller;
  let target = targetOf(area);
  const touches = ["wheel", "touchstart", "pointerdown", "keydown"];
  const placeOf = () => row.getBoundingClientRect().top - areaTop(area) + area.scrollTop;
  const listen = (on: boolean) => {
    const change = on ? "addEventListener" : "removeEventListener";
    target[change]("scrollend", settle);
    for (const kind of touches) target[change](kind, stop, { passive: true });
  };
  const still = () => current() && scrollAreaOf(row) === area;
  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    listen(false);
  }
  function settle() {
    target.removeEventListener("scrollend", settle);
    if (still()) reveal();
  }
  let place = placeOf();
  // Follow the row into its first overflowing pane. Stop if it moves to a different pane.
  function follow() {
    if (!current() || !row.isConnected) return stop();
    if (area === document.scrollingElement) {
      const inner = scrollAreaOf(row);
      if (inner !== area) {
        listen(false);
        area = inner;
        target = targetOf(area);
        listen(true);
        reveal();
        place = placeOf();
      }
    }
    const now = placeOf();
    if (Math.abs(now - place) > 0.5 && still()) reveal();
    place = now;
    frame = requestAnimationFrame(follow);
  }
  const timer = setTimeout(stop, 1500);
  let frame = requestAnimationFrame(follow);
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
  const areaStart = areaTop(scroller);
  const top =
    areaStart + (Number.parseFloat(getComputedStyle(scroller).scrollPaddingBlockStart) || 0);
  const foot = page ? innerHeight : areaStart + scroller.clientHeight;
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
