import { html, nothing } from "lit";
import { choiceChip } from "@waitron/ui/src/components/choice-chip.js";
import { fill, t } from "../i18n/t.js";
import type { TransactionsQuery } from "../api/find-bill-types.js";

const kinds = ["any", "bills", "refund"] as const;
const states = [
  "any",
  "open",
  "parked",
  "preparing",
  "ready",
  "to-pay",
  "reopened",
  "paid",
  "deferred",
  "full-invoice",
  "corrective",
  "overpaid",
  "cancelled",
] as const;
export type BillFilter = (typeof states)[number] | (typeof kinds)[number];

export function billQuery(filter: BillFilter): Pick<TransactionsQuery, "type" | "status"> {
  switch (filter) {
    case "parked":
    case "preparing":
    case "ready":
    case "to-pay":
    case "reopened":
      return { type: "open", status: filter };
    case "any":
      return { type: "all" };
    default:
      return { type: filter };
  }
}

export function billFilters(
  filter: BillFilter,
  searching: boolean,
  choose: (value: BillFilter) => void,
) {
  const kind = filter === "any" || filter === "refund" ? filter : "bills";
  const names = {
    any: t("find_page.any_kind"),
    bills: t("floor.bills"),
    refund: t("find_page.refunds"),
  };
  const kindText = kind === "any" ? t("find_page.any_kind_chip") : names[kind];
  return html`${choiceChip({
    name: "kind",
    sheet: true,
    heading: t("find_page.kind"),
    label: fill(t("find_page.kind_chip"), { kind: kindText }),
    chosen: kind,
    chipText: kindText,
    choices: kinds.map((key) => ({ key, label: names[key] })),
    choose: (key) => {
      if (key !== kind) choose(key === "bills" && !searching ? "open" : key);
    },
  })}
  ${filter === "any" || filter === "refund" ? nothing : statusChip(filter === "bills" ? "any" : filter, choose)}`;
}

function statusChip(selected: (typeof states)[number], choose: (value: BillFilter) => void) {
  const names = {
    any: t("find_page.any_status"),
    open: t("find_page.open"),
    parked: t("find_page.parked"),
    preparing: t("find_page.preparing"),
    ready: t("find_page.ready_bills"),
    "to-pay": t("find_page.to_pay"),
    reopened: t("find_page.reopened"),
    paid: t("find_page.paid"),
    deferred: t("find_page.deferred"),
    "full-invoice": t("find_page.invoices"),
    corrective: t("find_page.corrective"),
    overpaid: t("bill_pay.overpaid"),
    cancelled: t("find_page.cancelled_bills"),
  };
  const chipText =
    selected === "any"
      ? t("find_page.any_status_chip")
      : selected === "corrective"
        ? t("find_page.corrections_chip")
        : names[selected];
  return choiceChip({
    name: "status",
    sheet: true,
    heading: t("find_page.status"),
    label: fill(t("find_page.status_chip"), { status: chipText }),
    chosen: selected,
    chipText,
    choices: states.map((key) => ({ key, label: names[key] })),
    choose: (key) => choose(key === "any" ? "bills" : key),
  });
}
