import { describe, expect, it } from "vitest";
import { sameCustomer as coreSameCustomer } from "@waitron/core/src/same-customer.js";
import type { RecipientIdentifier } from "@waitron/country-packs";
import { sameCustomer } from "./customer-change.js";

const company = { taxId: "B12345674" };
const passport = { taxId: "X1234567", identifierType: "passport", identifierCountryCode: "FR" };

const cases: [string, RecipientIdentifier, RecipientIdentifier][] = [
  ["the same tax number", company, { taxId: "B12345674" }],
  ["lower case", company, { taxId: "b12345674" }],
  ["spaces around and inside", company, { taxId: " B 1234 5674 " }],
  ["another tax number", company, { taxId: "B87654323" }],
  ["a number the pack refuses", company, { taxId: "B1" }],
  ["an empty number", company, { taxId: "" }],
  [
    "the tax-number type named outright",
    company,
    { taxId: "B12345674", identifierType: "tax-number" },
  ],
  [
    "another document type",
    company,
    { ...company, identifierType: "passport", identifierCountryCode: "ES" },
  ],
  ["the same passport", passport, { ...passport }],
  ["a passport in lower case", passport, { ...passport, taxId: "x1234567" }],
  ["another issuing country", passport, { ...passport, identifierCountryCode: "DE" }],
  ["an issuing country in lower case", passport, { ...passport, identifierCountryCode: "fr" }],
  [
    "a passport with no issuing country",
    passport,
    { taxId: "X1234567", identifierType: "passport" },
  ],
  [
    "a passport with no document type",
    passport,
    { taxId: "X1234567", identifierCountryCode: "FR" },
  ],
] as [string, RecipientIdentifier, RecipientIdentifier][];

/** Core reads a whole customer; the name and country of residence are details it ignores. */
const customer = (identifier: RecipientIdentifier) => ({
  ...identifier,
  legalName: "Acme SL",
  countryCode: "ES",
});

describe("the till's same-customer rule agrees with core's", () => {
  it.each(cases)("%s", (_name, latest, typed) => {
    expect(sameCustomer(latest, typed)).toBe(coreSameCustomer(customer(latest), customer(typed)));
  });

  it("sets apart at least one case each way, so agreement is not all false", () => {
    const answers = cases.map(([, latest, typed]) =>
      coreSameCustomer(customer(latest), customer(typed)),
    );
    expect(answers).toContain(true);
    expect(answers).toContain(false);
  });
});
