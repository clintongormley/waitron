import { expect, it } from "vitest";
import type { PersonLimit } from "./person-limits.js";
import { limitBreaches } from "./limit-checks.js";

const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
const tuesday: PersonLimit = {
  id: "one",
  personId: "staff",
  kind: "cannot",
  weekdays: [2],
  startsAt: null,
  endsAt: null,
  fromDate: null,
  untilDate: null,
};
const evening = { ...tuesday, id: "evening", startsAt: "19:00", endsAt: "00:00" };
function check(start: string, end: string, ...limits: PersonLimit[]) {
  return limitBreaches(
    {
      shiftId: "shift",
      personId: "staff",
      startsAt: start,
      endsAt: end,
    },
    limits,
    clock,
  );
}
function january(day: number, start: string, end: string, ...limits: PersonLimit[]) {
  const at = (date: number, time: string) =>
    `2027-01-${String(date).padStart(2, "0")}T${time}:00+01:00`;
  return check(at(day, start), at(day + Number(end < start), end), ...limits);
}

it("checks the business day without a profile or contract and only for this person", () => {
  expect(january(4, "20:00", "02:00", tuesday)).toEqual([]);
  expect(january(5, "12:00", "14:00", tuesday, { ...tuesday, personId: "other" })).toEqual([
    {
      kind: "limit",
      source: { kind: "limit" },
      businessDay: "2027-01-05",
      personId: "staff",
      shiftId: "shift",
      preference: false,
      limits: [tuesday],
    },
  ]);
  expect(january(6, "00:30", "02:00", tuesday)).toHaveLength(1);
  expect(january(5, "04:00", "05:00", tuesday)).toEqual([]);
  expect(january(5, "04:00", "06:00", tuesday)).toHaveLength(1);
  expect(january(5, "20:00", "07:00", { ...tuesday, weekdays: [2, 3] })).toHaveLength(1);
});

it("warns for overlap but not touching either end, including midnight", () => {
  expect(january(5, "16:00", "19:00", evening)).toEqual([]);
  expect(january(5, "16:00", "19:15", evening, tuesday)).toHaveLength(2);
  expect(january(6, "00:00", "02:00", evening)).toEqual([]);
});

const mornings: PersonLimit = {
  ...tuesday,
  kind: "works_only",
  weekdays: [1, 2, 3, 4],
  startsAt: "09:00",
  endsAt: "14:00",
};
const friday: PersonLimit = { ...evening, kind: "works_only", weekdays: [5], id: "two" };
it.each([
  [4, "09:00", "14:00", false],
  [8, "19:00", "00:00", false],
  [4, "09:00", "14:15", true],
  [8, "12:00", "16:00", true],
  [9, "09:00", "14:00", true],
] as const)("checks all permitted hours on January %i from %s to %s", (day, start, end, warn) => {
  expect(january(day, start, end, mornings, friday).map((b) => b.limits)).toEqual(
    warn ? [[mornings, friday]] : [],
  );
});

it("combines adjacent permitted times in either order but keeps a gap", () => {
  const afternoon = { ...mornings, id: "two", startsAt: "14:00", endsAt: "18:00" };
  expect(january(4, "10:00", "17:00", afternoon, mornings)).toEqual([]);
  expect(january(4, "10:00", "17:00", mornings, { ...afternoon, startsAt: "14:15" })).toHaveLength(
    1,
  );
  expect(january(11, "16:00", "17:00", { ...mornings, untilDate: "2027-01-10" })).toEqual([]);
});

it("distinguishes days off, positive whole days and preferred hours", () => {
  const saturday: PersonLimit = { ...tuesday, kind: "prefers", weekdays: [6] };
  expect(
    january(10, "09:00", "14:00", { ...tuesday, kind: "prefers_not", weekdays: [0] }),
  ).toMatchObject([{ preference: true }]);
  expect(january(9, "19:00", "22:00", saturday)).toEqual([]);
  const preferred = { ...saturday, startsAt: "09:00", endsAt: "14:00" };
  expect(january(9, "19:00", "22:00", preferred)).toMatchObject([{ preference: true }]);
  expect(january(8, "19:00", "22:00", preferred)).toEqual([]);
  expect(january(9, "09:00", "14:00", preferred)).toEqual([]);
});

it("uses the week being read, including both date bounds", () => {
  const week = { ...evening, weekdays: [2, 3], fromDate: "2027-01-04", untilDate: "2027-01-10" };
  expect(check("2026-12-29T19:00+01:00", "2026-12-29T20:00+01:00", week)).toEqual([]);
  for (const day of [5, 6]) expect(january(day, "19:00", "20:00", week)).toHaveLength(1);
  expect(january(12, "19:00", "20:00", week)).toEqual([]);
  for (const day of [4, 10])
    expect(january(day, "19:00", "20:00", { ...week, weekdays: [0, 1] })).toHaveLength(1);
});

it.each([
  ["03-28", "+01:00", "+02:00"],
  ["10-31", "+02:00", "+01:00"],
])("uses wall times on the night before %s", (date, before, after) => {
  const night = { ...evening, weekdays: [6], startsAt: "00:00", endsAt: "04:00" };
  const at = (time: string, offset: string) => `2027-${date}T${time}${offset}`;
  expect(check(at("04:00", after), at("05:00", after), night)).toEqual([]);
  expect(check(at("00:00", before), at("00:30", before), night)).toHaveLength(1);
  const repeated = { ...night, startsAt: "02:15", endsAt: "02:45" };
  expect(check(at("01:00", before), at("03:30", after), repeated)).toHaveLength(
    date === "03-28" ? 0 : 1,
  );
});

it("clips a night at a changed business day boundary", () => {
  const night = { ...evening, endsAt: "04:00" };
  const shift = {
    personId: "staff",
    shiftId: "shift",
    startsAt: "2027-01-06T02:30+01:00",
    endsAt: "2027-01-06T04:30+01:00",
  };
  const earlier = {
    ...clock,
    cutoverChanges: [{ effectiveBusinessDay: "2027-01-05", dayCutover: "03:00" }],
  };
  expect(limitBreaches(shift, [night], earlier)).toMatchObject([{ businessDay: "2027-01-05" }]);
  expect(limitBreaches({ ...shift, startsAt: "2027-01-06T03:00+01:00" }, [night], earlier)).toEqual(
    [],
  );
});

it("checks each occurrence of a repeated hour without extending the limit between them", () => {
  const night = { ...evening, weekdays: [6], startsAt: "02:15", endsAt: "02:45" };
  for (const zone of ["+02:00", "+01:00"]) {
    expect(check("2027-10-31T02:20" + zone, "2027-10-31T02:30" + zone, night)).toHaveLength(1);
  }
  expect(check("2027-10-31T02:50+02:00", "2027-10-31T02:30+01:00", night)).toHaveLength(1);
  expect(check("2027-10-31T02:45+02:00", "2027-10-31T02:15+01:00", night)).toEqual([]);
});

it("combines preferred windows for the day, leaving other days out of the warning", () => {
  const first: PersonLimit = { ...mornings, kind: "prefers" };
  const second = { ...first, id: "later", startsAt: "14:00", endsAt: "16:00" };
  const other = { ...first, id: "other", weekdays: [0] };
  expect(january(4, "10:00", "16:00", first, second, other)).toEqual([]);
  expect(january(4, "10:00", "16:15", first, second, other)).toMatchObject([
    { limits: [first, second], preference: true },
  ]);
});
