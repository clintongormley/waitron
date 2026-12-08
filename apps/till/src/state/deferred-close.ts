import { compareDecimal, decimal, addDecimal, subtractDecimal, sumDecimals } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { FoundBillClose, FoundDeferredOffer } from "../api/find-bill-api.js";
import type { BillRow } from "../api/find-bill-types.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import type { CurrentOrderRow } from "../api/kitchen-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { CloseDeferredRequest, CloseDeferredResult } from "../api/deferred-close-types.js";
import { codeMessage } from "../i18n/codes.js";
import type { StringKey } from "../i18n/strings.js";
import type { CapabilityFlag } from "../layout.js";
import type { DeferredCloseBill } from "../widgets/deferred-close-dialog.js";
import { shownReceiptLanguage } from "../widgets/receipt-language.js";

/** Whether Pay offers Defer payment: not at all, switched off with why, or usable. */
export type DeferredOffer =
  { state: "hidden" } | { state: "off"; reason: StringKey } | { state: "offered" };

export type DeferredDishRow = Pick<
  CurrentOrderRow,
  "workingOrderId" | "quantity" | "cancelledQuantity" | "servedQuantity" | "servedAt"
>;

export interface DeferredOfferInput {
  capabilities: readonly CapabilityFlag[];
  bill: Pick<PartyBill, "workingOrderId" | "status" | "outstanding" | "holdsMoney">;
  /** A bill payment held or out, a card answer still unknown, or an unanswered whole payment. */
  paymentUnconfirmed: boolean;
  /** The party's Current orders; null while they are being read, or when they could not be. */
  currentOrders: { groups: { rows: DeferredDishRow[] }[]; ungrouped: DeferredDishRow[] } | null;
  /** The last read of Current orders failed. */
  currentOrdersUnread: boolean;
  /** A Counter bill, which skips the served check (its food is handed over after paying) and can
   * close only with a simplified invoice. */
  counter?: { fullInvoice: boolean };
}

function servedOrCancelled(row: DeferredDishRow): boolean {
  if (row.servedAt !== null) return true;
  const done = addDecimal(decimal(row.servedQuantity), decimal(row.cancelledQuantity ?? "0"));
  return compareDecimal(done, decimal(row.quantity)) >= 0;
}

/** Whether these payments hold money as the server's close reads them (`billsHoldingMoney` in
 * apps/server/src/bill-payment-rows.ts): a pending payment, or a received one whose money and tip its
 * completed refunds have not all given back. */
export function paymentsHoldMoney(
  payments: readonly Pick<BillPaymentView, "state" | "applied" | "tip" | "refunds">[],
): boolean {
  return payments.some((payment) => {
    if (payment.state === "pending") return true;
    if (payment.state !== "received") return false;
    const given = payment.refunds
      .filter((refund) => refund.state === "completed")
      .flatMap((refund) => [decimal(refund.appliedAmount), decimal(refund.tipAmount)]);
    const kept = subtractDecimal(
      addDecimal(decimal(payment.applied), decimal(payment.tip)),
      sumDecimals(given),
    );
    return compareDecimal(kept, decimal("0")) > 0;
  });
}

export function deferredOffered(input: DeferredOfferInput): DeferredOffer {
  const { bill, currentOrders } = input;
  if (
    !input.capabilities.includes("close-deferred") ||
    bill.holdsMoney === true ||
    (bill.status !== "open" && bill.status !== "placed") ||
    compareDecimal(decimal(bill.outstanding), decimal("0")) <= 0
  )
    return { state: "hidden" };
  if (input.paymentUnconfirmed)
    return { state: "off", reason: "deferred_close.payment_unconfirmed" };
  if (input.counter !== undefined)
    return input.counter.fullInvoice
      ? { state: "off", reason: "deferred_close.counter_full_invoice" }
      : { state: "offered" };
  if (currentOrders === null)
    return {
      state: "off",
      reason: input.currentOrdersUnread ? "deferred_close.orders_unread" : "table.loading",
    };
  if (
    [...currentOrders.groups.flatMap((group) => group.rows), ...currentOrders.ungrouped].some(
      (row) => row.workingOrderId === bill.workingOrderId && !servedOrCancelled(row),
    )
  )
    return { state: "off", reason: "deferred_close.unserved" };
  return { state: "offered" };
}

/** A Counter bill, offered from the balance its Pay window read: no served check, and only a
 * simplified invoice, as the server issues no full invoice for a bill with no party. */
export function counterDeferredOffered(input: {
  capabilities: readonly CapabilityFlag[];
  billId: string;
  balance: Pick<BillBalance, "workingOrderId" | "status" | "outstanding" | "payments"> | null;
  paymentUnconfirmed: boolean;
  fullInvoice: boolean;
}): DeferredOffer {
  const { balance, billId } = input;
  if (balance === null || balance.workingOrderId !== billId) return { state: "hidden" };
  return deferredOffered({
    capabilities: input.capabilities,
    bill: {
      workingOrderId: billId,
      status: balance.status,
      outstanding: balance.outstanding,
      ...(paymentsHoldMoney(balance.payments) ? { holdsMoney: true as const } : {}),
    },
    paymentUnconfirmed: input.paymentUnconfirmed,
    currentOrders: null,
    currentOrdersUnread: false,
    counter: { fullInvoice: input.fullInvoice },
  });
}

/**
 * Why `bill` can no longer be closed as a deferred payment, as a `deferred_close.ineligible` reason
 * the till words (`codeMessage`); undefined when none of them fits.
 */
export function deferredGoneReason(
  bill: Pick<PartyBill, "status" | "outstanding" | "holdsMoney"> | undefined,
): string | undefined {
  if (bill === undefined) return undefined;
  if (bill.holdsMoney === true) return "prior_payment";
  if (bill.status === "settled") return "final_without_deferral";
  if (bill.status === "abandoned") return "void";
  if (compareDecimal(decimal(bill.outstanding), decimal("0")) <= 0) return "non_positive";
  return undefined;
}

/** The bill a close closes. */
export type DeferredBill = Pick<
  PartyBill,
  | "workingOrderId"
  | "revision"
  | "total"
  | "invoiceType"
  | "recipient"
  | "invoiceNumber"
  | "receiptLanguage"
  | "invoiceDelivery"
  | "latestCustomer"
  | "latestCustomerTaxId"
>;

/** Find a bill's offer, from the bill's single read: a bill whose guests left without paying. */
export function foundDeferredOffer(input: {
  row: BillRow & { close: FoundBillClose | null };
  /** `foundBillEdit` of the read. */
  edit: BillEditExpected | null | undefined;
  capabilities: readonly CapabilityFlag[];
  /** A whole payment of the bill is still unanswered. */
  unanswered: boolean;
}): FoundDeferredOffer | undefined {
  const { row, edit } = input;
  if (
    row.collectionStatus !== "left_without_paying" ||
    row.close === null ||
    edit === undefined ||
    !input.capabilities.includes("close-deferred") ||
    compareDecimal(decimal(row.stillOwed), decimal("0")) <= 0 ||
    input.unanswered
  )
    return undefined;
  return {
    bill: {
      workingOrderId: row.workingOrderId,
      ...(row.invoiceNumber === null ? {} : { invoiceNumber: row.invoiceNumber }),
      ...row.close,
    },
    expectedEdit: edit,
  };
}

export interface DeferredRequestInput {
  bill: DeferredBill;
  offeredLanguages: readonly string[];
  expectedEdit: BillEditExpected | null;
  party: { id: string; revision: number; expectedEdits: BillEditExpected[] } | null;
}

/** The close as the bill on screen asks for it, under a new submission id every call. */
export function deferredCloseRequest(input: DeferredRequestInput): CloseDeferredRequest {
  const { bill, party } = input;
  return {
    submissionId: crypto.randomUUID(),
    expectedRevision: bill.revision,
    expectedEdit: input.expectedEdit,
    expectedTotal: bill.total,
    invoiceType: bill.invoiceType,
    recipient: bill.recipient,
    // The server compares an issued invoice's language as stored (apps/server/src/deferred-close.ts).
    receiptLanguage:
      bill.invoiceNumber !== undefined && bill.receiptLanguage !== undefined
        ? bill.receiptLanguage
        : shownReceiptLanguage(bill.receiptLanguage, input.offeredLanguages),
    delivery: bill.invoiceDelivery ?? null,
    partyFinish:
      party === null
        ? null
        : {
            partyId: party.id,
            expectedPartyRevision: party.revision,
            expectedEdits: party.expectedEdits,
          },
  };
}

/** The window asking before a bill is closed as a deferred payment: the bill row it shows, read
 * when it opened or again after a refusal, from which every confirm builds a new request. */
export interface DeferredClosing {
  id: number;
  /** The Pay window it was opened from, which Cancel returns to: a table bill's, a presented
   * bill's, the Counter's or Find a bill's collection window, whose `visit` is the operator
   * session. */
  from: "bill" | "presented" | "counter" | "found";
  /** Find a bill's: the edit state the bill was read with, which every confirm sends. */
  expectedEdit?: BillEditExpected | null;
  /** Find a bill's: the bill selection it was opened from (`FoundDeferredClose.selected`). */
  selection?: number;
  counterPayPanel?: boolean;
  billId: string;
  visit: number;
  label: string;
  bill: DeferredBill;
  busy: boolean;
  refusal: string;
  /** The last send got no answer: a table bill's next confirm reads the bill again first, and
   * Cancel reads the bill or the Counter's order again instead of returning to Pay. */
  reread: boolean;
  /** Every submission id this window has sent. */
  sent: string[];
}

/** The bill's deferred close when one of `sent()`'s submissions made it; null for any other, for
 * none, or when the closure cannot be read. `sent` is read once the closure is. */
export async function sentClosure(
  api: { getDeferredClosure(billId: string): Promise<{ closure: CloseDeferredResult | null }> },
  billId: string,
  sent: () => readonly string[],
): Promise<CloseDeferredResult | null> {
  let closure: CloseDeferredResult | null;
  try {
    ({ closure } = await api.getDeferredClosure(billId));
  } catch {
    return null;
  }
  return closure !== null && sent().includes(closure.submissionId.toLowerCase()) ? closure : null;
}

/** A deferred close window just opened on `bill`: idle, with nothing sent. */
export function openedDeferred(
  open: Pick<
    DeferredClosing,
    "id" | "from" | "counterPayPanel" | "visit" | "label" | "bill" | "expectedEdit" | "selection"
  >,
): DeferredClosing {
  return {
    ...open,
    billId: open.bill.workingOrderId,
    busy: false,
    refusal: "",
    reread: false,
    sent: [],
  };
}

/** A deferred close's refusal: its code, the server's reason, and the sentence for both. */
export function deferredRefusal(error: unknown): {
  code: string;
  /** The refusal's own words: its `reason`, and the invoice and day a `sold_by_old_box` names. */
  words: { reason?: string; invoiceNumber?: string; issuedOn?: string };
  said: string;
} {
  const refused = error as Record<string, unknown> | undefined;
  const code = typeof refused?.code === "string" ? refused.code : "server.internal";
  const words: { reason?: string; invoiceNumber?: string; issuedOn?: string } = {};
  for (const key of ["reason", "invoiceNumber", "issuedOn"] as const) {
    const value = refused?.[key];
    if (typeof value === "string") words[key] = value;
  }
  return { code, words, said: codeMessage(code, undefined, words) };
}

export function deferredView(open: DeferredClosing): DeferredCloseBill {
  const { bill } = open;
  const recipient = bill.invoiceType === "F1" ? bill.recipient : null;
  return {
    label: open.label,
    total: bill.total,
    customer:
      bill.latestCustomer !== undefined && bill.latestCustomerTaxId !== undefined
        ? { legalName: bill.latestCustomer, taxId: bill.latestCustomerTaxId }
        : recipient === null
          ? null
          : { legalName: recipient.legalName, taxId: recipient.taxId },
    issued: bill.invoiceNumber !== undefined,
  };
}
