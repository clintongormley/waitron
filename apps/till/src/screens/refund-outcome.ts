import type { DeviceEquipment } from "../api/device-session-api.js";
import type { BillBalance, BillRefundResult, TillSaleResult } from "../api/payments-api.js";
import { READ_LIMIT_MS } from "../api/till-request.js";
import { fill, t } from "../i18n/t.js";
import { moneyPlus } from "../state/bill-payment.js";
import type { BillRefunding } from "../state/till-app-types.js";
import { withinLimit } from "../state/write-answer.js";
import { refundedText, type RefundNotice } from "../widgets/payment-taken.js";
import { receiptPrinterFault } from "./receipt-printer-note.js";
import { deliversAsFullInvoice } from "./ticket-delivery.js";
import type { TillDocumentDelivery } from "./till-document-delivery.js";

const chosenAddress = ({ receipt: chosen }: BillRefunding) =>
  typeof chosen === "object" && chosen.medium === "email" ? chosen.recipient : undefined;

/** Where the box emailed the corrected receipt, unless that is the address staff saw. */
function emailedElsewhere(open: BillRefunding, did: BillRefundResult["receipt"]) {
  const shown = chosenAddress(open);
  return did?.way === "emailed" && did.recipient !== shown ? did.recipient : undefined;
}

/** What the refund's request says of the choice: the box acts only on a correction it files. */
export function refundReceiptRequest({ receipt, deliveryOptions }: BillRefunding) {
  return deliveryOptions?.correctionDue && receipt && receipt !== "none" ? { receipt } : {};
}

export type Delivered = Promise<BillRefundResult["receipt"]>;

/** Sends what the refund leaves due and the box did not; resolves to what became of the document. */
export async function deliverAfterRefund(
  open: BillRefunding,
  prior: BillBalance | null | undefined,
  { balance, receipt: did }: BillRefundResult,
  { documentDelivery }: { documentDelivery: TillDocumentDelivery },
  { operatorSession }: { operatorSession: number },
): Delivered {
  const correctionDue = open.deliveryOptions?.correctionDue;
  if (open.receipt || correctionDue || did) documentDelivery.payEmail.clear(open.billId);
  const settled = prior && prior.status !== "settled" && balance.status === "settled";
  const listed = open.found?.receiptListed && ({ way: "listed" } as const);
  const recipient = correctionDue ? undefined : chosenAddress(open);
  if (recipient && (settled || listed)) {
    documentDelivery.payEmail.set(open.billId, recipient, operatorSession);
    const send = async () => documentDelivery.printOwedReceipt(open.billId);
    return (await withinLimit(send, READ_LIMIT_MS)) ? undefined : { way: "listed" };
  }
  if (settled) void documentDelivery.printOwedReceipt(open.billId);
  return listed ?? did;
}

export function refundNoticeOf(
  open: BillRefunding,
  { refund, receipt }: Pick<BillRefundResult, "refund" | "receipt">,
  prior?: BillBalance | null,
): RefundNotice {
  return {
    emailedTo: prior?.saleId ? emailedElsewhere(open, receipt) : undefined,
    state: refund.state,
    ...(refund.refusalReason === "provider_balance_unavailable"
      ? { refusalReason: refund.refusalReason }
      : {}),
    amount: moneyPlus(refund.appliedAmount, refund.tipAmount),
    method: refund.method ?? (open.payment.method === "cash" ? "cash" : "card"),
    terminal: open.asked!.manualConfirmed === true,
  };
}

/** Whether staff have yet to be told that the document is listed as not delivered. */
export function tellsUndelivered(
  { receipt: chosen }: BillRefunding,
  did: BillRefundResult["receipt"],
  mayPrint: boolean,
): boolean {
  if (did?.way !== "listed" || chosen === "none") return false;
  // A till that may not print is told unless the sheet offered it an address, left blank.
  return mayPrint || chosen?.medium !== "print";
}

/** Why the document was not delivered, `ticket` null when it could not be read. */
export function undeliveredText(
  { receipt: chosen, deliveryOptions, found }: BillRefunding,
  ticket: TillSaleResult | null,
  mayPrint: boolean,
  equipment: DeviceEquipment | null,
): string {
  const full = ticket
    ? deliversAsFullInvoice(ticket)
    : (found?.receiptListed ?? deliveryOptions?.correctionDue)?.fullInvoice === true;
  if (!mayPrint) {
    // Asked for no address, the box lists it without trying email.
    if (typeof chosen !== "object")
      return t(full ? "invoice.corrective_not_delivered" : "paid.receipt_not_sent");
    return t(full ? "customer_change.correction_unsendable" : "payment.receipt_no_way");
  }
  const role = equipment?.roles.find((each) => each.role === "receipt");
  const fault = receiptPrinterFault(
    role,
    full ? "document.no_receipt_printer_assigned_invoice" : "document.no_receipt_printer_assigned",
  );
  if (!fault) return t(full ? "invoice.print_failed" : "paid.receipt_failed");
  // The fault's own words for a printer that is off call the document a ticket.
  return full && fault.kind === "off"
    ? fill(t("equipment.printer_switched_off"), { item: role!.resolved!.name })
    : fault.text;
}

export interface BillRefundOutcome {
  id: string;
  notice: RefundNotice;
  current: () => boolean;
}

export function shownRefundOutcome(
  outcome: BillRefundOutcome | undefined,
  balance: BillBalance | null | undefined,
): string | undefined {
  if (!outcome?.current()) return undefined;
  const { notice } = outcome;
  if (notice.state !== "pending") return refundedText(notice);
  const saved = balance?.payments
    .flatMap(({ refunds }) => refunds)
    .find(({ id }) => id === outcome.id);
  return refundedText(
    saved ? { ...notice, state: saved.state, refusalReason: saved.refusalReason } : notice,
  );
}
