import { afterEach, describe, it } from "vitest";
import "./pay-invoice-line.js";
import type { PayInvoice, TillPayInvoiceLine } from "./pay-invoice-line.js";
import { cleanupWidgets, expectNoA11yViolations, mountWidget } from "./test-helpers.js";

const office: PayInvoice = {
  name: "Example Trading SL",
  delivery: { by: "print", printer: "Office" },
  receiptAllowed: true,
};

const states: [string, PayInvoice | null][] = [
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
  it.each(states)("%s has no violations", async (_, invoice) => {
    const { host } = await mountWidget<TillPayInvoiceLine>(
      "till-pay-invoice-line",
      { invoice },
      theme,
    );
    await expectNoA11yViolations(host);
  });
});
