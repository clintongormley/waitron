import { expect, it } from "vitest";
import { parseItemsInvoice } from "./pay-for-items-invoice.js";

it.each([
  ["text", "F1", "invoice"],
  ["a list", [{ invoiceType: "F1" }], "invoice"],
  ["null", null, "invoice"],
  ["a receipt naming a customer", { invoiceType: "F2", recipient: { taxId: "B1" } }, "recipient"],
  ["a receipt asking for delivery", { invoiceType: "F2", delivery: { kind: "print" } }, "delivery"],
  ["another invoice type", { invoiceType: "F3" }, "invoiceType"],
])("refuses %s as the invoice choice, naming the field", (_name, value, field) => {
  expect(() => parseItemsInvoice(value)).toThrow(
    expect.objectContaining({ code: "management.request_invalid", params: { field } }),
  );
});

it("reads a receipt with no customer and nothing to deliver", () => {
  expect(parseItemsInvoice({ invoiceType: "F2", recipient: null })).toEqual({
    invoiceType: "F2",
  });
});

it("reads no choice when the body names none", () => {
  expect(parseItemsInvoice(undefined)).toBeUndefined();
});
