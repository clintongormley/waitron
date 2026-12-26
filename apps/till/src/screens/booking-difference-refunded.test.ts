import { expect, it, vi } from "vitest";
import type { BillBalance } from "../api/payments-api.js";
import type { BillPaying } from "../state/table-pay-quote.js";
import { bookingDifferenceRefunded } from "./booking-difference-refunded.js";
import type { BillRefundOutcome } from "./refund-outcome.js";
import type { RefundHost } from "./till-bill-refund.js";

it.each([
  ["a closed Counter order", { surface: "counter" }, "settled", true],
  ["a bill opened from Find a bill", { surface: "table", found: {} }, "open", true],
  ["an open Counter order", { surface: "counter" }, "open", false],
  ["a table's order", { surface: "table" }, "settled", false],
] as const)(
  "after a refund on %s, %o then %s, a message says so: %s",
  async (_, open, status, message) => {
    const app = {
      documentDelivery: { printOwedReceipt: vi.fn() },
      billPayingNow: () => open,
      closeBillPaying: vi.fn(),
      say: vi.fn(),
      loadGeneration: 1,
      refundedOn: undefined as BillRefundOutcome | undefined,
      rereadPayingOrder: () => Promise.resolve().then(() => app.loadGeneration++),
      hasLeftCounterOrder: () => false,
      newSaleAfterSettled: vi.fn(),
    };
    const at = { activeTabId: "wo-4", orderVisit: 3 };
    await bookingDifferenceRefunded(
      app as unknown as RefundHost,
      at,
      { billId: "wo-4", visit: 3, ...open } as BillPaying,
      { status } as BillBalance,
      { expectedKept: "4.00", refundDifference: "cash" },
    );
    expect(app.say).toHaveBeenCalledTimes(message ? 1 : 0);
    expect(app.refundedOn?.current()).toBe(message ? undefined : true);
    app.loadGeneration++;
    at.orderVisit++;
    expect(app.refundedOn?.current()).toBe(message ? undefined : false);
  },
);
