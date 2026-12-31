import { expect, it } from "vitest";
import { t } from "../i18n/t.js";
import { taxRefusal } from "./venue-tax-refusal.js";

const refused = (code: string, field: string, reason?: string) =>
  taxRefusal({ code, params: { field, reason } });

it.each([
  ["taxId", "required", "venue_details.required"],
  ["taxId", "unchanged", "venue_details.tax_id_unchanged"],
  ["legalName", "unchanged", "venue_details.legal_name_unchanged"],
] as const)("tells the person their %s was refused as %s", (field, reason, key) => {
  const refusal = refused("venue.detail_invalid", field, reason);
  expect([refusal?.field, refusal?.message]).toEqual([field, t(key)]);
});

it("marks neither tax field for another field's refusal or another failure", () => {
  expect(refused("venue.detail_invalid", "phone", "required")).toBeUndefined();
  expect(refused("server.unavailable", "taxId")).toBeUndefined();
});
