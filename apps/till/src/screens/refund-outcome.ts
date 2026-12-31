import { decimal, isZeroDecimal } from "@waitron/shared";
import type { DeviceEquipment, StaffMember } from "../api/device-session-api.js";
import type {
  BillBalance,
  BillPaymentView,
  BillRefundResult,
  TillSaleResult,
} from "../api/payments-api.js";
import type { TenderRefundAcknowledgment } from "../api/tender-refund-types.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import type { TillApi } from "../api/client.js";
import { fill, t } from "../i18n/t.js";
import { moneyPlus, type RefundSubmission } from "../state/bill-payment.js";
import { overpaidOf, refundNeed, type RefundRight } from "../state/bill-state.js";
import { NO_WAY, UNSENT, documentDue, documentOf } from "../state/close-paid-bill.js";
import { limited, TABLE_REQUEST_LIMIT_MS } from "../state/draft-sync.js";
import { readPendingTicket } from "../state/items-paid.js";
import type { BillPaying, PayingOrder } from "../state/table-pay-quote.js";
import type { BillRefunding } from "../state/till-app-types.js";
import { withinLimit } from "../state/write-answer.js";
import {
  refundedText,
  refundLeftToSay,
  refundNow,
  type RefundNotice,
  type RepaidPart,
} from "../widgets/payment-taken.js";
import { missingRefundRight } from "../widgets/refund-payout.js";
import { payoutParts } from "@waitron/ui";
import { receiptPrinterFault } from "./receipt-printer-note.js";
import type { RefundActions, RefundHost } from "./bill-refund-host.js";

export function billRefunding(
  id: number,
  order: PayingOrder & { id?: number },
  payment: BillPaymentView,
  suggested: string | null,
  live?: BillRefunding["live"],
  most?: string,
): BillRefunding {
  return {
    surface: order.surface,
    billId: order.billId,
    visit: order.visit,
    found: order.found,
    most,
    id,
    payId: order.id,
    live,
    payment,
    suggested,
    terminal: false,
    asked: null,
    refusal: null,
    busy: false,
    reasons: null,
    reasonsLoading: false,
  };
}

const chosenAddress = ({ receipt: chosen }: BillRefunding) =>
  typeof chosen === "object" && chosen.medium === "email" ? chosen.recipient : undefined;

/** Where the box emailed the corrected receipt, unless that is the address staff saw. */
function emailedElsewhere(open: BillRefunding, did: BillRefundResult["receipt"]) {
  const shown = chosenAddress(open);
  return did?.way === "emailed" && did.recipient !== shown ? did.recipient : undefined;
}

export function refundReceiptOf(open: BillPaying, payment: BillPaymentView): string | undefined {
  const { hasTicket, takenOffBy, saleId } = payment;
  // Only a reopened bill holds too much, and its payments' own receipts refuse a refund.
  const reopened = takenOffBy !== undefined && overpaidOf(open.balance) !== null;
  const own = open.printed === true ? takenOffBy !== undefined : hasTicket === true;
  if (saleId !== undefined && own && !reopened) return payment.fullInvoiceSaleId ?? saleId;
}

/** What the refund's request says of the choice: the box acts only on a correction it files. */
export function refundReceiptRequest(
  { receipt, deliveryOptions }: BillRefunding,
  paymentId: string,
  split?: true,
) {
  if (!receipt || receipt === "none") return {};
  if (deliveryOptions?.bookingCorrections)
    return split || deliveryOptions.bookingCorrections[paymentId] ? { receipt } : {};
  return deliveryOptions?.correctionDue ? { receipt } : {};
}

const printerFault = (equipment: DeviceEquipment | null, full: boolean) =>
  receiptPrinterFault(
    equipment?.roles.find((each) => each.role === "receipt"),
    full ? "document.no_receipt_printer_assigned_invoice" : "document.no_receipt_printer_assigned",
  );

/** Sends what the refund leaves due and the box did not; resolves to what became of the document. */
export async function deliverAfterRefund(
  open: BillRefunding,
  prior: BillBalance | null | undefined,
  { balance, receipt: did }: BillRefundResult,
  app: Pick<RefundHost, "documentDelivery">,
  { operatorSession, mayPrintReceipt }: RefundActions,
): Promise<BillRefundResult["receipt"]> {
  const { documentDelivery } = app;
  const correctionDue = open.deliveryOptions?.correctionDue;
  if (open.receipt || correctionDue || did) documentDelivery.payEmail.clear(open.billId);
  const settled = prior && prior.status !== "settled" && balance.status === "settled";
  const recipient = correctionDue ? undefined : chosenAddress(open);
  if (recipient && settled) {
    documentDelivery.payEmail.set(open.billId, recipient, operatorSession);
    const send = async () => documentDelivery.printOwedReceipt(open.billId);
    return (await withinLimit(send, READ_LIMIT_MS)) ? undefined : { way: "listed" };
  }
  const windowSays = did?.way === "listed" && tellsUndelivered(open, mayPrintReceipt);
  if (settled) void documentDelivery.printOwedReceipt(open.billId, true, { says: !windowSays });
  return did;
}

/** A saved refund: what it gave back, in words, and its document's kind, if the box has said. */
export type RefundDid = BillRefundResult & { said: string; fullInvoice: boolean | undefined };

export const refundDidOf = (
  open: BillRefunding,
  result: BillRefundResult,
  refunded: RefundNotice,
): RefundDid => ({
  ...result,
  said: refundedText({ ...refunded, emailedTo: undefined }),
  fullInvoice: open.deliveryOptions?.correctionDue?.fullInvoice,
});

export function refundNoticeOf(
  open: BillRefunding,
  { refund, receipt }: Pick<BillRefundResult, "refund" | "receipt">,
  prior?: BillBalance | null,
): RefundNotice {
  return {
    id: refund.id,
    emailedTo: prior?.saleId ? emailedElsewhere(open, receipt) : undefined,
    state: refund.state,
    returned: refund.returned,
    ...(refund.refusalReason === "provider_balance_unavailable"
      ? { refusalReason: refund.refusalReason }
      : {}),
    amount: moneyPlus(refund.appliedAmount, refund.tipAmount),
    method: refund.method ?? (open.payment.method === "cash" ? "cash" : "card"),
    terminal: open.asked!.manualConfirmed === true,
  };
}

export function refundMessage({ found }: BillRefunding, did: string, why?: string) {
  if (!why) return found ? undefined : did;
  return found ? why : `${did} ${why}`;
}

/** Whether staff have yet to be told that the document is listed as not delivered. */
function tellsUndelivered({ receipt: chosen }: BillRefunding, mayPrint: boolean): boolean {
  if (chosen === "none") return false;
  // A till that may not print is told unless the sheet offered it an address, left blank.
  return mayPrint || chosen?.medium !== "print";
}

/** Why the document was not delivered, `ticket` null when it could not be read. */
function undeliveredText(
  open: BillRefunding,
  ticket: TillSaleResult | null,
  mayPrint: boolean,
  equipment: DeviceEquipment | null,
): string {
  const { receipt: chosen, deliveryOptions } = open;
  const document = ticket
    ? documentOf(ticket)
    : documentDue(deliveryOptions?.correctionDue ?? { fullInvoice: false });
  const full = document !== "receipt";
  const unsent = t(UNSENT[document]);
  if (!mayPrint) {
    // Asked for no address, the box lists it without trying email.
    if (typeof chosen !== "object") return unsent;
    return t(NO_WAY[document]);
  }
  const role = equipment?.roles.find((each) => each.role === "receipt");
  const fault = printerFault(equipment, full);
  if (!fault) return t(full ? "invoice.print_failed" : "paid.receipt_failed");
  // The fault's own words for a printer that is off call the document a ticket.
  return full && fault.kind === "off"
    ? fill(t("equipment.printer_switched_off"), { item: role!.resolved!.name })
    : fault.text;
}

/** For a document still listed, what opens it, or only why it did not go when it cannot be shown. */
export async function undeliveredDocument(
  open: BillRefunding,
  prior: BillBalance | null | undefined,
  delivered: ReturnType<typeof deliverAfterRefund>,
  refunded: string,
  app: RefundHost,
  actions: RefundActions,
) {
  const { api, operatorSession, mayPrintReceipt: mayPrint } = actions;
  const did = await delivered;
  if (did?.way !== "listed" || !tellsUndelivered(open, mayPrint)) return {};
  const bookingSaleId = !prior?.saleId && did.saleId;
  const ticket = bookingSaleId
    ? await api.getTransactionReceipt(bookingSaleId).catch(() => null)
    : await readPendingTicket(api, open.billId);
  if (api !== actions.api || operatorSession !== actions.operatorSession) return {};
  const why = undeliveredText(open, ticket, mayPrint, app.equipment());
  const moved = open.surface === "table" && !open.found && actions.activeTabId !== open.billId;
  if (ticket === null || moved) return { why, moved };
  const saleId = did.saleId;
  const printer = app.equipment()?.roles.find(({ role }) => role === "receipt")?.resolved;
  const send = () =>
    saleId ? api.reprintTransaction(saleId, undefined, printer!.id) : api.printReceipt(open.billId);
  const print = printer?.available &&
    (saleId || (prior && !prior.saleId)) && { print: { on: printer.name, send } };
  const show = (startsSale = false) =>
    app.showDocument(open.billId, ticket, {
      surface: open.surface,
      cashChange: null,
      returnTo: open.billId,
      undelivered: { refunded, why, ...print, ...(bookingSaleId && { bookingSaleId }) },
      ...(open.surface === "counter" && !startsSale && { keepsBasket: true as const }),
    });
  return { show };
}

export interface BillRefundOutcome {
  notice: RefundNotice;
  current: () => boolean;
}

export function shownRefundOutcome(
  outcome: BillRefundOutcome | undefined,
  balance: BillBalance | null | undefined,
): string | undefined {
  return outcome?.current() ? refundedText(refundNow(outcome.notice, balance)) : undefined;
}

/** What the order says of its refund, whose row is in View payments. */
export function orderRefundOutcome(
  outcome: BillRefundOutcome | undefined,
  balance: BillBalance | null | undefined,
): string | undefined {
  return outcome?.current() ? refundLeftToSay(outcome.notice, balance) : undefined;
}

/** The refund `balance` lists under `submissionId`. Unlike the box's own answer, it does not say
 * what became of the receipt. */
export function refundIn(
  balance: BillBalance | undefined,
  submissionId: string,
): BillRefundResult | undefined {
  const refund = balance?.payments
    .flatMap(({ refunds }) => refunds)
    .find((each) => each.submissionId === submissionId);
  return balance && refund && { refund, balance, replayed: true };
}

/** The last refund sent without an answer, or null when `balance` lists it. */
export const stillUnanswered = (sent: RefundSubmission | null, balance: BillBalance | null) =>
  sent && balance && refundIn(balance, sent.request.submissionId) ? null : sent;

/** The bill after a refused refund. One that may have succeeded (`lost`) is never read again
 * here: a second read could list the refund that the first one missed. */
export async function rereadAfterRefusal(
  { payId, billId }: BillRefunding,
  lost: { read: BillBalance | undefined } | undefined,
  read: () => Promise<BillBalance | undefined>,
  app: Pick<RefundHost, "billPaying" | "billPayingNow" | "rereadBillPaying">,
): Promise<BillBalance | undefined> {
  if (!lost) return payId === undefined ? read() : app.rereadBillPaying(payId, billId);
  const paying = payId === undefined ? null : app.billPayingNow(payId);
  if (paying)
    app.billPaying = lost.read
      ? { ...paying, balance: lost.read }
      : { ...paying, refusal: paying.refusal ?? { code: "unread" } };
  return lost.read;
}

/** The holders of `permission`, the right the refund needs; unnamed, of `sale.refund`. */
export async function readRefundAuthorizers(
  api: TillApi,
  permission: RefundRight | undefined,
): Promise<StaffMember[] | undefined> {
  const limit = limited(TABLE_REQUEST_LIMIT_MS);
  try {
    return await (permission === undefined
      ? api.listRefundAuthorizers({ signal: limit.signal })
      : api.listApprovers(permission, { signal: limit.signal }));
  } catch {
    return undefined;
  } finally {
    limit.done();
  }
}

/** `next` with the names `prior` gave to bookings' payments: a refund's answer does not name a
 * booking's contact. */
export function keepPayers(next: BillBalance, prior: BillBalance | null): BillBalance {
  const named = new Map(prior?.payments.map(({ id, payer }) => [id, payer]));
  const payments = next.payments.map((paid) => ({
    ...paid,
    payer: paid.payer ?? named.get(paid.id),
  }));
  return { ...next, timeZone: next.timeZone ?? prior?.timeZone, payments };
}

export function refundParts(open: BillRefunding, purpose: "approval" | "send", ownDrawer = false) {
  const request = open.asked!;
  const offers = open.live?.balance.refundDestinations?.overpaid;
  if (request.outside) {
    const offer = offers?.find(({ method }) => method === "outside_waitron");
    const id = offer?.paymentId ?? offer?.shares?.[0]?.paymentId;
    const payment = open.live?.balance.payments.find((p) => p.id === id) ?? open.payment;
    return [{ paymentId: payment.id, payment, request }];
  }
  const cash = offers?.find(({ method }) => method === "cash");
  if (!cash || (open.payment.method === "card" && !request.cashInstead))
    return [{ paymentId: open.payment.id, payment: open.payment, request }];
  const split = request.drawer && cash.shares;
  const parts = payoutParts(
    open.live!.balance.payments,
    cash,
    request.appliedAmount,
    split ? "as-offered" : "cash-first",
  );
  // The box divides one request in this order. Approval still covers every share.
  const whole = purpose === "send" && (split || (ownDrawer && parts.length > 1));
  return (whole ? parts.slice(0, 1) : parts).map(({ payment, amount }) => {
    // The retry key includes the field order of the dialog's request.
    const share = whole
      ? { ...request, split: true as const }
      : { ...request, appliedAmount: amount };
    if (payment.method === "card") share.cashInstead = true;
    else delete share.cashInstead;
    return { paymentId: payment.id, payment, request: share };
  });
}

/** `sent` as this window shows it while it has no answer. `unanswered` is the request a press here
 * would send again: one this window sent or, until the box refuses it, one sent outside Waitron for
 * this bill and payment from any window, since with another note it would be a second refund.
 * `listed` once `recorded` lists the refund. */
export function unansweredOf(
  open: BillRefunding,
  sent: RefundSubmission | null,
  from: { id: number; key: string } | null,
  recorded: BillBalance | null,
) {
  if (!sent?.unconfirmed) return {};
  const { key, request } = sent;
  const [billId, paymentId] = JSON.parse(key);
  const own = from?.key === key && billId === open.billId;
  const unlisted = stillUnanswered(sent, recorded);
  const whole = open.live?.balance.refundDestinations?.overpaid.length;
  const again = request.outside
    ? own && paymentId === refundParts({ ...open, asked: request }, "send")[0]!.paymentId
    : from?.id === open.id;
  return {
    unanswered: again ? request : undefined,
    inDoubt: own && unlisted && (whole || paymentId === open.payment.id) ? sent : undefined,
    listed: !unlisted,
  };
}

/** What each payment gives back of all that was asked, the first repaid first. */
export function repaidParts(open: BillRefunding): RepaidPart[] {
  const { outside, appliedAmount } = open.asked!;
  const { payments, refundDestinations } = open.live?.balance ?? {};
  const offer = refundDestinations?.overpaid.find(({ method }) => method === "outside_waitron");
  return outside && offer
    ? payoutParts(payments!, offer, appliedAmount, "as-offered")
    : refundParts(open, "approval").map(({ payment, request }) => ({
        payment,
        amount: request.appliedAmount,
      }));
}

export function refundApproval(sending: BillRefunding, permissions: readonly string[]) {
  return missingRefundRight(
    refundParts(sending, "approval").map(({ payment, request }) =>
      refundNeed(
        payment,
        request.cashInstead === true,
        !isZeroDecimal(decimal(request.tipAmount)),
        request.outside,
      ),
    ),
    permissions,
  );
}

/** A refund stored on a receipt names no bill: one of this bill's payments must list it. */
export function refundOnBill(
  { billId, balance }: BillPaying,
  answer: TenderRefundAcknowledgment,
): boolean {
  if (answer.parent === "bill") return answer.workingOrderId === billId;
  const { id, saleId } = answer.refund;
  return !!balance?.payments.some(
    (paid) => (paid.saleId ?? saleId) === saleId && paid.refunds.some((row) => row.id === id),
  );
}
