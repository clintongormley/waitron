import { expect, it } from "vitest";
import { certificateDetails } from "./certificate-details.js";

const saved = { legalName: "Example", taxId: "B12345674" };
const company = { kind: "company", legalName: "Example SL", taxId: saved.taxId } as const;
const person = { kind: "person", legalName: "Sample Alex", taxId: "12345678Z" } as const;

it("suggests the company's name only for a meaningful difference and keeps edits through Back", () => {
  const read = { holder: company, nameDiffers: true };
  expect(certificateDetails(saved, {}, read)).toEqual({
    legalName: "Example SL",
    taxId: saved.taxId,
  });
  expect(certificateDetails(saved, {}, { ...read, nameDiffers: false })).toEqual(saved);
  expect(certificateDetails(saved, { legalName: "" }, read).legalName).toBe("");
});

it("keeps the business details for an adviser or a different company until explicitly chosen", () => {
  for (const holder of [person, { ...company, taxId: "B00000000" }]) {
    const read = { holder, nameDiffers: true };
    expect(certificateDetails(saved, {}, read)).toEqual(saved);
    expect(certificateDetails(saved, { legalName: "Typed" }, read)).toEqual({
      ...saved,
      legalName: "Typed",
    });
    expect(certificateDetails({ legalName: "", taxId: "" }, {}, read)).toEqual({
      legalName: holder.legalName,
      taxId: holder.taxId,
    });
  }
});

it("a holder without a tax ID never replaces a saved business", () => {
  const read = { holder: { ...company, taxId: null }, nameDiffers: true };
  expect(certificateDetails(saved, {}, read)).toEqual(saved);
});

it("Use this name and tax ID replaces even typed details, but absent facts never erase them", () => {
  const edits = { legalName: "Typed", taxId: "B00000000" };
  expect(certificateDetails(saved, edits, { holder: person, nameDiffers: true }, true)).toEqual({
    legalName: person.legalName,
    taxId: person.taxId,
  });
  const unnamed = { ...person, legalName: null };
  expect(certificateDetails(saved, edits, { holder: unnamed, nameDiffers: false }, true)).toEqual({
    legalName: "Typed",
    taxId: person.taxId,
  });
});
