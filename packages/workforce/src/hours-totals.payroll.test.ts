import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { seedPerson } from "../test/fixtures.js";
import { at, close, hire, run, suite, work } from "../test/hours-fixtures.js";
import * as api from "./index.js";

type Options = Omit<Parameters<typeof api.readHoursTotals>[1], "month" | "now" | "policy">;
const runsOn = async (day: string, personId: string, options: Options) => {
  const input = { month: "2026-12", now: at(day), personIds: [personId], policy: null };
  const [person] = await run((tx) => api.readHoursTotals(tx, { ...input, ...options }));
  return person!.runs;
};
const pay = (employmentId: string, startsOn: string, wage: object) =>
  suite.db
    .update(api.employmentTerms)
    .set(wage)
    .where(
      and(
        eq(api.employmentTerms.employmentId, employmentId),
        eq(api.employmentTerms.startsOn, startsOn),
      ),
    );

it("prices extra hours and holidays by the wage of today, before and after a raise", async () => {
  const person = await seedPerson(suite.db, "Ana");
  const contract = await hire(
    person,
    { from: "2026-09-01", hours: "40" },
    { from: "2026-12-15", hours: "40" },
  );
  await pay(contract, "2026-09-01", { payUnit: "year", payAmount: 1_825_000 });
  await pay(contract, "2026-12-15", { payUnit: "year", payAmount: 2_190_000, extraHourPay: 1700 });
  const prices = async (day: string) =>
    (await runsOn(day, person, { includePayrollPrices: true })).map((row) => row.prices);
  // A day is a 365th of the year's pay. An hour is €18,250 over the 1,820.95 hours worked in a year:
  // 335 days at 40 hours a week, less 14 public holidays of a sixth of a week.
  expect(await prices("2026-12-14")).toEqual([{ extraHourCents: 1002, holidayDayCents: 5000 }]);
  expect(await prices("2026-12-15")).toEqual([{ extraHourCents: 1700, holidayDayCents: 6000 }]);
});

it("gives no price without a wage, or for a contract still to start", async () => {
  const person = await seedPerson(suite.db, "Ana");
  await hire(person, { from: "2026-09-01", to: "2026-12-05", hours: "40" });
  const next = await hire(person, { from: "2026-12-20", hours: "40" });
  await pay(next, "2026-12-20", { payUnit: "hour", payAmount: 1200, extraHourPay: 1300 });
  const runs = async (day: string) =>
    (await runsOn(day, person, { includePayrollPrices: true })).map(({ startsOn, prices }) => [
      startsOn,
      prices?.extraHourCents,
    ]);
  expect(await runs("2026-12-10")).toEqual([
    ["2026-09-01", undefined],
    ["2026-12-20", undefined],
  ]);
  expect(await runs("2026-12-20")).toEqual([
    ["2026-12-20", 1300],
    ["2026-09-01", undefined],
  ]);
});

it("lists for removal only what still counts on the payroll of an open month", async () => {
  const person = await seedPerson(suite.db, "Ana");
  const employmentId = await hire(person, { from: "2026-10-01", hours: "40" });
  await work(person, "2026-10-01", "200");
  const addition = { employmentId, kind: "hours" as const, minutes: 60 };
  const days = { employmentId, kind: "holidays" as const, days: 2, holidayYear: 2026 };
  const rows = await suite.db
    .insert(api.payrollAdditions)
    .values([
      { ...addition, month: "2026-11-01" },
      { ...addition, month: "2026-12-01" },
      {
        ...addition,
        month: "2026-12-01",
        removedAt: "2026-12-07T10:00:00.000Z",
        removedByPersonId: person,
      },
      { ...days, month: "2026-12-01" },
    ])
    .returning();
  await close("2026-10", "2026-11");
  const [found] = await runsOn("2026-12-10", person, { includeRemovable: true });
  expect(found!.removable).toHaveLength(2);
  expect(found!.removable).toEqual(
    expect.arrayContaining([
      { id: rows[1]!.id, month: "2026-12", minutes: 60, days: null, holidayYear: null },
      { id: rows[3]!.id, month: "2026-12", minutes: null, days: 2, holidayYear: 2026 },
    ]),
  );
  const [unasked] = await runsOn("2026-12-10", person, {});
  expect(unasked).not.toHaveProperty("removable");
});
