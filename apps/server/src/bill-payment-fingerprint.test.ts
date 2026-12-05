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

  it("an own receipt's invoice choice changes the fingerprint, and whether invoice email was available does not", () => {
    const ticket: BillPaymentRequest = {
      ...request,
      ownReceipt: true,
      invoice: { invoiceType: "F2" },
    };
    const full: BillPaymentRequest = {
      ...ticket,
      invoice: {
        invoiceType: "F1",
        recipient: {
          taxId: "12345678Z",
          legalName: "Acme Travel SL",
          address: "2 Main Street, 08001 Barcelona, Barcelona",
          countryCode: "ES",
        },
      },
    };
    expect(billPaymentFingerprint(full)).not.toBe(billPaymentFingerprint(ticket));
    expect(billPaymentFingerprint({ ...full, invoiceEmailAvailable: true })).toBe(
      billPaymentFingerprint({ ...full, invoiceEmailAvailable: false }),
    );
  });
});
