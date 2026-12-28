import { expect, it, vi } from "vitest";
import type { BillBalance } from "../api/payments-api.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import { closePayAfterBookingPayment } from "./close-pay-after-booking-payment.js";
import type { RefundHost } from "./till-bill-refund.js";

const refund = { expectedKept: "4.00", refundDifference: "cash" } as const;

it.each([
  ["a closed Counter order", { surface: "counter" }, "settled", true, refund],
  ["a bill opened from Find a bill", { surface: "table", found: {} }, "open", true, refund],
  ["an open Counter order", { surface: "counter" }, "open", false, refund],
  ["a table's order", { surface: "table" }, "settled", false, refund],
  [
    "a closed Counter order",
    { surface: "counter" },
    "settled",
    false,
    { expectedKept: "4.00" },
  ],
  ["a bill opened from Find a bill", { surface: "table", found: {} }, "settled", false, undefined],
] as const)(
  "on %s, %o then %s, a message says what was refunded: %s, for %o",
  async (_, open, status, message, keep) => {
    const app = {
      documentDelivery: { printOwedReceipt: vi.fn() },
      billPayingNow: () => open,
      closeBillPaying: vi.fn(),
      say: vi.fn(),
      refundedOn: undefined,
      rereadPayingOrder: vi.fn(),
      hasLeftCounterOrder: () => false,
      newSaleAfterSettled: vi.fn(),
    };
    await closePayAfterBookingPayment(
      app as unknown as RefundHost,
      { billId: "wo-4", visit: 3, ...open } as BillPaying,
      { status } as BillBalance,
      keep,
    );
    expect(app.say).toHaveBeenCalledTimes(message ? 1 : 0);
    expect(app.closeBillPaying).toHaveBeenCalledTimes(1);
    expect(app.documentDelivery.printOwedReceipt).toHaveBeenCalledTimes(
      status === "settled" ? 1 : 0,
    );
    expect(app.refundedOn).toBeUndefined();
  },
);
