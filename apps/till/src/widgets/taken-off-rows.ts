import { css, html, nothing, type TemplateResult } from "lit";
import type { TabLine } from "../api/kitchen-api.js";
import type { TakenOffDish } from "../api/take-offs-api.js";
import { t } from "../i18n/t.js";
import { money } from "../state/discount-check-words.js";
import { toRow, type SentRow, type SentSection } from "../state/sent-sections.js";
import { discountsUnder, type BillDiscountsView } from "./bill-discount-row.js";
import { optionNames } from "./option-snapshot.js";
import { sentRow } from "./sent-row.js";

export const takenOffDishes = (view: BillDiscountsView | null): TakenOffDish[] =>
  (view?.takenOff ?? []).filter((each) => each.kind === "dish");

/** A section's rows with its taken-off dishes among the served ones, by line number: what is still
 * to serve stays first. */
export function rowsWithTakenOff({ rows, takenOff = [] }: SentSection): (SentRow | TakenOffDish)[] {
  const listed: (SentRow | TakenOffDish)[] = [...rows];
  for (const dish of takenOff) {
    const at = listed.findIndex((row) =>
      "recordId" in row
        ? row.lineNo > dish.lineNo
        : row.left.length === 0 && row.slices[0]!.row.lineNo > dish.lineNo,
    );
    listed.splice(at < 0 ? listed.length : at, 0, dish);
  }
  return listed;
}

/** A dish taken off a reopened bill: crossed out, with why, what it took off the bill and its ×.
 * `line` is its bill line, for its options. */
export function takenOffRow(
  entry: TakenOffDish,
  view: BillDiscountsView,
  line: TabLine | undefined,
): TemplateResult {
  const { lineIds, amount, quantity, name, reasonName } = entry;
  // The row shows an extra's words, never its price.
  const unpriced = { netAmount: "0", unitPriceGross: "0", priceQuantity: "0" };
  const row = toRow([
    {
      row: {
        ...entry,
        extras: entry.extras.map((extra) => ({ ...extra, ...unpriced })),
        lineId: lineIds[0]!,
        billStatus: "open",
        workingOrderId: "",
        netAmount: amount,
        courseId: null,
        servedQuantity: "0",
        servedAt: null,
        readyAt: null,
        requestedAt: null,
        firedAt: null,
        released: true,
        kitchen: null,
        note: null,
      },
      kind: "fired",
      quantity,
      amount,
    },
  ]);
  return sentRow({
    row,
    heading: "fired",
    hideState: true,
    now: 0,
    heldNow: 0,
    price: money(amount),
    inMenu: false,
    options: optionNames(line?.optionSnapshots),
    notPrinted: false,
    marks: html``,
    press() {},
    open() {},
    opened: false,
    sheetVisible: false,
    disabled: true,
    takenOff: true,
    sheet: (opener) => opener,
    under: html`<till-bill-discount-row
        form="dish"
        .takenOff=${entry}
        .label=${[t("taken_off.dish"), reasonName].filter(Boolean).join(" · ")}
        .dishName=${name}
        .removing=${view.removing}
        .busy=${view.busy === true}
        .readOnly=${view.readOnly === true || view.moneyMoves === true}
      ></till-bill-discount-row
      >${discountsUnder({ ...view, discounts: [] }, lineIds, true)}`,
    end: nothing,
  });
}

export const takenOffRowStyles = css`
  .sent-row[data-taken-off] {
    color: var(--wt-color-text-muted);
  }
  .sent-row[data-taken-off] .row-name {
    text-decoration: line-through;
  }
  .sent-row[data-taken-off] > .sent-row-open:disabled {
    opacity: 1;
    cursor: default;
  }
`;
