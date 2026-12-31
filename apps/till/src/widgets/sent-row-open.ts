import { type TemplateResult, css, html, nothing } from "lit";
import { t } from "../i18n/t.js";
import type { TabLine } from "../api/kitchen-api.js";
import { portionLineFacts } from "../state/portion-groups.js";
import type { SentSlice } from "../state/sent-panel.js";
import { sentPortions, unfolds } from "../state/sent-portions.js";
import { type SentRow, sentPortionId } from "../state/sent-sections.js";
import { quantityText, sentDishText, trimQuantity } from "./dish-format.js";
import {
  type WtRowActions,
  actionChoiceStyles,
} from "@waitron/ui/src/components/wt-row-actions.js";
import { menuLayerOf } from "@waitron/ui/src/components/menu-panel-placement.js";
import { heldAsItLeaves } from "./leaving-sheet.js";
import { dishSheetStyles } from "./sent-dish-sheet.js";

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
  /** An unfolded row's portion, which never follows its line into a folded row. */
  portion?: string;
  servedPortion?: string;
  /** The portion a serve sent from an unfolded portion marks served: a line's portions are told
   * apart only by their place. */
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
 * last drawn with any left to serve; one opened with none left, by those it had then. It closes
 * when the bill or party changes, no row qualifies, or once the last of it is served (`servedOut`).
 * An open portion of an unfolded row follows `keep`'s rules instead, and also closes once it is not
 * drawn, as when its row folds.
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
   * open while `portions` holds it; one its serve marked served is followed only so that
   * `servedOut` can tell. */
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
      this.#open = row && { ...open, id: row.id, portion: id };
      return;
    }
    const row = open.opening !== opening ? undefined : followRow(rows, open);
    // Undo can return an opened served dish to a family of waiting portions.
    if (row && open.servedPortion !== undefined && unfolds(row)) {
      this.#open = { ...open, id: open.servedPortion, portion: open.servedPortion };
      return row;
    }
    const follows = open.left.length > 0 && row !== undefined && row.left.length > 0;
    this.#open = row && { ...open, id: row.id, ...(follows && rowPortions(row)) };
  }

  /** Whether the open row, as followed into `rows` or `portions`, has nothing left to serve though
   * it had when it was opened, last served from or last drawn. */
  servedOut(rows: readonly SentRow[], portions: ReadonlyMap<string, SentRow>): boolean {
    const open = this.#open;
    if (open === undefined || open.left.length === 0) return false;
    const { id, portion } = open;
    const row = portion ? portions.get(portion) : rows.find((each) => each.id === id);
    return row?.left.length === 0;
  }
}

/** Where focus kept in an open row's `box` goes: a Serve of `kind`, else any Serve that can be
 * pressed, else the sheet itself, else the row's button. */
export function openRowFocus(box: Element, kind: SentServe["kind"]): HTMLElement | null {
  const serves = [
    ...box.querySelectorAll<HTMLElement & { disabled: boolean }>("[data-sent-serve]"),
  ].filter((control) => !control.disabled);
  const sheet = box
    .querySelector("wt-row-actions")
    ?.renderRoot.querySelector("wt-step-sheet")
    ?.renderRoot.querySelector<HTMLElement>('[part="sheet"]');
  return (
    serves.find((control) => control.dataset.sentServe === kind) ??
    serves[0] ??
    sheet ??
    box.querySelector<HTMLElement>("[data-sent-row]")
  );
}

export interface SentOpenView {
  row: SentRow;
  active: boolean;
  visible: boolean;
  busy: boolean;
  /** A pointer going down on a Serve button, before its click. */
  press: (serve: SentServe, event: PointerEvent) => void;
  serve: (serve: SentServe, event: Event) => void;
  toggle: (open: boolean) => void;
  sheet: (serves: TemplateResult | typeof nothing) => TemplateResult | typeof nothing;
  opener: TemplateResult;
}

const serveWords = (serve: SentServe) =>
  serve.kind === "whole"
    ? t("table.row_serve")
    : t("table.row_serve_n").replace("{n}", quantityText(serve.count));

export function sentOpenControls(view: SentOpenView): TemplateResult {
  const { row } = view;
  const name = row.lead.row.name;
  const available = view.active ? sentServes(row) : [];
  const serves =
    available.length === 0
      ? nothing
      : html`<div class="sent-sheet-serves" data-keep-open>
          ${available.map(
            (each) =>
              html`<wt-button
                variant=${each.kind === "one" ? "primary" : "secondary"}
                data-sent-serve=${each.kind}
                ?disabled=${view.busy}
                @pointerdown=${(event: PointerEvent) => view.press(each, event)}
                @click=${(event: Event) => view.serve(each, event)}
                >${serveWords(each)}</wt-button
              >`,
          )}
        </div>`;
  return html`<wt-row-actions
    data-sent-dish-sheet
    ?data-sent-more=${view.active}
    panel
    bottom-sheet
    bottom-only
    focus-sheet
    label=${t("table.sent_more").replace("{name}", name)}
    sheet-label=${sentDishText(row.lead.row, row.quantity)}
    ?disabled=${view.busy && !view.active}
    @wt-row-actions-toggle=${(event: CustomEvent<{ open: boolean }>) => {
      const sheet = event.currentTarget as HTMLElement;
      sheet.toggleAttribute("data-open", event.detail.open);
      if (sheet.isConnected) view.toggle(event.detail.open);
    }}
    >${view.opener}${heldAsItLeaves(view.visible ? view.sheet(serves) : nothing)}</wt-row-actions
  >`;
}

export function openRowMore(root: ParentNode, lineId: string): WtRowActions | null {
  const box = root.querySelector("li[data-open]");
  const more = box?.querySelector<WtRowActions>("[data-sent-more]") ?? null;
  return box?.querySelector("[data-sent-row]")?.getAttribute("data-sent-row") === lineId
    ? more
    : null;
}

/** Shows `sheet` once it is drawn, if it is still the open row's and `wanted`. With `inPlace` it
 * takes the place of a sheet a redraw replaced, so it does not slide up again. */
export function showRowSheet(
  sheet: WtRowActions,
  inPlace: boolean,
  wanted: () => boolean,
): Promise<void> {
  return sheet.updateComplete.then(() => {
    if (!wanted() || !sheet.hasAttribute("data-sent-more")) return;
    sheet.show();
    // Showing clears the mark, so it goes on after.
    if (inPlace)
      for (const each of [sheet.renderRoot.querySelector("wt-step-sheet"), menuLayerOf(sheet)])
        each?.toggleAttribute("data-in-place", true);
  });
}

export interface SentRowControls {
  row: SentRow;
  active: boolean;
  visible: boolean;
  opener: TemplateResult;
  groupId: string | null;
  /** {@link sentRowDrawn} of the row as drawn. */
  drawn: string;
  busy: boolean;
  /** The Serve buttons pointers went down on, by pointer, with what each offered then. */
  presses: Map<number, { target: EventTarget; shown: string }>;
  serve: (serve: SentServe, shown: string, event: Event) => void;
  toggle: (open: boolean) => void;
  sheet: SentOpenView["sheet"];
}

/** {@link sentOpenControls} for a list's open row, remembering which Serve each pointer went down
 * on and what it offered then. */
export function sentRowControls(controls: SentRowControls): TemplateResult {
  const { row, active, visible, opener, groupId, drawn, busy, presses } = controls;
  const shown = (serve: SentServe) => JSON.stringify([serve, drawn, groupId]);
  return sentOpenControls({
    row,
    opener,
    active,
    visible,
    busy,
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
  [data-sent-dish-sheet] {
    display: block;
    color: inherit;
    grid-area: 1 / 2;
  }
  [data-sent-dish-sheet] > [slot="opener"] {
    width: 100%;
  }
  .sent-sheet-serves {
    display: flex;
    gap: var(--wt-space-2);
    padding-inline: var(--wt-menu-row-padding-start);
  }
  .sent-sheet-serves > wt-button {
    flex: 1;
  }
`;
