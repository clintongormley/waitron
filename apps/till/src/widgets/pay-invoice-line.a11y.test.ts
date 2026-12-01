import { afterEach, describe, it } from "vitest";
import "./pay-invoice-line.js";
import type { PayInvoice, TillPayInvoiceLine } from "./pay-invoice-line.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

const office: PayInvoice = {
  name: "Example Trading SL",
  delivery: { by: "print", printer: "Office" },
  receiptAllowed: true,
};

const states: [string, PayInvoice | null, (string | null)?, boolean?][] = [
  ["no full invoice, with the receipt language", null, "ca"],
  ["the receipt language alone, Full invoice not offered", null, "ca", false],
  ["printed, with the invoice's language", office, "ca"],
  ["no full invoice: the link", null],
  ["printed, with Receipt instead", office],
  [
    "emailed, Receipt instead not allowed",
    {
      ...office,
      delivery: { by: "email", address: "ana@example.com" },
      receiptAllowed: false,
    },
  ],
  ["no delivery", { ...office, delivery: null }],
];

afterEach(cleanupWidgets);

describe.each(["light", "dark"] as const)("till-pay-invoice-line a11y (%s theme)", (theme) => {
  it.each(states)(
    "%s has no violations",
    async (_, invoice, receiptLanguage = null, invoiceOffered = true) => {
      const { host } = await mountWidget<TillPayInvoiceLine>(
        "till-pay-invoice-line",
        { invoice, receiptLanguage, invoiceOffered },
        theme,
      );
      await expectNoA11yViolations(host);
    },
  );
});
