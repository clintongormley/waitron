import { html } from "lit";
import { t } from "../i18n/t.js";
import type { BillRow, FoundRow, TransactionRow } from "../api/find-bill-types.js";
import type { BillListSnapshot } from "./find-bill-open.js";
import { openRow } from "./find-bill-open-row.js";
import { findBillRow, foundLine, paymentRow } from "./find-bill-row.js";

export function bookingTarget(row: FoundRow, source: string | undefined, history: boolean) {
  if ("bill" in row) return row.bill.workingOrderId !== source;
  return (
    history &&
    "type" in row &&
    (row.type === "sale" || row.type === "full-invoice") &&
    row.workingOrderId !== null &&
    row.workingOrderId !== source
  );
}

export function resultRow(
  row: FoundRow,
  view: {
    timeZone: string;
    disabled: boolean;
    waiting: boolean;
    snapshot?: BillListSnapshot;
    mixed: boolean;
    choose?: (bill: BillRow | TransactionRow) => void;
    tip: (row: TransactionRow) => void;
    emit: (name: string, detail: unknown) => void;
    active: () => boolean;
  },
) {
  const { timeZone, disabled, emit, choose } = view;
  if ("payment" in row)
    return paymentRow(row, timeZone, disabled, view.mixed, (name, detail) => {
      if (view.active()) emit(name, detail);
    });
  if (!("type" in row))
    return openRow(
      row,
      timeZone,
      disabled,
      view.snapshot,
      choose && "bill" in row
        ? () => {
            if (view.active()) choose(row.bill);
          }
        : emit,
      view.waiting,
    );
  return findBillRow(row, {
    timeZone,
    disabled,
    waiting: view.waiting,
    open: () => {
      if (!view.active()) return;
      if (choose) return choose(row);
      if (row.type === "tip" || row.type === "overpaid") return view.tip(row);
      emit("find-transaction-open", { row, found: foundLine(row, timeZone) });
    },
  });
}

export function billHeading(choosing: boolean, busy: boolean, subtitle: string) {
  return choosing
    ? html`<wt-top-bar
        back-label=${t("action.back")}
        .backDisabled=${busy}
        .heading=${t("found_booking.which_bill")}
        .subtitle=${subtitle}
      ></wt-top-bar>`
    : html`<wt-top-bar .heading=${t("floor.bills")}></wt-top-bar>`;
}
