import { findAdministrativeArea, getCountryPack, postalCodeFitsArea } from "@waitron/country-packs";
import type { VenueDetailPatch, VenueDetailValues, VenueDetailField } from "../api/venue-api.js";

export type EditableVenueField = Exclude<VenueDetailField, "province" | "timeZone" | "dayCutover">;
export const VENUE_DETAIL_FIELDS: readonly EditableVenueField[] = [
  "name",
  "addressLine1",
  "addressLine2",
  "postalCode",
  "city",
];

function normalized(field: EditableVenueField, value: string | null): string | null {
  if (value === null) return null;
  const text = value.normalize("NFC").trim();
  if (field === "addressLine2" && text === "") return null;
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
  province?: string | null,
): Partial<Record<EditableVenueField, string>> {
  const problems: Partial<Record<EditableVenueField, string>> = {};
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
      const pack = getCountryPack(country);
      const area = pack && findAdministrativeArea(pack, province ?? "");
      if (pack?.postalCode?.validate(value).valid === false) problems[field] = "postcode";
      // Where a country has provinces, the server refuses a postcode change while the province is unknown.
      else if (pack && area && !postalCodeFitsArea(pack, value, area))
        problems[field] = "postcode_province";
    }
  }
  return problems;
}
