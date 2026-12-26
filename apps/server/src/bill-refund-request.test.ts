import { expect, it } from "vitest";
import { refundFingerprint } from "./bill-refunds.js";
import { refundPrint } from "./tender-refund-reservation.js";

// Stored on every refund and compared on a repeat, so a changed summary refuses an older refund's.
it("keeps the stored summary of a refund that was not outside Waitron", () => {
  const request = {
    saleId: "sale",
    tenderId: "tender",
    appliedAmount: 800,
    tipAmount: 0,
    reason: "Extra",
    manualConfirmed: false,
  };
  expect(refundFingerprint("payment", "8.00", "0.00", "Extra")).toBe(
    "190034be146df8875b5e445523c68cd2197dd8a603b723f3866c9fa2efb4e955",
  );
  expect(refundPrint(request)).toBe(
    "4aea44898c4641a125b8acd81e49dfe14cec322def2a3a4c5c4c65b389bdff69",
  );
});
