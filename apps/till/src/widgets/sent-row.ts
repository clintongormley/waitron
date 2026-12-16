import { draftSelectBox, rowSelectionStyles } from "./row-selection.js";
import type { TillSentOrders } from "./sent-orders.js";
import { addDecimal, compareDecimal, decimal } from "@waitron/shared";
import { currentContentLanguages, preventTouchContextMenu } from "@waitron/ui";
import { type TemplateResult, css, html, nothing } from "lit";
import type { CurrentOrderRow } from "../api/kitchen-api.js";
import { elapsedAgo, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import type { SentRow, SentRowState, SentSectionTitle } from "../state/sent-sections.js";
import { type BillDiscountsView, discountsUnder } from "./bill-discount-row.js";
import { kitchenExtraLabel, sentQuantityText, sentUnitText } from "./dish-format.js";
import {
  GRIP_WIDTH,
  OPEN_BORDER,
  OPEN_INSET,
  discountQuantity,
  rowLineBleed,
  rowMore,
  rowNote,
  rowQuantity,
  rowTextStyles,
} from "./row-text.js";
import "./fired-ago.js";

export interface SentRowView {
  selection?: Pick<TillSentOrders, "sentPicks" | "toggleSent" | "busy">;
  unfolded?: boolean;
  row: SentRow;
  /** The section heading's state: a row in the same state does not repeat it, bar a held
   * portion. */
  heading: SentSectionTitle["state"];
  now: number;
  /** Set while the list holds time still; otherwise a fired age keeps its own clock. */
  heldNow: number | undefined;
  price: string;
  inMenu: boolean;
  options: readonly string[];
  notPrinted: boolean;
  /** Beside the name: nutrition icons, the set-menu tag and the guest allergy mark. */
  marks: TemplateResult;
  press: (event: PointerEvent) => void;
  /** A tap on the row, which opens or closes it. */
  open: (event: MouseEvent) => void;
  opened: boolean;
  sheetVisible: boolean;
  sheet: (opener: TemplateResult) => TemplateResult;
  /** What the end column holds: the unfold arrow, or nothing. */
  end?: TemplateResult | typeof nothing;
  /** The state is already shown in the section heading or the opened row. */
  hideState?: boolean;
  /** Set on an unfolded row's portion: its id. */
  portion?: string;
  /** The discounts on the row's dish and its extras, drawn under it and below the opened row's
   * line. */
  under?: TemplateResult | typeof nothing;
}

const STATE_WORDS: Partial<Record<SentRowState, StringKey>> = {
  held: "table.group_held",
  at_the_pass: "table.at_the_pass",
  served: "table.row_served",
  cancelled_charged: "table.cancelled_charged",
};

/** A sent row's or section heading's state in words; a ready row says how long it has waited
 * instead. A fired age keeps its own clock unless `heldNow` holds it still. */
export function sentStateWords(
  state: Exclude<SentRowState, "ready">,
  firedAt: string | null,
  heldNow: number | undefined,
): TemplateResult | string {
  const words = STATE_WORDS[state];
  if (words !== undefined) return t(words);
  return firedAt === null
    ? t("table.group_fired")
    : html`<till-fired-ago .firedAt=${firedAt} .now=${heldNow}></till-fired-ago>`;
}

/** A held dish of an unfolded row says Held under a Held heading too, so the open row reads as
 * open. */
function stateText(view: SentRowView): TemplateResult | string | undefined {
  const heldPortion = view.portion !== undefined && view.row.state === "held";
  if (view.row.state === "served" && view.portion === undefined) return undefined;
  if ((view.row.state === view.heading && !heldPortion) || view.hideState === true)
    return undefined;
  return sentRowStateWords(view.row, view.now, view.heldNow);
}

/** A sent row's state in words, whatever its section heading says. */
export function sentRowStateWords(
  row: SentRow,
  now: number,
  heldNow: number | undefined,
): TemplateResult | string {
  const dish = row.lead.row;
  if (row.state !== "ready") return sentStateWords(row.state, dish.firedAt, heldNow);
  const ago = elapsedAgo(Date.parse(dish.readyAt!), now);
  return html`<span class="row-ready">${fill(t("table.row_ready_ago"), { ago })}</span>`;
}

function extraWords(dish: CurrentOrderRow) {
  return dish.extras.map(kitchenExtraLabel);
}

/** The quantity and text cells both kinds of sent row draw. */
function cells(
  dish: CurrentOrderRow,
  quantity: string,
  marks: TemplateResult,
  more: readonly (TemplateResult | string)[],
  note = dish.note,
) {
  return html`${rowQuantity(sentQuantityText(dish, quantity), sentUnitText(dish) !== "")}<span
      class="row-text"
      ><span class="row-name"
        ><span class="product-name" lang=${currentContentLanguages().defaultLanguage}
          >${dish.name}</span
        >${marks}</span
      >${rowMore(more)}${rowNote(note)}</span
    >`;
}

/** A sent dish's unserved, served, or charged-cancelled row. */
export function sentRow(view: SentRowView): TemplateResult {
  const { row } = view;
  const first = row.lead;
  const dish = first.row;
  const fired = first.kind === "fired";
  const state = view.notPrinted
    ? html`<span class="row-not-printed"
        ><wt-icon name="menu-print" aria-hidden="true"></wt-icon>${t("table.row_not_printed")}</span
      >`
    : stateText(view);
  const open = view.opened;
  const selecting = Boolean(view.selection?.sentPicks?.size);
  const ids = row.slices.map((slice) => slice.row.lineId);
  const checked =
    row.state !== "cancelled_charged" && ids.every((id) => view.selection?.sentPicks?.has(id));
  const folded = view.end !== undefined && view.end !== nothing;
  const more: (TemplateResult | string)[] = [...extraWords(dish), ...view.options];
  if (selecting && view.unfolded) more.push(t("table.family_unfolded"));
  if (folded && dish.note) more.push(dish.note);
  if (state !== undefined) more.push(state);
  const servedMark =
    row.state === "served"
      ? html`<wt-icon
          name="check"
          size=${folded ? "sm" : "lg"}
          class="served-mark"
          aria-hidden="true"
        ></wt-icon>`
      : nothing;
  const contents = html`${cells(dish, row.quantity, view.marks, more, folded ? null : dish.note)}<span
      class="row-price"
      ?data-in-menu=${view.inMenu}
      >${view.price}${folded ? servedMark : nothing}</span
    >`;
  return html`<li
    class=${view.portion === undefined ? "sent-row" : "sent-row sent-portion"}
    data-sent-portion=${view.portion ?? nothing}
    data-fired-line=${fired ? dish.lineId : nothing}
    data-held-line=${first.kind === "held" ? dish.lineId : nothing}
    data-served-line=${row.left.length === 0 ? dish.lineId : nothing}
    ?data-served=${row.state === "served"}
    ?data-charged-cancellation=${row.state === "cancelled_charged"}
    ?data-portions-shown=${selecting && view.unfolded}
    ?data-ticked=${checked}
    ?data-open=${open}
    part=${open ? "opened-row" : nothing}
  >
    ${
      view.selection?.toggleSent && row.state !== "cancelled_charged"
        ? html`<button
            type="button"
            class="draft-row-select"
            role="checkbox"
            data-sent-select=${dish.lineId}
            ?data-until-focused=${!selecting}
            aria-checked=${checked}
            aria-label=${[t("table.select_line"), dish.name, sentQuantityText(dish, row.quantity), ...extraWords(dish), ...view.options, dish.note].filter(Boolean).join(" · ")}
            ?disabled=${view.selection.busy}
            @click=${() => view.selection?.toggleSent?.(ids)}
          >
            ${draftSelectBox(checked)}
          </button>`
        : nothing
    }
    ${view.sheet(
      html`<button
        type="button"
        slot="opener"
        aria-haspopup=${selecting ? nothing : "dialog"}
        class="sent-row-open"
        data-sent-row=${dish.lineId}
        aria-expanded=${selecting ? nothing : view.sheetVisible}
        @pointerdown=${view.press}
        @contextmenu=${preventTouchContextMenu}
        @click=${view.open}
      >
        ${contents}
        ${
          row.state === "served" && view.portion === undefined
            ? html`<span class="visually-hidden">${t("table.row_served")}</span>`
            : nothing
        }
      </button>`,
    )}
    ${folded ? nothing : servedMark} ${view.under ?? nothing} ${view.end ?? nothing}
    ${open ? html`<span data-row-clear aria-hidden="true"></span>` : nothing}
  </li>`;
}

/** The discounts on any stored line a sent row stands for, drawn under it: its dishes and their
 * extras, which the row shows only as words, so one on an extra names it. A partly cancelled
 * line's discounts belong to the first of its rows: still to serve, served, then charged. */
export function sentRowDiscounts(view: BillDiscountsView | null, row: SentRow) {
  const owned = row.slices
    .filter(({ kind, row }) => {
      if (kind === "cancelled_charged") return !partlyActive(row);
      if (kind !== "served") return true;
      return (
        compareDecimal(
          decimal(row.quantity),
          addDecimal(decimal(row.cancelledQuantity ?? "0"), decimal(row.servedQuantity)),
        ) <= 0
      );
    })
    .map((slice) => slice.row);
  const extras = owned.flatMap((dish) => dish.extras.map((extra) => extra.lineId));
  const dishes = owned.map((dish) => dish.lineId);
  return discountsUnder(view, [...dishes, ...extras], true, extras);
}

const partlyActive = (dish: CurrentOrderRow) =>
  compareDecimal(decimal(dish.quantity), decimal(dish.cancelledQuantity ?? "0")) > 0;

/** Another bill's held dish in a held group, which Fire sends too: no price and no action. */
export function sentCompanion(
  dish: CurrentOrderRow,
  bill: string,
  marks: TemplateResult,
): TemplateResult {
  return html`<li class="sent-row companion" data-companion=${dish.lineId}>
    <div class="sent-row-open">
      ${cells(dish, dish.quantity, marks, [...extraWords(dish), bill])}
    </div>
  </li>`;
}

export const sentRowStyles = [
  rowTextStyles,
  css`
    ${rowSelectionStyles}
    .sent-row:has(> .draft-row-select) {
      position: relative;
    }
    .sent-row > .draft-row-select {
      grid-area: 1 / 1;
      justify-items: start;
      padding-inline-start: var(--wt-space-2);
    }
    .sent-row > .served-mark {
      grid-area: 1 / 3;
      justify-self: center;
      margin: 0;
    }
    [data-selecting] .draft-select-box:not([data-ticked]) {
      border-color: var(--wt-color-border);
    }
    .sent-row[data-ticked] {
      ${rowLineBleed(css`var(--sent-row-bleed, 0px)`, css`1px`, css`var(--wt-color-surface-lifted)`)}
      background: var(--wt-color-surface-lifted);
    }
    .sent-row:is([data-fired-line], [data-held-line]) {
      color: var(--wt-color-text);
    }
    .served-mark {
      color: var(--wt-color-success);
      margin-inline-start: var(--wt-space-2);
    }
    [data-course-prices] .row-price {
      font-size: calc((var(--wt-text-control-font-size) + var(--wt-font-size-md)) / 2);
    }
    .sent-row .row-price[data-in-menu] {
      color: var(--wt-color-text-muted);
      font-weight: var(--wt-font-weight-normal);
    }
    .sent-row {
      display: grid;
      grid-template-columns: ${GRIP_WIDTH} minmax(0, 1fr) minmax(var(--wt-tap-min), auto);
      align-items: center;
      min-height: calc(var(--wt-tap-min) + var(--wt-space-2));
      border-bottom: 1px solid var(--wt-color-border);
      ${rowLineBleed(css`var(--sent-row-bleed, 0px)`)}
      color: var(--wt-color-text-muted);
    }
    @media (forced-colors: active) {
      .sent-row {
        border-image: none;
      }
    }
    .sent-row-open {
      grid-column: 2;
      display: grid;
      column-gap: 0;
      align-items: center;
      align-content: center;
      min-height: var(--wt-tap-min);
      margin: 0;
      padding: var(--wt-space-1) 0;
      border: 0;
      background: transparent;
      color: inherit;
      font: inherit;
      text-align: start;
      -webkit-user-select: none;
      user-select: none;
    }
    .sent-row[data-open] {
      position: relative;
    }
    [data-row-clear] {
      position: absolute;
      inset-block: calc(-1 * ${OPEN_BORDER});
      inset-inline: calc(-1 * (${OPEN_INSET} + var(--sent-row-bleed, 0px)))
        calc(-1 * ${OPEN_BORDER});
      pointer-events: none;
    }
    .sent-row > till-bill-discount-row::before {
      ${discountQuantity(
        GRIP_WIDTH,
        css`
          ${GRIP_WIDTH} + var(--wt-tap-min)
        `,
      )}
    }
    /* The quantity and price sit on the name's first line, so a second line does not move them. */
    .sent-row-open > .row-qty,
    .sent-row-open > .row-text,
    .sent-row-open > .row-price {
      align-self: baseline;
    }
    .sent-row[data-portions-shown] .sent-row-open > :is(.row-qty, .row-price) {
      align-self: center;
    }
    button.sent-row-open {
      cursor: pointer;
    }
    .sent-row-open:focus-visible {
      outline: var(--wt-focus-ring);
      outline-offset: calc(-1 * var(--wt-focus-offset));
    }
    .sent-row :is(.row-ready, .row-not-printed) {
      color: var(--wt-color-warning);
      font-weight: var(--wt-font-weight-bold);
    }
    .row-not-printed {
      display: inline-flex;
      align-items: center;
      gap: var(--wt-space-1);
    }
    .row-not-printed wt-icon {
      color: inherit;
    }
  `,
];
