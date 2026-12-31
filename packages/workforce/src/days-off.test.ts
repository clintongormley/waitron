import { it, expect } from "vitest";
import { NEUTRAL_WORK_RULES, type DaysOffPattern } from "@waitron/country";
import { addDay } from "@waitron/shared";
import { localTimeOccurrences } from "@waitron/venue-service/hours-occurrences";
import { daysOff } from "./days-off.js";

const clock = { timeZone: "Europe/Madrid", dayCutover: "05:00", cutoverChanges: [] };
const monday = "2027-01-04";
const day = (i: number) => addDay(monday, i);
function rules(pattern: DaysOffPattern | null, maxDayMinutes: number | null = 540) {
  return {
    figures: { ...NEUTRAL_WORK_RULES.profileStart, daysOff: pattern, maxDayMinutes },
    source: () => ({ kind: "profile" as const, name: "Floor" }),
  };
}
function work(i: number, start = "11:00", end = "19:00", first = monday) {
  const businessDay = addDay(first, i);
  const at = (time: string) =>
    localTimeOccurrences(
      time < "05:00" ? addDay(businessDay, 1) : businessDay,
      time,
      clock.timeZone,
    )[0]!.toISOString();
  return { businessDay, shiftId: String(i), startsAt: at(start), endsAt: at(end) };
}
function week(pattern: DaysOffPattern | null, off: number[], count = 2) {
  const shifts = Array.from({ length: 7 * count }, (_, i) => work(i)).filter(
    (_, i) => !off.includes(i),
  );
  return daysOff(
    "p",
    shifts,
    Array.from({ length: count }, (_, i) => day(i * 7)),
    clock,
    () => rules(pattern),
    new Map(),
  ).map((b) => b.weekStart);
}
it.each([
  [[5, 6, 12, 13], []],
  [[1, 3, 12, 13], [monday]],
  [[6, 7], [day(7)]],
  [[6, 7, 8], [day(7)]],
  [[5, 6, 7, 8], []],
  [[6, 7, 11, 12], []],
  [[6], [monday, day(7)]],
] as const)("allocates consecutive days only once, free %j", (off, want) => {
  expect(week("two_together", [...off])).toEqual(want);
});
it("can use an unplanned Monday until a shift is added", () => {
  expect(week("two_together", [6], 1)).toEqual([]);
  expect(week("two_together", [6], 2)).toContain(monday);
});
it("keeps a split Friday on Friday and takes the last contracted day's rule", () => {
  const shifts = [0, 1, 2, 3]
    .map((i) => work(i))
    .concat(work(4, "18:00", "23:30"), work(4, "00:30", "02:00"));
  expect(daysOff("p", shifts, [monday], clock, () => rules("two_together"), new Map())).toEqual([]);
  expect(
    daysOff(
      "p",
      shifts,
      [monday],
      clock,
      (d) => (d > day(2) ? null : rules("two_together")),
      new Map(),
    ),
  ).toEqual([]);
});
it("uses the last profile and identifies a personal override", () => {
  const source = { kind: "person" as const, profileName: "Bar", profileFigure: "two_days" };
  const shifts = [0, 2, 4, 5, 6].map((i) => work(i));
  expect(
    daysOff(
      "p",
      shifts,
      [monday],
      clock,
      (d) => (d < day(2) ? rules("two_days") : { ...rules("two_together"), source: () => source }),
      new Map(),
    ),
  ).toEqual([
    { kind: "days_off", weekStart: monday, pattern: "two_together", source, personId: "p" },
  ]);
});
it("accepts separate days, ignores empty weeks and disabled rules", () => {
  expect(week("two_days", [1, 3], 1)).toEqual([]);
  expect(week("two_days", [1], 1)).toEqual([monday]);
  expect(week(null, [])).toEqual([]);
  expect(week("two_days", [0, 1, 2, 3, 4, 5, 6], 1)).toEqual([]);
});
it.each([
  [540, 270],
  [null, 240],
])("uses half of %s or four hours", (max, half) => {
  const shifts = [0, 1, 2, 3, 4, 5].map((i) => work(i));
  const check = (minutes: number) =>
    daysOff(
      "p",
      shifts,
      [monday],
      clock,
      () => rules("day_and_half_day", max),
      new Map(shifts.map((s) => [s.shiftId, s.shiftId === "2" ? minutes : 480])),
    );
  expect(check(half)).toHaveLength(0);
  expect(check(half + 1)).toHaveLength(1);
});
it.each([
  [monday, "11:00", 0],
  [monday, "10:59", 1],
  ["2027-03-22", "11:00", 1],
  ["2027-10-25", "11:00", 0],
] as const)("measures real rest from Saturday at 23 in %s to Monday %s", (first, start, want) => {
  const shifts = [-1, 0, 1, 2, 3, 4, 5]
    .map((i) => work(i, "11:00", "23:00", first))
    .concat(work(7, start, "19:00", first));
  expect(daysOff("p", shifts, [first], clock, () => rules("day_and_half"), new Map())).toHaveLength(
    want,
  );
});
it.each([
  ["10:59", 1],
  ["11:00", 0],
] as const)("needs 72 hours for two weeks until Tuesday %s", (start, want) => {
  const shifts = [-1, 0, 1, 2, 3, 4, 5, 8, 9, 10, 11, 12, 13, 14].map((i) =>
    work(i, i === 8 ? start : "09:00", i === 5 ? "11:00" : "19:00"),
  );
  expect(
    daysOff("p", shifts, [monday, day(7)], clock, () => rules("day_and_half"), new Map()),
  ).toHaveLength(want);
});
it("does not reuse Monday when the pattern changes", () => {
  const shifts = [0, 1, 2, 3, 4, 5, 9, 10, 11, 12, 13].map((i) => work(i));
  expect(
    daysOff(
      "p",
      shifts,
      [monday, day(7)],
      clock,
      (d) => rules(d < day(7) ? "two_together" : "two_days"),
      new Map(),
    ),
  ).toMatchObject([{ weekStart: day(7) }]);
});
it("retains the whole gap when a 72 hour rest starts on Friday", () => {
  const shifts = [-1, 0, 1, 2, 3, 4, 7, 8, 9, 10, 11, 12, 13, 14].map((i) =>
    work(i, "06:00", i === 4 ? "07:00" : "19:00"),
  );
  shifts[6] = work(7, "07:00");
  expect(
    daysOff("p", shifts, [monday, day(7)], clock, () => rules("day_and_half"), new Map()),
  ).toEqual([]);
});
it("counts days outside a contract as free and stops at a final day without a profile", () => {
  const shifts = [0, 1, 2, 3, 4, 5, 6].map((i) => work(i));
  expect(
    daysOff(
      "p",
      shifts,
      [monday],
      clock,
      (d) => (d < day(3) ? null : rules("two_days")),
      new Map(),
    ),
  ).toEqual([]);
  expect(
    daysOff(
      "p",
      shifts,
      [monday],
      clock,
      (d) => (d === day(6) ? { ...rules("two_days"), figures: null } : rules("two_days")),
      new Map(),
    ),
  ).toEqual([]);
});

it.each([-1, 7])("counts the full rest beside an empty week on day %i", (edge) => {
  const shifts = [-1, 0, 1, 2, 3, 4, 5, 6, 7].filter((i) => i !== edge).map((i) => work(i));
  expect(daysOff("p", shifts, [monday], clock, () => rules("day_and_half"), new Map())).toEqual([]);
});
it.each(["two_days", "day_and_half_day"] as const)(
  "keeps a rest taken by %s unavailable to the next week",
  (pattern) => {
    const shifts = [0, 1, 2, 3, 4, 8, 9, 10, 11, 12, 13].map((i) => work(i));
    expect(
      daysOff(
        "p",
        shifts,
        [monday, day(7)],
        clock,
        (d) => rules(d < day(7) ? pattern : "two_together"),
        new Map(shifts.map((s) => [s.shiftId, 480])),
      ),
    ).toMatchObject([{ weekStart: day(7) }]);
  },
);

it("does not count the Monday already taken with Sunday as half a day", () => {
  const shifts = [-1, 0, 1, 2, 3, 4, 5, 7, 9, 10, 11, 12, 13].map((i) =>
    work(i, "11:00", i === 7 ? "15:00" : "23:00"),
  );
  expect(
    daysOff(
      "p",
      shifts,
      [monday, day(7)],
      clock,
      (d) => rules(d < day(7) ? "day_and_half" : "day_and_half_day"),
      new Map(shifts.map((s) => [s.shiftId, s.shiftId === "7" ? 240 : 720])),
    ),
  ).toMatchObject([{ weekStart: day(7) }]);
});
