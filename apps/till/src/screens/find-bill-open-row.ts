import { mapLook } from "../state/floor-look.js";
import { counterDishSummary, counterBalance } from "../widgets/counter-floor-row.js";
import { readyToHandOver } from "../state/counter-ready.js";
import type { BillSnapshot } from "./find-bill-open.js";
import { html } from "lit";
import { addDecimal, decimal, formatMoney, formatRecentMinute } from "@waitron/shared";
import type { OpenRow } from "../api/find-bill-types.js";
import type { OpenInvoiceCorrection, WaitingCardRefund } from "../api/invoice-correction-types.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { rowTime } from "./find-bill-row.js";

export function refundLines(
  correction: OpenInvoiceCorrection,
  timeZone: string,
): { label: string; value: string } {
  const locale = currentLocale();
  const waiting = Number(correction.pending) !== 0;
  const when = formatRecentMinute(correction.openedAt, locale, { timeZone });
  return {
    label: fill(t(waiting ? "find_page.refund_row_waiting" : "find_page.refund_row_left"), {
      invoice: correction.invoiceNumber,
      when,
      reason: correction.reason,
    }),
    value: formatMoney(waiting ? correction.pending : correction.left, locale),
  };
}

export const refundTotal = (refund: WaitingCardRefund) =>
  addDecimal(decimal(refund.appliedAmount), decimal(refund.tipAmount));

export function waitingRefundLines(
  refund: WaitingCardRefund,
  timeZone: string,
): { label: string; value: string } {
  const locale = currentLocale();
  return {
    label: fill(t("find_page.refund_row_card_waiting"), {
      invoice: refund.invoiceNumber,
      when: formatRecentMinute(refund.createdAt, locale, { timeZone }),
    }),
    value: formatMoney(refundTotal(refund), locale),
  };
}

export function openRow(
  row: OpenRow,
  timeZone: string,
  disabled: boolean,
  snapshot: BillSnapshot | undefined,
  emit: (name: string, detail: unknown) => void,
) {
  const money = (amount: string) => formatMoney(amount, currentLocale());
  if (!("bill" in row)) {
    const { label, value } =
      "correction" in row
        ? refundLines(row.correction, timeZone)
        : "refund" in row
          ? waitingRefundLines(row.refund, timeZone)
          : {
              label: [
                formatRecentMinute(row.issuedAt, currentLocale(), { timeZone }),
                "#" + row.orderNumber,
                fill(t("give_back.pending"), { amount: money(row.amount) }),
              ].join(" · "),
              value: money(row.amount),
            };
    const open = () =>
      "refundBillId" in row
        ? emit("find-bill-payments", row.refundBillId)
        : emit("find-refund-open", {
            saleId: ("correction" in row ? row.correction : row.refund).saleId,
          });
    return html`<button
      type="button"
      class="sale tip"
      data-transaction=${row.transactionId}
      ?disabled=${disabled}
      @click=${open}
    >
      <span class="place">${t("find_page.refund")}</span><span class="amount">${value}</span>
      <span class="way"><span class="detail">${label}</span></span>
    </button>`;
  }
  const b = row.bill;
  const place = b.tables.join(", ") || [b.zoneName, "#" + b.orderNumber].filter(Boolean).join(" ");
  const guest = b.copiedCollection?.name ?? b.partyName ?? b.label;
  const members = b.partyId ? snapshot?.tables.filter((t) => t.party?.id === b.partyId) : undefined;
  const job = members?.length ? mapLook(members, Date.now()).job : null;
  const order = !b.partyId ? snapshot?.orders.find((o) => o.id === b.workingOrderId) : undefined;
  const ready = order && readyToHandOver(order);
  function state() {
    if (b.copiedCollection) return t("copied_bill.guest");
    if (b.countedPending) return t("bill_pay.counted_pending");
    if (b.collectionStatus === "left_without_paying") return t("find_bill.left");
    if (job) return [job.text, job.time].filter(Boolean).join(" ");
    if (ready) return t("counter.floor_ready");
    if (b.unsent) return t("floor.job_not_sent");
    if (b.partyId) return t("floor.nothing_needed");
    return t(b.orderStatus === "open" ? "counter.floor_parked_heading" : "counter.floor_preparing");
  }
  function openBill() {
    const direct =
      b.orderStatus === "settled" ||
      (order && "hasPayments" in order && !order.hasPayments && (ready || b.state === "held"));
    if (
      direct &&
      b.zoneId &&
      snapshot?.canOpen(b.zoneId, b.workingOrderId) !== false &&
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
  const due = b.unpriced
    ? ""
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
    ?disabled=${disabled}
    @click=${openBill}
  >
    <span class="time">${rowTime(row.issuedAt, timeZone)}</span>
    <span class="place">${place} <span class="number">${guest}</span></span>
    <span class="amount">${b.unpriced ? "—" : money(b.total)}</span>
    <span class="way"
      ><span class="detail"
        >${[state(), b.staff[0]?.name, order && counterDishSummary(order)].filter(Boolean).join(" · ")}</span
      ></span
    >
    <span class="number">${due}</span>
  </button>`;
}
