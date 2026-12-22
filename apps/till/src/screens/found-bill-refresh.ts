import type { FoundBillOpening, FoundBillOpeningHost } from "./found-bill-opening.js";
import { readRefundBalance } from "./till-bill-refund.js";
import type { TillApi } from "../api/client.js";
import { owedChangedWords } from "../state/counter-owed.js";
import { isOrderGone } from "../state/counter-copies-read.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-request.js";
import { withinLimit } from "../state/write-answer.js";

import { foundBillEdit } from "../state/bill-edit.js";
import { heldInvoiceOf, shownInvoiceOf } from "../state/held-invoice.js";

type Bill = Awaited<ReturnType<TillApi["getFindBill"]>>;

export function observeCollection(h: FoundBillOpeningHost, row: Bill) {
  return {
    row,
    billId: row.workingOrderId,
    api: h.api(),
    session: h.operatorSession(),
    expectedEdit: foundBillEdit(row),
    shownInvoice: shownInvoiceOf(heldInvoiceOf(undefined, row)),
  };
}

async function readFoundDebt(api: TillApi, id: string, stop: AbortSignal) {
  const row = await withinLimit(
    (signal) => api.getFindBill(id, { signal }),
    TABLE_REQUEST_LIMIT_MS,
    stop,
  ).catch((error: unknown) => (isOrderGone(error) ? null : undefined));
  if (row === null) return null;
  if (row?.workingOrderId !== id) return undefined;
  return row.stillOwed === "0.00" ? null : row;
}

// A pending reader can remove the collection options from the reply while the bill still owes.
function collectionAfterRead(before: Bill, row: Bill) {
  return row.pendingReader
    ? {
        ...row,
        collectionStatus: before.collectionStatus,
        close: before.close,
        ...(before.partyClosed && { partyClosed: true as const }),
      }
    : row;
}

function closeRefreshedBill(host: FoundBillOpeningHost, id: string, failed: boolean) {
  const checks = host.paymentChecks();
  const open = checks.billPaying;
  if (open?.found && open.billId === id) host.closeBillPaying();
  if (open?.found && open.billId === id && open.refusal?.code === "working_order.not_open")
    host.setErrorKey(owedChangedWords({ method: open.refusal.manualCard ? "card" : "cash" }));
  else if (failed) host.setErrorKey("held.open_failed");
  if (failed) return;
  const unanswered = checks.clearFoundPayment(id);
  const marked = host.unknownCardOutcome.delete(id);
  if (unanswered || marked) void host.documentDelivery().printOwedReceipt(id);
}

export function openBillPay(
  h: FoundBillOpeningHost,
  row: Bill,
  session: number,
  panel = row.pendingReader || row.state === "unpaid",
) {
  const amount = panel ? undefined : row.stillOwed;
  return h.paymentChecks().openBillPaying(panel ? "whole" : "contribution", [], amount, {
    surface: "counter",
    billId: row.workingOrderId,
    visit: session,
    printed: row.invoiceNumber !== null,
    ...(panel ? { counterPayPanel: true } : { startAtAmount: true }),
    found: {
      expectedEdit: foundBillEdit(row),
      label: row.label ?? String(row.invoiceNumber ?? row.orderNumber),
      invoice: row,
    },
  });
}

export function openFoundPay(
  h: FoundBillOpeningHost,
  opening: FoundBillOpening,
  billId: string,
  check?: boolean,
): void {
  if (h.collectionBill()?.workingOrderId !== billId) return;
  if (h.unansweredWholePayments.has(billId) || h.readerOnly(billId))
    return h.wholePay().openFoundPay(billId, check);
  const current = opening.observation;
  if (current?.billId === billId && current.session === h.operatorSession())
    void openBillPay(h, current.row, current.session, true).then((opened) => {
      if (opened && current === opening.observation && current.session === h.operatorSession())
        h.foundBillPay().reconcileWindow(opened.id, h.unknownCardOutcome, (settled) => {
          h.closeBillPaying();
          if (settled) void h.documentDelivery().printOwedReceipt(billId);
        });
    });
}

export async function refreshCollection(
  h: FoundBillOpeningHost,
  opening: FoundBillOpening,
  billId: string,
  invoicePayId?: number,
  back = false,
): Promise<void> {
  const checks = h.paymentChecks();
  const before = h.findingBill() ? opening.observation : undefined;
  const api = h.api();
  const session = h.operatorSession();
  if (
    before
      ? before.billId !== billId || before.session !== session || before.api !== api
      : invoicePayId === undefined
  )
    return;
  const current = checks.billPaying;
  const checking =
    current?.busy &&
    current.id === invoicePayId &&
    ["declined", "payment_failed", "card_network"].includes(current.refusal?.code ?? "")
      ? current
      : undefined;
  const stop = opening.startRead().signal;
  const row = await readFoundDebt(api, billId, stop);
  const balance =
    checking && row && !stop.aborted && checking.balance?.outstanding !== row.stillOwed
      ? await readRefundBalance(api, billId)
      : checking?.balance;
  const open = checks.billPaying;
  if (
    stop.aborted ||
    session !== h.operatorSession() ||
    api !== h.api() ||
    (back && open !== null) ||
    (checking ? open !== checking : open?.busy) ||
    checks.billPaymentSending(billId) ||
    (before && (!h.findingBill() || before !== opening.observation)) ||
    (invoicePayId !== undefined && open?.id !== invoicePayId)
  )
    return;
  if (checking && (row === undefined || (row && balance?.outstanding !== row.stillOwed))) return;
  if (row && invoicePayId !== undefined)
    checks.refreshFoundInvoice(
      invoicePayId,
      { invoice: row, expectedEdit: foundBillEdit(row) },
      balance ? { balance, owedWas: before?.row.stillOwed } : undefined,
    );
  const mark = h.unknownCardOutcome.get(billId);
  if (!row) {
    closeRefreshedBill(h, billId, row === undefined);
    return opening.refreshPaidBill(billId);
  }
  if (!before) return;
  opening.showCollection(collectionAfterRead(before.row, row));
  if (back && row.stillOwed === before.row.stillOwed) return;
  if (back && mark?.fromWindow) h.setFindBillError({ code: "bill.allocation_changed" });
  h.renderRoot().querySelector("till-find-bill-screen")?.readAgain();
}
