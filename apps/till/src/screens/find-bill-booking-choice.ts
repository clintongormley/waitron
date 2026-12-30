import { html } from "lit";
import { t } from "../i18n/t.js";
import type { BillRow, FoundRow, TransactionRow } from "../api/find-bill-types.js";
import type { BillListSnapshot } from "./find-bill-open.js";
import { openRow } from "./find-bill-open-row.js";
import { findBillRow, foundLine, paymentRow } from "./find-bill-row.js";

export function resultRow(
  row: FoundRow,
  view: {
    timeZone: string;
    disabled: boolean;
    snapshot?: BillListSnapshot;
    mixed: boolean;
    choose?: (bill: BillRow) => void;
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
    );
  return findBillRow(row, {
    timeZone,
    disabled,
    open: () => {
      if (!view.active()) return;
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
