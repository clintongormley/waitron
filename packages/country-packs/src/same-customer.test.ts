import { describe, expect, it } from "vitest";
import type { RecipientIdentifier } from "@waitron/country";
import { sameCustomer } from "./same-customer.js";

type Customer = RecipientIdentifier & { legalName: string; countryCode: string };

const ANA: Customer = { taxId: "12345678Z", legalName: "Ana Garcia", countryCode: "ES" };
const PASSPORT: Customer = {
  taxId: "12345678Z",
  legalName: "Ana Garcia",
  countryCode: "FR",
  identifierType: "passport",
  identifierCountryCode: "FR",
};

describe("sameCustomer", () => {
  it.each([
    ["spaces", " 1234 5678 Z "],
    ["lower case", "12345678z"],
    ["a hyphen", "12345678-Z"],
  ])("takes the same tax number written with %s as the same customer", (_how, taxId) => {
    expect(sameCustomer(ANA, { ...ANA, taxId })).toBe(true);
  });

  it("takes a new name, country of residence or the Spanish tax number named as such as the same customer", () => {
    const corrected: Customer = {
      taxId: "12345678Z",
      legalName: "Ana Garcia Lopez",
      countryCode: "PT",
      identifierType: "tax-number",
      identifierCountryCode: "es",
    };
    expect(sameCustomer(ANA, corrected)).toBe(true);
  });

  it("takes the same passport, its issuing country in lower case, as the same customer", () => {
    expect(sameCustomer(PASSPORT, { ...PASSPORT, identifierCountryCode: "fr" })).toBe(true);
  });

  it("takes another tax number as another customer", () => {
    expect(sameCustomer(ANA, { ...ANA, taxId: "87654321X" })).toBe(false);
  });

  it("takes a passport of the same number as another customer", () => {
    expect(sameCustomer(ANA, PASSPORT)).toBe(false);
    expect(sameCustomer(PASSPORT, ANA)).toBe(false);
  });

  it("takes the same document issued by another country as another customer", () => {
    expect(sameCustomer(PASSPORT, { ...PASSPORT, identifierCountryCode: "DE" })).toBe(false);
  });

  it("takes another kind of document of the same number and country as another customer", () => {
    expect(sameCustomer(PASSPORT, { ...PASSPORT, identifierType: "residence-country-id" })).toBe(
      false,
    );
  });

  it("takes a tax number the country pack refuses as another customer, on either side", () => {
    const misspelt = { ...ANA, taxId: "12345678A" };
    expect(sameCustomer(ANA, misspelt)).toBe(false);
    expect(sameCustomer(misspelt, ANA)).toBe(false);
    expect(sameCustomer(misspelt, misspelt)).toBe(false);
  });
});
