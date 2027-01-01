import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { addDay, jobOrigin } from "@waitron/shared";
import { and, asc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { insertAbsence, seedPerson } from "../test/fixtures.js";
import {
  at,
  close,
  closeMonth,
  closePeriod,
  hire,
  hm,
  mins,
  nodeId,
  owedBy,
  read,
  run,
  suite,
  totals,
  work,
} from "../test/hours-fixtures.js";
import * as api from "./index.js";

const backend = new api.WorkforceBackend();
/** Closes each month as the server does. */
async function give(...months: string[]): Promise<void> {
  for (const month of months) await closeMonth(month, { afterClose: api.recordPayrollMonth });
}
const text = (extra: [part: number, full: number], changes: [part: number, full: number]) =>
  `extra ${extra.map(hm).join(" ")}, changes ${changes.map(hm).join(" ")}`;
const NOTHING = "extra 0:00 0:00, changes 0:00 0:00";

/** What was saved for a contract, by month: part time first, then full time. */
async function saved(employmentId: string): Promise<Record<string, string>> {
  const rows = await suite.db
    .select()
    .from(api.payrollMonths)
    .where(eq(api.payrollMonths.employmentId, employmentId))
    .orderBy(asc(api.payrollMonths.month));
  return Object.fromEntries(
    rows.map((row) => [
      row.month.slice(0, 7),
      text(
        [row.extraPartTimeMinutes, row.extraFullTimeMinutes],
        [row.changesPartTimeMinutes, row.changesFullTimeMinutes],
      ),
    ]),
  );
}
function payrollOf({ runs }: api.PersonTotals): string {
  const { extra, changes } = runs[0]!.payroll;
  return text(
    [extra.partTimeMinutes, extra.fullTimeMinutes],
    [changes.partTimeMinutes, changes.fullTimeMinutes],
  );
}
const payroll = async (personId: string, month: string, today: string) =>
  payrollOf(await totals(personId, month, at(today)));
const listed = async (month: string, today: string) =>
  (await read(month, at(today))).map(({ personId }) => personId);

const addToPayroll = (employmentId: string, month: string, hours: string, createdAt: string) =>
  suite.db.insert(api.payrollAdditions).values({
    employmentId,
    month: `${month}-01`,
    kind: "hours",
    minutes: mins(hours),
    createdAt,
  });

const NO_HOLIDAYS = { figures: { holidayDays: 0 } };

let ana: string;
let manager: string;
beforeEach(async () => {
  ana = await seedPerson(suite.db, "Ana");
  const [person] = await seedPersons(suite.db, {
    displayName: "Manager",
    pinHash: "scrypt$00$00",
    role: "manager",
  });
  manager = person!.id;
});
/** Has a day's clock-out, at 17:00 in Madrid, approved as `minutes` earlier. */
async function shorten(day: string, minutes: number): Promise<void> {
  const eventAt = new Date(`${day}T16:00:00Z`);
  const [out] = await suite.db
    .select()
    .from(api.timeEntries)
    .where(
      and(eq(api.timeEntries.personId, ana), eq(api.timeEntries.eventAt, eventAt.toISOString())),
    );
  await run(async (tx) => {
    const correctionId = await backend.requestCorrection(tx, {
      nodeId,
      correctsEntryId: out!.id,
      at: new Date(eventAt.getTime() - minutes * 60_000).toISOString(),
      offsetMinutes: 60,
      reason: "Left earlier",
      actorPersonId: ana,
      origin: jobOrigin("dashboard"),
    });
    await backend.approveCorrection(tx, { nodeId, correctionId, approverPersonId: manager });
  });
}

// A month asks 40 hours a week for 171:26 in September 2026, 170:29 in October and 164:46 in
// November, and for 100:57 of the 1st to the 20th of December.
describe("what a closing gave payroll", () => {
  async function septemberHoliday(extra: "paid" | "time_off") {
    const contract = await hire(ana, {
      from: "2026-09-01",
      hours: "40",
      extra,
      figures: { allowanceEnabled: false },
    });
    await work(ana, "2026-09-01", "128");
    await work(ana, "2026-09-24", "7:26");
    const id = await insertAbsence(suite.db, {
      personId: ana,
      startsOn: "2026-09-17",
      endsOn: "2026-09-30",
      status: "approved",
    });
    await give("2026-09");
    const releaseWeek = () =>
      suite.db.update(api.absences).set({ endsOn: "2026-09-23" }).where(eq(api.absences.id, id));
    return { contract, releaseWeek };
  }

  it("puts the week released from closed September on October payroll once", async () => {
    const { contract, releaseWeek } = await septemberHoliday("paid");
    const september = "extra 0:00 44:00, changes 0:00 0:00";
    expect(await saved(contract)).toEqual({ "2026-09": september });
    await releaseWeek();
    const october = "extra 0:00 0:00, changes 0:00 -40:00";
    expect(await payroll(ana, "2026-10", "2026-10-10")).toBe(october);
    await give("2026-10");
    expect(await saved(contract)).toEqual({ "2026-09": september, "2026-10": october });
    expect(await payroll(ana, "2026-11", "2026-11-10")).toBe(NOTHING);
  });

  it("reduces September time off without extending its expired deadline", async () => {
    const { releaseWeek } = await septemberHoliday("time_off");
    const owed = async () => owedBy(await totals(ana, "2026-09", at("2027-02-10"))).owed;
    expect(await owed()).toEqual(["44:00 by 2027-01-31"]);
    await releaseWeek();
    expect(await owed()).toEqual(["4:00 by 2027-01-31"]);
  });

  it("keeps June pay when a six-month contract is extended to December", async () => {
    const id = await hire(ana, {
      from: "2026-01-01",
      to: "2026-06-30",
      hours: "40",
      extra: "paid",
      figures: { yearToleranceBasisPoints: 100 },
    });
    await suite.db
      .update(api.employmentTerms)
      .set({ differences: { allowanceEnabled: true } })
      .where(eq(api.employmentTerms.employmentId, id));
    await work(ana, "2026-06-02", "184:43");
    await give("2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06");
    expect((await saved(id))["2026-06"]).toBe("extra 0:00 10:00, changes 0:00 0:00");
    await suite.db
      .update(api.employments)
      .set({ endDate: "2026-12-31" })
      .where(eq(api.employments.id, id));
    const july = await totals(ana, "2026-07", at("2026-07-10"));
    expect(payrollOf(july)).toBe(NOTHING);
    expect(july.runs[0]!.owed.totalMinutes).toBe(540);
    await work(ana, "2026-06-01", "8:00");
    expect(await payroll(ana, "2026-07", "2026-07-10")).toBe("extra 0:00 0:00, changes 0:00 2:17");
  });

  it("is kept, and a later correction goes on the oldest open month alone", async () => {
    const contract = await hire(ana, { from: "2026-11-01", hours: "40", extra: "paid" });
    await suite.db
      .update(api.employmentTerms)
      .set({ differences: { maxPaidYearMinutes: 3600 } })
      .where(eq(api.employmentTerms.employmentId, contract));
    const ben = await seedPerson(suite.db, "Ben");
    const bens = await hire(ben, { from: "2026-11-01", hours: "40", extra: "paid" });
    await work(ana, "2026-11-01", "168:46");
    await work(ben, "2026-11-01", "166:46");
    await give("2026-11");
    const november = "extra 0:00 4:00, changes 0:00 0:00";
    expect(await saved(contract)).toEqual({ "2026-11": november });
    expect(await payroll(ana, "2026-12", "2026-12-09")).toBe(NOTHING);

    await work(ana, "2026-11-30", "0:30");
    const closed = await totals(ana, "2026-11", at("2026-12-09"));
    expect(closed.month.workedMinutes).toBe(mins("168:46"));
    expect(closed.month.payrollMinutes).toBe(240);
    const [person] = await run((tx) =>
      api.readHoursTotals(tx, {
        personIds: [ana],
        month: "2026-12",
        paidYearMonth: "2026-12",
        now: at("2026-12-09"),
        policy: null,
      }),
    );
    expect(person!.runs[0]!.paidYear).toMatchObject({
      custom: true,
      minutes: 270,
      limitMinutes: 600,
    });
    const december = "extra 0:00 0:00, changes 0:00 0:30";
    expect(await payroll(ana, "2026-11", "2026-12-09")).toBe(november);
    expect(await payroll(ana, "2026-12", "2026-12-09")).toBe(december);
    expect(await payroll(ana, "2027-01", "2026-12-09")).toBe(NOTHING);
    const people = await read("2026-12", at("2026-12-09"));
    expect(new Map(people.map((person) => [person.personId, payrollOf(person)]))).toEqual(
      new Map([
        [ana, december],
        [ben, NOTHING],
      ]),
    );

    await give("2026-12");
    expect(await payroll(ana, "2026-12", "2027-01-05")).toBe(december);
    expect(await payroll(ana, "2027-01", "2027-01-05")).toBe(NOTHING);
    const carried = await totals(ana, "2026-12", at("2027-01-05"));
    expect(carried.runs[0]!.payrollChanges).toEqual([{ month: "2026-11", minutes: 30 }]);
    await work(ana, "2026-11-29", "1:00");
    const again = await totals(ana, "2027-01", at("2027-01-05"));
    expect(again.runs[0]!.payrollChanges).toEqual([{ month: "2026-11", minutes: 60 }]);
    await give("2027-01");
    expect(await saved(contract)).toEqual({
      "2026-11": november,
      "2026-12": december,
      "2027-01": "extra 0:00 0:00, changes 0:00 1:00",
    });
    expect(await saved(bens)).toEqual({
      "2026-11": "extra 0:00 2:00, changes 0:00 0:00",
      "2026-12": NOTHING,
      "2027-01": NOTHING,
    });
  });

  it("comes off again when the hours are to be given back instead", async () => {
    const contract = await hire(ana, { from: "2026-11-01", hours: "40", extra: "paid" });
    await work(ana, "2026-11-01", "168:46");
    await give("2026-11");
    const [profile] = await suite.db.select().from(api.ruleProfileVersions);
    const extraHours = { ...profile!.figures.extraHours, kind: "time_off" as const };
    await suite.db
      .update(api.ruleProfileVersions)
      .set({ figures: { ...profile!.figures, extraHours, allowanceEnabled: false } });
    const less = "extra 0:00 0:00, changes 0:00 -4:00";
    const person = await totals(ana, "2026-12", at("2026-12-09"));
    expect(payrollOf(person)).toBe(less);
    expect(owedBy(person)).toMatchObject({ total: "4:00", owed: ["4:00 by 2027-03-31"] });
    await give("2026-12");
    expect(await saved(contract)).toMatchObject({ "2026-12": less });
  });

  it("shows both sides of a change of kind once", async () => {
    const id = await hire(ana, { from: "2026-11-01", hours: "40", extra: "paid" });
    await work(ana, "2026-11-01", "168:46");
    await give("2026-11");
    await suite.db
      .update(api.employmentTerms)
      .set({ fullTime: false })
      .where(eq(api.employmentTerms.employmentId, id));
    const change = await totals(ana, "2026-12", at("2026-12-09"));
    expect(payrollOf(change)).toBe("extra 0:00 0:00, changes 4:00 -4:00");
    const lines = [
      { month: "2026-11", minutes: 240, partTime: true },
      { month: "2026-11", minutes: -240 },
    ];
    expect(change.month.payrollChanges).toEqual(lines);
    await give("2026-12");
    expect((await totals(ana, "2026-12", at("2027-01-05"))).month.payrollChanges).toEqual(lines);
    expect((await totals(ana, "2027-01", at("2027-01-05"))).month.payrollChanges).toBeUndefined();
  });

  it("combines corrections to two separate jobs in the same payroll month", async () => {
    for (const day of ["2026-11-02", "2026-11-16"]) {
      await hire(ana, { from: day, to: day, hours: "40", extra: "paid", ...NO_HOLIDAYS });
      await work(ana, day, "8");
    }
    await give("2026-11");
    await shorten("2026-11-02", 30);
    await shorten("2026-11-16", 30);
    const person = await totals(ana, "2026-12", at("2026-12-09"));
    expect(person.month.payrollChanges).toEqual([{ month: "2026-11", minutes: -60 }]);
  });

  it("has a row for each contract of the month, and the run's sum on screen", async () => {
    const paid = { extra: "paid" } as const;
    const first = await hire(ana, { from: "2026-12-01", to: "2026-12-07", hours: "20", ...paid });
    const next = await hire(ana, { from: "2026-12-08", to: "2026-12-14", hours: "40", ...paid });
    await work(ana, "2026-12-01", "20");
    await work(ana, "2026-12-08", "40");
    await give("2026-12");
    expect(await saved(first)).toEqual({ "2026-12": "extra 3:20 0:00, changes 0:00 0:00" });
    expect(await saved(next)).toEqual({ "2026-12": "extra 0:00 6:40, changes 0:00 0:00" });
    expect(await payroll(ana, "2026-12", "2027-01-05")).toBe("extra 3:20 6:40, changes 0:00 0:00");
  });

  it("is nothing for a contract typed after the month closed: its hours go on the open one", async () => {
    await work(ana, "2026-11-01", "168:46");
    await give("2026-11");
    const contract = await hire(ana, { from: "2026-11-01", hours: "40", extra: "paid" });
    expect(await payroll(ana, "2026-11", "2026-12-09")).toBe(NOTHING);
    const later = "extra 0:00 0:00, changes 0:00 4:00";
    expect(await payroll(ana, "2026-12", "2026-12-09")).toBe(later);
    await give("2026-12");
    expect(await saved(contract)).toEqual({ "2026-12": later });
  });

  it("is written once, however often the month is closed", async () => {
    const contract = await hire(ana, { from: "2026-11-01", hours: "40", extra: "paid" });
    await work(ana, "2026-11-01", "168:46");
    await give("2026-11");
    await work(ana, "2026-11-30", "0:30");
    await give("2026-11");
    expect(await saved(contract)).toEqual({ "2026-11": "extra 0:00 4:00, changes 0:00 0:00" });
  });

  it("is not there for a month closed before this was kept, which still verifies", async () => {
    const contract = await hire(ana, { from: "2026-11-01", hours: "40" });
    await close("2026-11");
    await give("2026-12");
    expect(await saved(contract)).toEqual({ "2026-12": NOTHING });
    const period = { start: "2026-11-01", end: "2027-01-01" };
    const closures = await run((tx) => api.readPayPeriodClosures(tx, { period }));
    expect(closures).toHaveLength(2);
    expect(api.verifyPayPeriodClosures(closures)).toEqual({ ok: true });
  });

  it("is not written for a closing that is not a calendar month", async () => {
    await hire(ana, { from: "2026-11-01", hours: "40", extra: "paid" });
    await run((tx) => api.setPayPeriodSettings(tx, { frequency: "weekly", anchorDate: null }));
    await closePeriod({
      period: { start: "2026-12-07", end: "2026-12-14" },
      now: "2026-12-16T09:00:00.000Z",
      afterClose: api.recordPayrollMonth,
    });
    expect(await suite.db.select().from(api.payPeriodClosures)).toHaveLength(1);
    expect(await suite.db.select().from(api.payrollMonths)).toEqual([]);
  });
});

describe("hours paid, as full or part time, by the contract they are stored under", () => {
  const two = async (change: string, first: string, next: string) => {
    const [startsOn, lastDay] = [`${change}-01`, addDay(`${change}-01`, -1)];
    return [
      await hire(ana, { from: "2026-10-01", to: lastDay, hours: first }),
      await hire(ana, { from: startsOn, hours: next }),
    ] as const;
  };
  const countFrom = (
    employmentId: string,
    more: Partial<typeof api.beforeWaitron.$inferInsert> = {},
  ) =>
    suite.db.insert(api.beforeWaitron).values({ employmentId, countFrom: "2026-11-01", ...more });
  const FULL = "extra 0:00 3:00, changes 0:00 0:00";

  it("are full time under one that ended before counting starts", async () => {
    const [first, next] = await two("2026-11", "40", "20");
    await countFrom(next);
    await addToPayroll(first, "2026-12", "3", "2026-12-09T10:00:00.000Z");
    expect(await payroll(ana, "2026-12", "2026-12-10")).toBe(FULL);
  });

  it("are full time under one still to start, also once it has", async () => {
    const [first, next] = await two("2027-01", "20", "40");
    await countFrom(first);
    await addToPayroll(next, "2026-11", "3", "2026-11-20T10:00:00.000Z");
    expect(await payroll(ana, "2026-11", "2026-11-21")).toBe(FULL);
    await give("2026-11", "2026-12");
    expect(await saved(first)).toEqual({ "2026-11": NOTHING, "2026-12": NOTHING });
    expect(await saved(next)).toEqual({ "2026-11": FULL });
  });

  it("are full time when a correction was made under the earlier one", async () => {
    const [first, next] = await two("2026-12", "40", "20");
    await countFrom(first);
    await suite.db.insert(api.balanceCorrections).values({
      employmentId: first,
      side: "time_off",
      fromAmount: 0,
      toAmount: mins("3"),
      takeBy: "2027-03-31",
      reason: "Agreed",
      createdAt: "2026-12-09T10:00:00.000Z",
    });
    await addToPayroll(next, "2026-12", "3", "2026-12-10T10:00:00.000Z");
    expect(await payroll(ana, "2026-12", "2026-12-11")).toBe(FULL);
  });

  it("are full time from before Waitron, when typed under the later one", async () => {
    const [first, next] = await two("2026-12", "20", "40");
    await countFrom(next, { owedMinutes: mins("3"), owedBy: "2027-03-31" });
    await addToPayroll(first, "2026-12", "3", "2026-12-10T10:00:00.000Z");
    expect(await payroll(ana, "2026-12", "2026-12-11")).toBe(FULL);
  });
});

describe("what a closing gave payroll for somebody who left", () => {
  const LEFT = { to: "2026-12-20", hours: "40", ...NO_HOLIDAYS };

  it("lists both changes for a leaver even when the payroll total is zero", async () => {
    await hire(ana, { from: "2026-11-01", ...LEFT, extra: "paid" });
    await work(ana, "2026-11-01", "166:46");
    await work(ana, "2026-12-01", "102:57");
    await give("2026-11", "2026-12");
    await work(ana, "2026-11-30", "1");
    await shorten("2026-12-01", 60);
    const changes = [
      { month: "2026-11", minutes: 60 },
      { month: "2026-12", minutes: -60 },
    ];
    const current = await totals(ana, "2027-01", at("2027-01-12"));
    expect(payrollOf(current)).toBe(NOTHING);
    expect(current.month.payrollChanges).toEqual(changes);
    expect(await listed("2027-01", "2027-01-12")).toEqual([ana]);
    await give("2027-01");
    const [closed] = await read("2027-01", at("2027-02-05"));
    expect(closed?.month.payrollChanges).toEqual(changes);
    expect(await listed("2027-02", "2027-02-05")).toEqual([]);
  });

  it("gets less under changes when hours on payroll are corrected down", async () => {
    const contract = await hire(ana, { from: "2026-11-01", ...LEFT });
    await work(ana, "2026-11-01", "167:16");
    await give("2026-11");
    await work(ana, "2026-12-01", "103:57");
    await addToPayroll(contract, "2026-12", "5:30", "2026-12-22T10:00:00.000Z");
    const december = "extra 0:00 5:30, changes 0:00 0:00";
    expect(await payroll(ana, "2026-12", "2026-12-28")).toBe(december);
    await give("2026-12");
    expect(await listed("2027-01", "2027-01-12")).toEqual([]);

    await shorten("2026-12-01", 30);
    const less = "extra 0:00 0:00, changes 0:00 -0:30";
    const person = await totals(ana, "2027-01", at("2027-01-12"));
    expect(payrollOf(person)).toBe(less);
    expect(person.runs[0]!.payrollChanges).toEqual([{ month: "2026-12", minutes: -30 }]);
    expect(person.runs[0]!.owed.lines).toContainEqual(
      expect.objectContaining({
        kind: "payroll",
        month: "2026-12",
        minutes: -300,
        reduction: { original: 330, less: 30 },
      }),
    );
    expect(person.runs[0]!.owed.totalMinutes).toBe(0);
    expect(await listed("2027-01", "2027-01-12")).toEqual([ana]);
    expect(await listed("2027-02", "2027-01-12")).toEqual([]);

    await give("2027-01");
    expect(await saved(contract)).toEqual({
      "2026-11": NOTHING,
      "2026-12": december,
      "2027-01": less,
    });
    expect(await listed("2027-01", "2027-02-05")).toEqual([ana]);
    expect(await payroll(ana, "2027-02", "2027-02-05")).toBe(NOTHING);
    expect(await listed("2027-02", "2027-02-05")).toEqual([]);
    await give("2027-02");
    expect(Object.keys(await saved(contract))).toEqual(["2026-11", "2026-12", "2027-01"]);
  });

  it("gets more under changes, and is owed nothing, when paid hours are corrected up", async () => {
    await hire(ana, { from: "2026-12-01", ...LEFT, extra: "paid" });
    await work(ana, "2026-12-01", "102:57");
    await give("2026-12");
    expect(await payroll(ana, "2026-12", "2027-01-05")).toBe("extra 0:00 2:00, changes 0:00 0:00");
    await work(ana, "2026-12-19", "0:30");
    const person = await totals(ana, "2027-01", at("2027-01-12"));
    expect(payrollOf(person)).toBe("extra 0:00 0:00, changes 0:00 0:30");
    expect(person.runs[0]!.owed.totalMinutes).toBe(0);
  });

  it("has the hours of a month still open only on that month", async () => {
    const terms = { hours: "40", extra: "paid", ...NO_HOLIDAYS } as const;
    const contract = await hire(ana, { from: "2026-12-31", to: "2027-01-02", ...terms });
    await work(ana, "2026-12-31", "8");
    await work(ana, "2027-01-02", "6:46");
    const december = "extra 0:00 2:17, changes 0:00 0:00";
    const january = "extra 0:00 2:00, changes 0:00 0:00";
    expect(await payroll(ana, "2026-12", "2027-01-03")).toBe(december);
    await give("2026-12", "2027-01");
    expect(await saved(contract)).toEqual({ "2026-12": december, "2027-01": january });
  });

  it("gets less for an old line whose hour was worked off since, and is owed that hour", async () => {
    const contract = await hire(ana, { from: "2026-09-01", ...LEFT });
    await work(ana, "2026-09-01", "175:26");
    await work(ana, "2026-10-01", "170:29");
    await give("2026-09");
    await addToPayroll(contract, "2026-10", "4", "2026-10-10T10:00:00.000Z");
    await give("2026-10");
    await shorten("2026-09-01", 60);
    await work(ana, "2026-11-01", "165:46");
    await give("2026-11");
    await work(ana, "2026-12-01", "100:57");
    const less = "extra 0:00 0:00, changes 0:00 -1:00";
    expect(await payroll(ana, "2026-12", "2026-12-20")).toBe(NOTHING);
    const person = await totals(ana, "2026-12", at("2026-12-21"));
    expect(payrollOf(person)).toBe(less);
    expect(owedBy(person)).toMatchObject({ total: "1:00", owed: ["1:00 by null"] });
    await give("2026-12");
    expect(await saved(contract)).toEqual({
      "2026-09": NOTHING,
      "2026-10": "extra 0:00 4:00, changes 0:00 0:00",
      "2026-11": NOTHING,
      "2026-12": less,
    });
  });

  it("is a row of zeros on the last contract while anything is left", async () => {
    const november = { to: "2026-11-30", hours: "40", ...NO_HOLIDAYS };
    const first = await hire(ana, { from: "2026-11-01", ...november, to: "2026-11-15" });
    const last = await hire(ana, { from: "2026-11-16", ...november });
    await work(ana, "2026-11-01", "169:46");
    const [ben, eva, kim] = [
      await seedPerson(suite.db, "Ben"),
      await seedPerson(suite.db, "Eva"),
      await seedPerson(suite.db, "Kim"),
    ];
    const holidays = await hire(ben, { from: "2026-11-01", to: "2026-11-30", hours: "40" });
    await work(ben, "2026-11-01", "8");
    const unknown = await hire(eva, { from: "2026-10-01", ...november });
    await suite.db
      .insert(api.beforeWaitron)
      .values({ employmentId: unknown, countFrom: "2026-11-15" });
    const nothing = await hire(kim, { from: "2026-11-01", ...november });
    await give("2026-11", "2026-12");
    expect(await saved(first)).toEqual({ "2026-11": NOTHING });
    for (const left of [last, holidays, unknown])
      expect(await saved(left)).toEqual({ "2026-11": NOTHING, "2026-12": NOTHING });
    expect(await saved(nothing)).toEqual({ "2026-11": NOTHING });
    expect(await listed("2026-12", "2027-01-05")).toEqual([ana, ben, eva].sort());
  });

  describe("in November, with everything put on December's payroll", () => {
    const NOVEMBER = { from: "2026-11-01", to: "2026-11-30", hours: "40" };
    const december = { month: "2026-12-01", createdAt: "2026-12-09T10:00:00.000Z" };
    const daysOn = async (month: string, today: string) =>
      (await totals(ana, month, at(today))).runs[0]!.payrollHolidayDays;

    it("is a row of the hours, and the person is on December's list alone", async () => {
      const contract = await hire(ana, { ...NOVEMBER, ...NO_HOLIDAYS });
      await work(ana, "2026-11-01", "169:46");
      await give("2026-11");
      await addToPayroll(contract, "2026-12", "5", december.createdAt);
      const person = await totals(ana, "2026-12", at("2026-12-10"));
      expect(person.runs[0]!.owed.totalMinutes).toBe(0);
      expect(await listed("2026-12", "2026-12-10")).toEqual([ana]);
      expect(await listed("2027-01", "2026-12-10")).toEqual([]);
      await give("2026-12");
      const hours = "extra 0:00 5:00, changes 0:00 0:00";
      expect(await saved(contract)).toEqual({ "2026-11": NOTHING, "2026-12": hours });
      expect(await listed("2026-12", "2027-01-05")).toEqual([ana]);
      expect(await listed("2027-01", "2027-01-05")).toEqual([]);
    });

    it("is a row of zeros on the last contract for days of holiday alone", async () => {
      const first = await hire(ana, { ...NOVEMBER, to: "2026-11-15" });
      const last = await hire(ana, { ...NOVEMBER, from: "2026-11-16" });
      await work(ana, "2026-11-01", "8");
      await give("2026-11");
      const { left: days } = (await totals(ana, "2026-12", at("2026-12-09"))).runs[0]!.holidays;
      expect(days).toBeGreaterThan(0);
      await suite.db
        .insert(api.payrollAdditions)
        .values({ ...december, employmentId: first, kind: "holidays", days, holidayYear: 2026 });
      expect((await totals(ana, "2026-12", at("2026-12-10"))).runs[0]!.holidays.left).toBe(0);
      expect(await daysOn("2026-12", "2026-12-10")).toBe(days);
      expect(await daysOn("2027-01", "2026-12-10")).toBe(0);
      expect(await listed("2026-12", "2026-12-10")).toEqual([ana]);
      expect(await listed("2027-01", "2026-12-10")).toEqual([]);
      await give("2026-12");
      expect(await saved(first)).toEqual({ "2026-11": NOTHING });
      expect(await saved(last)).toEqual({ "2026-11": NOTHING, "2026-12": NOTHING });
      expect(await daysOn("2026-12", "2027-01-05")).toBe(days);
      expect(await listed("2026-12", "2027-01-05")).toEqual([ana]);
      expect(await listed("2027-01", "2027-01-05")).toEqual([]);
    });

    it("is nothing for an addition that was removed", async () => {
      const employmentId = await hire(ana, { ...NOVEMBER, ...NO_HOLIDAYS });
      await work(ana, "2026-11-01", "169:46");
      const ben = await seedPerson(suite.db, "Ben");
      const bens = await hire(ben, { ...NOVEMBER, ...NO_HOLIDAYS });
      await work(ben, "2026-11-01", "164:46");
      await give("2026-11");
      expect(await listed("2026-12", "2026-12-10")).toEqual([ana]);
      await suite.db.insert(api.payrollAdditions).values([
        { ...december, employmentId, kind: "hours", minutes: mins("5") },
        { ...december, employmentId, kind: "holidays", days: 1, holidayYear: 2026 },
        { ...december, employmentId: bens, kind: "hours", minutes: mins("5") },
        { ...december, employmentId: bens, kind: "holidays", days: 1, holidayYear: 2026 },
      ]);
      const now = async () => {
        const [run] = (await totals(ana, "2026-12", at("2026-12-10"))).runs;
        return [hm(run!.owed.totalMinutes), run!.payrollHolidayDays];
      };
      expect(await payroll(ana, "2026-12", "2026-12-10")).toBe(
        "extra 0:00 5:00, changes 0:00 0:00",
      );
      expect(await now()).toEqual(["0:00", 1]);
      expect(await listed("2026-12", "2026-12-10")).toEqual([ana, ben].sort());
      await suite.db
        .update(api.payrollAdditions)
        .set({ removedAt: "2026-12-09T11:00:00.000Z", removedByPersonId: manager });
      expect(await payroll(ana, "2026-12", "2026-12-10")).toBe(NOTHING);
      expect(await now()).toEqual(["5:00", 0]);
      expect(await listed("2026-12", "2026-12-10")).toEqual([ana]);
      await give("2026-12");
      expect(await saved(employmentId)).toEqual({ "2026-11": NOTHING, "2026-12": NOTHING });
      expect(await saved(bens)).toEqual({ "2026-11": NOTHING });
      expect(await listed("2026-12", "2027-01-05")).toEqual([ana]);
      expect(await now()).toEqual(["5:00", 0]);
    });
  });
});
