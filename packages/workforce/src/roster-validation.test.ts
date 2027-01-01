import { NEUTRAL_WORK_RULES } from "@waitron/country";
import type { RuleFigures } from "@waitron/country";
import { getCountryPack } from "@waitron/country-packs";
import { businessDayAt } from "@waitron/shared";
import { describe, expect, it } from "vitest";
import {
  validateRoster,
  weekStartOf,
  type PlannedShift,
  type RosterBreach,
} from "./roster-validation.js";
import type { WorkRulesData } from "./work-rules.js";

const country = getCountryPack("ES")!.work!;
const OFF = NEUTRAL_WORK_RULES.profileStart;
const BAR = { kind: "profile", name: "Bar" };
const MON = "2026-01-05";

type Contract = WorkRulesData["contracts"][number];
type Terms = Contract["terms"][number];

const terms = (more: Partial<Terms> = {}): Terms => ({
  id: "terms",
  startsOn: "2025-01-01",
  fullTime: true,
  minutesPerWeek: 2400,
  profileId: "bar",
  differences: {},
  ...more,
});
const contract = (personId: string, more: Partial<Contract> = {}): Contract => ({
  personId,
  employmentId: `job-${personId}`,
  startDate: "2025-01-01",
  endDate: null,
  terms: [terms()],
  ...more,
});
/** The profile "Bar" has every rule off but `figures`; p1 and p2 are on it unless told otherwise. */
const rules = (
  figures: Partial<RuleFigures> = {},
  contracts: Contract[] = [contract("p1"), contract("p2")],
  later: { startsOn: string; figures: Partial<RuleFigures> }[] = [],
): WorkRulesData => ({
  profiles: [
    {
      id: "bar",
      name: "Bar",
      versions: [
        { startsOn: "2025-01-01", figures: { ...OFF, ...figures } },
        ...later.map((version) => ({ ...version, figures: { ...OFF, ...version.figures } })),
      ],
    },
  ],
  contracts,
  limits: [],
  breakRule: { ...country.breakRule, counts: true },
});
const split = (limits: Partial<RuleFigures["split"]>) => ({ split: { ...OFF.split, ...limits } });

let seq = 0;

/** Offsets default to 0 and the business day to the date in `startsAt`. */
function shift(
  personId: string,
  startsAt: string,
  endsAt: string,
  more: Partial<PlannedShift> = {},
): PlannedShift {
  seq += 1;
  return {
    shiftId: `s${seq}`,
    personId,
    businessDay: startsAt.slice(0, 10),
    startsAt,
    startsOffsetMinutes: 0,
    endsAt,
    endsOffsetMinutes: 0,
    ...more,
  };
}

/** One shift of `minutes`, from 08:00 plus `from` minutes. */
function part(
  shiftId: string,
  from: number,
  minutes: number,
  { personId = "p1", day = MON }: { personId?: string; day?: string } = {},
): PlannedShift {
  const at = (offset: number) =>
    new Date(Date.parse(`${day}T08:00:00Z`) + offset * 60_000).toISOString();
  return shift(personId, at(from), at(from + minutes), { shiftId, businessDay: day });
}

/** One 08:00 shift of `minutes` per given day. */
const daysOf = (personId: string, dates: string[], minutes: number): PlannedShift[] =>
  dates.map((day) => part(`${personId}-${day}`, 0, minutes, { personId, day }));

/** `total` minutes in the week of `MON`: eight hours a day from Monday, the rest on the last day. */
function weekOf(total: number, personId = "p1"): PlannedShift[] {
  const shifts: PlannedShift[] = [];
  for (let left = total, day = 5; left > 0; left -= 480, day += 1) {
    const date = `2026-01-${String(day).padStart(2, "0")}`;
    shifts.push(...daysOf(personId, [date], Math.min(left, 480)));
  }
  return shifts;
}

/** Asks for every week that has a shift, unless told which. */
const check = (
  shifts: PlannedShift[],
  data: WorkRulesData,
  weeks = [...new Set(shifts.map((s) => weekStartOf(s.businessDay)))],
): RosterBreach[] =>
  validateRoster(shifts, {
    data,
    weeks,
    clock: { timeZone: "UTC", dayCutover: "00:00", cutoverChanges: [] },
  });

describe("validateRoster — every check", () => {
  /** `broken` is one minute past `limit`, `kept` one minute inside it. */
  interface Check {
    figures: Partial<RuleFigures>;
    limit: number;
    kept: number;
    broken: number;
    shifts(measured: number, personId: string): PlannedShift[];
    breach: Record<string, unknown>;
  }
  const named = (personId: string) => (id: string, from: number, minutes: number) =>
    part(`${personId}-${id}`, from, minutes, { personId });
  const twoParts = (first: number, gap: number, second: number, personId: string) => [
    named(personId)("a", 0, first),
    named(personId)("b", first + gap, second),
  ];
  const checks: Record<string, Check> = {
    "shortest rest": {
      figures: { minRestMinutes: 720 },
      limit: 720,
      kept: 721,
      broken: 719,
      shifts: (rest, personId) => [
        named(personId)("a", 0, 480),
        { ...named(personId)("b", 480 + rest, 480), businessDay: "2026-01-06" },
      ],
      breach: {
        kind: "rest_too_short",
        previousShiftId: "p1-a",
        shiftId: "p1-b",
        businessDay: "2026-01-06",
        startsAt: "2026-01-06T03:59:00.000Z",
        startsOffsetMinutes: 0,
        restMinutes: 719,
        requiredMinutes: 720,
      },
    },
    "longest day": {
      figures: { maxDayMinutes: 540 },
      limit: 540,
      kept: 539,
      broken: 541,
      shifts: (minutes, personId) => daysOf(personId, [MON], minutes),
      breach: {
        kind: "exceeds_daily_max",
        businessDay: MON,
        plannedMinutes: 541,
        maxMinutes: 540,
      },
    },
    "longest week": {
      figures: { maxWeekMinutes: 1200 },
      limit: 1200,
      kept: 1199,
      broken: 1201,
      shifts: weekOf,
      breach: {
        kind: "exceeds_weekly_max",
        weekStart: MON,
        plannedMinutes: 1201,
        maxMinutes: 1200,
      },
    },
    "shortest part": {
      figures: split({ minPartMinutes: 180 }),
      limit: 180,
      kept: 181,
      broken: 179,
      shifts: (minutes, personId) => twoParts(minutes, 90, 200, personId),
      breach: {
        kind: "split_segment_too_short",
        shiftId: "p1-a",
        businessDay: MON,
        plannedMinutes: 179,
        limitMinutes: 180,
      },
    },
    "longest part": {
      figures: split({ maxPartMinutes: 300 }),
      limit: 300,
      kept: 299,
      broken: 301,
      shifts: (minutes, personId) => twoParts(200, 90, minutes, personId),
      breach: {
        kind: "split_segment_too_long",
        shiftId: "p1-b",
        businessDay: MON,
        plannedMinutes: 301,
        limitMinutes: 300,
      },
    },
    "shortest gap": {
      figures: split({ minGapMinutes: 90 }),
      limit: 90,
      kept: 91,
      broken: 89,
      shifts: (gap, personId) => twoParts(180, gap, 180, personId),
      breach: {
        kind: "split_gap_too_short",
        shiftId: "p1-b",
        businessDay: MON,
        gapMinutes: 89,
        requiredMinutes: 90,
      },
    },
    "longest gap": {
      figures: split({ maxGapMinutes: 240 }),
      limit: 240,
      kept: 239,
      broken: 241,
      shifts: (gap, personId) => twoParts(180, gap, 180, personId),
      breach: {
        kind: "split_gap_too_long",
        shiftId: "p1-b",
        businessDay: MON,
        gapMinutes: 241,
        maxMinutes: 240,
      },
    },
  };

  describe.each(Object.entries(checks))("%s", (_name, { figures, limit, kept, broken, ...of }) => {
    const breach = { ...of.breach, personId: "p1", source: BAR };

    it("is quiet inside the limit and exactly at it, and warns one minute past it", () => {
      expect(check(of.shifts(kept, "p1"), rules(figures))).toEqual([]);
      expect(check(of.shifts(limit, "p1"), rules(figures))).toEqual([]);
      expect(check(of.shifts(broken, "p1"), rules(figures))).toEqual([breach]);
    });

    it("is not made when the rule is off, without a profile or without a contract", () => {
      const shifts = of.shifts(broken, "p1");
      const noProfile = contract("p1", { terms: [terms({ profileId: null })] });
      expect(check(shifts, rules())).toEqual([]);
      expect(check(shifts, rules(figures, [noProfile]))).toEqual([]);
      expect(check(shifts, rules(figures, [contract("p2")]))).toEqual([]);
    });

    it("warns about one person only when the rule is theirs", () => {
      const own = contract("p1", { terms: [terms({ differences: figures })] });
      const shifts = [...of.shifts(broken, "p1"), ...of.shifts(broken, "p2")];
      const [key] = Object.keys(figures) as (keyof RuleFigures)[];
      const source = { kind: "person", profileFigure: OFF[key!], profileName: "Bar" };
      expect(check(shifts, rules({}, [own, contract("p2")]))).toEqual([{ ...breach, source }]);
    });

    it("leaves out one person when it is off for them", () => {
      const own = contract("p2", { terms: [terms({ differences: OFF })] });
      const shifts = [...of.shifts(broken, "p1"), ...of.shifts(broken, "p2")];
      expect(check(shifts, rules(figures, [contract("p1"), own]))).toEqual([breach]);
    });
  });

  it("finds nothing in one ordinary day under a new Spanish profile", () => {
    expect(check([part("a", 0, 300)], rules(country.profileStart))).toEqual([]);
  });

  it("collects breaches of several kinds from one roster", () => {
    const shifts = [
      shift("p1", "2026-01-05T04:00:00Z", "2026-01-05T19:00:00Z"),
      shift("p1", "2026-01-06T03:00:00Z", "2026-01-06T08:00:00Z"),
    ];
    const data = rules({ ...country.profileStart, maxWeekMinutes: 600 });
    expect(check(shifts, data).map((b) => b.kind)).toEqual([
      "rest_too_short",
      "exceeds_daily_max",
      "exceeds_weekly_max",
    ]);
  });

  it("returns only the breaches of the weeks asked for", () => {
    const shifts = ["2026-01-05", "2026-01-12", "2026-01-19"].flatMap((day) => [
      part(`${day}-a`, 0, 100, { day }),
      part(`${day}-b`, 110, 100, { day }),
    ]);
    const data = rules({
      maxDayMinutes: 60,
      maxWeekMinutes: 60,
      ...split({ minGapMinutes: 90, minPartMinutes: 120 }),
    });
    const found = (weeks: string[]) =>
      check(shifts, data, weeks).map((b) =>
        "businessDay" in b ? [b.kind, b.businessDay] : [b.kind, b.weekStart],
      );
    const of = (day: string) => [
      ["exceeds_daily_max", day],
      ["exceeds_weekly_max", day],
      ["split_gap_too_short", day],
      ["split_segment_too_short", day],
      ["split_segment_too_short", day],
    ];
    expect(found(["2026-01-12"])).toEqual(of("2026-01-12"));
    expect(found(["2026-01-05", "2026-01-19"])).toHaveLength(10);
    expect(found(["2026-01-26"])).toEqual([]);
  });

  it("returns a short rest when either of its days is in a week asked for", () => {
    const shifts = [
      shift("p1", "2026-01-11T15:00:00Z", "2026-01-11T23:00:00Z", { shiftId: "sunday" }),
      shift("p1", "2026-01-12T06:00:00Z", "2026-01-12T10:00:00Z", { shiftId: "monday" }),
    ];
    const found = (week: string) => check(shifts, rules({ minRestMinutes: 720 }), [week]);
    const breach = {
      kind: "rest_too_short",
      personId: "p1",
      previousShiftId: "sunday",
      shiftId: "monday",
      businessDay: "2026-01-12",
      startsAt: "2026-01-12T06:00:00Z",
      startsOffsetMinutes: 0,
      restMinutes: 420,
      requiredMinutes: 720,
      source: BAR,
    };
    expect(found("2026-01-05")).toEqual([breach]);
    expect(found("2026-01-12")).toEqual([breach]);
    expect(found("2025-12-29")).toEqual([]);
    expect(found("2026-01-19")).toEqual([]);
  });
});

describe("validateRoster — rest between working days", () => {
  const data = rules({ minRestMinutes: 720 });

  it("measures rest per person — one person's shifts never pair against another's", () => {
    const shifts = [
      shift("p1", "2026-01-05T09:00:00Z", "2026-01-05T17:00:00Z"),
      shift("p2", "2026-01-06T00:00:00Z", "2026-01-06T08:00:00Z"),
    ];
    expect(check(shifts, data)).toEqual([]);
    const same = shifts.map((s) => ({ ...s, personId: "p1" }));
    expect(check(same, data)).toMatchObject([{ kind: "rest_too_short", source: BAR }]);
  });

  it("does not flag a same-day split shift", () => {
    // A split shift is one working day: the rest is between days, never the gap inside one.
    const shifts = [
      shift("p1", "2026-01-05T12:00:00Z", "2026-01-05T16:00:00Z"),
      shift("p1", "2026-01-05T20:00:00Z", "2026-01-06T00:00:00Z"),
    ];
    expect(check(shifts, data)).toEqual([]);
  });

  it.each([
    ["in order", "2026-01-05T20:00:00Z"],
    ["inside a longer shift", "2026-01-05T11:00:00Z"],
  ])("measures from the last end of one day to the first start of the next: %s", (_name, at) => {
    const shifts = [
      shift("p1", "2026-01-05T12:00:00Z", "2026-01-05T16:00:00Z", { shiftId: "d-early" }),
      shift("p1", at, "2026-01-06T00:00:00Z", { shiftId: "d-late" }),
      shift("p1", "2026-01-06T11:30:00Z", "2026-01-06T12:00:00Z", { shiftId: "later" }),
      shift("p1", "2026-01-06T06:00:00Z", "2026-01-06T10:00:00Z", { shiftId: "next" }),
    ];
    expect(check(shifts, data)).toEqual([
      {
        kind: "rest_too_short",
        personId: "p1",
        previousShiftId: "d-late",
        shiftId: "next",
        businessDay: "2026-01-06",
        startsAt: "2026-01-06T06:00:00Z",
        startsOffsetMinutes: 0,
        restMinutes: 360,
        requiredMinutes: 720,
        source: BAR,
      },
    ]);
  });

  it("uses the figures of the later day", () => {
    const shifts = daysOf("p1", ["2026-01-05", "2026-01-06", "2026-01-07"], 780); // 11 h between
    const later = [{ startsOn: "2026-01-06", figures: { minRestMinutes: 720 } }];
    const changed = rules({}, undefined, [
      ...later,
      { startsOn: "2026-01-07", figures: { minRestMinutes: 600 } },
    ]);
    expect(check(shifts, changed)).toMatchObject([
      { shiftId: "p1-2026-01-06", businessDay: "2026-01-06", requiredMinutes: 720, source: BAR },
    ]);
  });
});

describe("validateRoster — business days", () => {
  const clock = { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] };
  const placed = (startsAt: string, endsAt: string, shiftId: string) =>
    shift("p1", startsAt, endsAt, {
      shiftId,
      businessDay: businessDayAt(clock, new Date(startsAt)),
    });
  /** 18:00–23:30 and 00:30–02:00 in Madrid, in winter. */
  const evening = (day: string, next: string) => [
    placed(`${day}T17:00:00Z`, `${day}T22:30:00Z`, "evening"),
    placed(`${day}T23:30:00Z`, `${next}T01:00:00Z`, "after midnight"),
  ];

  it("takes Friday 18:00–23:30 and 00:30–02:00 as one day, with no short rest", () => {
    const shifts = evening("2026-01-09", "2026-01-10");
    const data = rules({
      minRestMinutes: 720,
      maxDayMinutes: 400,
      ...split({ minGapMinutes: 90 }),
    });
    const friday = { personId: "p1", businessDay: "2026-01-09", source: BAR };
    expect(check(shifts, data)).toEqual([
      { ...friday, kind: "exceeds_daily_max", plannedMinutes: 420, maxMinutes: 400 },
      {
        ...friday,
        kind: "split_gap_too_short",
        shiftId: "after midnight",
        gapMinutes: 60,
        requiredMinutes: 90,
      },
    ]);
  });

  it("counts Sunday's work after midnight in Sunday's week", () => {
    const shifts = evening("2026-01-11", "2026-01-12");
    expect(check(shifts, rules({ maxWeekMinutes: 400 }))).toMatchObject([
      { weekStart: MON, plannedMinutes: 420, source: BAR },
    ]);
  });

  it("adds up the day it is given, not the date of the instant", () => {
    const shifts = [
      shift("p1", "2026-01-05T23:30:00Z", "2026-01-06T04:30:00Z", { businessDay: "2026-01-06" }),
      shift("p1", "2026-01-06T10:00:00Z", "2026-01-06T15:00:00Z"),
    ];
    expect(check(shifts, rules({ maxDayMinutes: 540 }))).toMatchObject([
      { businessDay: "2026-01-06", plannedMinutes: 600, source: BAR },
    ]);
  });

  it.each([
    // Saturday 23:00 to Sunday 09:00 on the clock.
    ["forward", "2027-03-27T14:00:00Z", "2027-03-27T22:00:00Z", "2027-03-28T07:00:00Z", 540],
    ["back", "2027-10-30T13:00:00Z", "2027-10-30T21:00:00Z", "2027-10-31T08:00:00Z", 660],
  ])("measures the real rest when the clocks go %s", (_name, from, to, next, restMinutes) => {
    const end = new Date(Date.parse(next) + 14_400_000).toISOString();
    const shifts = [placed(from, to, "saturday"), placed(next, end, "sunday")];
    const sunday = next.slice(0, 10);
    const breach = { shiftId: "sunday", businessDay: sunday, restMinutes, source: BAR };
    expect(check(shifts, rules({ minRestMinutes: restMinutes }))).toEqual([]);
    expect(check(shifts, rules({ minRestMinutes: restMinutes + 1 }))).toMatchObject([breach]);
  });
});

describe("validateRoster — the longest day", () => {
  it("sums a split shift before comparing", () => {
    const shifts = [part("a", 0, 300), part("b", 480, 300)];
    expect(check(shifts, rules({ maxDayMinutes: 540 }))).toMatchObject([
      { businessDay: MON, plannedMinutes: 600, maxMinutes: 540, source: BAR },
    ]);
  });

  it("uses the figures of its own day", () => {
    const later = [{ startsOn: "2026-01-08", figures: { maxDayMinutes: 480 } }];
    const shifts = daysOf("p1", ["2026-01-07", "2026-01-08"], 500);
    expect(check(shifts, rules({ maxDayMinutes: 540 }, undefined, later))).toMatchObject([
      { businessDay: "2026-01-08", maxMinutes: 480, source: BAR },
    ]);
  });
});

describe("validateRoster — the longest week", () => {
  const CONTRACT = { kind: "contract" };
  const hours = (minutesPerWeek: number, more: Partial<Terms> = {}) => [
    contract("p1", { terms: [terms({ minutesPerWeek, ...more })] }),
  ];
  const over = (plannedMinutes: number, maxMinutes: number, source: unknown, extraMinutes = 0) => [
    {
      kind: "exceeds_weekly_max",
      personId: "p1",
      weekStart: MON,
      ...(extraMinutes ? { extraMinutes } : {}),
      plannedMinutes,
      maxMinutes,
      source,
    },
  ];

  it("uses the remaining yearly allowance before weekly extras, still respecting an explicit cap", () => {
    const data = {
      ...rules({ maxExtraWeekMinutes: 0 }),
      weekAllowanceMinutes: { [MON]: { p1: 300 } },
    };
    expect(check(weekOf(2700), data)).toEqual([]);
    expect(check(weekOf(2701), data)).toEqual(over(2701, 2700, CONTRACT, 300));
    expect(check(weekOf(2460, "p2"), data)).toMatchObject([{ personId: "p2", maxMinutes: 2400 }]);
    const capped = { ...data, ...rules({ maxExtraWeekMinutes: 0, maxWeekMinutes: 2520 }) };
    expect(check(weekOf(2700), capped)).toEqual(over(2700, 2520, BAR));
    const extra = { ...data, ...rules({ maxExtraWeekMinutes: 60 }) };
    expect(check(weekOf(2760), extra)).toEqual([]);
    expect(check(weekOf(2761), extra)).toEqual(over(2761, 2760, CONTRACT, 360));
  });

  it("counts five shifts of 8 h 15 as 40 h when breaks are unpaid, and warns a minute later", () => {
    const data = rules({ maxExtraWeekMinutes: 0 }, hours(2400));
    const shifts = daysOf("p1", [MON, "2026-01-06", "2026-01-07", "2026-01-08", "2026-01-09"], 495);
    expect(check(shifts, data)).toEqual(over(2475, 2400, CONTRACT));
    const unpaid = { ...data, breakRule: country.breakRule };
    expect(check(shifts, unpaid)).toEqual([]);
    shifts[4] = part("friday", 0, 496, { day: "2026-01-09" });
    expect(check(shifts, unpaid)).toEqual(over(2401, 2400, CONTRACT));
  });

  it("buckets a Sunday into the PREVIOUS Monday's week, not the following one", () => {
    const shifts = [...weekOf(2400), ...daysOf("p1", ["2026-01-11"], 60)];
    expect(check(shifts, rules({ maxWeekMinutes: 2400 }))).toEqual(over(2460, 2400, BAR));
  });

  it("warns at the first minute over the contract when no extra hours are allowed", () => {
    const data = rules({ maxExtraWeekMinutes: 0 }, hours(1800));
    expect(check(weekOf(1800), data)).toEqual([]);
    expect(check(weekOf(1801), data)).toEqual(over(1801, 1800, CONTRACT));
  });

  it("adds the extra hours allowed to the contract's", () => {
    const data = rules({ maxExtraWeekMinutes: 120 }, hours(1800));
    expect(check(weekOf(1920), data)).toEqual([]);
    expect(check(weekOf(1921), data)).toEqual(over(1921, 1920, CONTRACT, 120));
  });

  it("has no contract limit when the extra hours are off", () => {
    expect(check(weekOf(3360), rules({ maxExtraWeekMinutes: null }, hours(1800)))).toEqual([]);
  });

  it("allows no extra hours without a profile", () => {
    const data = rules({}, hours(1800, { profileId: null }));
    expect(check(weekOf(1800), data)).toEqual([]);
    expect(check(weekOf(1801), data)).toEqual(over(1801, 1800, CONTRACT));
  });

  it.each([
    ["the contract's when lower", 60, 1800, 1860, CONTRACT],
    ["the profile's when lower", 120, 2400, 2400, BAR],
    ["the contract's when equal", 0, 2400, 2400, CONTRACT],
  ])("warns once past both limits, with %s", (_name, extra, minutesPerWeek, limit, source) => {
    const figures = { maxWeekMinutes: 2400, maxExtraWeekMinutes: extra };
    const data = rules(figures, hours(minutesPerWeek));
    expect(check(weekOf(limit), data)).toEqual([]);
    expect(check(weekOf(2700), data)).toEqual(
      over(2700, limit, source, source === CONTRACT ? extra : 0),
    );
  });

  it("uses the profile at 46 hours when the contract allows 30 plus 20", () => {
    const data = rules({ maxWeekMinutes: 2400, maxExtraWeekMinutes: 1200 }, hours(1800));
    expect(check(weekOf(2760), data)).toEqual(over(2760, 2400, BAR));
  });

  it("takes only the profile's week for a contract of no hours", () => {
    const data = rules({ maxWeekMinutes: 2400, maxExtraWeekMinutes: 0 }, hours(0));
    expect(check(weekOf(1500), data)).toEqual([]);
    expect(check(weekOf(2460), data)).toEqual(over(2460, 2400, BAR));
  });

  /** `first` minutes a week until the day before `from`, then `second`. */
  const changing = (first: number, second: number, from = "2026-01-08") => [
    contract("p1", {
      terms: [terms({ minutesPerWeek: first }), terms({ minutesPerWeek: second, startsOn: from })],
    }),
  ];

  it("shares the week's hours by days when only its first day has none", () => {
    const data = rules({ maxExtraWeekMinutes: 0 }, changing(0, 1800, "2026-01-06"));
    expect(check(weekOf(1543), data)).toEqual([]);
    expect(check(weekOf(2460), data)).toEqual(over(2460, 1543, CONTRACT));
  });

  it("has no contract limit in a week whose last day has no hours", () => {
    const figures = { maxWeekMinutes: 2400, maxExtraWeekMinutes: 0 };
    const data = rules(figures, changing(1800, 0, "2026-01-06"));
    expect(check(weekOf(2400), data)).toEqual([]);
    expect(check(weekOf(2401), data)).toEqual(over(2401, 2400, BAR));
  });

  it("takes the extra hours of the week's last day, not its first", () => {
    const later = [{ startsOn: "2026-01-08", figures: { maxExtraWeekMinutes: 120 } }];
    const data = rules({ maxExtraWeekMinutes: 0 }, hours(1800), later);
    expect(check(weekOf(1920), data)).toEqual([]);
    expect(check(weekOf(1921), data)).toEqual(over(1921, 1920, CONTRACT, 120));
  });

  it("takes a person's own extra hours instead of the profile's", () => {
    const own = hours(1800, { differences: { maxExtraWeekMinutes: 120 } });
    const data = rules({ maxExtraWeekMinutes: 0 }, own);
    expect(check(weekOf(1920), data)).toEqual([]);
    expect(check(weekOf(1921), data)).toEqual(over(1921, 1920, CONTRACT, 120));
  });

  it("counts the shifts after a contract ends in that week", () => {
    const ended = [contract("p1", { endDate: "2026-01-07" })];
    const data = rules({ maxWeekMinutes: 1200 }, ended);
    const before = weekOf(1200);
    expect(check(before, data)).toEqual([]);
    const friday = daysOf("p1", ["2026-01-09"], 60);
    expect(check([...before, ...friday], data)).toEqual([
      {
        kind: "outside_contract",
        businessDay: "2026-01-09",
        endedOn: "2026-01-07",
        personId: "p1",
        shiftId: "p1-2026-01-09",
        source: { kind: "contract" },
      },
      ...over(1260, 1200, BAR),
    ]);
  });

  it("shares the week's hours by days when they change from 40 to 20 on Thursday", () => {
    const data = rules({ maxExtraWeekMinutes: 0 }, changing(2400, 1200));
    expect(check(weekOf(1714), data)).toEqual([]);
    expect(check(weekOf(1715), data)).toEqual(over(1715, 1714, CONTRACT));
  });

  it("checks the week a contract ends in, with the figures of its last day", () => {
    const ended = [contract("p1", { endDate: "2026-01-07" })];
    const later = [{ startsOn: "2026-01-08", figures: { maxWeekMinutes: 600 } }];
    const data = rules({ maxWeekMinutes: 1200 }, ended, [
      { startsOn: "2026-01-07", figures: { maxWeekMinutes: 1300 } },
      ...later,
    ]);
    expect(check(weekOf(1300), data)).toEqual([]);
    expect(check(weekOf(1301), data)).toEqual(over(1301, 1300, BAR));
  });
});

describe("validateRoster — split shifts", () => {
  const limits = split({ minPartMinutes: 180, maxPartMinutes: 300, minGapMinutes: 90 });
  const found = (shifts: PlannedShift[], figures: Partial<RuleFigures> = limits) =>
    check(shifts, rules(figures));
  const shortGap = (shiftId: string, gapMinutes: number) => ({
    kind: "split_gap_too_short",
    personId: "p1",
    shiftId,
    businessDay: MON,
    gapMinutes,
    requiredMinutes: 90,
    source: BAR,
  });

  it("reports an overlap as a gap below zero on the later shift, whatever its shortest gap", () => {
    const shifts = [part("a", 0, 180), part("b", 170, 180)];
    expect(found(shifts)).toEqual([shortGap("b", -10)]);
    expect(found(shifts, split({ minGapMinutes: 0 }))).toEqual([
      { ...shortGap("b", -10), requiredMinutes: 0 },
    ]);
    expect(found(shifts, split({ maxGapMinutes: 60, minPartMinutes: 400 }))).toEqual([]);
  });

  it.each([
    ["shortest gap", split({ minGapMinutes: 90 }), 180, 90 - 1 / 60, { gapMinutes: 89 }],
    ["longest gap", split({ maxGapMinutes: 240 }), 180, 240 + 1 / 3, { gapMinutes: 241 }],
    ["shortest part", split({ minPartMinutes: 90 }), 90 - 1 / 60, 60, { plannedMinutes: 89 }],
    ["longest part", split({ maxPartMinutes: 240 }), 240 + 1 / 3, 60, { plannedMinutes: 241 }],
    ["overlap", split({ minGapMinutes: 0 }), 180, -1 / 3, { gapMinutes: -1 }],
  ])("rounds seconds past the %s away from the limit", (_name, figures, first, gap, minutes) => {
    expect(found([part("a", 0, first), part("b", first + gap, 180)], figures)).toMatchObject([
      minutes,
    ]);
  });

  it("treats touching assignments as one stretch and leaves a single eight-hour shift alone", () => {
    expect(found([part("a", 0, 240), part("b", 240, 240)])).toEqual([]);
    expect(found([part("a", 0, 480)])).toEqual([]);
    expect(found([part("a", 0, 90), part("b", 90, 90), part("c", 270, 180)])).toEqual([]);
  });

  it("measures the next gap from the latest end, even across a nested assignment", () => {
    const shifts = [part("a", 0, 300), part("nested", 60, 180), part("b", 390, 180)];
    expect(found(shifts)).toEqual([shortGap("nested", -240)]);
    const sooner = [...shifts.slice(0, 2), part("b", 380, 180)];
    expect(found(sooner)).toEqual([shortGap("nested", -240), shortGap("b", 80)]);
  });

  it("measures the whole of a stretch that ends with a later assignment", () => {
    const shifts = [part("a", 0, 200), part("b", 200, 101), part("c", 391, 180)];
    expect(found(shifts)).toMatchObject([
      { kind: "split_segment_too_long", shiftId: "a", plannedMinutes: 301, source: BAR },
    ]);
  });

  it("keeps different people or days out of split checks", () => {
    const rows = [part("a", 0, 60), part("b", 70, 60)];
    expect(found(rows)).toHaveLength(3);
    expect(found([rows[0]!, { ...rows[1]!, personId: "p2" }])).toEqual([]);
    expect(found([rows[0]!, { ...rows[1]!, businessDay: "2026-01-06" }])).toEqual([]);
  });

  describe("when they are not allowed", () => {
    const refused = split({ allowed: false, minPartMinutes: 180, minGapMinutes: 90 });
    const notAllowed = (shiftId: string) => ({
      kind: "split_not_allowed",
      personId: "p1",
      shiftId,
      businessDay: MON,
      source: BAR,
    });

    it("warns once for each part after the first, and says nothing else", () => {
      expect(found([part("a", 0, 60), part("b", 70, 60)], refused)).toEqual([notAllowed("b")]);
      expect(
        found(
          [part("a", 0, 60), part("b", 70, 60), part("c", 130, 60), part("d", 300, 60)],
          refused,
        ),
      ).toEqual([notAllowed("b"), notAllowed("d")]);
    });

    it("says nothing about one part, touching or overlapping shifts, or two days", () => {
      expect(found([part("a", 0, 60)], refused)).toEqual([]);
      expect(found([part("a", 0, 60), part("b", 60, 60)], refused)).toEqual([]);
      expect(found([part("a", 0, 60), part("b", 30, 60)], refused)).toEqual([]);
      expect(found(daysOf("p1", ["2026-01-05", "2026-01-06"], 60), refused)).toEqual([]);
    });

    it("warns nobody without a profile, and one person when only theirs says so", () => {
      const rows = ["p1", "p2"].flatMap((personId) => [
        part(`${personId}-a`, 0, 60, { personId }),
        part(`${personId}-b`, 70, 60, { personId }),
      ]);
      const own = contract("p1", { terms: [terms({ differences: refused })] });
      const without = contract("p2", { terms: [terms({ profileId: null })] });
      expect(check(rows, rules({}, [own, contract("p2")]))).toEqual([
        {
          ...notAllowed("p1-b"),
          source: { kind: "person", profileFigure: OFF.split, profileName: "Bar" },
        },
      ]);
      expect(check(rows, rules(refused, [contract("p1"), without]))).toEqual([notAllowed("p1-b")]);
    });
  });
});

it("warns on Sunday's shift when it crosses into a forbidden Monday", () => {
  const data = rules({}, []);
  data.limits = [
    {
      id: "off",
      personId: "p1",
      kind: "cannot",
      weekdays: [1],
      startsAt: null,
      endsAt: null,
      fromDate: null,
      untilDate: null,
    },
  ];
  const night = shift("p1", "2026-01-11T20:00Z", "2026-01-12T07:00Z");
  const warnings = (weeks: string[]) =>
    validateRoster([night], {
      data,
      weeks,
      clock: { timeZone: "UTC", dayCutover: "05:00", cutoverChanges: [] },
    });
  expect(warnings([MON])).toMatchObject([
    { kind: "limit", shiftId: night.shiftId, businessDay: "2026-01-12" },
  ]);
  expect(warnings(["2026-01-12"])).toEqual(warnings([MON]));
  expect(warnings([MON, "2026-01-12"])).toEqual(warnings([MON]));
  expect(warnings(["2026-01-19"])).toEqual([]);
  data.limits[0]!.weekdays = [0, 1];
  expect(warnings(["2026-01-12"])).toMatchObject([{ kind: "limit", businessDay: "2026-01-12" }]);
  expect(warnings([MON, "2026-01-12"])).toMatchObject([
    { kind: "limit", businessDay: "2026-01-11" },
  ]);
  data.limits[0]!.weekdays = [0];
  expect(warnings(["2026-01-12"])).toEqual([]);
});

it("reserves Sunday and Monday for the previous week but reports only this week's missing pair and run", () => {
  const shifts = daysOf(
    "p1",
    ["05", "06", "07", "08", "09", "10", "13", "14", "15", "16", "17", "18"].map(
      (d) => "2026-01-" + d,
    ),
    240,
  );
  expect(
    check(shifts.reverse(), rules({ daysOff: "two_together", maxDaysInRow: 5 }), ["2026-01-12"]),
  ).toEqual([
    {
      kind: "days_off",
      personId: "p1",
      weekStart: "2026-01-12",
      pattern: "two_together",
      source: BAR,
    },
    {
      kind: "days_in_row",
      personId: "p1",
      shiftId: "p1-2026-01-18",
      businessDay: "2026-01-18",
      days: 6,
      mostDays: 5,
      source: BAR,
    },
  ]);
});

describe("warnings on the shift's business day", () => {
  it("uses the new night on its first day and ignores the earlier, switched-off night", () => {
    const night = { ...OFF.night, startMinute: 1320, endMinute: 360 };
    const tue = "2026-01-06";
    const data = rules({ night: { ...night, warn: false } }, undefined, [
      { startsOn: tue, figures: { night: { ...night, warn: true } } },
    ]);
    const shifts = [part("before", 780, 135), part("after", 780, 135, { day: tue })];
    expect(check(shifts, data)).toEqual([
      {
        kind: "night",
        personId: "p1",
        shiftId: "after",
        businessDay: tue,
        minutes: 75,
        startMinute: 1320,
        endMinute: 360,
        source: BAR,
      },
    ]);
  });

  it("joins touching shifts in start order across the week boundary and warns only on the first", () => {
    const shifts = [part("second", 0, 180), part("first", 780, 660, { day: "2026-01-04" })];
    const data = rules({ maxStretchMinutes: 720 });
    expect(check(shifts, data, [MON])).toEqual([]);
    expect(check(shifts, data, ["2025-12-29"])).toMatchObject([
      { kind: "stretch_too_long", shiftId: "first", minutes: 840, mostMinutes: 720, source: BAR },
    ]);
  });

  it("reports each shift after the contract ends only in the requested week", () => {
    const data = rules({}, [contract("p1", { endDate: "2026-01-03" })]);
    const shifts = [
      part("earlier", 0, 60, { day: "2026-01-04" }),
      part("a", 0, 60),
      part("b", 120, 60),
    ];
    expect(check(shifts, data, [MON])).toMatchObject([
      { kind: "outside_contract", shiftId: "a", endedOn: "2026-01-03" },
      { kind: "outside_contract", shiftId: "b", endedOn: "2026-01-03" },
    ]);
  });
});

describe("notice of the rota", () => {
  const clock = { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] };
  const monday = "2026-03-30";
  const shiftOn = (day: string, announcedAt: string | null) => ({
    ...part(day, 0, 120, { day }),
    announcedAt,
  });
  const validate = (shifts: PlannedShift[], today: string, data = rules({ noticeDays: 5 })) =>
    validateRoster(shifts, { data, weeks: [monday], clock, today });

  it("skips a correction published after the shift's business day", () => {
    expect(validate([shiftOn(monday, "2026-04-01T10:00:00Z")], "2026-04-01")).toEqual([]);
  });

  it("counts from the venue's Thursday at 01:00 on Friday, across the spring clock change", () => {
    const at = "2026-03-27T00:00:00Z";
    expect(validate([shiftOn(monday, at), shiftOn("2026-03-31", at)], "2026-04-06")).toEqual([
      {
        kind: "short_notice",
        personId: "p1",
        shiftId: monday,
        businessDay: monday,
        days: 4,
        leastDays: 5,
        published: true,
        source: BAR,
      },
    ]);
  });

  it("checks a draft from today with the limit in force on each shift's day", () => {
    const data = rules({ noticeDays: 1 }, undefined, [
      { startsOn: "2026-04-01", figures: { noticeDays: 5 } },
    ]);
    const day = "2026-04-01";
    expect(
      validate(
        [shiftOn(monday, null), shiftOn("2026-03-31", null), shiftOn(day, null)],
        monday,
        data,
      ),
    ).toEqual([
      {
        kind: "short_notice",
        personId: "p1",
        shiftId: monday,
        businessDay: monday,
        days: 0,
        leastDays: 1,
        published: false,
        source: BAR,
      },
      {
        kind: "short_notice",
        personId: "p1",
        shiftId: day,
        businessDay: day,
        days: 2,
        leastDays: 5,
        published: false,
        source: BAR,
      },
    ]);
  });

  it("leaves out yesterday's draft, unknown dates, other weeks and a disabled rule", () => {
    const draft = shiftOn(monday, null);
    expect(validate([draft], "2026-03-31")).toEqual([]);
    expect(
      validate(
        [part("unknown", 0, 120, { day: "2026-04-03" }), shiftOn("2026-04-06", null)],
        "2026-04-03",
      ),
    ).toEqual([]);
    expect(validate([draft], monday, rules())).toEqual([]);
  });
});
