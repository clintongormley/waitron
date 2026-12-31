import { it, expect } from "vitest";
import { businessDayAt } from "@waitron/shared";
import { contractDates } from "./contract-dates.js";
const first = { personId: "p", startDate: "2027-01-04", endDate: "2027-01-08" };
const next = { personId: "p", startDate: "2027-01-11", endDate: null };
const check = (businessDay: string, personId = "p") =>
  contractDates({ businessDay, personId, shiftId: "s" }, [next, first]);
it("includes both ends of a contract, even after midnight", () => {
  expect(check(first.startDate)).toEqual([]);
  const day = businessDayAt(
    { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] },
    new Date("2027-01-09T00:30+01:00"),
  );
  expect(check(day)).toEqual([]);
  expect(check("2027-01-12")).toEqual([]);
});
it("names the first start or the previous end without needing a profile", () => {
  expect(check("2027-01-03")).toEqual([
    {
      kind: "outside_contract",
      source: { kind: "contract" },
      shiftId: "s",
      personId: "p",
      businessDay: "2027-01-03",
      startsOn: first.startDate,
    },
  ]);
  expect(check("2027-01-09")).toMatchObject([{ endedOn: first.endDate }]);
  expect(check("2027-01-09", "other")).toEqual([]);
});

it("names the most recent end when both contracts have ended", () => {
  expect(
    contractDates({ businessDay: "2027-01-20", personId: "p", shiftId: "s" }, [
      first,
      { ...next, endDate: "2027-01-18" },
    ]),
  ).toMatchObject([{ endedOn: "2027-01-18" }]);
});
