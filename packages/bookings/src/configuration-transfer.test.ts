import { randomUUID } from "node:crypto";
import { expect, it } from "vitest";
import { BOOKINGS_CONFIGURATION_TRANSFER } from "./configuration-transfer.js";

const zone = { zoneId: randomUUID(), sizes: [null, 0], walkInTables: 1 };
const left = { ...zone, zoneId: null };
const row = {
  id: randomUUID(),
  department_id: randomUUID(),
  name: "Busy",
  colour: "teal",
  arrivals: JSON.stringify({ kind: "sittings", times: ["13:30", "21:00"] }),
  largest_party: 2,
  zones: JSON.stringify([zone]),
  accept: JSON.stringify({ kind: "never" }),
};
const validate = (over: Record<string, unknown>) => () =>
  BOOKINGS_CONFIGURATION_TRANSFER.validate({ booking_profiles: [{ ...row, ...over }] });

// An export empties the id of a zone it leaves behind.
it.each([
  {},
  { largest_party: null, zones: null },
  { zones: "[]" },
  { zones: JSON.stringify([left, zone, left]) },
  { zones: JSON.stringify([left]) },
])("takes a file's profile with %j", (over) => {
  expect(validate(over)).not.toThrow();
});

it("takes a file that holds no profiles", () => {
  expect(() => BOOKINGS_CONFIGURATION_TRANSFER.validate({})).not.toThrow();
});

it.each([
  ["name", " Busy"],
  ["colour", null],
  ["arrivals", "{"],
  ["arrivals", null],
  ["arrivals", { kind: "sittings", times: ["13:30"] }],
  ["arrivals", JSON.stringify({ kind: "sittings", times: ["21:00", "13:30"] })],
  ["largest_party", 21],
  ["zones", undefined],
  ["zones", "null"],
  ["zones", JSON.stringify([{ ...zone, sizes: [null] }])],
  ["zones", JSON.stringify([{ ...left, sizes: [-1, 0] }])],
  ["accept", null],
])("refuses a file's profile whose %s is %j", (field, value) => {
  expect(validate({ [field]: value })).toThrow(
    expect.objectContaining({
      code: "setup.request_invalid",
      params: { field: `booking_profiles.${field}` },
    }) as Error,
  );
});

it("refuses a name its department uses twice, and takes it once in each department", () => {
  const file = (over: object) => () =>
    BOOKINGS_CONFIGURATION_TRANSFER.validate({
      booking_profiles: [row, { ...row, id: randomUUID(), ...over }],
    });
  expect(file({})).toThrow(
    expect.objectContaining({
      code: "setup.request_invalid",
      params: { field: "booking_profiles.name" },
    }) as Error,
  );
  expect(file({ department_id: randomUUID() })).not.toThrow();
});
