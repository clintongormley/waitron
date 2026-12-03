import { expect, it } from "vitest";
import { requiredInvoiceTaxId } from "./invoice-customer-tax-id.js";

it("returns the checked search key", () => {
  expect(requiredInvoiceTaxId("es 1234567l")).toBe("01234567L");
});

it.each([undefined, "B12345678"])("refuses an absent or invalid tax number %j", (raw) => {
  expect(() => requiredInvoiceTaxId(raw)).toThrow(
    expect.objectContaining({ code: "management.request_invalid", params: { field: "taxId" } }),
  );
});
