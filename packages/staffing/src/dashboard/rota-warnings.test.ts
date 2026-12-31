import { afterEach, expect, it } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import { weekStartOf } from "@waitron/workforce/roster-validation";
import { barProfile, rotaWeek, workRules } from "../testing/rota-fixture.js";
import { STAFFING_STRINGS } from "./strings.js";
import {
  anyoneUnderContract,
  breachText,
  candidateWarnings,
  rosterBaseline,
} from "./rota-warnings.js";
const split = {
  allowed: true,
  minPartMinutes: null,
  maxPartMinutes: null,
  minGapMinutes: null,
  maxGapMinutes: null,
};
const onDay = { personId: "ana", businessDay: "2026-12-01", source: barProfile };
const shiftOnDay = { ...onDay, shiftId: "s" };
afterEach(() => setLocale("en"));
function preview(day: string, startsAt: string, endsAt: string) {
  const week = rotaWeek(weekStartOf(day));
  week.shifts = [];
  const slot = {
    ...week.days[4]!.areas[0]!.match.slots[0]!.slot,
    businessDay: day,
    startsAt,
    endsAt,
  };
  return { week, slot };
}
it("omits a nonexistent candidate time but previews a real time on the same clock-change day", () => {
  const rules = workRules({ maxDayMinutes: 30 });
  const missing = preview("2026-03-28", "02:00", "04:00");
  expect(candidateWarnings(missing.week, missing.slot, "ana", rules)).toEqual([]);
  const real = preview("2026-03-28", "03:00", "04:00");
  expect(candidateWarnings(real.week, real.slot, "ana", rules)).toEqual([
    {
      kind: "exceeds_daily_max",
      personId: "ana",
      businessDay: "2026-03-28",
      plannedMinutes: 60,
      maxMinutes: 30,
      source: barProfile,
    },
  ]);
  const missingEnd = preview("2026-03-28", "01:00", "02:00");
  expect(candidateWarnings(missingEnd.week, missingEnd.slot, "ana", rules)).toEqual([]);
});
it("uses the earlier repeated start, still in its business day, and the following date for an end at the changeover", () => {
  const { week, slot } = preview("2026-10-24", "02:30", "04:00");
  week.shifts = [
    {
      ...rotaWeek().shifts[0]!,
      shiftId: "late",
      businessDay: "2026-10-24",
      startsAt: "2026-10-24T14:00:00Z",
      endsAt: "2026-10-24T21:30:00Z",
      startsOffsetMinutes: 120,
      endsOffsetMinutes: 120,
    },
  ];
  const rules = workRules({ minRestMinutes: 720, split: { ...split, minGapMinutes: 240 } });
  expect(candidateWarnings(week, slot, "ana", rules)).toEqual([
    {
      kind: "split_gap_too_short",
      personId: "ana",
      businessDay: "2026-10-24",
      shiftId: "candidate",
      gapMinutes: 180,
      requiredMinutes: 240,
      source: barProfile,
    },
  ]);
  const overnight = preview("2026-12-01", "09:00", "06:00");
  expect(candidateWarnings(overnight.week, overnight.slot, "ana", workRules())).toContainEqual({
    kind: "exceeds_daily_max",
    personId: "ana",
    businessDay: "2026-12-01",
    plannedMinutes: 1260,
    maxMinutes: 540,
    source: barProfile,
  });
});
it("does not repeat unchanged warnings on other shifts or people", () => {
  const { week, slot } = preview("2026-12-04", "09:00", "12:00");
  week.shifts = [
    { ...rotaWeek().shifts[0]!, startsAt: "2026-12-01T08:00:00Z", endsAt: "2026-12-01T16:00:00Z" },
  ];
  const rules = workRules({ maxDayMinutes: 420 });
  expect(rosterBaseline(week, rules).size).toBe(1);
  expect(candidateWarnings(week, slot, "ana", rules)).toEqual([]);
  expect(candidateWarnings(week, slot, "ana", null)).toEqual([]);
});
it.each([
  ["joins the second part", "15:00", "16:00", 0],
  ["joins the two parts", "10:00", "16:00", 0],
  ["is a third part between them", "12:00", "13:00", 1],
  ["is a third part before them", "06:00", "07:00", 1],
  ["is a third part after them", "20:00", "21:00", 1],
])("counts split shifts not allowed when a slot %s", (_name, startsAt, endsAt, added) => {
  const { week, slot } = preview("2026-12-04", startsAt, endsAt);
  const work = { ...rotaWeek().shifts[0]!, businessDay: "2026-12-04" };
  week.shifts = [
    {
      ...work,
      shiftId: "morning",
      startsAt: "2026-12-04T07:00:00Z",
      endsAt: "2026-12-04T09:00:00Z",
    },
    {
      ...work,
      shiftId: "afternoon",
      startsAt: "2026-12-04T15:00:00Z",
      endsAt: "2026-12-04T17:00:00Z",
    },
  ];
  const rules = workRules({ split: { ...split, allowed: false } });
  expect(rosterBaseline(week, rules).size).toBe(1);
  expect(candidateWarnings(week, slot, "ana", rules).map(({ kind }) => kind)).toEqual(
    Array(added).fill("split_not_allowed"),
  );
});
it("warns of a first split not allowed on another day than the one already split", () => {
  const { week, slot } = preview("2026-12-02", "18:00", "19:00");
  const at = (day: string, from: string, to: string) => ({
    ...rotaWeek().shifts[0]!,
    shiftId: `${day}-${from}`,
    businessDay: day,
    startsAt: `${day}T${from}:00Z`,
    endsAt: `${day}T${to}:00Z`,
  });
  week.shifts = [
    at("2026-12-04", "08:00", "10:00"),
    at("2026-12-04", "15:00", "17:00"),
    at("2026-12-02", "08:00", "10:00"),
  ];
  const rules = workRules({ split: { ...split, allowed: false } });
  expect(candidateWarnings(week, slot, "ana", rules)).toMatchObject([
    { kind: "split_not_allowed", businessDay: "2026-12-02" },
  ]);
});
it("warns of one more shift than the contract asks for, and of nothing without a contract", () => {
  const { week, slot } = preview("2026-12-04", "09:00", "17:00");
  week.shifts = [rotaWeek().shifts[0]!];
  expect(candidateWarnings(week, slot, "ana", workRules(null, { ana: 480 }))).toEqual([
    {
      kind: "exceeds_weekly_max",
      personId: "ana",
      weekStart: "2026-11-30",
      plannedMinutes: 960,
      maxMinutes: 480,
      source: { kind: "contract" },
    },
  ]);
  expect(candidateWarnings(week, slot, "ana", workRules(null, { marc: 480 }))).toEqual([]);
});
it("finds a contract only of somebody with a shift, on a day of that week", () => {
  const week = rotaWeek();
  week.shifts = [week.shifts[0]!];
  const dated = (startDate: string, endDate: string | null) => {
    const rules = workRules(null, { ana: 480 });
    Object.assign(rules.contracts[0]!, { startDate, endDate });
    return anyoneUnderContract(week, rules);
  };
  expect(anyoneUnderContract(week, workRules(null, { ana: 0 }))).toBe(true);
  expect(anyoneUnderContract(week, workRules(null, { marc: 480 }))).toBe(false);
  expect(anyoneUnderContract({ ...week, shifts: [] }, workRules())).toBe(false);
  expect(dated("2020-01-01", "2026-11-30")).toBe(true);
  expect(dated("2020-01-01", "2026-11-29")).toBe(false);
  expect(dated("2026-12-06", null)).toBe(true);
  expect(dated("2026-12-07", null)).toBe(false);
});
it("localizes warning facts and preserves their numeric values in Spanish", () => {
  setLocale("es");
  expect(
    breachText({
      kind: "rest_too_short",
      ...shiftOnDay,
      previousShiftId: "p",
      restMinutes: 540,
      requiredMinutes: 720,
    }),
  ).toBe(
    STAFFING_STRINGS.es["staffing.breach.rest_too_short"]
      .replace("{restMinutes}", "9")
      .replace("{requiredMinutes}", "12"),
  );
});

it.each([
  [1714, "28.57"],
  [1710, "28.5"],
  [1680, "28"],
  [1725, "28.75"],
])("gives a limit of %i minutes as %s hours", (maxMinutes, hours) => {
  expect(
    breachText({
      kind: "exceeds_weekly_max",
      personId: "ana",
      weekStart: "2026-11-30",
      plannedMinutes: 2470,
      maxMinutes,
      source: { kind: "contract" },
    }),
  ).toBe(`41.17 h planned; weekly maximum ${hours} h`);
});

it("names a gap that is too long and a second part not allowed, in English and Spanish", () => {
  const words = () => [
    breachText({ kind: "split_gap_too_long", ...shiftOnDay, gapMinutes: 300, maxMinutes: 240 }),
    breachText({ kind: "split_not_allowed", ...shiftOnDay }),
  ];
  const english = ["Split gap 300 min; maximum 240 min", "Split shift not allowed"];
  expect(words()).toEqual(english);
  setLocale("es");
  const { es } = STAFFING_STRINGS;
  const spanish = [
    es["staffing.breach.split_gap_too_long"]
      .replace("{gapMinutes}", "300")
      .replace("{maxMinutes}", "240"),
    es["staffing.breach.split_not_allowed"],
  ];
  expect(spanish).not.toEqual(english);
  expect(words()).toEqual(spanish);
});
it.each(["en", "es", "eu", "gl", "ca", "ca-valencia"] as const)(
  "dates a day's warning by its business day in %s",
  (language) => {
    setLocale(language);
    expect(
      breachText({ kind: "exceeds_daily_max", ...onDay, plannedMinutes: 600, maxMinutes: 540 }),
    ).toMatch(/^2026-12-01: 10 h /);
  },
);
it.each(["en", "es"] as const)("uses whole minutes for each split warning in %s", (language) => {
  setLocale(language);
  expect(
    breachText({
      kind: "split_gap_too_short",
      ...shiftOnDay,
      gapMinutes: 89,
      requiredMinutes: 90,
    }),
  ).toContain("89 min");
  for (const [kind, plannedMinutes] of [
    ["split_segment_too_short", 179],
    ["split_segment_too_long", 301],
  ] as const)
    expect(breachText({ kind, ...shiftOnDay, plannedMinutes, limitMinutes: 180 })).toContain(
      `${plannedMinutes} min`,
    );
});
it.each(["en", "es"] as const)(
  "describes overlapping shifts without a negative pause in %s",
  (language) => {
    setLocale(language);
    expect(
      breachText({
        kind: "split_gap_too_short",
        ...shiftOnDay,
        gapMinutes: -10,
        requiredMinutes: 90,
      }),
    ).toBe(
      STAFFING_STRINGS[language]["staffing.breach.split_gap_overlap"]
        .replace("{overlapMinutes}", "10")
        .replace("{requiredMinutes}", "90"),
    );
  },
);
