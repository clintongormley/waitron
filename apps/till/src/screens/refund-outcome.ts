import type { DeviceEquipment } from "../api/device-session-api.js";
import type { BillBalance, BillRefundResult, TillSaleResult } from "../api/payments-api.js";
import { fill, t } from "../i18n/t.js";
import { moneyPlus } from "../state/bill-payment.js";
import type { BillRefunding } from "../state/till-app-types.js";
import { refundedText, type RefundNotice } from "../widgets/payment-taken.js";
import { receiptPrinterFault } from "./receipt-printer-note.js";
import { deliversAsFullInvoice } from "./ticket-delivery.js";

/** Where the box emailed the corrected receipt, unless that is the address staff saw. */
function emailedElsewhere({ receipt: chosen }: BillRefunding, did: BillRefundResult["receipt"]) {
  const shown =
    typeof chosen === "object" && chosen.medium === "email" ? chosen.recipient : undefined;
  return did?.way === "emailed" && did.recipient !== shown ? did.recipient : undefined;
}

export function refundNoticeOf(
  open: BillRefunding,
  { refund, receipt }: Pick<BillRefundResult, "refund" | "receipt">,
): RefundNotice {
  return {
    emailedTo: emailedElsewhere(open, receipt),
    state: refund.state,
    ...(refund.refusalReason === "provider_balance_unavailable"
      ? { refusalReason: refund.refusalReason }
      : {}),
    amount: moneyPlus(refund.appliedAmount, refund.tipAmount),
    method: refund.method ?? (open.payment.method === "cash" ? "cash" : "card"),
    terminal: open.asked!.manualConfirmed === true,
  };
}

/** Whether staff have yet to be told that the box listed the correction as not delivered. */
export function tellsUndelivered(
  { receipt: chosen }: BillRefunding,
  did: BillRefundResult["receipt"],
  mayPrint: boolean,
): boolean {
  if (did?.way !== "listed" || chosen === "none") return false;
  // A till that may not print is told unless the sheet offered it an address, left blank.
  return mayPrint || chosen?.medium !== "print";
}

/** Why the box could not deliver the correction, `ticket` null when it could not be read. */
export function undeliveredText(
  { receipt: chosen, deliveryOptions }: BillRefunding,
  ticket: TillSaleResult | null,
  mayPrint: boolean,
  equipment: DeviceEquipment | null,
): string {
  const full = ticket
    ? deliversAsFullInvoice(ticket)
    : deliveryOptions?.correctionDue?.fullInvoice === true;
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
