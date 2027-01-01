import { afterEach, expect, it } from "vitest";
import { formatWeekday } from "@waitron/shared";
import { setLocale } from "@waitron/dashboard-kit";
import { weekStartOf } from "@waitron/workforce/roster-validation";
import { barProfile, rotaWeek, workRules } from "../testing/rota-fixture.js";
import { STAFFING_STRINGS, tf } from "./strings.js";
import {
  anyoneUnderContract,
  breachText,
  rotaBreachText,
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
it("warns only past the paid yearly limit when previewing extra hours", () => {
  const { week, slot } = preview("2026-02-20", "09:00", "14:00");
  const rules = {
    ...workRules({}, { ana: 180 }),
    paidYear: {
      ana: { weekStart: week.week, usedMinutes: 1500, maxMinutes: 1560, source: barProfile },
    },
  };
  expect(candidateWarnings(week, { ...slot, endsAt: "13:00" }, "ana", rules)).toEqual([]);
  const warnings = candidateWarnings(week, slot, "ana", rules);
  expect(warnings).toMatchObject([{ kind: "paid_year", extraMinutes: 1620 }]);
  expect(rotaBreachText(week, warnings[0]!)).toBe("27 h paid this year. Bar: up to 26 h.");
});

it("warns only past the part-time yearly limit when previewing extra hours", () => {
  const { week, slot } = preview("2026-02-20", "09:00", "14:00");
  const rules = {
    ...workRules({}, { ana: 180 }),
    partTimeYear: {
      ana: { weekStart: week.week, usedMinutes: 1500, maxMinutes: 1560, source: barProfile },
    },
  };
  expect(candidateWarnings(week, { ...slot, endsAt: "13:00" }, "ana", rules)).toEqual([]);
  const warnings = candidateWarnings(week, slot, "ana", rules);
  expect(warnings).toMatchObject([{ kind: "part_time_year", extraMinutes: 1620 }]);
  expect(rotaBreachText(week, warnings[0]!)).toBe("27 extra hours this year. Bar: up to 26 h.");
});

it.each([
  [1620, "27 extra hours"],
  [1650, "27 h 30 min extra"],
] as const)("identifies %i minutes as extra in Dashboard English", (extraMinutes, label) => {
  setLocale("en-GB");
  expect(
    breachText({
      kind: "part_time_year",
      personId: "ana",
      weekStart: "2026-02-16",
      source: barProfile,
      maxMinutes: 1560,
      extraMinutes,
    }),
  ).toBe(label + " this year. Bar: up to 26 h.");
});

it.each(["es", "gl-ES", "ca-ES"])("keeps a full-time weekly limit neutral in %s", (locale) => {
  setLocale(locale);
  const warning = breachText({
    kind: "exceeds_weekly_max",
    personId: "ana",
    weekStart: "2026-02-16",
    source: { kind: "contract" },
    plannedMinutes: 2820,
    maxMinutes: 2760,
    extraMinutes: 360,
  });
  expect(warning).toContain("6 h");
  expect(warning).not.toContain(tf("staffing.rota.part_hours", { extra: "6 h" }));
});

it("warns at exactly a full month for a part-time shift in the picker", () => {
  const { week, slot } = preview("2026-02-20", "09:00", "14:00");
  const rules = {
    ...workRules({}, { ana: 1800 }),
    partTimeMonths: {
      ana: [{ weekStart: week.week, month: "2026-02", minutes: 9300, fullTimeMinutes: 9600 }],
    },
  };
  expect(candidateWarnings(week, { ...slot, endsAt: "13:59" }, "ana", rules)).toEqual([]);
  const warnings = candidateWarnings(week, slot, "ana", rules);
  expect(warnings).toMatchObject([{ kind: "full_time_month", minutes: 9600 }]);
  expect(rotaBreachText(week, warnings[0]!)).toBe(
    "Part time, but 160 h in February. Full time is 160 h.",
  );
});

it("explains the yearly allowance behind the weekly warning", () => {
  const { week, slot } = preview("2026-12-05", "09:00", "15:00");
  week.shifts = week.days.slice(0, 5).map(({ businessDay }) => ({
    ...rotaWeek().shifts[0]!,
    shiftId: businessDay,
    businessDay,
    startsAt: `${businessDay}T08:00:00Z`,
    endsAt: `${businessDay}T16:00:00Z`,
  }));
  const rules = {
    ...workRules({ maxExtraWeekMinutes: 0, yearToleranceBasisPoints: 1000 }),
    weekAllowanceMinutes: { [week.week]: { ana: 0 } },
    yearExtra: {
      ana: {
        weekStart: week.week,
        months: [{ month: "2026-12", before: 0, balance: 0, planned: 1920 }],
        usedMinutes: 182 * 60,
        limitMinutes: 182 * 60,
      },
    },
  };
  const warnings = candidateWarnings(week, slot, "ana", rules);
  expect(warnings.map((warning) => rotaBreachText(week, warning))).toEqual([
    "188 extra hours to give back this year. Bar: up to 182 h.",
  ]);
  expect(rotaBreachText(week, warnings[0]!, true)).toBe("6 h over the limit");
});

it("previews only the minutes beyond the yearly allowance left for this week", () => {
  const { week, slot } = preview("2026-12-04", "09:00", "14:00");
  const rules = {
    ...workRules({ maxExtraWeekMinutes: 0 }, { ana: 240 }),
    weekAllowanceMinutes: { [week.week]: { ana: 60 } },
  };
  expect(candidateWarnings(week, slot, "ana", rules)).toEqual([]);
  expect(candidateWarnings(week, { ...slot, endsAt: "14:01" }, "ana", rules)).toMatchObject([
    { kind: "exceeds_weekly_max", plannedMinutes: 301, maxMinutes: 300 },
  ]);
});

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
it("dates rest by the local shift start even after the business day crosses midnight", () => {
  const words = () =>
    breachText({
      kind: "rest_too_short",
      ...shiftOnDay,
      previousShiftId: "p",
      startsAt: "2026-12-01T23:15:00Z",
      startsOffsetMinutes: 60,
      restMinutes: 555,
      requiredMinutes: 720,
    });
  expect(words()).toBe("9 h 15 min rest before Wed 00:15. Bar: at least 12 h.");
  setLocale("es");
  expect(words()).toBe(
    STAFFING_STRINGS.es["staffing.breach.rest_too_short"]
      .replace("{restMinutes}", "9 h 15 min")
      .replace("{day}", formatWeekday("2026-12-02", "es", "short"))
      .replace("{time}", "00:15")
      .replace("{source}", "Bar")
      .replace("{requiredMinutes}", "12 h"),
  );
});

it.each([
  [1714, "28 h 34 min", "12 h 36 min"],
  [1710, "28 h 30 min", "12 h 40 min"],
  [1680, "28 h", "13 h 10 min"],
  [1725, "28 h 45 min", "12 h 25 min"],
] as const)("gives a limit of %i minutes as %s", (maxMinutes, hours, over) => {
  expect(
    breachText({
      kind: "exceeds_weekly_max",
      personId: "ana",
      weekStart: "2026-11-30",
      plannedMinutes: 2470,
      maxMinutes,
      source: { kind: "contract" },
    }),
  ).toBe(`${over} over. Contract: ${hours}.`);
});

it("names a gap that is too long and a second part not allowed, in English and Spanish", () => {
  const words = () => [
    breachText({ kind: "split_gap_too_long", ...shiftOnDay, gapMinutes: 300, maxMinutes: 240 }),
    breachText({ kind: "split_not_allowed", ...shiftOnDay }),
  ];
  const english = ["5 h between parts. Bar: at most 4 h.", "Split shift. Bar: not allowed."];
  expect(words()).toEqual(english);
  setLocale("es");
  const { es } = STAFFING_STRINGS;
  const spanish = [
    es["staffing.breach.split_gap_too_long"]
      .replace("{source}", "Bar")
      .replace("{gapMinutes}", "5 h")
      .replace("{maxMinutes}", "4 h"),
    es["staffing.breach.split_not_allowed"].replace("{source}", "Bar"),
  ];
  expect(spanish).not.toEqual(english);
  expect(words()).toEqual(spanish);
});
it.each(["en", "es", "eu-ES", "gl-ES", "ca-ES", "ca-ES-valencia"] as const)(
  "dates a day's warning by its business day in %s",
  (language) => {
    setLocale(language);
    const words = STAFFING_STRINGS[language === "ca-ES-valencia" ? "ca-ES" : language];
    const daily = breachText({
      kind: "exceeds_daily_max",
      ...onDay,
      plannedMinutes: 600,
      maxMinutes: 540,
    });
    expect(daily).not.toContain("..");
    expect(daily).toBe(
      words["staffing.breach.exceeds_daily_max"]
        .replace("{day}", formatWeekday("2026-12-01", language, "short"))
        .replace("..", ".")
        .replace("{plannedMinutes}", "10 h")
        .replace("{source}", "Bar")
        .replace("{maxMinutes}", "9 h"),
    );
    if (language === "en") expect(daily).toBe("10 h planned on Tue. Bar: at most 9 h.");
  },
);
it.each(["en", "es", "eu-ES", "gl-ES", "ca-ES", "ca-ES-valencia"] as const)(
  "shows the split rule, actual duration and limit in %s",
  (language) => {
    setLocale(language);
    const words = STAFFING_STRINGS[language === "ca-ES-valencia" ? "ca-ES" : language];
    const custom = { kind: "person", profileFigure: split, profileName: "Bar" } as const;
    const source = words["staffing.breach.custom"];
    expect(source).not.toBe("Bar");
    const messages = [
      breachText({
        kind: "split_gap_too_short",
        ...shiftOnDay,
        gapMinutes: 89,
        requiredMinutes: 90,
      }),
      breachText({
        kind: "split_gap_too_short",
        ...shiftOnDay,
        gapMinutes: -10,
        requiredMinutes: 90,
      }),
      breachText({
        kind: "split_segment_too_short",
        ...shiftOnDay,
        plannedMinutes: 179,
        limitMinutes: 180,
      }),
      breachText({
        kind: "split_segment_too_long",
        ...shiftOnDay,
        source: custom,
        plannedMinutes: 301,
        limitMinutes: 180,
      }),
    ];
    expect(messages).toEqual([
      words["staffing.breach.split_gap_too_short"]
        .replace("{source}", "Bar")
        .replace("{gapMinutes}", "1 h 29 min")
        .replace("{requiredMinutes}", "1 h 30 min"),
      words["staffing.breach.split_gap_overlap"]
        .replace("{source}", "Bar")
        .replace("{overlapMinutes}", "10 min")
        .replace("{requiredMinutes}", "1 h 30 min"),
      words["staffing.breach.split_segment_too_short"]
        .replace("{source}", "Bar")
        .replace("{plannedMinutes}", "2 h 59 min")
        .replace("{limitMinutes}", "3 h"),
      words["staffing.breach.split_segment_too_long"]
        .replace("{source}", source)
        .replace("{plannedMinutes}", "5 h 1 min")
        .replace("{limitMinutes}", "3 h"),
    ]);
    if (language === "en")
      expect(messages).toEqual([
        "1 h 29 min between parts. Bar: at least 1 h 30 min.",
        "Shifts overlap by 10 min. Bar: at least 1 h 30 min between parts.",
        "2 h 59 min in one part. Bar: at least 3 h.",
        "5 h 1 min in one part. Custom rule: at most 3 h.",
      ]);
  },
);

it("warns about the candidate three days away using the venue day", () => {
  const { week, slot } = preview("2026-03-28", "12:00", "15:00");
  expect(
    candidateWarnings(week, slot, "ana", workRules({ noticeDays: 5 }), undefined, [], "2026-03-25"),
  ).toMatchObject([
    { kind: "short_notice", shiftId: "candidate", days: 3, leastDays: 5, published: false },
  ]);
});

it.each([
  [0, "Published on the same day", "The same day, if published today", "same"],
  [1, "Published 1 day before", "1 day before, if published today", "one"],
  [3, "Published 3 days before", "3 days before, if published today", "many"],
] as const)(
  "names %i days of notice and the source before and after publishing",
  (days, past, draft, key) => {
    const warning = { ...shiftOnDay, kind: "short_notice", days, leastDays: 5 } as const;
    for (const published of [true, false]) {
      setLocale("en");
      expect(breachText({ ...warning, published })).toBe(
        `${published ? past : draft}. Bar: at least 5 days.`,
      );
      setLocale("es");
      const es = STAFFING_STRINGS.es;
      const when = es[`staffing.notice.${published ? "published" : "draft"}_${key}`].replace(
        "{days}",
        String(days),
      );
      expect(breachText({ ...warning, published })).toBe(
        when +
          " " +
          es["staffing.notice.minimum"].replace("{source}", "Bar").replace("{leastDays}", "5"),
      );
    }
  },
);

it("checks Monday against Sunday but omits an existing short rest at the other end of the week", () => {
  const { week, slot } = preview("2026-11-30", "09:00", "12:00");
  const late = (day: string) => ({
    ...rotaWeek().shifts[0]!,
    shiftId: day,
    businessDay: day,
    startsAt: day + "T18:00:00Z",
    endsAt: day + "T22:00:00Z",
  });
  week.shifts = [late("2026-12-06")];
  const around = [
    late("2026-11-29"),
    {
      ...late("2026-12-07"),
      startsAt: "2026-12-07T08:00:00Z",
      endsAt: "2026-12-07T10:00:00Z",
    },
  ];
  const rules = workRules({ minRestMinutes: 720 });
  const before = rosterBaseline(week, rules, around);
  expect([...before]).toHaveLength(1);
  const added = candidateWarnings(week, slot, "ana", rules, before, around);
  expect(rotaBreachText(week, added[0]!)).toBe("10 h rest before Mon 09:00. Bar: at least 12 h.");
  expect(added).toMatchObject([
    {
      kind: "rest_too_short",
      previousShiftId: "2026-11-29",
      shiftId: "candidate",
      restMinutes: 600,
    },
  ]);
});

it("distinguishes a lower profile limit from a contract with and without extra hours", () => {
  const week = {
    kind: "exceeds_weekly_max",
    personId: "ana",
    weekStart: "2026-11-30",
    plannedMinutes: 2760,
    maxMinutes: 2400,
  } as const;
  const source = { kind: "contract" } as const;
  const messages = () => [
    breachText({ ...week, source: barProfile }),
    breachText({ ...week, source }),
    breachText({ ...week, source, plannedMinutes: 2310, maxMinutes: 2160, extraMinutes: 360 }),
  ];
  expect(messages()).toEqual([
    "46 h planned this week. Bar: at most 40 h.",
    "6 h over. Contract: 40 h.",
    "2 h 30 min over. Contract: 30 h, and up to 6 h extra.",
  ]);
  setLocale("es");
  const { es } = STAFFING_STRINGS;
  expect(messages()).toEqual([
    es["staffing.breach.exceeds_weekly_max"]
      .replace("{plannedMinutes}", "46 h")
      .replace("{source}", "Bar")
      .replace("{maxMinutes}", "40 h"),
    es["staffing.breach.contract"].replace("{over}", "6 h").replace("{contract}", "40 h"),
    es["staffing.breach.contract_extra"]
      .replace("{over}", "2 h 30 min")
      .replace("{contract}", "30 h")
      .replace("{extra}", "6 h"),
  ]);
});

it("describes overlapping working days without a negative rest length", () => {
  expect(
    breachText({
      kind: "rest_too_short",
      ...shiftOnDay,
      previousShiftId: "p",
      startsAt: "2026-12-01T08:00:00Z",
      startsOffsetMinutes: 60,
      restMinutes: -60,
      requiredMinutes: 720,
    }),
  ).toBe("Shifts overlap by 1 h on Tue at 09:00. Bar: at least 12 h rest.");
});

it("checks an after-midnight candidate against Tuesday's limit without a contract", () => {
  const rules = workRules(null, {});
  rules.limits = [
    {
      id: "one",
      personId: "ana",
      kind: "cannot",
      weekdays: [2],
      startsAt: null,
      endsAt: null,
      fromDate: null,
      untilDate: null,
    },
  ];
  const { week, slot } = preview("2026-12-01", "00:30", "02:00");
  expect(candidateWarnings(week, slot, "ana", rules).map((b) => rotaBreachText(week, b))).toEqual([
    "Cannot work on Tuesdays.",
  ]);
});

it("warns before choosing Sunday when only the following Monday would exceed the run", () => {
  const { week, slot } = preview("2026-12-06", "09:00", "12:00");
  const monday = {
    ...rotaWeek().shifts[0]!,
    personId: "ana",
    businessDay: "2026-12-07",
    startsAt: "2026-12-07T08:00:00Z",
    endsAt: "2026-12-07T10:00:00Z",
  };
  const rules = workRules({ maxDaysInRow: 1 });
  const added = candidateWarnings(week, slot, "ana", rules, undefined, [monday]);
  expect(added.map((b) => rotaBreachText(week, b))).toEqual(["2 days in a row. Bar: at most 1."]);
});

it("previews a joined run once and ignores a second shift on an already warned day", () => {
  const { week, slot } = preview("2026-12-06", "09:00", "12:00");
  const shift = (day: string) => ({
    ...rotaWeek().shifts[0]!,
    shiftId: day,
    personId: "ana",
    businessDay: day,
    startsAt: day + "T13:00:00Z",
    endsAt: day + "T15:00:00Z",
  });
  const saturday = shift("2026-12-05"),
    sunday = shift("2026-12-06"),
    monday = shift("2026-12-07");
  const rules = workRules({ maxDaysInRow: 1 });
  week.shifts = [saturday];
  const runs = () =>
    candidateWarnings(week, slot, "ana", rules, undefined, [monday]).filter(
      (b) => b.kind === "days_in_row",
    );
  expect(runs().map((b) => rotaBreachText(week, b))).toEqual(["3 days in a row. Bar: at most 1."]);
  week.shifts.push(sunday);
  expect(runs()).toEqual([]);
});

it("does not count a whole-day preference in favour of a Saturday slot as a warning", () => {
  const rules = workRules(null, {});
  rules.limits = [
    {
      id: "yes",
      personId: "ana",
      kind: "prefers",
      weekdays: [6],
      startsAt: null,
      endsAt: null,
      fromDate: null,
      untilDate: null,
    },
  ];
  const { week, slot } = preview("2026-12-05", "09:00", "12:00");
  expect(candidateWarnings(week, slot, "ana", rules)).toEqual([]);
});

it("keeps the night range together on a shift and in the picker", () => {
  const week = rotaWeek();
  const night = {
    ...shiftOnDay,
    kind: "night" as const,
    minutes: 75,
    startMinute: 1320,
    endMinute: 360,
  };
  for (const short of [true, false])
    expect(rotaBreachText(week, night, short)).toContain("22:00–\u206006:00");
});

it("does not attribute another shift's short notice to the candidate", () => {
  const { week, slot } = preview("2026-03-28", "12:00", "15:00");
  const existing = {
    ...rotaWeek().shifts[0]!,
    personId: "ana",
    businessDay: "2026-03-23",
    startsAt: "2026-03-23T09:00:00Z",
    endsAt: "2026-03-23T11:00:00Z",
    announcedAt: "2026-03-22T11:00:00Z",
  };
  expect(
    candidateWarnings(
      week,
      slot,
      "ana",
      workRules({ noticeDays: 5 }),
      undefined,
      [existing],
      "2026-03-20",
    ),
  ).toEqual([]);
});
