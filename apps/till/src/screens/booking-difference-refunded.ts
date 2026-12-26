import { formatMoney } from "@waitron/shared";
import type { BillBalance, BookingKeep } from "../api/payments-api.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import type { RefundHost } from "./till-bill-refund.js";

/** Refund the difference left the bill nothing to pay: sends a closed bill's receipt, closes Pay and
 * says what went back. */
export async function bookingDifferenceRefunded(
  app: RefundHost,
  open: BillPaying,
  balance: BillBalance,
  { refundDifference, expectedKept }: BookingKeep,
): Promise<void> {
  if (balance.status === "settled") void app.documentDelivery.printOwedReceipt(open.billId);
  if (app.billPayingNow(open.id) === null) return;
  app.closeBillPaying();
  const said = refundDifference === "cash" ? "give_back.uw_cash_given" : "bill_refund.done_outside";
  app.say(fill(t(said), { amount: formatMoney(expectedKept, currentLocale()) }));
  if (open.surface !== "counter" || balance.status !== "settled")
    await app.rereadPayingOrder(open, balance);
  else if (!app.hasLeftCounterOrder(open.billId, open.visit)) await app.newSaleAfterSettled();
}
