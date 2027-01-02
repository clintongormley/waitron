import { addDay } from "@waitron/shared";
import { expect, it } from "vitest";
import { at, counted, mins, run, winter, work } from "../test/hours-fixtures.js";
import * as api from "./index.js";
import { validateRoster, weekStartOf } from "./roster-validation.js";

const WEEK = "2026-03-09";
const MADRID = { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] };

const seasonContracts = (seasons: { start: string; end: string }[] = []) =>
  run((tx) => api.readSeasonContracts(tx, 2026, at("2026-03-05"), seasons));

/** Five days from `monday`, 10 hours a day with an hour's pause. */
const busyWeek = (personId: string, monday: string): api.PlannedShift[] =>
  [0, 1, 2, 3, 4].flatMap((offset) => {
    const businessDay = addDay(monday, offset);
    return [
      ["08:00", "13:00"],
      ["14:00", "19:00"],
    ].map(([starts, ends]) => ({
      shiftId: `${personId} ${businessDay} ${starts}`,
      personId,
      businessDay,
      startsAt: winter(businessDay, starts!),
      startsOffsetMinutes: 60,
      endsAt: winter(businessDay, ends!),
      endsOffsetMinutes: 60,
    }));
  });

/** What the Rota says about the week of 9 March on 5 March, with `shifts` in its draft. */
async function check(personId: string, shifts: api.PlannedShift[]) {
  const rules = await run(async (tx) =>
    api.readWeekRules(tx, WEEK, [personId], at("2026-03-05"), {
      data: await api.readWorkRules(tx, { personIds: [personId] }),
      selected: shifts.filter((shift) => weekStartOf(shift.businessDay) === WEEK),
      shifts: shifts.map(({ shiftId: id, ...shift }) => ({ ...shift, id })),
    }),
  );
  return { rules, breaches: validateRoster(shifts, { data: rules, weeks: [WEEK], clock: MADRID }) };
}

it("shares a contract between the seasons asked for, and leaves out one that ended before them", async () => {
  // Madrid has no public holiday in September and one in November.
  const { personId } = await counted(
    { from: "2026-01-01" },
    {},
    { from: "2026-09-16", hours: "20" },
  );
  await counted({ from: "2026-01-01", to: "2026-06-30" });
  const { contracts, people } = await seasonContracts([
    { start: "2026-09-01", end: "2026-09-30" },
    { start: "2026-11-01", end: "2026-11-30" },
  ]);
  expect(people).toHaveLength(2);
  expect(contracts).toEqual([
    {
      personId,
      seasons: [
        { minutes: 7714, perDay: expect.closeTo(1800 / 7) },
        { minutes: mins("82:23"), perDay: expect.closeTo(1200 / 7) },
      ],
      unbooked: 30,
    },
  ]);
});

it("starts the year with last year's unused holidays but none of its hours or ended contracts", async () => {
  const before = { countFrom: "2025-12-01", holidayDays: 25 };
  const { personId } = await counted({ from: "2025-01-01" }, before);
  await counted({ from: "2025-01-01", to: "2025-12-31" });
  await work(personId, "2025-12-01", "40");
  await work(personId, "2026-01-01", "24");
  const { people } = await seasonContracts();
  expect(people).toMatchObject([
    {
      personId,
      holidays: { used: 0, total: 30, carried: 5 },
      ordinaryMinutes: mins("24"),
      extraMinutes: 0,
    },
  ]);
});

it.each([
  {
    name: "time off past the year's 16 hours",
    terms: { hours: "40", extra: "time_off" },
    february: "200",
    breach: {
      kind: "exceeds_weekly_max",
      plannedMinutes: mins("50"),
      maxMinutes: mins("40"),
      allowance: { minutes: mins("50"), limitMinutes: mins("16") },
    },
    timeOff: mins("10"),
  },
  {
    name: "paid hours past the year's 45:50",
    terms: { hours: "40", extra: "paid" },
    february: "200",
    breach: { kind: "paid_year", extraMinutes: mins("50"), maxMinutes: mins("45:50") },
    timeOff: 0,
  },
  {
    name: "part-time hours past the year's 16:30",
    terms: { hours: "20", extra: "paid" },
    february: "150",
    breach: { kind: "part_time_year", extraMinutes: mins("100"), maxMinutes: mins("16:30") },
    timeOff: 0,
  },
] as const)(
  "adds February's extra hours, not closed yet, to a busy March week: $name",
  async ({ terms, february, breach, timeOff }) => {
    const { personId } = await counted({
      from: "2026-02-01",
      ...terms,
      figures: {
        maxExtraWeekMinutes: 0,
        fullTimeYearMinutes: mins("1800"),
        yearToleranceBasisPoints: 100,
        maxAdditionalYearBasisPoints: 200,
        maxPaidYearMinutes: mins("50"),
      },
    });
    await work(personId, "2026-02-01", february);
    const { rules, breaches } = await check(personId, busyWeek(personId, WEEK));
    expect(breaches).toContainEqual(
      expect.objectContaining({
        personId,
        weekStart: WEEK,
        ...breach,
        ...("allowance" in breach && { allowance: expect.objectContaining(breach.allowance) }),
      }),
    );
    expect(rules.draftTimeOff?.[personId]?.totalMinutes).toBe(timeOff);
  },
);

it.each([
  ["24", []],
  ["32", [{ month: "2026-03", minutes: mins("182"), fullTimeMinutes: mins("177:09") }]],
] as const)(
  "warns that %s hours worked and three planned weeks fill a part-time month only once they do",
  async (worked, months) => {
    const { personId } = await counted({ from: "2026-02-01", hours: "30" });
    await work(personId, "2026-03-01", worked);
    const weeks = [WEEK, "2026-03-16", "2026-03-23"];
    const { breaches } = await check(
      personId,
      weeks.flatMap((monday) => busyWeek(personId, monday)),
    );
    expect(breaches.filter(({ kind }) => kind === "full_time_month")).toEqual(
      months.map((row) => ({ kind: "full_time_month", personId, weekStart: WEEK, ...row })),
    );
  },
);
