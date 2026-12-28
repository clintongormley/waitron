import { rememberRefundDrawer } from "@waitron/ui";
import type { BillBalance, BookingKeep } from "../api/payments-api.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import { refundedText } from "../widgets/payment-taken.js";
import type { RefundHost } from "./till-bill-refund.js";

/** Closes Pay after a booking's payment is applied, and asks for a closed bill's receipt. An order
 * still on screen lists a refund in View payments; with none, a message says what went back. */
export async function closePayAfterBookingPayment(
  app: RefundHost,
  open: BillPaying,
  balance: BillBalance,
  keep?: BookingKeep,
): Promise<void> {
  if (keep?.drawer) rememberRefundDrawer(keep.drawer);
  const { billId, visit } = open;
  const counter = open.surface === "counter";
  const settled = balance.status === "settled";
  if (settled) void app.documentDelivery.printOwedReceipt(billId);
  if (app.billPayingNow(open.id) === null) return;
  app.closeBillPaying();
  if (keep?.refundDifference && (open.found || (counter && settled))) {
    const { refundDifference: method, expectedKept: amount } = keep;
    app.say(refundedText({ method, state: "completed", amount, terminal: false }));
  }
  if (counter && settled)
    return app.hasLeftCounterOrder(billId, visit) ? undefined : app.newSaleAfterSettled();
  await app.rereadPayingOrder(open, balance);
}
