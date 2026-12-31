import { AppError } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import { parseBookingProfile, STANDARD_PROFILE } from "./profile.js";

const zone = (zoneId: string, sizes: unknown[], walkInTables: unknown = 0) => ({
  zoneId,
  sizes,
  walkInTables,
});
const any = (over: object) => ({ ...STANDARD_PROFILE.arrivals, ...over });
const sittings = (...times: unknown[]) => ({ kind: "sittings", times });
const sometimes = (partiesOver: unknown, lessThanHours: unknown) => ({
  kind: "sometimes",
  partiesOver,
  lessThanHours,
});
const parse = (over: object) => parseBookingProfile({ ...STANDARD_PROFILE, ...over });

describe("parseBookingProfile", () => {
  it("takes the standard profile as it is", () => {
    expect(parse({})).toEqual({
      name: "Standard",
      arrivals: { kind: "any", everyMinutes: 30, keptMinutes: 120, guestsPerTime: null },
      largestParty: null,
      zones: null,
      accept: { kind: "never" },
    });
  });

  it.each([
    ["name", "x"],
    ["name", "x".repeat(60)],
    ["colour", "teal"],
    ["arrivals", any({ everyMinutes: 15, keptMinutes: 60, guestsPerTime: 1 })],
    ["arrivals", any({ everyMinutes: 60, keptMinutes: 180, guestsPerTime: 999 })],
    ["arrivals", sittings("00:00", "13:15", "23:45")],
    ["largestParty", 1],
    ["largestParty", 20],
    ["zones", []],
    ["zones", [zone("a", [null, 0, 20], 99), zone("b", [])]],
    ["accept", { kind: "always" }],
    ["accept", sometimes(null, null)],
    ["accept", sometimes(1, null)],
    ["accept", sometimes(999, 720)],
    ["accept", sometimes(null, 1)],
  ])("keeps %s %j", (field, value) => {
    expect(parse({ [field]: value })).toMatchObject({ [field]: value });
  });

  it.each([
    ["name", undefined],
    ["name", "  "],
    ["name", "x".repeat(61)],
    ["colour", "mauve"],
    ["colour", null],
    ["arrivals", null],
    ["arrivals", { kind: "other" }],
    ["arrivals", any({ everyMinutes: 20 })],
    ["arrivals", any({ keptMinutes: 45 })],
    ["arrivals", any({ keptMinutes: 195 })],
    ["arrivals", any({ keptMinutes: 100 })],
    ["arrivals", any({ guestsPerTime: 0 })],
    ["arrivals", any({ guestsPerTime: 1000 })],
    ["arrivals", any({ guestsPerTime: undefined })],
    ["arrivals", sittings()],
    ["arrivals", sittings("13:10")],
    ["arrivals", sittings("24:00")],
    ["arrivals", sittings("9:00")],
    ["arrivals", sittings("13:00", "13:00")],
    ["largestParty", undefined],
    ["largestParty", 0],
    ["largestParty", 21],
    ["largestParty", 2.5],
    ["zones", undefined],
    ["zones", [zone("a", []), zone("a", [])]],
    ["zones", [{ sizes: [], walkInTables: 0 }]],
    ["zones", [zone("a", [21])]],
    ["zones", [zone("a", [-1])]],
    ["zones", [zone("a", Array(21).fill(null))]],
    ["zones", [zone("a", [], 100)]],
    ["zones", [zone("a", [], -1)]],
    ["accept", { kind: "other" }],
    ["accept", { kind: "never", partiesOver: 6 }],
    ["accept", sometimes(0, null)],
    ["accept", sometimes(1000, null)],
    ["accept", sometimes(null, 0)],
    ["accept", sometimes(null, 721)],
    ["id", "another"],
  ])("refuses %s %j and names it", (field, value) => {
    let refusal: unknown;
    try {
      parse({ [field]: value });
    } catch (error) {
      refusal = error;
    }
    expect(refusal).toBeInstanceOf(AppError);
    expect(refusal).toMatchObject({ code: "booking_profile.invalid", params: { field } });
  });

  it("trims the name and sorts the sittings", () => {
    expect(parse({ name: "  Busy ", arrivals: sittings("21:00", "13:30") })).toMatchObject({
      name: "Busy",
      arrivals: { times: ["13:30", "21:00"] },
    });
  });

  it("gives each zone one limit for each size up to the largest party", () => {
    const zones = [
      zone("longer", [1, 2, 3, 4, 5]),
      zone("ends in None", [null, 0]),
      zone("ends in a number", [0, 2]),
      zone("empty", []),
    ];
    expect(parse({ largestParty: 4, zones }).zones?.map(({ sizes }) => sizes)).toEqual([
      [1, 2, 3, 4],
      [null, 0, 0, 0],
      [0, 2, null, null],
      [null, null, null, null],
    ]);
  });
});
