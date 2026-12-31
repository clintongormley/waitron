import { lateCardNotice } from "../state/paid-settlement.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { heldOrderLoadRefusal } from "../till-app-helpers.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import type { FoundBillOpening, FoundBillOpeningHost } from "./found-bill-opening.js";
import { readRefundBalance } from "./till-bill-refund.js";
import type { TillApi } from "../api/client.js";
import type { StringKey } from "../i18n/strings.js";
import { owedChangedWords } from "../state/counter-owed.js";
import { isOrderGone } from "../state/counter-copies-read.js";
import { TABLE_REQUEST_LIMIT_MS } from "../state/draft-request.js";
import { readFoundCards, settleFoundCards } from "../state/settled-cards.js";
import { withinLimit } from "../state/write-answer.js";

import { finishedBill, foundBillEdit } from "../state/bill-edit.js";
import { heldInvoiceOf, shownInvoiceOf } from "../state/held-invoice.js";

type Bill = Awaited<ReturnType<TillApi["getFindBill"]>>;

export function foundSlipAction(h: FoundBillOpeningHost) {
  const slip = h.foundSlip();
  if (slip !== null && slip.billId === h.collectionBill()?.workingOrderId)
    return h.paymentSlip(slip.billId, slip.paymentId);
}

export const invoiceUpdate = (row: Bill) => ({
  row,
  shownInvoice: shownInvoiceOf(heldInvoiceOf(undefined, row)),
});

export function observeCollection(h: FoundBillOpeningHost, row: Bill, waiting = false) {
  return {
    ...invoiceUpdate(row),
    waiting,
    billId: row.workingOrderId,
    api: h.api(),
    session: h.operatorSession(),
    expectedEdit: foundBillEdit(row),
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

/** The bill as Find a bill opens it. What the box says of its marked cards is read first, so the
 * bill's own amount, read after it, counts any card the box has ended. */
export async function readFoundBill(h: FoundBillOpeningHost, id: string, signal: AbortSignal) {
  const api = h.api();
  const { payments } = await readFoundCards(h.unknownCardOutcome, api, id, signal);
  const row = await api.getFindBill(id, { signal });
  if (!signal.aborted && row.stillOwed !== "0.00") settleMarked(h, id, payments);
  return row;
}

function settleMarked(h: FoundBillOpeningHost, id: string, payments: BillPaymentView[]) {
  const payOpen = h.wholePay().presentedNow() !== null;
  settleFoundCards(h.unknownCardOutcome, h.api(), id, { payments }, payOpen);
}

// A pending reader can remove the collection options from the reply while the bill still owes.
function collectionAfterRead(before: Bill, row: Bill, waiting: boolean) {
  return row.pendingReader || waiting
    ? {
        ...row,
        collectionStatus: before.collectionStatus,
        close: before.close,
        ...(before.partyClosed && { partyClosed: true as const }),
      }
    : row;
}

export async function handleOpeningError(
  h: FoundBillOpeningHost,
  id: string,
  error: unknown,
  current: () => boolean,
) {
  if (!isOrderGone(error) || !(await checkClosedPayment(h, id, current)))
    h.setErrorKey(heldOrderLoadRefusal(error));
}

export async function checkClosedPayment(
  h: FoundBillOpeningHost,
  id: string,
  current: () => boolean,
) {
  if (!h.paymentChecks().billPaymentHeld(id) && !h.unknownCardOutcome.get(id)?.windowCards)
    return false;
  const closed = await closeRefreshedBill(h, id, false);
  if (closed && current()) h.renderRoot().querySelector("till-find-bill-screen")?.readAgain();
  else if (current()) h.setErrorKey("sale.unconfirmed");
  return true;
}

function showDecline(host: FoundBillOpeningHost, payment: BillPaymentView) {
  const page = host.renderRoot().querySelector("till-find-bill-screen");
  if (page) page.cardDecline = lateCardNotice(payment).message;
}

async function closeRefreshedBill(host: FoundBillOpeningHost, id: string, failed: boolean) {
  const checks = host.paymentChecks();
  const session = host.operatorSession();
  const held = checks.billPaymentHeld(id);
  const readerKey = host.unknownCardOutcome.get(id)?.windowCards?.[0]?.id;
  let warning: StringKey | undefined;
  const paying = checks.billPaying;
  const refusal = paying?.found && paying.billId === id ? paying.refusal : null;
  if (refusal?.code === "not_received") warning = "bill_pay.not_received";
  if (refusal?.code === "working_order.not_open" || refusal?.code === "bill.nothing_outstanding")
    warning = owedChangedWords({ method: refusal.manualCard ? "card" : "cash" });
  else if (held || (readerKey && !failed)) {
    if (failed || checks.billPaymentSending(id)) return false;
    const api = host.api();
    const balance = await readRefundBalance(api, id);
    if (session !== host.operatorSession() || api !== host.api()) return false;
    const answer = checks.answeredBy(id, balance, readerKey);
    if (answer === "waiting") return false;
    const card = balance?.payments.find((p) => p.submissionId === readerKey);
    if (card && (answer === "bill_pay.card_declined" || answer === "bill_pay.payment_failed"))
      showDecline(host, card);
    else if (answer !== "recorded") warning = answer;
  }
  const open = checks.billPaying;
  if (open?.found && open.billId === id) host.closeBillPaying();
  if (warning) host.setErrorKey(warning);
  else if (failed) host.setErrorKey("held.open_failed");
  if (failed) return true;
  if (host.unknownCardOutcome.delete(id) || held) void host.documentDelivery().printOwedReceipt(id);
  return true;
}

export function openBillPay(
  h: FoundBillOpeningHost,
  row: Bill,
  session: number,
  panel = row.pendingReader || row.state === "unpaid",
  payInvoice?: NonNullable<BillPaying["found"]>["payInvoice"],
  reopenedName?: string,
) {
  return h.paymentChecks().openBillPaying(panel ? "whole" : "contribution", [], undefined, {
    surface: "counter",
    billId: row.workingOrderId,
    visit: session,
    printed: row.invoiceNumber !== null,
    ...(panel ? { counterPayPanel: true } : { startAtAmount: true }),
    found: {
      ...(reopenedName !== undefined && { reopenedName }),
      counter: row.partyId === null,
      expectedEdit: foundBillEdit(row),
      label: reopenedName ?? row.label ?? String(row.invoiceNumber ?? row.orderNumber),
      invoice: row,
      ...(payInvoice && { payInvoice }),
    },
  });
}

export function canPayFoundBill(h: FoundBillOpeningHost, balance?: BillBalance): boolean {
  if (!h.permissions().includes("payment.take")) return false;
  return (
    !!balance?.tipToUse ||
    h.takesCash() ||
    h.capabilities().includes("integrated-card-payment") ||
    h.capabilities().includes("hand-keyed-card-payment")
  );
}

/** Leaves a finished bill's receipt for Pay over Bills; undefined where this person or till takes no
 * payment, or the receipt was not opened from Bills. */
export function payAgainFrom(
  h: FoundBillOpeningHost,
  opening: FoundBillOpening,
  balance: BillBalance,
) {
  if (h.historicalReceipt?.returnTo !== "find-bill" || !canPayFoundBill(h, balance)) return;
  const { workingOrderId, payAgain } = balance;
  return () => {
    const label = h.result()?.invoiceNumber;
    opening.backToFindBill(true);
    void h.paymentChecks().openBillPaying("whole", [], undefined, {
      surface: "counter",
      billId: workingOrderId,
      visit: h.operatorSession(),
      printed: true,
      counterPayPanel: true,
      found: { finished: true, ...finishedBill(payAgain!), label },
    });
  };
}

const OPEN_INVOICE_WAIT_MS = 3000;

async function readPayInvoice(
  h: FoundBillOpeningHost,
  opening: FoundBillOpening,
  row: Bill,
  signal?: AbortSignal,
) {
  const actions = h.capabilities();
  if (
    row.partyId !== null ||
    row.orderStatus !== "placed" ||
    row.invoiceNumber !== null ||
    row.saleId ||
    row.pendingReader ||
    row.stillOwed === "0.00" ||
    !h.placement.fullInvoices() ||
    !actions.includes("take-orders") ||
    !canPayFoundBill(h)
  )
    return;
  const stop = signal ?? opening.startRead().signal;
  const api = h.api();
  const dialog = signal ? null : h.renderRoot().querySelector("till-find-bill-dialog");
  if (dialog) dialog.invoiceLookup = stop;
  const order = await withinLimit(
    (signal) => api.retrievePlacedOrder(row.workingOrderId, { signal }),
    signal ? TABLE_REQUEST_LIMIT_MS : OPEN_INVOICE_WAIT_MS,
    stop,
  ).catch(() => undefined);
  if (dialog?.invoiceLookup === stop) dialog.invoiceLookup = undefined;
  if (stop.aborted || api !== h.api()) return null;
  if (!order || order.id !== row.workingOrderId) return signal ? null : undefined;
  if (order.invoiced || order.unplaced) return;
  const { revision, invoiceType, recipient, invoiceDelivery } = order;
  return {
    revision,
    invoiceType,
    ...(recipient && { recipient }),
    ...(invoiceDelivery && { invoiceDelivery }),
  };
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
    void readPayInvoice(h, opening, current.row).then(async (invoice) => {
      if (
        invoice === null ||
        current !== opening.observation ||
        current.session !== h.operatorSession() ||
        h.collectionBill()?.workingOrderId !== billId ||
        !h.findingBill()
      )
        return;
      if (invoice) current.shownInvoice = shownInvoiceOf(heldInvoiceOf(undefined, invoice));
      const opened = await openBillPay(h, current.row, current.session, true, invoice);
      if (opened && current === opening.observation && current.session === h.operatorSession())
        h.foundBillPay().reconcileWindow(opened.id, h.unknownCardOutcome, (settled, key, card) => {
          const checks = h.paymentChecks();
          const answer = checks.answeredBy(billId, checks.billPaying?.balance ?? undefined, key);
          if (settled && card && card.state !== "received") showDecline(h, card);
          else if (settled && answer !== "recorded" && answer !== "waiting") h.setErrorKey(answer);
          h.closeBillPaying();
          if (settled) void h.documentDelivery().printOwedReceipt(billId);
        });
    });
}

export async function refreshCollection(
  h: FoundBillOpeningHost,
  opening: FoundBillOpening,
  billId: string,
  invoice?: number | { afterSave: number },
  back?: BillPaying,
): Promise<void> {
  const afterSave = typeof invoice === "object";
  const invoicePayId = afterSave ? invoice.afterSave : invoice;
  const checks = h.paymentChecks();
  if (!h.findingBill() && invoicePayId === undefined && !back)
    return h.renderRoot().querySelector("till-find-bill-screen")?.readAgain();
  const before = h.findingBill() ? opening.observation : undefined;
  const api = h.api();
  const session = h.operatorSession();
  if (
    before
      ? before.billId !== billId || before.session !== session || before.api !== api
      : invoicePayId === undefined
  )
    return;
  const stop = opening.startRead().signal;
  const { balance, payments } = await readFoundCards(h.unknownCardOutcome, api, billId, stop);
  const row = await readFoundDebt(api, billId, stop);
  const payInvoice =
    row && invoicePayId !== undefined ? await readPayInvoice(h, opening, row, stop) : undefined;
  const open = checks.billPaying;
  if (
    stop.aborted ||
    session !== h.operatorSession() ||
    api !== h.api() ||
    (back && open !== null) ||
    (open?.busy && !afterSave) ||
    checks.billPaymentSending(billId) ||
    (before && (!h.findingBill() || before !== opening.observation)) ||
    (invoicePayId !== undefined && open?.id !== invoicePayId)
  )
    return;
  if (afterSave && row === undefined) return checks.refreshFoundInvoice(invoice.afterSave);
  if (row && invoicePayId !== undefined)
    checks.refreshFoundInvoice(
      invoicePayId,
      {
        invoice: row,
        payInvoice: payInvoice ?? undefined,
        expectedEdit: foundBillEdit(row),
      },
      payInvoice === null,
    );
  const mark = h.unknownCardOutcome.get(billId);
  if (!row) {
    if (await closeRefreshedBill(h, billId, row === undefined)) opening.refreshPaidBill(billId);
    return;
  }
  if (!before) return;
  settleMarked(h, billId, payments);
  const waiting = !!(back && (balance ?? back.balance))?.payments.some(
    (p) => p.state === "pending" && p.entry === "reader",
  );
  opening.showCollection(
    collectionAfterRead(before.row, row, waiting),
    undefined,
    undefined,
    waiting,
  );
  if (payInvoice && opening.observation)
    opening.observation.shownInvoice = shownInvoiceOf(heldInvoiceOf(undefined, payInvoice));
  if (back && row.stillOwed === before.row.stillOwed) return;
  if (back && mark?.windowCards) h.setFindBillError({ code: "bill.allocation_changed" });
  h.renderRoot().querySelector("till-find-bill-screen")?.readAgain();
}

export async function openPaidReceipt(
  opening: FoundBillOpening,
  h: FoundBillOpeningHost,
  detail:
    | { id: string; saleId: string; current: () => boolean; cancelCollection?: boolean }
    | { id: string },
) {
  const { id } = detail;
  const visit = h.opening.orderVisit();
  const session = h.operatorSession();
  const api = h.api();
  const current =
    "current" in detail
      ? detail.current
      : () =>
          h.isConnected() &&
          h.api() === api &&
          session === h.operatorSession() &&
          visit === h.opening.orderVisit() &&
          h.opening.orderScreenShown() &&
          h.opening.activeTabId() === id;
  let saleId;
  if ("saleId" in detail) saleId = detail.saleId;
  else {
    if (!current() || h.findBillBusy()) return;
    const { signal } = opening.startRead();
    try {
      const balance = await api.getBillBalance(id, { signal });
      if (signal.aborted || !current()) return;
      if (!balance.saleId || balance.reissued) {
        h.setErrorKey("find_bill.receipt_gone");
        await h.opening.loadPartyBills(undefined, true, true);
        return;
      }
      saleId = balance.saleId;
    } catch {
      if (!signal.aborted && current()) h.setErrorKey("find_bill.invoice_load_failed");
      return;
    }
  }
  await opening.openHistoricalReceipt(
    {
      saleId,
      workingOrderId: id,
      refundId: null,
      returnTo: "origin",
      giveBack: "cancelCollection" in detail && detail.cancelCollection ? "collection" : false,
    },
    current,
  );
}
