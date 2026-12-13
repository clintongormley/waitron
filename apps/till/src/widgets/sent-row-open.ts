import { type TemplateResult, css, html, nothing } from "lit";
import { ref } from "lit/directives/ref.js";
import { t } from "../i18n/t.js";
import type { TabLine } from "../api/kitchen-api.js";
import { portionLineFacts } from "../state/portion-groups.js";
import type { SentSlice } from "../state/sent-panel.js";
import { sentPortions, unfolds } from "../state/sent-portions.js";
import { type SentRow, sentPortionId } from "../state/sent-sections.js";
import { quantityText, sentQuantityText, trimQuantity } from "./dish-format.js";
import {
  type WtRowActions,
  actionChoiceStyles,
} from "@waitron/ui/src/components/wt-row-actions.js";
import { dishSheetStyles } from "./sent-dish-sheet.js";
import {
  menuSheetBackIconStyles,
  menuSheetBackStyles,
} from "@waitron/ui/src/components/menu-sheet-styles.js";
import {
  GRIP_WIDTH,
  OPEN_BORDER,
  OPEN_INSET,
  OPEN_MARGIN,
  discountQuantity,
  endColumnMore,
  endColumnMoreReach,
  moreRingInside,
  openRowBox,
  quantityCell,
  quantityWidth,
} from "./row-text.js";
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

const holds = (slices: readonly SentSlice[], id: string) =>
  slices.some((slice) => sentPortionId(slice) === id);

/** A row's portions as it stands, by id: the unserved ones and all of them. */
export interface RowPortions {
  left: string[];
  portions: string[];
}

export const rowPortions = (row: SentRow): RowPortions => ({
  left: row.left.map(sentPortionId),
  portions: row.slices.map(sentPortionId),
});

/** The row of `rows` that a row, by its portions as they stood, now stands in: the row holding the
 * first of its unserved ones still unserved; once none is, a row holding any of them that has none
 * left. */
export const followRow = (rows: readonly SentRow[], { left, portions }: RowPortions) =>
  left.map((id) => rows.find((each) => holds(each.left, id))).find((each) => each !== undefined) ??
  rows.find((each) => each.left.length === 0 && portions.some((id) => holds(each.slices, id))) ??
  (left.length === 0
    ? rows.find((each) => portions.some((id) => holds(each.left, id)))
    : undefined);

interface Opened extends RowPortions {
  opening: string;
  id: string;
  /** An unfolded row's portion: it stays on its own portion, or moves to the one its serve marked
   * served, and never follows its line into a folded row. */
  portion?: string;
  servedPortion?: string;
  /** The portion a serve sent from an unfolded portion marks served, which the box moves to once
   * it reads served: a line's portions are told apart only by their place. */
  lands?: string;
}

const opened = (opening: string, row: SentRow, unfolded: boolean, lands?: string): Opened => ({
  opening,
  id: row.id,
  ...rowPortions(row),
  portion: unfolded ? row.id : undefined,
  servedPortion:
    row.state === "served" && row.quantity === "1" ? sentPortions(row)[0]?.id : undefined,
  lands,
});

/**
 * Which sent row is open in place, one at a time. A serve can join a portion to another row and
 * change which line a row starts with, so the open row is followed (`followRow`) by its portions as
 * it stood when opened or last served from. It closes when the bill or party changes or no row
 * qualifies. An open portion of an unfolded row follows `keep`'s rules instead, and closes once it
 * is not drawn, as when its row folds.
 */
export class OpenSentRow {
  #open?: Opened;

  toggle(opening: string, row: SentRow, unfolded = false): void {
    this.#open = this.is(opening, row.id) ? undefined : opened(opening, row, unfolded);
  }

  close(): void {
    this.#open = undefined;
  }

  /** Remembers `row`'s portions as they stand when a serve is sent from it, and for an unfolded
   * portion the portion `lands` names, which the serve marks served. */
  serving(opening: string, row: SentRow, lands: () => string | undefined): void {
    if (this.is(opening, row.id)) {
      const { portion } = this.#open!;
      this.#open = {
        ...opened(opening, row, false),
        portion,
        lands: portion ? lands() : undefined,
      };
    }
  }

  is(opening: string, id: string): boolean {
    return this.#open?.opening === opening && this.#open.id === id;
  }

  portion(): { id: string; lands?: string } | undefined {
    const open = this.#open;
    return open?.portion === undefined ? undefined : { id: open.portion, lands: open.lands };
  }

  /** Follows the open row into `rows`, drawn under `opening`, or closes it. An open portion stays
   * open while `portions` holds it, or moves to the portion its serve marked served. */
  keep(
    opening: string,
    rows: readonly SentRow[],
    portions: ReadonlyMap<string, SentRow>,
  ): SentRow | undefined {
    const open = this.#open;
    if (open === undefined) return;
    if (open.portion !== undefined) {
      const landed = open.lands && portions.get(open.lands);
      const id = landed && landed.state === "served" ? open.lands! : open.portion;
      const row = open.opening === opening ? portions.get(id) : undefined;
      this.#open = row && {
        ...open,
        id: row.id,
        portion: id,
        lands: id === open.lands ? undefined : open.lands,
      };
      return;
    }
    const row = open.opening !== opening ? undefined : followRow(rows, open);
    // Undo can return an opened served dish to a family of waiting portions.
    if (row && open.servedPortion !== undefined && unfolds(row)) {
      this.#open = { ...open, id: open.servedPortion, portion: open.servedPortion };
      return row;
    }
    this.#open = row && { ...open, id: row.id };
  }
}

export interface SentOpenView {
  row: SentRow;
  busy: boolean;
  /** What More's sheet stays above on a wide till. */
  floor?: Element | null;
  /** The row holds the dish whose Change… step is open: More's sheet stays open while busy, its
   * own actions saying they wait. */
  holdOpen?: boolean;
  /** A pointer going down on a Serve button, before its click. */
  press: (serve: SentServe, event: PointerEvent) => void;
  serve: (serve: SentServe, event: Event) => void;
  /** More's sheet opening or closing. */
  toggle: (open: boolean, event: Event) => void;
  /** What More's sheet holds: the dish's facts and actions. */
  sheet: TemplateResult | typeof nothing;
  /** With nothing to serve, the row's state, said on the box's own line before More rather than
   * More taking the end of the dish's line. */
  state?: TemplateResult | string;
}

const serveWords = (serve: SentServe) =>
  serve.kind === "whole"
    ? t("table.row_serve")
    : t("table.row_serve_n").replace("{n}", quantityText(serve.count));

/** The opened row's line under its dish: its Serve buttons, or the state it is given, then More,
 * whose menu sheet holds the dish's facts and actions. With neither, More alone sits at the end of the dish's own
 * line. */
export function sentOpenControls(view: SentOpenView): TemplateResult {
  const { row, state } = view;
  const name = row.lead.row.name;
  const serves = sentServes(row);
  const moreOnly = serves.length === 0 && state === undefined;
  const stateOnly = serves.length === 0 && state !== undefined;
  return html`<div
    class="sent-open"
    data-sent-open
    ?data-more-only=${moreOnly}
    ?data-state-only=${stateOnly}
  >
    ${
      stateOnly ? html`<span class="sent-open-state" data-sent-open-state>${state}</span>` : nothing
    }${serves.map(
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
      focus-sheet
      .floor=${view.floor ?? null}
      ${ref((more) => {
        if (more) (more as WtRowActions).clear = openRowClear(more);
      })}
      label=${t("table.sent_more").replace("{name}", name)}
      sheet-label=${`${sentQuantityText(row.lead.row, row.quantity)} ${name}`}
      ?disabled=${view.busy && view.holdOpen !== true}
      @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
        (event.currentTarget as HTMLElement).toggleAttribute("data-open", event.detail.open);
        view.toggle(event.detail.open, event);
      }}
      >${view.sheet}</wt-row-actions
    >
  </div>`;
}

/** What a step raised from the open row holding `element` keeps clear of. */
export function openRowClear(element: Element): Element | null {
  const row = element.closest("li");
  return row?.querySelector(":scope > [data-row-clear]") ?? row;
}

/** The open row's More, when the open row in `root` is `lineId`'s. */
export function openRowMore(root: ParentNode, lineId: string): WtRowActions | null {
  const box = root.querySelector("li[data-open]");
  const more = box?.querySelector<WtRowActions>("[data-sent-more]") ?? null;
  return box?.querySelector("[data-sent-row]")?.getAttribute("data-sent-row") === lineId
    ? more
    : null;
}

export interface SentRowControls {
  row: SentRow;
  state?: TemplateResult | string;
  groupId: string | null;
  /** {@link sentRowDrawn} of the row as drawn. */
  drawn: string;
  busy: boolean;
  floor?: Element | null;
  holdOpen?: boolean;
  /** The Serve buttons pointers went down on, by pointer, with what each offered then. */
  presses: Map<number, { target: EventTarget; shown: string }>;
  serve: (serve: SentServe, shown: string, event: Event) => void;
  toggle: (open: boolean, event: Event) => void;
  sheet: TemplateResult | typeof nothing;
}

/** {@link sentOpenControls} for a list's open row, remembering which Serve each pointer went down
 * on and what it offered then. */
export function sentRowControls(controls: SentRowControls): TemplateResult {
  const { row, state, groupId, drawn, busy, floor, holdOpen, presses } = controls;
  const shown = (serve: SentServe) => JSON.stringify([serve, drawn, groupId]);
  return sentOpenControls({
    row,
    state,
    busy,
    floor,
    holdOpen,
    press: (serve, event) => {
      if (event.button !== 0) return;
      for (const [id, press] of presses)
        if (press.target === event.currentTarget) presses.delete(id);
      presses.set(event.pointerId, { target: event.currentTarget!, shown: shown(serve) });
    },
    serve: (serve, event) => controls.serve(serve, shown(serve), event),
    toggle: controls.toggle,
    sheet: controls.sheet,
  });
}

export const sentOpenStyles = css`
  ${actionChoiceStyles}
  ${dishSheetStyles}
  .sent-row[data-open] {
    ${openRowBox}
    /* The end column loses the box's margin and border, so the price keeps the closed rows' end. */
    grid-template-columns: calc(${GRIP_WIDTH} - ${OPEN_MARGIN}) minmax(0, 1fr) minmax(
        calc(var(--wt-tap-min) - ${OPEN_INSET}),
        auto
      );
    color: var(--wt-color-text);
    container-type: inline-size;
    position: relative;
  }
  .sent-row[data-open] > [data-row-clear] {
    position: absolute;
    inset-block: calc(-1 * ${OPEN_BORDER});
    inset-inline: calc(-1 * (${OPEN_INSET} + var(--sent-row-bleed, 0px))) calc(-1 * ${OPEN_BORDER});
    pointer-events: none;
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
  /* One line under the dish, starting where its name does: after the quantity's column. */
  .sent-open {
    grid-column: 2 / -1;
    display: flex;
    align-items: center;
    gap: var(--wt-space-2);
    padding: 0 0 var(--wt-space-2);
  }
  .sent-open:not([data-more-only])::before {
    ${quantityWidth}
    ${quantityCell}
    flex: none;
    max-width: calc(0.4 * (100% - var(--wt-tap-min) + ${OPEN_INSET}));
    margin-inline-end: calc(-1 * var(--wt-space-2));
  }
  .sent-row[data-open] > till-bill-discount-row::before {
    ${discountQuantity(
      css`
        ${GRIP_WIDTH} - ${OPEN_MARGIN}
      `,
      css`
        ${GRIP_WIDTH} - ${OPEN_MARGIN} + var(--wt-tap-min) - ${OPEN_INSET}
      `,
    )}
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
  /* A group's box with nothing to serve says its state on the line under the dish's text, More
     centred on that line's end, its square taking no height. More's tap area is 24 px tall (WCAG
     2.2's 2.5.8 minimum), ending at that line's bottom and reaching up over the arrow's lowest
     pixels, below --wt-tap-min by the watcher's decision (design-system.md → The order's sent rows
     (till)); the arrow keeps the rest of its box, and the row's button everywhere else from its
     start to the box's end. */
  .sent-row[data-open]:has(> .sent-open[data-state-only]) > .sent-row-open {
    min-height: 0;
    padding-block-end: 0;
  }
  .sent-row[data-open]:has(> .sent-open[data-state-only]) > .sent-row-open::after {
    content: "";
    position: absolute;
    inset-block: 0;
    inset-inline: calc(${GRIP_WIDTH} - ${OPEN_MARGIN}) 0;
  }
  .sent-row[data-open]:has(> .sent-open[data-state-only]) > .sent-row-unfold {
    position: relative;
  }
  .sent-open[data-state-only] {
    position: relative;
    padding-block-end: var(--wt-space-1);
    pointer-events: none;
  }
  .sent-open[data-state-only] > [data-sent-more] {
    margin-block: calc(-1 * var(--wt-tap-min));
  }
  .sent-open[data-state-only] > [data-sent-more]::part(popup) {
    pointer-events: auto;
  }
  .sent-open[data-state-only] > [data-sent-more]::part(trigger) {
    position: static;
  }
  .sent-open[data-state-only] > [data-sent-more]::part(trigger)::after {
    content: "";
    position: absolute;
    inset-block-end: 0;
    inset-inline-end: 0;
    width: var(--wt-tap-min);
    height: var(--wt-space-5);
    z-index: 1;
    pointer-events: auto;
  }
  .sent-open > [data-sent-serve] {
    flex: 1 1 0;
  }
  .sent-open-state {
    min-width: 0;
    font-size: var(--wt-font-size-sm);
    color: var(--wt-color-text-muted);
  }
  .sent-open > [data-sent-serve]:not([disabled]) {
    --wt-action-text: var(--wt-color-primary-text);
  }
  .sent-open > [data-sent-more] {
    flex: none;
    margin-inline-start: auto;
  }
  .sent-open[data-more-only] > [data-sent-more]::part(trigger) {
    ${endColumnMore}
  }
  .sent-open[data-more-only] > [data-sent-more]::part(trigger)::after {
    ${endColumnMoreReach}
  }
  .sent-open > [data-sent-more]::part(trigger):focus-visible {
    ${moreRingInside}
  }
  .sent-part-back {
    ${menuSheetBackStyles}
  }
  .sent-part-back > wt-icon {
    ${menuSheetBackIconStyles}
  }
  /* A question under a refusal starts about as far below it as a row's label would. */
  [data-sheet-message] + [data-sheet-question] {
    padding-block-start: var(--wt-space-4);
  }
  /* A sideways phone's or an upright till's box: Serve 12 in Spanish wraps unless the buttons
     start under the quantity and keep a narrower inline padding. */
  @container (width < 330px) {
    .sent-open:not([data-state-only], [data-more-only])::before {
      display: none;
    }
    .sent-open > [data-sent-serve] {
      --wt-button-padding-inline: var(--wt-space-1);
    }
  }
`;
