import { expect, it } from "vitest";
import type { BillBalance } from "../api/payments-api.js";
import { refundIn } from "./refund-outcome.js";

it("answers a refund the bill already lists as one an earlier send made", () => {
  const refund = { id: "refund", submissionId: "press" };
  const balance = { payments: [{ refunds: [refund] }] } as unknown as BillBalance;
  expect(refundIn(balance, "press")).toEqual({ refund, balance, replayed: true });
  expect(refundIn(balance, "another")).toBeUndefined();
});
