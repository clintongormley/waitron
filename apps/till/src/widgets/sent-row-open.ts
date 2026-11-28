import { type TemplateResult, css, html } from "lit";
import { t } from "../i18n/t.js";
import type { TabLine } from "../api/kitchen-api.js";
import { portionLineFacts } from "../state/portion-groups.js";
import type { SentSlice } from "../state/sent-panel.js";
import { type SentRow, sentPortionId } from "../state/sent-sections.js";
import { quantityText, trimQuantity } from "./dish-format.js";
import { actionChoiceStyles } from "@waitron/ui/src/components/wt-row-actions.js";
import { OPEN_BORDER, OPEN_LEAD, OPEN_MARGIN, openRowBox } from "./row-text.js";
import "@waitron/ui/src/components/wt-button.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-row-actions.js";

export interface ServeItem {
  lineId: string;
  quantity: string;
}

/** One of an opened row's Serve buttons: Serve 1, Serve {N} (what is left), or a weighed dish's
 * Serve for the whole of it. */
export interface SentServe {
  kind: "one" | "rest" | "whole";
  count: string;
  items: ServeItem[];
}

const item = (slice: SentSlice, quantity = slice.quantity): ServeItem => ({
  lineId: slice.row.lineId,
  quantity,
});

/** What an opened row offers to serve: nothing unless all that is left of it is released. */
export function sentServes(row: SentRow): SentServe[] {
  const { left } = row;
  if (
    row.state === "cancelled_charged" ||
    left.length === 0 ||
    left.some((slice) => slice.kind !== "fired" || !slice.row.released)
  )
    return [];
  if (left.length > 1)
    return [
      { kind: "one", count: "1", items: [item(left[0]!)] },
      { kind: "rest", count: String(left.length), items: left.map((slice) => item(slice)) },
    ];
  const slice = left[0]!;
  const dish = slice.row;
  if (dish.unitPrecision !== 0 || dish.countsWholePortions === false)
    return [{ kind: "whole", count: slice.quantity, items: [item(slice)] }];
  const one: SentServe = { kind: "one", count: "1", items: [item(slice, "1")] };
  return slice.quantity === "1"
    ? [one]
    : [one, { kind: "rest", count: slice.quantity, items: [item(slice)] }];
}

/** What a press checks against the live list: every portion of the row as it was drawn, with the
 * bill line that says which dish it is. */
export function sentRowDrawn(row: SentRow, lines: readonly TabLine[]): string {
  return JSON.stringify(
    row.slices.map(({ row: dish, kind, quantity }) => {
      const line = lines.find((each) => each.id === dish.lineId && each.lineNo === dish.lineNo);
      return [
        dish.lineId,
        dish.workingOrderId,
        dish.lineNo,
        kind,
        quantity,
        trimQuantity(dish.quantity),
        trimQuantity(dish.servedQuantity),
        trimQuantity(dish.cancelledQuantity ?? "0"),
        dish.released,
        dish.unitPrecision,
        dish.countsWholePortions ?? null,
        dish.name,
        dish.note,
        dish.extras.map((extra) => [extra.lineId, extra.name, trimQuantity(extra.quantity)]),
        line === undefined ? null : portionLineFacts(line),
      ];
    }),
  );
}

interface Opened {
  opening: string;
  id: string;
  left: string[];
  portions: string[];
}

const opened = (opening: string, row: SentRow): Opened => ({
  opening,
  id: row.id,
  left: row.left.map(sentPortionId),
  portions: row.slices.map(sentPortionId),
});

/**
 * Which sent row is open in place, one at a time. A serve can join a portion to another row and
 * change which line a row starts with, so the open row is followed by its portions as it stood when
 * opened or last served from: to the row holding the first of its unserved ones still unserved;
 * once none is, to a row holding any of its portions that has none left. It closes when the bill
 * or party changes or no row qualifies. Following does not narrow the portions it
 * remembers: the bill's lines and its current orders arrive in separate draws, and a row drawn
 * from one new and one old can hold only part of the dish.
 */
export class OpenSentRow {
  #open?: Opened;

  toggle(opening: string, row: SentRow): void {
    this.#open = this.is(opening, row.id) ? undefined : opened(opening, row);
  }

  /** Remembers `row`'s portions as they stand when a serve is sent from it. */
  serving(opening: string, row: SentRow): void {
    if (this.is(opening, row.id)) this.#open = opened(opening, row);
  }

  is(opening: string, id: string): boolean {
    return this.#open?.opening === opening && this.#open.id === id;
  }

  /** Follows the open row into `rows`, drawn under `opening`, or closes it. */
  keep(opening: string, rows: readonly SentRow[]): void {
    const open = this.#open;
    if (open === undefined) return;
    const holds = (slices: readonly SentSlice[], id: string) =>
      slices.some((slice) => sentPortionId(slice) === id);
    const row =
      open.opening !== opening
        ? undefined
        : (open.left
            .map((id) => rows.find((each) => holds(each.left, id)))
            .find((each) => each !== undefined) ??
          rows.find(
            (each) => each.left.length === 0 && open.portions.some((id) => holds(each.slices, id)),
          ));
    this.#open = row && { ...open, id: row.id };
  }
}

export interface SentOpenView {
  row: SentRow;
  busy: boolean;
  /** A pointer going down on a Serve button, before its click. */
  press: (serve: SentServe, event: PointerEvent) => void;
  serve: (serve: SentServe, event: Event) => void;
  details: (event: Event) => void;
}

const serveWords = (serve: SentServe) =>
  serve.kind === "whole"
    ? t("table.row_serve")
    : t("table.row_serve_n").replace("{n}", quantityText(serve.count));

/** The opened row's line under its dish: its Serve buttons, then More, whose menu sheet holds Dish
 * details. With nothing to serve, More alone sits at the end of the dish's own line. */
export function sentOpenControls(view: SentOpenView): TemplateResult {
  const { row } = view;
  const name = row.lead.row.name;
  const serves = sentServes(row);
  return html`<div class="sent-open" data-sent-open ?data-more-only=${serves.length === 0}>
    ${serves.map(
      (each) =>
        html`<wt-button
          variant="secondary"
          part="opened-serve"
          data-sent-serve=${each.kind}
          ?disabled=${view.busy}
          @pointerdown=${(event: PointerEvent) => view.press(each, event)}
          @click=${(event: Event) => view.serve(each, event)}
          >${serveWords(each)}</wt-button
        >`,
    )}<wt-row-actions
      data-sent-more
      bottom-sheet
      sheet-variant="menu"
      label=${t("table.sent_more").replace("{name}", name)}
      sheet-heading=${`${quantityText(row.quantity)} ${name}`}
      ?disabled=${view.busy}
    >
      <button
        type="button"
        data-row-choice
        data-sent-details
        ?disabled=${view.busy}
        @click=${view.details}
      >
        <wt-icon name="menu-details" size="lg" aria-hidden="true"></wt-icon>
        <wt-menu-row label=${t("table.sent_info")}></wt-menu-row>
      </button>
    </wt-row-actions>
  </div>`;
}

export const sentOpenStyles = css`
  ${actionChoiceStyles}
  .sent-row[data-open] {
    ${openRowBox}
    /* The end column loses the box's margin and border, so the price keeps the closed rows' end. */
    grid-template-columns: ${OPEN_LEAD} minmax(0, 1fr) minmax(
        calc(var(--wt-tap-min) - ${OPEN_MARGIN} - ${OPEN_BORDER}),
        auto
      );
    color: var(--wt-color-text);
    container-type: inline-size;
  }
  .sent-row[data-open] > .sent-row-open {
    min-height: calc(var(--wt-tap-min) + var(--wt-space-2));
  }
  .sent-row[data-open] .row-qty {
    font-weight: var(--wt-font-weight-bold);
  }
  .sent-row[data-open] .row-name {
    font-weight: var(--wt-font-weight-medium);
  }
  /* One line under the dish, starting under its name: the quantity column's least width, which
     .sent-row-open sets. */
  .sent-open {
    grid-column: 2 / -1;
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    padding: 0 0 var(--wt-space-2) calc(var(--wt-space-5) + var(--wt-space-1));
  }
  .sent-open[data-more-only] {
    grid-row: 1;
    grid-column: 3;
    gap: 0;
    padding: 0;
  }
  /* More centres on an empty line of the name's size, whose baseline the dish line's is aligned
     with, so it stays level with the name's first line however many lines follow it. */
  .sent-open[data-more-only]::before {
    content: "\\200b";
    font-size: var(--wt-font-size-lg);
  }
  .sent-row[data-open]:has(> .sent-open[data-more-only]) > .sent-row-open,
  .sent-open[data-more-only] {
    align-self: baseline;
  }
  .sent-open > [data-sent-serve] {
    flex: 1 1 0;
  }
  .sent-open > [data-sent-serve]:not([disabled]) {
    --wt-action-text: var(--wt-color-primary-text);
  }
  .sent-open > [data-sent-more] {
    flex: none;
    margin-inline-start: auto;
  }
  /* More alone is drawn in the narrowed end column, so its dots and focus ring stay inside the
     box; its tap area reaches on over the border and margin to a closed row's full end column. */
  .sent-open[data-more-only] > [data-sent-more]::part(trigger) {
    min-width: 0;
    width: calc(var(--wt-tap-min) - ${OPEN_MARGIN} - ${OPEN_BORDER});
  }
  .sent-open[data-more-only] > [data-sent-more]::part(trigger)::after {
    content: "";
    position: absolute;
    inset-block: 0;
    inset-inline-start: 0;
    inset-inline-end: calc(-1 * (${OPEN_MARGIN} + ${OPEN_BORDER}));
  }
  /* More ends on the box's border, so its ring is drawn inside it, a gap clear of the border so
     the two do not read as one band. */
  .sent-open > [data-sent-more]::part(trigger):focus-visible {
    outline-offset: calc(-1 * (var(--wt-focus-offset) + var(--wt-space-1)));
  }
  /* The menu row gives up its start padding to the icon in front of it, which the row choice
     holding them no longer pads. */
  [data-sent-details] > wt-icon {
    margin-inline-start: var(--wt-menu-row-padding-start);
  }
  [data-sent-details] > wt-menu-row {
    --wt-menu-row-padding-start: 0;
  }
  /* A sideways phone's or an upright till's box: Serve 12 in Spanish wraps unless the buttons
     start under the quantity and keep a narrower inline padding. */
  @container (width < 330px) {
    .sent-open {
      padding-inline-start: 0;
    }
    .sent-open > [data-sent-serve] {
      --wt-button-padding-inline: var(--wt-space-1);
    }
  }
`;
