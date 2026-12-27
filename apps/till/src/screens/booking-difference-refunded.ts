import { rememberRefundDrawer } from "@waitron/ui";
import type { BillBalance, BookingKeep } from "../api/payments-api.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import { refundedText, type RefundNotice } from "../widgets/payment-taken.js";
import type { RefundActions, RefundHost } from "./till-bill-refund.js";

/** Says under Paid what went back or, with no order left on screen, in a message. */
export async function bookingDifferenceRefunded(
  app: RefundHost,
  at: Pick<RefundActions, "activeTabId" | "orderVisit">,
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
  const notice: RefundNotice = { method: way!, state: "completed", amount, terminal: false };
  if (open.found || (counter && settled)) app.say(refundedText(notice));
  if (counter && settled)
    return app.hasLeftCounterOrder(billId, visit) ? undefined : app.newSaleAfterSettled();
  const reread = app.rereadPayingOrder(open, balance);
  // The reread loads the Counter's basket anew.
  if (counter) await reread;
  const load = app.loadGeneration;
  const current = counter
    ? () => !app.hasLeftCounterOrder(billId, visit) && load === app.loadGeneration
    : () => at.activeTabId === billId && at.orderVisit === visit;
  if (!open.found) app.refundedOn = { notice, current };
  await reread;
}
