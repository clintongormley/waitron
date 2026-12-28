import { html, nothing } from "lit";
import { choiceChip } from "@waitron/ui/src/components/choice-chip.js";
import { PAYMENT_STATES } from "../state/bill-payment.js";
import { fill, t } from "../i18n/t.js";
import type { TransactionsQuery } from "../api/find-bill-types.js";

const kinds = ["any", "bills", "payments"] as const;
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
const paymentStates = [
  "any",
  "received",
  "pending",
  "failed",
  "declined",
  "refund",
  "outside",
] as const;
export type BillFilter =
  (typeof paymentStates)[number] | (typeof states)[number] | (typeof kinds)[number];

export function billQuery(filter: BillFilter): Pick<TransactionsQuery, "type" | "status"> {
  switch (filter) {
    case "received":
    case "pending":
    case "failed":
    case "declined":
    case "outside":
      return { type: "payments", status: filter };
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
  const kind =
    filter === "any"
      ? "any"
      : filter === "refund" || billQuery(filter).type === "payments"
        ? "payments"
        : "bills";
  const names = {
    any: t("find_page.any_kind"),
    bills: t("floor.bills"),
    payments: t("find_page.payments"),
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
  ${kind === "any" ? nothing : statusChip(filter, kind, choose)}`;
}

function statusChip(
  filter: BillFilter,
  kind: "payments" | "bills",
  choose: (value: BillFilter) => void,
) {
  const selected = filter === "payments" || filter === "bills" ? "any" : filter;
  const names = {
    received: t(PAYMENT_STATES.received),
    pending: t(PAYMENT_STATES.pending),
    failed: t(PAYMENT_STATES.failed),
    declined: t(PAYMENT_STATES.declined),
    outside: t("find_page.outside_waitron"),
    refund: t("find_page.refunds"),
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
    choices: (kind === "payments" ? paymentStates : states).map((key) => ({
      key,
      label: names[key],
    })),
    choose: (key) => choose(key === "any" ? kind : key),
  });
}
