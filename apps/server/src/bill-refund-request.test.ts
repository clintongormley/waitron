import { expect, it } from "vitest";
import { parseRefund } from "./bill-refund-request.js";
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

const NOTE = "Transfer 28 Dec";
const parsed = (outsideNote: unknown, way: object = { outside: true }) =>
  parseRefund({
    submissionId: "press",
    appliedAmount: "8.00",
    tipAmount: "0.00",
    reason: "Extra",
    outsideNote,
    ...way,
  });

it("keeps the note of a refund outside Waitron trimmed, and a blank one as none", () => {
  expect(parsed(`  ${NOTE} `).outsideNote).toBe(NOTE);
  for (const whole of ["x".repeat(200), "😀".repeat(100)])
    expect(parsed(` ${whole} `).outsideNote).toBe(whole);
  for (const none of [undefined, "", "   "]) expect(parsed(none)).not.toHaveProperty("outsideNote");
});

it("refuses a note that is too long, malformed, of two lines or not text", () => {
  for (const wrong of ["x".repeat(201), "Bank\ud800 28 Dec", "Bank\n28 Dec", 28, null, ["x"]])
    expect(() => parsed(wrong)).toThrow(
      expect.objectContaining({
        code: "management.request_invalid",
        params: { field: "outsideNote" },
      }),
    );
});

it("ignores the note when the money goes back another way", () => {
  for (const ignored of [NOTE, 28])
    expect(parsed(ignored, { cashInstead: true })).not.toHaveProperty("outsideNote");
});
