import { render } from "lit";
import { expect, it, vi } from "vitest";
import { invoiceIdentifierFields } from "./invoice-identifier-fields.js";

it("routes the visible fields to the host and asks for an issuer only for a document", () => {
  const host = document.createElement("div");
  const change = vi.fn();
  const numberKeydown = vi.fn();
  const fields: Parameters<typeof invoiceIdentifierFields>[0] = {
    values: { taxId: "P123", identifierType: "passport", identifierCountryCode: "FR" },
    numberLabel: "Document number",
    typeLabel: "Identifier type",
    countryLabel: "Issuing country",
    documentLabel: (type) => type,
    countryOptions: () => [{ value: "FR", label: "France" }],
    error: () => "",
    change,
    numberKeydown,
  };
  render(invoiceIdentifierFields(fields), host);
  const values = { taxId: "P124", identifierType: "vat-number", identifierCountryCode: "ES" };
  for (const [field, value] of Object.entries(values)) {
    const event = new CustomEvent("wt-change", { detail: { value } });
    host.querySelector(`[name=${field}]`)!.dispatchEvent(event);
    expect(change).toHaveBeenLastCalledWith(field, event);
  }
  const enter = new KeyboardEvent("keydown", { key: "Enter" });
  host.querySelector("[name=taxId]")!.dispatchEvent(enter);
  expect(numberKeydown).toHaveBeenCalledExactlyOnceWith(enter);

  fields.values.identifierType = "tax-number";
  render(invoiceIdentifierFields(fields), host);
  expect(host.querySelector("[name=identifierCountryCode]")).toBeNull();
});
