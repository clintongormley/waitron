import { html, nothing } from "lit";
import { choiceChip } from "@waitron/ui/src/components/choice-chip.js";
import { PAYMENT_STATES } from "../state/bill-payment.js";
import { fill, t } from "../i18n/t.js";
import type { TransactionsPage, TransactionsQuery } from "../api/find-bill-types.js";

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
  choosingBill = false,
) {
  if (choosingBill) return statusChip(filter, "bills", choose, true);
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
  choosingBill = false,
) {
  const selected = filter === "payments" || filter === "bills" ? "any" : filter;
  const names = {
    received: t("find_page.received"),
    pending: t(PAYMENT_STATES.pending),
    failed: t("find_page.failed"),
    declined: t("find_page.declined"),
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
    choices: (kind === "payments"
      ? paymentStates
      : choosingBill
        ? states.filter(
            (state) =>
              billQuery(state).type === "open" ||
              state === "paid" ||
              state === "deferred" ||
              state === "any" ||
              state === "full-invoice",
          )
        : states
    ).map((key) => ({
      key,
      label: names[key],
    })),
    choose: (key) => choose(key === "any" ? kind : key),
  });
}

export function staffChip(
  people: { id: string; name: string }[],
  staffId: string | undefined,
  choose: (key: string | undefined) => void,
) {
  const staff = [
    { key: "any", label: t("find_page.any_staff") },
    ...people.map(({ id, name }) => ({ key: id, label: name })),
  ];
  const chosenStaff = staff.find((choice) => choice.key === (staffId ?? "any"));
  const staffText = staffId === undefined ? t("find_page.any_staff_chip") : chosenStaff?.label;
  return choiceChip({
    name: "staff",
    sheet: true,
    label: fill(t("find_page.staff_chip"), { staff: staffText ?? "" }),
    heading: t("find_page.staff"),
    chosen: staffId ?? "any",
    choices: staff,
    choose: (key) => {
      if (key !== (staffId ?? "any")) choose(key === "any" ? undefined : key);
    },
    chipText: staffText,
  });
}

export type BillPlace = Pick<TransactionsQuery, "departmentId" | "zoneId">;

export function placeChips(
  zones: NonNullable<TransactionsPage["zones"]>,
  place: BillPlace,
  change: (next: BillPlace) => void,
) {
  const departments = new Map(zones.map((z) => [z.departmentId, z.departmentName]));
  const available = zones.filter(
    (z) => !place.departmentId || z.departmentId === place.departmentId,
  );
  function chip(
    name: "department" | "zone",
    heading: string,
    any: string,
    choices: Map<string, string>,
    id: string | undefined,
    choose: (key: string) => void,
  ) {
    const chipText = id ? choices.get(id) : t(`find_page.any_${name}_chip`);
    return choiceChip({
      name,
      sheet: true,
      heading,
      label: `${heading}: ${id ? chipText : any}`,
      chosen: id ?? "any",
      chipText,
      choices: [
        { key: "any", label: any },
        ...Array.from(choices, ([key, label]) => ({ key, label })),
      ],
      choose: (key) => {
        if (key !== (id ?? "any")) choose(key);
      },
    });
  }
  return html`
    ${
      departments.size < 2
        ? nothing
        : chip(
            "department",
            t("clock.department"),
            t("find_page.any_department"),
            departments,
            place.departmentId,
            (key) => {
              const next: BillPlace = key === "any" ? {} : { departmentId: key };
              if (
                place.zoneId &&
                zones.some(
                  (z) =>
                    z.id === place.zoneId &&
                    (!next.departmentId || next.departmentId === z.departmentId),
                )
              )
                next.zoneId = place.zoneId;
              change(next);
            },
          )
    }
    ${
      zones.length < 2
        ? nothing
        : chip(
            "zone",
            t("device_zones.zone"),
            t("find_page.any_zone"),
            new Map(available.map((z) => [z.id, z.name])),
            place.zoneId,
            (key) => {
              const next = { ...place };
              if (key === "any") delete next.zoneId;
              else next.zoneId = key;
              change(next);
            },
          )
    }
  `;
}
