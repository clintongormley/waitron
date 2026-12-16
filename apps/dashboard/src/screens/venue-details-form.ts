import { getCountryPack } from "@waitron/country-packs";
import type { VenueDetailPatch, VenueDetailValues, VenueDetailField } from "../api/venue-api.js";

export const VENUE_DETAIL_FIELDS: readonly VenueDetailField[] = [
  "name",
  "addressLine1",
  "addressLine2",
  "postalCode",
  "city",
  "province",
  "dayCutover",
];
const CUTOVER = /^([01]\d|2[0-3]):[0-5]\d(?::00)?$/;

function normalized(field: VenueDetailField, value: string | null): string | null {
  if (value === null) return null;
  const text = value.normalize("NFC").trim();
  if (field === "addressLine2" && text === "") return null;
  if (field === "dayCutover" && CUTOVER.test(text)) return text.slice(0, 5);
  return text;
}

export function venueDetailPatch(
  saved: VenueDetailValues,
  draft: VenueDetailValues,
): VenueDetailPatch {
  const patch: VenueDetailPatch = {};
  for (const field of VENUE_DETAIL_FIELDS) {
    const value = normalized(field, draft[field]);
    const initial = normalized(field, saved[field]);
    if (value === initial || (initial === null && value === "")) continue;
    Object.assign(patch, { [field]: value });
  }
  return patch;
}

export function venueDetailProblems(
  patch: VenueDetailPatch,
  country?: string,
): Partial<Record<VenueDetailField, string>> {
  const problems: Partial<Record<VenueDetailField, string>> = {};
  for (const field of VENUE_DETAIL_FIELDS) {
    const value = patch[field];
    if (value === undefined) continue;
    if (value === null || value === "") {
      if (field !== "addressLine2") problems[field] = "required";
      continue;
    }
    if (["name", "addressLine1", "addressLine2", "city"].includes(field) && [...value].length > 200)
      problems[field] = "length";
    if (field === "postalCode" && country !== undefined) {
      const result = getCountryPack(country)?.postalCode?.validate(value);
      if (result?.valid === false) problems[field] = "postcode";
    }
    if (field === "dayCutover" && !CUTOVER.test(value)) problems[field] = "cutover";
  }
  return problems;
}
