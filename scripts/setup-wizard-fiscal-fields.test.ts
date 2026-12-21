import { expect, it } from "vitest";
import { VENUE_FISCAL_FIELD_PATHS } from "../packages/fiscal-verifactu/src/venue-fields.js";
import { DEFAULT_SERIES_CODES } from "../apps/setup/src/default-series-codes.js";
import { SERVER_FIELDS, VENUE_SERVER_FIELDS } from "../apps/setup/src/server-fields.js";

it("the setup wizard covers exactly the venue fields the fiscal regime refuses", () => {
  expect([...Object.keys(SERVER_FIELDS), ...Object.keys(DEFAULT_SERIES_CODES)].sort()).toEqual(
    [...VENUE_FISCAL_FIELD_PATHS].sort(),
  );
  for (const field of Object.keys(DEFAULT_SERIES_CODES)) {
    expect(VENUE_SERVER_FIELDS[field]).toBeUndefined();
  }
});

it("routes every editable fiscal field to its explanation on the venue form", () => {
  for (const [path, field] of Object.entries(SERVER_FIELDS)) {
    expect(VENUE_SERVER_FIELDS[path]).toBe(field);
    expect(field.key).toBe(path);
    expect(field.message).toMatch(/\S/);
  }
});
