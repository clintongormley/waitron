import { describe, expect, it } from "vitest";
import { isExpired, parseLimit, type LimitValues } from "./person-limits.js";

const limit: LimitValues = {
  kind: "cannot",
  weekdays: [2],
  startsAt: "19:00",
  endsAt: "00:00",
  fromDate: null,
  untilDate: null,
};

describe("parseLimit", () => {
  it.each<[string, Partial<Record<keyof LimitValues, unknown>>]>([
    ["kind", { kind: "maybe" }],
    ["kind", { kind: ["cannot"] }],
    ["weekdays", { weekdays: [] }],
    ["weekdays", { weekdays: "2" }],
    ["weekdays", { weekdays: [7] }],
    ["weekdays", { weekdays: [1.5] }],
    ["weekdays", { weekdays: [2, 3, 2] }],
    ["startsAt", { startsAt: null }],
    ["endsAt", { endsAt: null }],
    ["startsAt", { startsAt: 1140 }],
    ["startsAt", { startsAt: "19:05" }],
    ["endsAt", { endsAt: "24:00" }],
    ["endsAt", { endsAt: "19:00" }],
    ["endsAt", { startsAt: "22:00", endsAt: "12:00" }],
    ["fromDate", { fromDate: "2027-02-30" }],
    ["fromDate", { fromDate: undefined }],
    ["untilDate", { untilDate: "10/01/2027" }],
    ["untilDate", { fromDate: "2027-01-10", untilDate: "2027-01-04" }],
  ])("names %s when it refuses %o", (field, change) => {
    expect(() => parseLimit({ ...limit, ...change }, "05:00")).toThrow(
      expect.objectContaining({ code: "person_limit.invalid", params: { field } }),
    );
  });

  it.each([null, "cannot", [limit]])("refuses %o as a limit", (value) => {
    expect(() => parseLimit(value, "05:00")).toThrow(
      expect.objectContaining({ code: "person_limit.invalid", params: { field: "limits" } }),
    );
  });

  it("puts the days in order and leaves out what is not a limit's own", () => {
    expect(parseLimit({ ...limit, weekdays: [6, 0, 5], id: "x", revision: 3 }, "05:00")).toEqual({
      ...limit,
      weekdays: [0, 5, 6],
    });
  });

  it.each([
    ["22:00", "05:00"],
    ["05:00", "04:45"],
    [null, null],
  ])("accepts %s to %s in a day that changes at 05:00", (startsAt, endsAt) => {
    expect(parseLimit({ ...limit, startsAt, endsAt }, "05:00")).toEqual({
      ...limit,
      startsAt,
      endsAt,
    });
  });

  it("refuses at the end time a pair that crosses an earlier changeover", () => {
    expect(() => parseLimit({ ...limit, startsAt: "22:00", endsAt: "05:00" }, "04:00")).toThrow(
      expect.objectContaining({ code: "person_limit.invalid", params: { field: "endsAt" } }),
    );
  });

  it("accepts that pair, but not equal times, when no changeover is given", () => {
    const night = { ...limit, startsAt: "22:00", endsAt: "05:00" };
    expect(parseLimit(night, null)).toEqual(night);
    expect(() => parseLimit({ ...night, endsAt: "22:00" }, null)).toThrow(
      expect.objectContaining({ code: "person_limit.invalid", params: { field: "endsAt" } }),
    );
  });

  it("accepts one day as both the first and the last", () => {
    const dates = { fromDate: "2027-01-04", untilDate: "2027-01-04" };
    expect(parseLimit({ ...limit, ...dates }, "05:00")).toEqual({ ...limit, ...dates });
  });
});

it.each([
  [null, false],
  ["2027-01-10", false],
  ["2027-01-09", true],
])("a limit until %s is expired on 10 January 2027: %s", (untilDate, expired) => {
  expect(isExpired({ ...limit, untilDate }, "2027-01-10")).toBe(expired);
});
