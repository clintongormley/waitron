import { it, expect } from "vitest";
import { nightMinutes, nightWarning } from "./night-minutes.js";
const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
const night = { startMinute: 1320, endMinute: 360 };
it.each([
  ["15:00", "23:15", 75],
  ["20:00", "22:00", 0],
  ["23:00", "02:00", 180],
  ["05:00", "09:00", 60],
  ["21:00", "07:00", 480],
] as const)("counts %s to %s in the venue's time", (start, end, want) => {
  const startsAt = "2027-01-04T" + start + "+01:00";
  const endsAt = (end < start ? "2027-01-05" : "2027-01-04") + "T" + end + "+01:00";
  expect(nightMinutes({ startsAt, endsAt }, night, clock)).toBe(want);
});
it("counts each night and honours a midnight start", () => {
  const shift = { startsAt: "2027-01-04T20:00Z", endsAt: "2027-01-06T06:00Z" };
  expect(nightMinutes(shift, { startMinute: 0, endMinute: 300 }, clock)).toBe(600);
});
it.each([
  ["2027-03-27T21:00Z", "2027-03-28T04:00Z", 420, 0],
  ["2027-10-30T20:00Z", "2027-10-31T05:00Z", 540, 60],
] as const)("counts real minutes across %s", (startsAt, endsAt, minutes, partial) => {
  expect(nightMinutes({ startsAt, endsAt }, night, clock)).toBe(minutes);
  expect(nightMinutes({ startsAt, endsAt }, { startMinute: 135, endMinute: 165 }, clock)).toBe(
    partial,
  );
});
it("only warns for night work with the switch on", () => {
  const shift = {
    personId: "p",
    shiftId: "s",
    businessDay: "2027-01-04",
    startsAt: "2027-01-04T14:00Z",
    endsAt: "2027-01-04T22:15Z",
  };
  const source = { kind: "profile" as const, name: "Kitchen" };
  const rules = (warn: boolean) => ({
    figures: { night: { ...night, warn } },
    source: () => source,
  });
  expect(nightWarning(shift, rules(false), clock)).toEqual([]);
  expect(nightWarning({ ...shift, endsAt: "2027-01-04T21:00Z" }, rules(true), clock)).toEqual([]);
  expect(nightWarning(shift, rules(true), clock)).toEqual([
    {
      kind: "night",
      ...night,
      personId: "p",
      shiftId: "s",
      businessDay: shift.businessDay,
      minutes: 75,
      source,
    },
  ]);
});
