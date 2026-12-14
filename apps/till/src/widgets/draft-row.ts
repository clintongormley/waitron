import type { ProductAllergens } from "@waitron/shared";
import { type Decimal, formatMoney } from "@waitron/shared";
import {
  DROPDOWN_ICONS,
  currentContentLanguages,
  preventTouchContextMenu,
  registerIcons,
  visuallyHiddenStyles,
} from "@waitron/ui";
import { dragGapBorder } from "@waitron/ui/src/components/wt-drag-copy.js";
import { type TemplateResult, css, html, nothing } from "lit";
import { currentLocale, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type { EndedPeriod } from "../state/late-send.js";
import type { BlockReason } from "../state/menu-refresh.js";
import { quantityLabel } from "../state/order-line.js";
import type { OrderLine, SelectedExtra, WorkingOrderStore } from "../state/working-order.js";
import { allergenChipStyles, dietBadgeStyles, extraNutrition } from "./diet-badges.js";
import { endedPeriodWords } from "./last-orders-line.js";
import { kitchenExtraLabel, quantityText } from "./dish-format.js";
import { dotPartStyles } from "./dot-parts.js";
import { optionAnswers, optionNames } from "./option-snapshot.js";
import { lineProductName, soldByTheUnit, unitName } from "./product-name.js";
import {
  GRIP_WIDTH,
  OPEN_INSET,
  OPEN_LEAD,
  OPEN_MARGIN,
  discountQuantity,
  endColumnMore,
  endColumnMoreReach,
  kitchenNoteText,
  moreRingInside,
  openPortionRowStyles,
  openRowBox,
  portionRowStyles,
  rowLineBleed,
  rowMore,
  rowNote,
  rowQuantity,
  rowTextStyles,
  quantityCell,
  quantitySizerStyles,
} from "./row-text.js";
import type { CoursePrice } from "../state/table-set-menu-bill.js";
import { draftDishSheet, type DraftDishSheetPlacement } from "./draft-dish-sheet.js";
import { lineTotal } from "./price-was.js";
import { coursePriceText } from "./set-menu-presentation.js";

registerIcons(DROPDOWN_ICONS);

export function orderExtraLabel(extra: Pick<SelectedExtra, "name" | "quantity">) {
  return kitchenExtraLabel({ name: extra.name, perDish: extra.quantity });
}

export function offeredExtraNutrition(line: OrderLine, extra: SelectedExtra) {
  const list = line.product.offeredModifiers?.find(
    (entry) => entry.kind === "extras" && entry.id === extra.listId,
  );
  return list?.kind === "extras"
    ? list.items.find((candidate) => candidate.productId === extra.productId)
    : undefined;
}

export function notOfferedMarker() {
  return html` <span class="not-offered">${t("basket.not_offered")}</span>`;
}

const BLOCKED_WORDS: Record<BlockReason, StringKey> = {
  period_ended: "basket.blocked.period_ended",
  removed: "basket.blocked.removed",
  variant_removed: "basket.blocked.removed",
  not_sold_separately: "basket.blocked.not_sold_separately",
  unavailable: "basket.blocked.unavailable",
  extra_removed: "basket.blocked.extra",
  extra_unavailable: "basket.blocked.extra",
  unit_changed: "basket.blocked.unit",
  choice_required: "basket.blocked.extra",
  extras_limit: "basket.blocked.extra",
};

export const notOfferedBadgeStyles = css`
  .not-offered {
    display: inline-block;
    overflow-wrap: normal;
    padding: 0 var(--wt-space-2);
    border-radius: var(--wt-radius-sm);
    background: var(--wt-color-warning);
    color: var(--wt-color-on-warning);
    font-size: var(--wt-font-size-sm);
    font-weight: var(--wt-font-weight-bold);
  }
`;

/** A line a menu change stops being paid until it is removed or replaced (D9). */
function blockedMarker(reason: BlockReason) {
  return html` <span class="not-offered">${t(BLOCKED_WORDS[reason])}</span>`;
}

/** A warning, not a block. */
function periodEndedMarker(period: EndedPeriod) {
  return html` <span class="period-ended" data-period-ended
    ><span aria-hidden="true">⚠</span> ${endedPeriodWords(period)}</span
  >`;
}

function endedMark(line: OrderLine) {
  return line.blocked === undefined ? line.endedPeriod : undefined;
}

/** The marks beside a dish's name: not offered, blocked, its period ended or its station stopped,
 * or refused by the server. */
export function lineMarks(line: OrderLine, { withEnded = true }: { withEnded?: boolean } = {}) {
  const ended = withEnded ? endedMark(line) : undefined;
  return html`${line.notOffered ? notOfferedMarker() : nothing}${
    line.blocked === undefined ? nothing : blockedMarker(line.blocked)
  }${ended === undefined ? nothing : periodEndedMarker(ended)}${
    line.unavailableOnServer === true && line.blocked === undefined && line.notOffered === undefined
      ? html` <span class="not-offered">${t("basket.blocked.server")}</span>`
      : nothing
  }`;
}

export function draftPortionMore(
  line: OrderLine,
  extras: readonly TemplateResult[],
  labelNote: boolean,
): TemplateResult | typeof nothing {
  const { note, optionSnapshots } = line;
  return rowMore([
    ...extras,
    ...optionNames(optionSnapshots),
    ...(note ? [labelNote ? kitchenNoteText(note) : note] : []),
  ]);
}

export type DraftPortionRow = "portion" | "folded" | "splittable";

export interface DraftRowView {
  line: OrderLine;
  index: number;
  price: Decimal;
  priceBefore?: Decimal;
  sent?: boolean;
  portion?: Exclude<DraftPortionRow, "folded">;
  coursePrice?: CoursePrice;
  /** The dish's own allergen and diet icons. */
  nutrition: TemplateResult | typeof nothing;
  extraNutrition: (
    extra: SelectedExtra,
  ) => { addAllergens: ProductAllergens | null; suitableFor: readonly string[] } | undefined;
  lastAdded: boolean;
  opened: boolean;
  sheet?: DraftDishSheetPlacement;
  dragging: boolean;
  /** While selecting, the box takes the grip's column and a ticked row is lifted. */
  selecting?: boolean;
  /** The screen puts the selection box in `grip-<n>` at rest too, hidden until focused, so the
   * row keeps no lead column. */
  gripBox?: boolean;
  ticked?: boolean;
  /** For a screen that fills neither `grip-<n>` nor `lead-<n>` and drags no row: the row keeps no
   * room for them, and a swipe over it scrolls the order. */
  plain?: boolean;
  disabled: boolean;
  /** The row's discount lines, inside the row under the dish. */
  discounts?: TemplateResult | typeof nothing;
  openedEnd?: TemplateResult | typeof nothing;
  open: () => void;
}

/** What a compact row's tap sends; the screen holding the basket decides what it opens. */
export interface DraftRowTap {
  store: WorkingOrderStore;
  line: OrderLine;
  index: number;
}

export const draftRowTap = (store: WorkingOrderStore, line: OrderLine, index: number) =>
  new CustomEvent<DraftRowTap>("draft-row-tap", {
    detail: { store, line, index },
    bubbles: true,
    composed: true,
  });

const isCounted = (line: OrderLine) => line.notOffered === true || soldByTheUnit(line.product);

/**
 * The row as staff read it — dish, quantity, guest and second line — since the box sits outside
 * the row's own button.
 */
export function draftSelectLabel(line: OrderLine, guest: string | undefined): string {
  const quantity = isCounted(line) ? `×${quantityText(line.quantity)}` : quantityLabel(line);
  return [
    t("table.select_line"),
    `${lineProductName(line.product)} ${quantity}`,
    ...(guest === undefined ? [] : [guest]),
    ...[...(line.extras ?? []), ...(line.notOfferedExtras ?? [])].map((extra) =>
      orderExtraLabel(extra),
    ),
    ...optionAnswers(line.optionSnapshots, { reads: "staff" }),
    ...(line.note === undefined ? [] : [line.note]),
  ].join(" · ");
}

/**
 * A new dish as one row. The screen fills `grip-<n>` (the drag grip), `lead-<n>` (the selection
 * box), `mark-<n>` (beside the
 * name: the guest allergy mark), `end-<n>` (the split control), `opened-<n>` (an opened row's
 * controls), and `before-<n>` and `after-<n>` around it.
 */
export function draftRow(view: DraftRowView): TemplateResult {
  const { line, index } = view;
  const splittable = view.portion === "splittable";
  const name = lineProductName(line.product);
  const quantity = isCounted(line) ? quantityText(line.quantity) : quantityLabel(line);
  const price =
    view.coursePrice === undefined
      ? formatMoney(view.price, currentLocale())
      : coursePriceText(view.coursePrice);
  const extras = [
    ...(line.extras ?? []).map((extra, i) => {
      const own = view.extraNutrition(extra);
      return html`<span data-draft-extra
        >${orderExtraLabel(extra)}${
          own
            ? extraNutrition(own, `option-allergens-${index}-${i}`, `option-diet-${index}-${i}`)
            : nothing
        }</span
      >`;
    }),
    ...(line.notOfferedExtras ?? []).map(
      (extra) => html`<span data-draft-extra>${orderExtraLabel(extra)}${notOfferedMarker()}</span>`,
    ),
  ];
  const more = splittable
    ? draftPortionMore(line, extras, true)
    : rowMore([
        ...extras,
        ...(line.optionSnapshots ?? []).map(
          (snapshot) => html`<span>${Object.values(snapshot.labelName)[0] ?? ""}</span>`,
        ),
      ]);
  const ended = line.blocked === undefined && line.endedPeriod !== undefined;
  const opener = html`<button
    slot=${view.sheet ? "opener" : nothing}
    type="button"
    class="draft-row-open"
    data-line-detail=${index}
    data-draft-row=${index}
    aria-haspopup=${view.sheet ? "dialog" : nothing}
    aria-expanded=${view.opened}
    ?disabled=${view.disabled}
    @click=${view.open}
    @contextmenu=${preventTouchContextMenu}
  >
    ${rowQuantity(quantity, !isCounted(line) && unitName(line.product) !== "")}
    <span class="row-text"
      ><span class="row-name"
        ><span class="product-name" lang=${currentContentLanguages().defaultLanguage}>${name}</span
        >${view.nutrition}<slot name=${`mark-${index}`}></slot>${lineMarks(line, {
          withEnded: false,
        })}</span
      >${more}${splittable ? nothing : rowNote(line.note)}</span
    >${endedMark(line) === undefined ? nothing : periodEndedMarker(endedMark(line)!)}
    ${
      view.priceBefore === undefined
        ? html`<span
            class="row-price"
            ?data-in-menu=${view.coursePrice?.covered && Number(view.coursePrice.amount) === 0}
            >${price}</span
          >`
        : lineTotal(view.priceBefore, view.price, "row-price")
    }
  </button>`;
  return html`<slot name=${`before-${index}`}></slot>
    <div
      class=${`entry draft-row${ended ? " period-ended-entry" : ""}${view.sent ? " sent-row" : ""}`}
      part=${view.opened && !view.sheet ? "entry opened-entry" : "entry"}
      ?data-last-added=${view.lastAdded}
      ?data-open=${view.opened && !view.sheet}
      ?data-draft-portion=${view.portion === "portion"}
      ?data-draft-dragging=${view.dragging}
      ?data-selecting=${view.selecting}
      ?data-grip-box=${view.selecting === true || view.gripBox === true}
      ?data-ticked=${view.ticked}
      ?data-plain=${view.plain === true}
      ?data-single=${Number(line.quantity) === 1}
    >
      <slot class="draft-row-grip" name=${`grip-${index}`}></slot>
      <slot class="draft-row-lead" name=${`lead-${index}`}></slot>
      ${view.sheet === undefined ? opener : draftDishSheet(opener, index, name, view.sheet)}
      <slot class="draft-row-end" name=${`end-${index}`}></slot>
      ${
        view.sheet !== undefined
          ? nothing
          : view.openedEnd === undefined || view.openedEnd === nothing
            ? html`<slot class="draft-row-opened" name=${`opened-${index}`}></slot>`
            : html`<div class="draft-row-opened-line">
                <slot class="draft-row-opened" name=${`opened-${index}`}></slot>
                <div class="draft-row-opened-end">${view.openedEnd}</div>
              </div>`
      }
      ${view.discounts ?? nothing}
      <div class="line-after draft-row-after">
        <slot name=${`after-${index}`}></slot>
      </div>
    </div>`;
}

const LEAD_WIDTH = css`var(--wt-tap-min)`;
/** How far an opened row's box sits in from the row's start: `--draft-open-margin-start`, which the
 * screen sets where the tick box stands in the grip's column at rest, else the box's usual margin. */
const OPEN_MARGIN_START = css`var(--draft-open-margin-start, ${OPEN_MARGIN})`;
export const DRAFT_GRIP_MIN_WIDTH = css`315px`;

const draftPortionNoteStyles = css`
  .row-more .visually-hidden {
    ${visuallyHiddenStyles}
  }
`;

/** Last in the basket's styles; each rule matches the specificity of the line-details grid it overrides. */
export const draftRowStyles = css`
  ${draftPortionNoteStyles}
  [data-course-prices] .row-price {
    font-size: calc((var(--wt-text-control-font-size) + var(--wt-font-size-md)) / 2);
  }
  /* Inline, so a pick's allergens follow it and a line its chips wrap onto starts where the first
     does: a chip's space is kept after it, never before. */
  .row-more :is(.extra-nutrition, .extra-allergens, .extra-diet) {
    display: inline;
    padding: 0;
  }
  .row-more :is(.allergen-chip, .diet-badge) {
    margin-block: calc(var(--wt-space-1) / 2);
  }
  .row-more :is(.allergen-chip, .diet-badge):not(:last-child) {
    margin-inline-end: var(--wt-space-1);
  }
  .row-price .list-total {
    display: block;
    text-align: end;
  }
  :host .draft-row.sent-row :is(.draft-row-open, [data-draft-dish-sheet] > .draft-row-open) {
    color: var(--wt-color-text-muted);
  }
  .row-price[data-in-menu] {
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-normal);
  }
  :host .order-lines > .entry.draft-row {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: ${GRIP_WIDTH} ${LEAD_WIDTH} minmax(0, 1fr) var(--wt-tap-min);
    grid-template-rows: 1fr auto;
    column-gap: 0;
    align-items: center;
    min-height: calc(var(--wt-tap-min) + var(--wt-space-2));
    --draft-row-fill: var(--wt-color-surface);
    background: var(--draft-row-fill);
    /* Drawn inside the row, so the selection and split targets reach its full height. */
    box-shadow: inset 0 -1px 0 var(--wt-color-border);
    /* The screen's --draft-row-bleed carries the row's background and line to the order area's
       sides. Unset, as on the Counter, the border image is dropped and the row draws without it. */
    ${rowLineBleed(css`var(--draft-row-bleed)`, css`1px`, css`var(--draft-row-fill)`)}
  }
  /* With the screen's bleed, a menu-ended row's amber edge is the shadow at the outer side of its
     start, the background and line running on beside it. */
  :host .order-lines > .entry.draft-row.period-ended-entry:not([data-open], [data-cancelling]) {
    box-shadow:
      calc(-1 * var(--draft-row-bleed, 0px)) 0 0 0 var(--wt-color-warning),
      inset 0 -1px 0 var(--wt-color-border);
    ${rowLineBleed(
      css`var(--draft-row-bleed)`,
      css`1px`,
      css`var(--draft-row-fill)`,
      css`calc(var(--draft-row-bleed) - var(--wt-space-1))`,
    )}
  }
  :host
    .order-lines
    > .entry.draft-row.period-ended-entry:not([data-open], [data-cancelling]):dir(rtl) {
    box-shadow:
      var(--draft-row-bleed, 0px) 0 0 0 var(--wt-color-warning),
      inset 0 -1px 0 var(--wt-color-border);
    ${rowLineBleed(
      css`var(--draft-row-bleed)`,
      css`1px`,
      css`var(--draft-row-fill)`,
      css`var(--draft-row-bleed)`,
      css`calc(var(--draft-row-bleed) - var(--wt-space-1))`,
    )}
  }
  /* With the edge outside the row, the row gives back .period-ended-entry's border and padding so
     its words line up with the rows beside it. Each width is 0 whenever --draft-row-bleed is set
     and in full when it is unset (the fallback 0px), as in forced colours, where the border is the
     edge. The Counter keeps its own padding. */
  :host(:not([counter-ticket]))
    .order-lines
    > .entry.draft-row.period-ended-entry:not([data-open], [data-cancelling]) {
    border-inline-start-width: clamp(
      0px,
      var(--wt-space-1) - 100 * var(--draft-row-bleed, 0px),
      var(--wt-space-1)
    );
    padding-inline-start: clamp(
      0px,
      var(--wt-space-2) - 100 * var(--draft-row-bleed, 0px),
      var(--wt-space-2)
    );
  }
  /* Forced colours drop the inset line, so a closed row draws a real one. */
  @media (forced-colors: active) {
    :host .order-lines > .entry.draft-row {
      --draft-row-bleed: initial;
    }
    :host .order-lines > .entry.draft-row:not([data-open]) {
      border-block-end: 1px solid var(--wt-color-border);
    }
  }
  :host .order-lines > .entry.draft-row[data-last-added] {
    --draft-row-fill: var(--wt-color-surface-lifted);
  }
  /* The box in the grip's column, no lead column. */
  :host .order-lines > .entry.draft-row[data-grip-box] {
    grid-template-columns: ${GRIP_WIDTH} minmax(0, 1fr) var(--wt-tap-min);
  }
  :host .draft-row[data-grip-box] > .draft-row-grip {
    display: grid;
  }
  :host .draft-row[data-grip-box] > .draft-row-lead {
    display: none;
  }
  :host .draft-row[data-grip-box] :is(.draft-row-open, [data-draft-dish-sheet] > .draft-row-open) {
    grid-column: 2;
  }
  :host .draft-row[data-grip-box] > .draft-row-end {
    grid-column: 3;
  }
  /* --wt-color-success text is under 4.5:1 on the lifted surface in light; the border keeps the green. */
  :host .draft-row[data-last-added] .diet-badge {
    color: var(--wt-color-text);
  }
  :host .order-lines > .entry.draft-row[data-open] {
    grid-template-columns: calc(${GRIP_WIDTH} - ${OPEN_MARGIN}) ${LEAD_WIDTH} minmax(0, 1fr) auto;
    grid-template-rows: minmax(calc(var(--wt-tap-min) + var(--wt-space-2)), auto) auto;
    ${openRowBox}
  }
  :host .order-lines > .entry.draft-row[data-grip-box][data-open] {
    grid-template-columns: calc(${GRIP_WIDTH} - ${OPEN_MARGIN_START}) minmax(0, 1fr) auto;
    margin-inline-start: ${OPEN_MARGIN_START};
  }
  /* The box's border replaces a period-ended row's amber edge and its padding; the stripe is drawn
     inside the box instead, so the tick keeps every opened row's inset. */
  :host .order-lines > .entry.draft-row.period-ended-entry[data-open] {
    padding-inline-start: 0;
    box-shadow: inset var(--wt-space-1) 0 0 var(--wt-color-warning);
  }
  :host .order-lines > .entry.draft-row[data-draft-portion]:not([data-open]) {
    ${portionRowStyles}
    --draft-row-fill: var(--wt-color-bg);
  }
  :host .order-lines > .entry.draft-row[data-draft-portion][data-last-added]:not([data-open]) {
    --draft-row-fill: var(--wt-color-surface-lifted);
    background: var(--draft-row-fill);
  }
  :host .order-lines > .entry.draft-row[data-ticked]:not([data-open]) {
    --draft-row-fill: var(--wt-color-surface-lifted);
    background: var(--draft-row-fill);
  }
  :host .order-lines > .entry.draft-row[data-draft-portion][data-open] {
    ${openPortionRowStyles}
  }
  :host .order-lines > .entry.draft-row[data-plain][data-draft-portion]:not([data-open]) {
    padding-inline-start: calc(var(--till-row-start, var(--wt-space-3)) + var(--wt-space-5));
  }
  :host .draft-row[data-draft-portion][data-single]:not([data-selecting]) .row-qty {
    color: var(--wt-color-text-muted);
    font-weight: var(--wt-font-weight-normal);
  }
  /* The slot a dragged row leaves: its place kept, its content hidden. */
  :host .order-lines > .entry.draft-row[data-draft-dragging] {
    box-sizing: border-box;
    min-height: calc(var(--wt-tap-min) + var(--wt-space-2));
    margin: calc(var(--wt-space-1) / 2) calc(var(--wt-space-1) * 2.5);
    ${dragGapBorder}
    background: transparent;
    box-shadow: none;
  }
  :host .order-lines > .entry.draft-row[data-draft-dragging] > * {
    visibility: hidden;
  }
  :host .draft-row > .draft-row-grip {
    position: relative;
    display: grid;
    grid-column: 1;
    place-items: center;
    align-self: stretch;
  }
  :host .draft-row > .draft-row-lead {
    display: grid;
    grid-column: 2;
    place-items: center;
    align-self: stretch;
  }
  :host .draft-row :is(.draft-row-open, [data-draft-dish-sheet] > .draft-row-open) {
    grid-column: 3;
    display: grid;
    align-items: center;
    column-gap: 0;
    min-height: var(--wt-tap-min);
    margin: 0;
    padding: var(--wt-space-1) 0;
    border: 0;
    background: transparent;
    color: var(--wt-color-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
  }
  /* Under the name and the price both, so the price's column is the mark's to use too. */
  :host .draft-row :is(.draft-row-open, [data-draft-dish-sheet] > .draft-row-open) > .period-ended {
    grid-column: 2 / -1;
    grid-row: 2;
    justify-self: start;
  }
  .draft-row-open:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  .draft-row-open:disabled {
    cursor: default;
  }
  ${rowTextStyles}
  /* The grip reaches out over the box's margin, so the grip and selection box move only by the
     box's border. */
  :host .draft-row[data-open] > .draft-row-grip {
    margin-inline-start: calc(-1 * ${OPEN_MARGIN_START});
  }
  :host .draft-row > .draft-row-end {
    display: grid;
    grid-column: 4;
    align-self: stretch;
  }
  /* The end column reaches out over the box's margin and border, so an opened row's price ends
     where the closed row's did, with or without a split arrow. */
  :host .draft-row[data-open] > .draft-row-end {
    min-width: var(--wt-tap-min);
    margin-inline-end: calc(-1 * ${OPEN_INSET});
  }
  :host([counter-round]) .draft-row[data-plain][data-single][data-open] > .draft-row-end {
    min-width: var(--wt-space-4);
  }
  :host .draft-row > .draft-row-opened {
    display: block;
    grid-column: 1 / -1;
  }
  :host .draft-row > .draft-row-after {
    grid-column: 1 / -1;
  }
  /* The controls' info and line join the row's columns, so what is drawn at the end sits in the
     end column on the controls' line. Its tap area
     keeps the room around its dots, so the controls run up to it. */
  :host .draft-row > .draft-row-opened-line {
    grid-column: 1 / -1;
    display: grid;
    grid-template-columns: subgrid;
    --draft-open-acts-end: 0px;
  }
  :host .draft-row-opened-line > .draft-row-opened,
  :host .draft-row-opened-line > .draft-row-opened::slotted(*) {
    display: contents;
  }
  /* Padded as the controls' own line, so the row is no taller for it. */
  :host .draft-row-opened-end {
    grid-column: -2;
    display: flex;
    align-items: center;
    padding: var(--wt-space-1) 0 var(--wt-space-2);
  }
  :host .draft-row-opened-end > wt-row-actions::part(trigger) {
    ${endColumnMore}
  }
  :host .draft-row-opened-end > wt-row-actions::part(trigger)::after {
    ${endColumnMoreReach}
  }
  :host .draft-row-opened-end > wt-row-actions::part(trigger):focus-visible {
    ${moreRingInside}
  }
  /* The quantity starts --till-row-start in (basket-styles.ts); opened, it keeps that place inside
     the box's margin and border. */
  :host .order-lines > .entry.draft-row[data-plain] {
    grid-template-columns: minmax(0, 1fr) var(--wt-tap-min);
    padding-inline-start: var(--till-row-start);
    --till-discount-inset: calc(var(--wt-space-4) * 4 - var(--till-row-start));
    --draft-row-beside: var(--wt-tap-min);
  }
  :host .draft-row[data-plain] > till-bill-discount-row::before {
    ${discountQuantity(css`0px`, css`var(--draft-row-beside)`)}
  }
  :host .order-lines > .entry.draft-row[data-plain][data-open] {
    grid-template-columns: minmax(0, 1fr) auto;
    padding-inline-start: calc(var(--till-row-start) - ${OPEN_INSET});
    --draft-row-beside: calc(var(--wt-tap-min) - ${OPEN_INSET});
  }
  :host .draft-row[data-plain] > .draft-row-grip,
  :host .draft-row[data-plain] > .draft-row-lead {
    display: none;
  }
  :host .draft-row[data-plain] :is(.draft-row-open, [data-draft-dish-sheet] > .draft-row-open) {
    grid-column: 1;
    touch-action: pan-y;
  }
  :host .draft-row[data-plain] > .draft-row-end {
    grid-column: 2;
  }
  :host([counter-round]) .order-lines > .draft-row[data-plain][data-single]:not([data-open]) {
    grid-template-columns: minmax(0, 1fr) var(--wt-space-4);
    --draft-row-beside: var(--wt-space-4);
  }
  :host([counter-round]) .order-lines > .draft-row.sent-row {
    --draft-row-fill: var(--wt-color-bg);
  }
  :host([counter-round])
    .draft-row[data-plain]
    :is(.draft-row-open, [data-draft-dish-sheet] > .draft-row-open) {
    grid-template-columns: fit-content(40%) minmax(0, 1fr) auto;
    column-gap: var(--wt-space-4);
  }
  :host([counter-round])
    .draft-row[data-plain]
    :is(.draft-row-open, [data-draft-dish-sheet] > .draft-row-open)
    > .row-qty {
    min-width: var(--wt-space-6);
    padding-inline-end: 0;
  }
  :host([counter-round]) .draft-row[data-plain] > till-bill-discount-row::before {
    margin-inline-start: calc(var(--wt-space-4) - var(--till-discount-start));
    min-width: var(--wt-space-6);
    padding-inline-end: 0;
  }
  :host([counter-round]) .draft-row .row-price {
    font-size: calc((var(--wt-font-size-md) + var(--wt-font-size-lg)) / 2);
  }
  /* At this width the grip and selection box leave too little room for a one-word name. */
  @container (width < ${DRAFT_GRIP_MIN_WIDTH}) {
    :host .order-lines > .entry.draft-row {
      grid-template-columns: ${LEAD_WIDTH} minmax(0, 1fr) var(--wt-tap-min);
    }
    :host .order-lines > .entry.draft-row[data-open] {
      grid-template-columns: ${OPEN_LEAD} minmax(0, 1fr) auto;
    }
    :host .draft-row > .draft-row-grip {
      display: none;
    }
    :host .draft-row > .draft-row-lead {
      grid-column: 1;
    }
    :host .draft-row :is(.draft-row-open, [data-draft-dish-sheet] > .draft-row-open) {
      grid-column: 2;
    }
    :host .draft-row > .draft-row-end {
      grid-column: 3;
    }
    /* The selection box reaches out over the box's margin, so it keeps a full tap's width; its
       square, drawn in the screen's tree, is nudged clear of the box's border. */
    :host .draft-row[data-open] > .draft-row-lead {
      margin-inline-start: calc(-1 * ${OPEN_MARGIN});
      --draft-select-nudge: var(--wt-space-1);
    }
  }
`;

/** The drag grip the screen puts in `grip-<n>`: a press target only, hidden from screen readers. */
export function draftGrip(index: number, family?: readonly number[]): TemplateResult {
  return html`<span
    slot=${`grip-${index}`}
    class="draft-grip"
    data-draft-grip=${index}
    data-draft-family-members=${family?.join(",") ?? nothing}
    aria-hidden="true"
    @contextmenu=${preventTouchContextMenu}
    ><wt-icon name="column-grip" size="lg"></wt-icon
  ></span>`;
}

/** The selection box's drawing, for the button the screen puts in `lead-<n>`. */
export function draftSelectBox(selected: boolean | "mixed"): TemplateResult {
  return html`<span
    class="draft-select-box"
    aria-hidden="true"
    ?data-ticked=${Boolean(selected)}
    ?data-mixed=${selected === "mixed"}
    >${selected === true ? html`<wt-icon name="check"></wt-icon>` : nothing}</span
  >`;
}

/** The split control's drawing, for the button the screen puts in `end-<n>`. */
export function draftSplitChevron(): TemplateResult {
  return html`<wt-icon name="chevron-down" size="lg" aria-hidden="true"></wt-icon>`;
}

/**
 * For the screen's own styles: what it slots into a row lives in the screen's tree, out of reach
 * of the basket's.
 */
export const draftRowSlotStyles = css`
  ${draftPortionNoteStyles}
  ${dotPartStyles}
  ${quantitySizerStyles}
  ${allergenChipStyles}
  ${dietBadgeStyles}
  .draft-grip {
    display: grid;
    place-items: center;
    width: ${GRIP_WIDTH};
    min-height: var(--wt-tap-min);
    color: var(--wt-color-text-muted);
    --wt-action-native-icon-color: currentColor;
    cursor: grab;
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
  }
  /* Also what makes Chromium's touch adjustment count the grip as a target, rather than move a
     touch on it to the tick box beside it. */
  .draft-grip:active {
    color: var(--wt-color-text);
  }
  .draft-row-select,
  .draft-row-split {
    display: grid;
    place-items: center;
    min-height: var(--wt-tap-min);
    margin: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--wt-color-text-muted);
    font: inherit;
    cursor: pointer;
  }
  .draft-row-select:focus-visible {
    outline: none;
  }
  .draft-row-select:focus-visible .draft-select-box {
    outline: var(--wt-focus-ring);
    outline-offset: var(--wt-focus-offset);
  }
  .draft-row-select {
    width: ${LEAD_WIDTH};
  }
  /* Selecting: the box 8 in from the row's start in the grip's column, as frame af 3 draws it. */
  .draft-row-select[slot^="grip-"] {
    width: ${GRIP_WIDTH};
    justify-items: start;
    padding-inline-start: var(--wt-space-2);
  }
  /* Shown at rest, the box is the row's tick: its tap area reaches back over the row's side margin
     to a full tap's width, short of the dish's own button. */
  .draft-row-select[data-wide-tap] {
    position: relative;
    inset-inline-start: calc(${GRIP_WIDTH} - var(--wt-tap-min));
    width: var(--wt-tap-min);
    padding-inline-start: calc(var(--wt-tap-min) - ${GRIP_WIDTH} + var(--wt-space-2));
  }
  /* Opened, the row's box comes in only --wt-space-1 at its start, so the tick, moved by the box's
     border alone as the quantity is, stays --wt-space-1 clear of both. */
  till-basket[data-wide-tap] {
    --draft-open-margin-start: var(--wt-space-1);
  }
  /* Rows reach the window's edge here, so the tap area reaches over the dish's start instead. */
  @container (width < ${DRAFT_GRIP_MIN_WIDTH}) {
    .draft-row-select[data-wide-tap] {
      inset-inline-start: 0;
      z-index: 1;
      padding-inline-start: var(--wt-space-2);
    }
  }
  .draft-row-select[slot^="grip-"] .draft-select-box:not([data-ticked]),
  .draft-course-select .draft-select-box:not([data-ticked]) {
    border-color: var(--wt-color-border);
  }
  .draft-row-split {
    width: var(--wt-tap-min);
  }
  /* At rest the box is the keyboard's way in: hidden until it has keyboard focus, then drawn
     over the grip. */
  .draft-row-select[data-until-focused]:not(:focus-visible) {
    ${visuallyHiddenStyles}
  }
  .draft-row-select[data-until-focused]:focus-visible {
    position: absolute;
    inset-block: 0;
    /* Centred on the grip, so the box's ring stays clear of the quantity. */
    inset-inline-start: calc((${GRIP_WIDTH} - var(--wt-tap-min)) / 2);
    width: var(--wt-tap-min);
    z-index: 1;
    justify-items: center;
    padding-inline-start: 0;
  }
  /* A course's rows share one parent, so only the very next sibling is this row's own box. */
  .draft-grip:has(+ .draft-row-select[data-until-focused]:focus-visible) {
    visibility: hidden;
  }
  /* The column stays for the box; the grip is not drawn, as the row's own styles say. */
  @container (width < ${DRAFT_GRIP_MIN_WIDTH}) {
    .draft-grip {
      display: none;
    }
  }
  .draft-row-select:disabled,
  .draft-row-split:disabled {
    cursor: default;
  }
  .draft-select-box {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    width: var(--wt-space-5);
    height: var(--wt-space-5);
    border: 2px solid var(--wt-color-text-muted);
    border-radius: calc(var(--wt-radius-sm) * 1.5);
    background: transparent;
    translate: var(--draft-select-nudge, 0) 0;
  }
  .draft-select-box[data-ticked] {
    border-color: var(--wt-color-primary);
    background: var(--wt-color-primary);
  }
  .draft-select-box wt-icon {
    color: var(--wt-color-on-primary);
  }
  .draft-select-box[data-mixed]::before {
    content: "";
    inline-size: var(--wt-space-3);
    block-size: var(--wt-field-line-width-active);
    border-radius: var(--wt-radius-full);
    background: var(--wt-color-on-primary);
  }
  @media (forced-colors: active) {
    .draft-select-box[data-mixed]::before {
      background: CanvasText;
    }
  }
  .draft-row-split wt-icon {
    color: var(--wt-color-text-muted);
  }
  /* Selecting: an unfolded dish's own row laid out as a row of the basket, its box in the grip's
     column and its total where the rows' prices end (frame af 3). */
  .draft-family-row {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns:
      ${GRIP_WIDTH} fit-content(calc(0.4 * (100% - ${GRIP_WIDTH} - var(--wt-tap-min))))
      minmax(0, 1fr) auto var(--wt-tap-min);
    align-items: center;
    box-sizing: border-box;
    width: 100%;
    min-height: calc(var(--wt-tap-min) + var(--wt-space-2));
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: var(--wt-color-surface);
    box-shadow: inset 0 -1px 0 var(--wt-color-border);
    color: var(--wt-color-text);
    font: inherit;
    text-align: start;
    cursor: pointer;
    -webkit-user-select: none;
    user-select: none;
  }
  .draft-family-controls {
    position: relative;
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: ${GRIP_WIDTH} minmax(0, 1fr);
    --draft-row-fill: var(--wt-color-surface);
    background: var(--draft-row-fill);
    border-block-end: var(--wt-field-line-width) solid var(--wt-color-border);
    ${rowLineBleed(
      css`var(--draft-row-bleed)`,
      css`var(--wt-field-line-width)`,
      css`var(--draft-row-fill)`,
    )}
  }
  @media (forced-colors: active) {
    .draft-family-controls {
      --draft-row-bleed: initial;
    }
  }
  .draft-family-controls[data-draft-family-latest],
  .draft-family-controls[data-draft-family-latest] > .draft-family-row {
    --draft-row-fill: var(--wt-color-surface-lifted);
    background: var(--draft-row-fill);
  }
  .draft-family-controls[data-draft-family-latest] .diet-badge {
    color: var(--wt-color-text);
  }
  .draft-family-controls[data-draft-dragging] {
    ${dragGapBorder}
    background: transparent;
    box-shadow: none;
  }
  .draft-family-controls[data-draft-dragging] > * {
    visibility: hidden;
  }
  .draft-family-controls[data-plain] {
    grid-template-columns: var(--till-row-start) minmax(0, 1fr);
  }
  .draft-family-controls > .draft-family-row {
    grid-column: 2;
    min-height: calc(var(--wt-tap-min) + var(--wt-space-3) - var(--wt-field-line-width));
    box-shadow: none;
    grid-template-columns:
      fit-content(calc(0.4 * (100% - var(--wt-tap-min))))
      minmax(0, 1fr) auto var(--wt-tap-min);
  }
  .draft-family-controls > :is(.draft-grip, .draft-row-select) {
    grid-row: 1;
    grid-column: 1;
  }
  .draft-family-toggle {
    grid-row: 1;
  }
  .draft-family-arrow {
    display: grid;
    place-items: center;
    --wt-action-native-icon-color: var(--wt-color-text-muted);
  }
  [aria-expanded="true"] > .draft-family-arrow {
    --wt-action-native-icon-color: var(--wt-color-primary);
    transform: rotate(180deg);
  }
  .draft-family-row .row-more {
    display: block;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .draft-family-row:has(.row-more) {
    padding-block: var(--wt-space-2);
  }
  .draft-family-row .row-more > .dot-part {
    text-wrap: balance;
  }
  .draft-family-row:disabled {
    cursor: default;
  }
  .draft-family-row[aria-checked="true"] {
    background: var(--wt-color-surface-lifted);
  }
  .draft-family-row:focus-visible {
    outline: var(--wt-focus-ring);
    outline-offset: calc(-1 * var(--wt-focus-offset));
  }
  .draft-family-tick {
    display: grid;
    padding-inline-start: var(--wt-space-2);
  }
  .draft-family-row .draft-select-box:not([data-ticked]) {
    border-color: var(--wt-color-border);
  }
  .draft-family-row .row-qty,
  .draft-family-row .row-name {
    font-size: var(--wt-font-size-lg);
  }
  .draft-family-row .row-qty {
    ${quantityCell}
    font-weight: var(--wt-font-weight-bold);
  }
  till-basket[counter-round] .draft-family-controls[data-plain] .row-qty {
    min-width: calc(var(--wt-space-6) + var(--wt-space-4));
    padding-inline-end: var(--wt-space-4);
  }
  .draft-family-row .row-name {
    min-width: 0;
    overflow-wrap: anywhere;
    font-weight: var(--wt-font-weight-medium);
  }
  .draft-family-name {
    display: grid;
    min-width: 0;
  }
  .draft-family-unfolded {
    display: block;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .draft-family-row .row-price {
    margin-inline-start: var(--wt-space-2);
    font-size: var(--wt-font-size-md);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
`;
