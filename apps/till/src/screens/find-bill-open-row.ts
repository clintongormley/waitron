import { latenessJob, mapLook, TAB_KINDS } from "../state/floor-look.js";
import { counterDishSummary, counterBalance } from "../widgets/counter-floor-row.js";
import { counterPreparationAlert, readyToHandOver } from "../state/counter-ready.js";
import type { BillListSnapshot } from "./find-bill-open.js";
import { html, nothing } from "lit";
import { addDecimal, compareDecimal, decimal, formatMoney, subtractDecimal } from "@waitron/shared";
import type { BillRow, OpenRow } from "../api/find-bill-types.js";
import { currentLocale, elapsedAgo, fill, t } from "../i18n/t.js";
import { documentRow, kindBadge, placeName, rowTime } from "./find-bill-row.js";

const orderNumber = (number: number) =>
  fill(t("find_page.order_number"), { number: String(number) });

/** What still stands between a bill reopened away from its table and its close; "" for one with
 * nothing changed. */
function leftToDo(
  { total, paid, stillOwed, invoiceType }: BillRow,
  { correctionDue }: NonNullable<BillRow["offTable"]>,
): string {
  const over = subtractDecimal(decimal(paid), decimal(total));
  if (compareDecimal(over, decimal("0")) > 0)
    return fill(t("table.bill_overpaid"), { amount: formatMoney(over, currentLocale()) });
  if (Number(stillOwed) > 0) return counterBalance(stillOwed);
  if (!correctionDue) return "";
  return t(
    invoiceType === "F1"
      ? "table.finish_corrected_invoice_to_print"
      : "table.finish_corrected_receipt_to_print",
  );
}

export function openRow(
  row: OpenRow,
  timeZone: string,
  disabled: boolean,
  snapshot: BillListSnapshot | undefined,
  emit: (name: string, detail: unknown) => void,
  waiting = false,
) {
  const money = (amount: string) => formatMoney(amount, currentLocale());
  if (!("bill" in row)) {
    const sale = "correction" in row ? row.correction : "refund" in row ? row.refund : null;
    const left = "correction" in row && Number(row.correction.pending) === 0;
    const amount =
      "correction" in row
        ? left
          ? row.correction.left
          : row.correction.pending
        : "refund" in row
          ? addDecimal(decimal(row.refund.appliedAmount), decimal(row.refund.tipAmount))
          : row.amount;
    const place =
      "refundBillId" in row
        ? row.tables.join(", ") || orderNumber(row.orderNumber)
        : (placeName(sale!) ?? "—");
    const open = () =>
      "refundBillId" in row
        ? emit("find-bill-payments", row.refundBillId)
        : emit("find-refund-open", {
            saleId: ("correction" in row ? row.correction : row.refund).saleId,
          });
    return documentRow(
      { ...row, type: "refund", invoiceNumber: sale?.invoiceNumber ?? null },
      {
        timeZone,
        disabled,
        open,
        ...("correction" in row ? { reason: row.correction.reason } : {}),
      },
      place,
      money("-" + amount),
      t(left ? "find_page.refund_row_left" : "find_page.refund_row_waiting"),
      "undo",
    );
  }
  const b = row.bill;
  const place = b.tables.join(", ") || orderNumber(b.orderNumber);
  const guest = b.copiedCollection?.name ?? b.partyName ?? b.label;
  const members = b.partyId ? snapshot?.tables.filter((t) => t.party?.id === b.partyId) : undefined;
  const now = Date.now();
  const look = members?.length ? mapLook(members, now) : null;
  const job = look?.job;
  const order = !b.partyId ? snapshot?.orders?.find((o) => o.id === b.workingOrderId) : undefined;
  const ready = order && readyToHandOver(order);
  function state() {
    if (b.offTable) return html`<span data-mark="reopened">${t("table.bill_reopened")}</span>`;
    if (b.copiedCollection) return t("copied_bill.guest");
    if (b.countedPending) return t("bill_pay.counted_pending");
    if (b.collectionStatus === "left_without_paying") return t("find_bill.left");
    if (job)
      return html`<span data-mark=${look?.top && TAB_KINDS.has(look.top) ? look.top : nothing}
        >${[job.text, job.time].filter(Boolean).join(" ")}</span
      >`;
    if (ready) {
      const label = t("find_page.ready");
      return order.readyAt ? label + " " + elapsedAgo(Date.parse(order.readyAt), now) : label;
    }
    if (b.unsent) return html`<span data-mark="not-sent">${t("floor.job_not_sent")}</span>`;
    if (b.partyId) return t("floor.nothing_needed");
    if (b.orderStatus === "open" && !order?.sentAt) return t("find_page.held");
    const alert = counterPreparationAlert(order?.preparationTiming, now);
    if (alert && order?.sentAt) {
      const late = latenessJob(alert, Date.parse(order.sentAt), now);
      return html`<span data-mark=${alert}>${late.text} ${late.time}</span>`;
    }
    return t("counter.floor_preparing");
  }
  function openBill() {
    const direct =
      b.orderStatus === "settled" ||
      (order && "hasPayments" in order && !order.hasPayments && (ready || b.state === "held"));
    if (
      direct &&
      !b.offTable &&
      b.zoneId &&
      snapshot?.canOpen?.(b.zoneId, b.workingOrderId) !== false &&
      !b.partyId &&
      !b.copiedCollection &&
      !b.collectionStatus &&
      !b.countedPending
    )
      return emit(b.orderStatus === "settled" ? "open-settled-counter" : "open-parked", {
        id: b.workingOrderId,
        zoneId: b.zoneId,
        placed: b.orderStatus !== "open",
        ready,
      });
    emit("find-bill-open", b.copiedCollection ? { row: b, timeZone } : { row: b });
  }
  const extra = [b.staff[0]?.name, order && counterDishSummary(order)].filter(Boolean).join(" · ");
  const due = b.unpriced
    ? ""
    : b.offTable
      ? leftToDo(b, b.offTable)
      : b.deferred
        ? t("table.bill_deferred")
        : Number(b.stillOwed) === 0
          ? t("table.bill_paid")
          : Number(b.paid) > 0
            ? counterBalance(b.stillOwed)
            : "";
  return html`<button
    type="button"
    class="sale"
    data-bill=${b.workingOrderId}
    data-transaction=${row.transactionId}
    ?disabled=${disabled && !waiting}
    aria-busy=${waiting || nothing}
    @click=${openBill}
  >
    <span class="time"
      >${waiting ? html`<wt-spinner decorative></wt-spinner>` : rowTime(row.issuedAt, timeZone)}</span
    >
    <span class="place"
      >${place}${guest && guest !== place ? html`<span class="guest"> · ${guest}</span>` : nothing}</span
    >
    <span class="amount">${b.unpriced ? "—" : money(b.priceAfterRefunds ?? b.total)}</span>
    ${b.refunded ? kindBadge("refund", "undo", money(b.refunded)) : nothing}
    <span class="way"><span class="detail">${state()}${extra ? " · " + extra : ""}</span></span>
    ${due && !b.refunded ? html`<span class="number">${due}</span>` : nothing}
  </button>`;
}
