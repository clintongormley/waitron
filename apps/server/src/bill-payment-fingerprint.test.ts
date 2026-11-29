import { describe, expect, it } from "vitest";
import { billPaymentFingerprint } from "./bill-payment-fingerprint.js";
import type { BillPaymentRequest, CounterPayment } from "./bill-payment-types.js";
import { operatorCustomItemConfirmation } from "./custom-item.js";

const request: BillPaymentRequest = {
  submissionId: "b1c0ffee-0000-4000-8000-000000000001",
  expectedEdit: null,
  kind: "share",
  shareOf: 1,
  method: "cash",
  tendered: "20.00",
  applied: "12.50",
  tip: "0.00",
};

const basket: CounterPayment = {
  lines: [{ menuItemId: "b1c0ffee-0000-4000-8000-000000000002", quantity: "1" }],
  zoneId: "b1c0ffee-0000-4000-8000-000000000003",
};

describe("billPaymentFingerprint", () => {
  it("leaves out the custom-item confirmation the route attaches to every Counter basket", () => {
    const attached: CounterPayment = {
      ...basket,
      customItemConfirmation: operatorCustomItemConfirmation(
        "b1c0ffee-0000-4000-8000-000000000004",
      ),
    };
    expect(billPaymentFingerprint(request, attached)).toBe(billPaymentFingerprint(request, basket));
  });
});
