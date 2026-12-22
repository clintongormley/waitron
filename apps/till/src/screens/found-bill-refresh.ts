import type { FoundBillOpeningHost } from "./found-bill-opening.js";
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

export async function readFoundDebt(api: TillApi, id: string, stop: AbortSignal) {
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
export function collectionAfterRead(before: Bill, row: Bill) {
  return row.pendingReader
    ? {
        ...row,
        collectionStatus: before.collectionStatus,
        close: before.close,
        ...(before.partyClosed && { partyClosed: true as const }),
      }
    : row;
}

export function closeRefreshedBill(host: FoundBillOpeningHost, id: string, failed: boolean) {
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
