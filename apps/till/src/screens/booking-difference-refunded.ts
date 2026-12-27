import { rememberRefundDrawer } from "@waitron/ui";
import type { BillBalance, BookingKeep } from "../api/payments-api.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import { refundedText } from "../widgets/payment-taken.js";
import type { RefundHost } from "./till-bill-refund.js";

/** Closes Pay. An order still on screen lists the refund in View payments; with none, a message says
 * what went back. */
export async function bookingDifferenceRefunded(
  app: RefundHost,
  open: BillPaying,
  balance: BillBalance,
  { refundDifference: way, expectedKept: amount, drawer }: BookingKeep,
): Promise<void> {
  if (drawer) rememberRefundDrawer(drawer);
  const { billId, visit } = open;
  const counter = open.surface === "counter";
  const settled = balance.status === "settled";
  if (settled) void app.documentDelivery.printOwedReceipt(billId);
  if (app.billPayingNow(open.id) === null) return;
  app.closeBillPaying();
  if (open.found || (counter && settled))
    app.say(refundedText({ method: way!, state: "completed", amount, terminal: false }));
  if (counter && settled)
    return app.hasLeftCounterOrder(billId, visit) ? undefined : app.newSaleAfterSettled();
  await app.rereadPayingOrder(open, balance);
}
