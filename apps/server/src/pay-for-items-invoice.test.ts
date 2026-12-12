import { expect, it } from "vitest";
import { parseItemsInvoice } from "./pay-for-items-invoice.js";

it.each([
  ["text", "F1", "invoice"],
  ["a list", [{ invoiceType: "F1" }], "invoice"],
  ["null", null, "invoice"],
  ["a receipt naming a customer", { invoiceType: "F2", recipient: { taxId: "B1" } }, "recipient"],
  ["another invoice type", { invoiceType: "F3" }, "invoiceType"],
  [
    "a customer with no invoice type",
    { recipient: { taxId: "B1" }, delivery: { medium: "receipt" } },
    "invoiceType",
  ],
])("refuses %s as the invoice choice, naming the field", (_name, value, field) => {
  expect(() => parseItemsInvoice(value)).toThrow(
    expect.objectContaining({ code: "management.request_invalid", params: { field } }),
  );
});

it("reads a receipt with the delivery asked for", () => {
  const choice = { invoiceType: "F2", delivery: { medium: "email", recipient: "a@example.com" } };
  expect(parseItemsInvoice(choice)).toEqual(choice);
});

it("reads a delivery asked for with no invoice type", () => {
  const choice = { delivery: { medium: "receipt" } };
  expect(parseItemsInvoice(choice)).toEqual(choice);
});

it("reads a receipt with no customer and nothing to deliver", () => {
  expect(parseItemsInvoice({ invoiceType: "F2", recipient: null })).toEqual({
    invoiceType: "F2",
  });
});

it("reads no choice when the body names none", () => {
  expect(parseItemsInvoice(undefined)).toBeUndefined();
});
