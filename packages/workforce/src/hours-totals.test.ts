import { CORE_MIGRATIONS, withTransaction, type Transaction } from "@waitron/db";
import { seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { eq, sql } from "drizzle-orm";
import { AsyncLocalStorage } from "node:async_hooks";
import { StatementSync } from "node:sqlite";
import { setImmediate } from "node:timers/promises";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  copyRows,
  insertAbsence,
  insertDraftShift,
  seedPerson,
  seedRosterWeek,
} from "../test/fixtures.js";
import {
  at,
  clock,
  close,
  closeMonth,
  counted,
  hire,
  hm,
  mins,
  owedBy,
  read,
  run,
  suite,
  totals,
  winter,
  work,
} from "../test/hours-fixtures.js";
import * as api from "./index.js";
import { readFirstClockIns, readRecordedEntriesForPeople } from "./record-reads.js";

vi.mock("./record-reads.js", { spy: true });

const second = useVenueDb({ migrations: [CORE_MIGRATIONS, api.WORKFORCE_MIGRATIONS] });

const plan = (personId: string, day: string, starts: string, ends: string) =>
  insertDraftShift(suite.db, {
    personId,
    startsAt: winter(day, starts),
    startsOffsetMinutes: 60,
    endsAt: winter(day, ends),
    endsOffsetMinutes: 60,
  });
async function publish(...mondays: string[]): Promise<void> {
  for (const monday of mondays) {
    const id = await seedRosterWeek(suite.db, monday);
    await suite.db
      .update(api.rosterVersions)
      .set({ status: "published", publishedAt: "2026-12-01T09:00:00.000Z" })
      .where(eq(api.rosterVersions.id, id));
  }
}

/** The month with its minutes as text, after checking that the card's lines add up. */
function monthOf({ month }: api.PersonTotals) {
  const { leave, publicHolidays, differenceMinutes } = month;
  const lines =
    month.workedMinutes +
    month.rotaMinutes -
    month.withoutHoursRotaMinutes -
    month.contractMinutes +
    publicHolidays.minutes +
    leave.reduce((sum, { minutes }) => sum + minutes, 0) -
    month.beforeCountFromMinutes -
    month.withoutHoursMinutes;
  expect(lines).toBe(differenceMinutes ?? 0);
  return {
    worked: hm(month.workedMinutes),
    rota: hm(month.rotaMinutes),
    contract: hm(month.contractMinutes),
    holidays: `${publicHolidays.days} days ${hm(publicHolidays.minutes)}`,
    leave: leave.map(({ kind, days, minutes }) => `${kind} ${days} days ${hm(minutes)}`),
    difference: differenceMinutes === null ? null : hm(differenceMinutes),
    before: hm(month.beforeCountFromMinutes),
    without: hm(month.withoutHoursMinutes),
  };
}
describe("the design's people", () => {
  it.each([
    [undefined, "3:00", "16:00"],
    ["2026-12-10", "2:00", "17:00"],
  ] as const)(
    "shares one percent by contract dates ending %s and asks only about the excess",
    async (to, within, excess) => {
      const person = await seedPerson(suite.db, "Sam");
      await hire(person, {
        from: "2026-11-01",
        ...(to && { to }),
        hours: "40",
        extra: "either",
        figures: { yearToleranceBasisPoints: 100 },
      });
      await work(person, "2026-11-01", "183:46");
      await close("2026-11");
      const result = await totals(person, "2026-12", at("2026-12-01"));
      expect(owedBy(result)).toMatchObject({
        owed: [excess + " by 2027-03-31", within + " by 2027-11-30"],
        question: excess + " from 2026-11",
      });
    },
  );

  it("splits November by the two eligible months after part time ends", async () => {
    const person = await seedPerson(suite.db, "Sam");
    await hire(
      person,
      { from: "2026-01-01", hours: "30" },
      {
        from: "2026-11-01",
        hours: "40",
        extra: "either",
        figures: { yearToleranceBasisPoints: 100 },
      },
    );
    await work(person, "2026-11-01", "183:46");
    await close("2026-11");
    expect(owedBy(await totals(person, "2026-12", at("2026-12-05"))).question).toBe(
      "16:00 from 2026-11",
    );
  });

  describe("Javier, Either", () => {
    let javier: string;
    let contract: string;
    beforeEach(async () => {
      javier = await seedPerson(suite.db, "Javier");
      contract = await hire(javier, {
        figures: { allowanceEnabled: false },
        from: "2026-09-01",
        hours: "40",
        extra: "either",
      });
      await work(javier, "2026-09-01", "173:26");
      await work(javier, "2026-10-01", "168:29");
      await work(javier, "2026-11-01", "168:16");
      await close("2026-09", "2026-10", "2026-11");
    });
    it("is asked about what December will not use up", async () => {
      await work(javier, "2026-12-01", "139:45");
      // Each leaves 8 hours without the break.
      await plan(javier, "2026-12-29", "09:00", "17:15");
      await plan(javier, "2026-12-30", "09:00", "17:15");
      await publish("2026-12-28");
      const now = at("2026-12-28");
      const person = await totals(javier, "2026-12", now);
      expect(monthOf(person)).toEqual({
        worked: "139:45",
        rota: "16:00",
        contract: "177:09",
        holidays: "3 days 20:00",
        leave: [],
        difference: "-1:24",
        before: "0:00",
        without: "0:00",
      });
      expect(owedBy(person)).toEqual({
        total: "3:30",
        owed: ["3:30 by 2027-03-31"],
        makeUp: [],
        lines: ["month 2:00", "month -2:00", "month 3:30"],
        monthEnd: "-1:24 leaves 2:06",
        question: "2:06 from 2026-11",
        start: "2:06",
        most: "3:30",
      });
      expect(monthOf(await totals(javier, "2026-11", now))).toMatchObject({
        rota: "0:00",
        difference: "3:30",
      });
      await suite.db.insert(api.timeOffChoices).values({
        employmentId: contract,
        month: "2026-11-01",
        createdAt: "2026-12-28T10:00:00.000Z",
      });
      expect(owedBy(await totals(javier, "2026-12", now))).toMatchObject({ question: null });
    });
    it("takes an answer to the question from the hours it asked about, in the order of the day", async () => {
      await suite.db.insert(api.balanceCorrections).values({
        employmentId: contract,
        side: "time_off",
        fromAmount: mins("3:30"),
        toAmount: mins("4:30"),
        takeBy: "2027-06-30",
        reason: "Agreed",
        createdAt: "2026-12-07T10:00:00.000Z",
      });
      await suite.db.insert(api.payrollAdditions).values({
        employmentId: contract,
        month: "2026-12-01",
        kind: "hours",
        minutes: mins("1"),
        answersQuestion: true,
        createdAt: "2026-12-07T11:00:00.000Z",
      });
      expect(owedBy(await totals(javier, "2026-12", at("2026-12-08")))).toMatchObject({
        owed: ["2:30 by 2027-03-31", "1:00 by 2027-06-30"],
        lines: ["month 2:00", "month -2:00", "month 3:30", "correction 1:00", "payroll -1:00"],
        question: null,
      });
    });
  });

  it("sees Marta's month end once the draft week is published", async () => {
    const marta = await seedPerson(suite.db, "Marta");
    await hire(marta, { from: "2026-11-01", hours: "40" }, { from: "2026-12-01", hours: "30" });
    await work(marta, "2026-11-01", "158:46");
    await close("2026-11");
    await work(marta, "2026-12-01", "108:20");
    await plan(marta, "2026-12-27", "09:00", "19:15");
    await plan(marta, "2027-01-02", "09:00", "17:15");
    await publish("2026-12-21", "2027-01-04");
    const makeUp = ["6:00 from 2026-11 by 2027-11-30"];
    const draft = await totals(marta, "2026-12", at("2026-12-26"));
    expect(draft.month.rotaUntil).toBe("2026-12-27");
    const november = await totals(marta, "2026-11", at("2026-12-26"));
    expect(november.month.rotaUntil).toBeNull();
    expect(november.runs[0]!.year.rotaUntil).toBe("2026-12-27");
    expect(monthOf(draft)).toMatchObject({ rota: "10:00", difference: "0:29" });
    expect(owedBy(draft)).toMatchObject({ makeUp, monthEnd: null });
    await publish("2026-12-28");
    const person = await totals(marta, "2026-12", at("2026-12-26"));
    expect(person.month.rotaUntil).toBe("2026-12-31");
    expect(person.runs[0]!.year.rotaUntil).toBe("2026-12-31");
    expect(owedBy(person)).toMatchObject({ makeUp, monthEnd: "0:29 leaves -5:31" });
  });

  it("owes Hugo's hours at once, and sees each new clock-in", async () => {
    const hugo = await seedPerson(suite.db, "Hugo");
    await hire(hugo, { from: "2026-11-01", to: "2026-12-20", hours: "40", extra: "either" });
    await work(hugo, "2026-11-01", "167:16");
    await close("2026-11");
    await work(hugo, "2026-12-01", "99:57");
    const now = at("2026-12-22");
    const none = { question: null, monthEnd: null };
    const short = await totals(hugo, "2026-12", now);
    expect(short.runs[0]).toMatchObject({ startsOn: "2026-11-01", ending: "2026-12-20" });
    expect(owedBy(short)).toMatchObject({ ...none, owed: ["1:30 by null"], most: "1:30" });
    await work(hugo, "2026-12-15", "1");
    expect(owedBy(await totals(hugo, "2026-12", now))).toMatchObject({
      ...none,
      owed: ["2:30 by null"],
      start: "2:30",
    });
    await work(hugo, "2026-12-16", "3");
    expect(owedBy(await totals(hugo, "2026-12", now))).toMatchObject({
      ...none,
      owed: ["2:30 by null", "3:00 by null"],
      start: "5:30",
    });
  });

  it("owes Diego 9 hours, and 8 after 4 on payroll and a correction", async () => {
    const diego = await seedPerson(suite.db, "Diego");
    const employmentId = await hire(diego, {
      figures: { allowanceEnabled: false },
      from: "2026-08-01",
      hours: "40",
    });
    await work(diego, "2026-08-01", "178:29");
    await work(diego, "2026-09-01", "177:26");
    await work(diego, "2026-10-01", "160:29");
    await work(diego, "2026-11-01", "169:46");
    await close("2026-08", "2026-09", "2026-10", "2026-11");
    await work(diego, "2026-12-01", "169:29");
    await publish("2026-12-28");
    const now = at("2026-12-28");
    const person = await totals(diego, "2026-12", now);
    expect(monthOf(person)).toMatchObject({ difference: "12:20" });
    const months = ["month 8:00", "month 6:00", "month -10:00", "month 5:00"];
    expect(owedBy(person)).toMatchObject({
      owed: ["4:00 by 2027-01-31", "5:00 by 2027-03-31"],
      lines: months,
      monthEnd: null,
      start: "9:00",
      most: "9:00",
    });
    const hours = { employmentId, month: "2026-12-01", kind: "hours" as const };
    await suite.db.insert(api.payrollAdditions).values([
      { ...hours, minutes: mins("4"), createdAt: "2026-12-10T10:00:00.000Z" },
      {
        ...hours,
        minutes: mins("2"),
        createdAt: "2026-12-10T11:00:00.000Z",
        removedAt: "2026-12-10T12:00:00.000Z",
        removedByPersonId: diego,
      },
    ]);
    const correction = { employmentId, reason: "Agreed", createdAt: "2026-12-11T10:00:00.000Z" };
    await suite.db.insert(api.balanceCorrections).values([
      {
        ...correction,
        side: "time_off",
        fromAmount: mins("5"),
        toAmount: mins("8"),
        takeBy: "2027-04-30",
      },
      { ...correction, side: "holidays", fromAmount: 3, toAmount: 90, holidayYear: 2026 },
    ]);
    const december = await totals(diego, "2026-12", now);
    expect(december.month.payrollMinutes).toBe(240);
    expect(owedBy(december)).toMatchObject({
      total: "8:00",
      owed: ["5:00 by 2027-03-31", "3:00 by 2027-04-30"],
      lines: [...months, "payroll -4:00", "correction 3:00"],
    });
  });
});

describe("the day a person's hours count from", () => {
  it("is the one stored last, and never before the venue's first clock-in", async () => {
    const eva = await seedPerson(suite.db, "Eva");
    const employmentId = await hire(eva, { from: "2026-11-01", hours: "40" });
    await clock(eva, "in", winter("2026-11-10", "09:00"));
    await clock(eva, "out", winter("2026-11-10", "21:00"));
    await work(eva, "2026-11-16", "8");
    const createdAt = "2026-11-20T10:00:00.000Z";
    await suite.db
      .insert(api.beforeWaitron)
      .values({ employmentId, countFrom: "2026-11-01", createdAt });
    const early = await totals(eva, "2026-11", at("2026-11-20"));
    expect(early.runs[0]!.countFrom).toBe("2026-11-10");
    expect(monthOf(early)).toMatchObject({ difference: "-100:00", before: "0:00" });

    await suite.db.insert(api.beforeWaitron).values({
      employmentId,
      countFrom: "2026-11-15",
      owedMinutes: mins("2"),
      owedBy: "2027-01-31",
      createdAt,
    });
    const late = await totals(eva, "2026-11", at("2026-11-20"));
    expect(late.runs[0]!.countFrom).toBe("2026-11-15");
    expect(monthOf(late)).toMatchObject({
      worked: "20:00",
      contract: "91:26",
      before: "12:00",
      without: "0:00",
      difference: "-83:26",
    });
    expect(owedBy(late)).toMatchObject({ owed: ["2:00 by 2027-01-31"], lines: ["before 2:00"] });
  });

  it("starts by default at the first clock-in, or today, but not before the contract", async () => {
    const [eva, ben] = [await seedPerson(suite.db, "Eva"), await seedPerson(suite.db, "Ben")];
    const now = at("2026-11-20");
    const first = (personId: string, contractStart: string) =>
      run((tx) => api.defaultCountFrom(tx, { personId, contractStart, now }));
    expect(await first(eva, "2026-01-01")).toBe("2026-11-20");
    expect(await first(eva, "2026-12-01")).toBe("2026-12-01");
    await work(ben, "2026-11-10", "8");
    await work(eva, "2026-11-12", "8");
    expect(await first(eva, "2026-01-01")).toBe("2026-11-12");
    expect(await first(eva, "2026-11-11")).toBe("2026-11-11");
    expect(await first(eva, "2026-11-15")).toBe("2026-11-15");
    await hire(eva, { from: "2026-11-11", hours: "40" });
    expect((await totals(eva, "2026-11", now)).runs[0]!.countFrom).toBe("2026-11-11");
  });
});

describe("a month", () => {
  let eva: string;
  beforeEach(async () => {
    eva = await seedPerson(suite.db, "Eva");
  });

  it.each([
    [0, 360],
    [120, 0],
    [120, 360],
  ])("separates %i worked and %i planned minutes after the contract ends", async (worked, rota) => {
    await hire(eva, { from: "2026-12-14", to: "2026-12-20", hours: "35" });
    await work(eva, "2026-12-14", "5");
    if (worked) await work(eva, "2026-12-22", "2");
    if (rota) {
      await plan(eva, "2026-12-29", "09:00", "15:00");
      await publish("2026-12-28");
    }
    const person = await totals(eva, "2026-12", at("2026-12-28"));
    expect(person.month).toMatchObject({
      withoutHoursMinutes: worked,
      withoutHoursRotaMinutes: rota,
      rotaMinutes: rota,
    });
    expect(monthOf(person).difference).toBe("-30:00");
  });

  it("has two runs of contracts around a gap, the running one first", async () => {
    const first = await hire(eva, { from: "2026-12-01", to: "2026-12-10", hours: "40" });
    const next = await hire(eva, { from: "2026-12-20", to: "2026-12-24", hours: "40" });
    const touching = await hire(eva, { from: "2026-12-25", hours: "40" });
    await hire(eva, { from: "2027-02-01", hours: "40" });
    await suite.db
      .update(api.employments)
      .set({ endDate: "2027-01-10" })
      .where(eq(api.employments.id, touching));
    for (const day of ["01", "15", "21"]) await work(eva, `2026-12-${day}`, "8");
    const person = await totals(eva, "2026-12", at("2026-12-28"));
    expect(person.runs).toMatchObject([
      {
        employmentIds: [next, touching],
        startsOn: "2026-12-20",
        ending: "2027-01-10",
        countFrom: "2026-12-20",
      },
      { employmentIds: [first], startsOn: "2026-12-01", ending: "2026-12-10" },
    ]);
    // 8:00 less 43:49, and 8:00 less 61:54 in two contracts.
    expect(monthOf(person)).toMatchObject({
      worked: "24:00",
      holidays: "3 days 20:00",
      without: "8:00",
      difference: "-89:43",
    });
    expect(await read("2026-12", at("2026-12-28"))).toEqual([person]);
    const { runs } = await totals(eva, "2027-02", at("2027-01-15"));
    expect(runs.map(({ startsOn }) => startsOn)).toEqual([
      "2026-12-20",
      "2026-12-01",
      "2027-02-01",
    ]);
  });

  it("has the work past midnight on its last day", async () => {
    await hire(eva, { from: "2026-12-31", hours: "40" });
    await clock(eva, "in", winter("2026-12-31", "20:00"));
    await clock(eva, "out", winter("2027-01-01", "03:00"));
    const now = at("2027-01-02");
    expect(monthOf(await totals(eva, "2026-12", now))).toMatchObject({ worked: "7:00" });
    expect(monthOf(await totals(eva, "2027-01", now))).toMatchObject({ worked: "0:00" });
  });

  it("counts a shift while it is worked, and not one left early or missed", async () => {
    await hire(eva, { from: "2026-12-01", hours: "40" });
    await plan(eva, "2026-12-14", "09:00", "17:15");
    await plan(eva, "2026-12-14", "19:00", "21:00");
    await publish("2026-12-14");
    const rotaAt = async (time: string) =>
      monthOf(await totals(eva, "2026-12", at("2026-12-14", time)));
    expect(await rotaAt("12:00")).toMatchObject({ worked: "0:00", rota: "10:00" });
    await clock(eva, "in", winter("2026-12-14", "09:05"));
    expect(await rotaAt("12:00")).toMatchObject({ worked: "0:00", rota: "10:00" });
    await clock(eva, "out", winter("2026-12-14", "11:05"));
    expect(await rotaAt("12:00")).toMatchObject({ worked: "2:00", rota: "2:00" });
    expect(await rotaAt("22:00")).toMatchObject({ worked: "2:00", rota: "0:00" });
  });

  it("takes the break from a shift that goes on from one of the day before", async () => {
    await hire(eva, { from: "2026-12-01", hours: "40" });
    for (const [starts, ends] of [
      [winter("2026-12-14", "22:00"), winter("2026-12-15", "06:45")],
      [winter("2026-12-15", "06:45"), winter("2026-12-15", "11:45")],
    ])
      await insertDraftShift(suite.db, {
        personId: eva,
        startsAt: starts,
        startsOffsetMinutes: 60,
        endsAt: ends,
        endsOffsetMinutes: 60,
      });
    await publish("2026-12-14");
    const person = await totals(eva, "2026-12", at("2026-12-15", "06:30"));
    expect(monthOf(person)).toMatchObject({ rota: "4:45" });
  });

  it.each([
    ["from an hour before the shift", "08:00", [], "5:00", "4:00"],
    ["with half an hour's break", "09:00", ["10:00", "10:30"], "3:30", "4:30"],
  ])(
    "takes the morning worked %s off a shift gone back to",
    async (_name, start, rest, ...left) => {
      await hire(eva, { from: "2026-12-01", hours: "40" });
      await plan(eva, "2026-12-14", "09:00", "17:15");
      await publish("2026-12-14");
      const clockAt = (kind: Parameters<typeof clock>[1], time: string) =>
        clock(eva, kind, winter("2026-12-14", time));
      await clockAt("in", start);
      for (const [index, time] of rest.entries())
        await clockAt(index === 0 ? "break_start" : "break_end", time);
      await clockAt("out", "13:00");
      await clockAt("in", "13:30");
      const person = await totals(eva, "2026-12", at("2026-12-14", "14:00"));
      expect(monthOf(person)).toMatchObject({ worked: left[0], rota: left[1] });
    },
  );

  it("counts shifts worked through whole until the clock-out", async () => {
    await hire(eva, { from: "2026-12-01", hours: "40" });
    await plan(eva, "2026-12-14", "10:00", "13:00");
    await plan(eva, "2026-12-14", "13:00", "16:00");
    await publish("2026-12-14");
    await clock(eva, "in", winter("2026-12-14", "10:00"));
    const rotaAt = async (time: string) =>
      monthOf(await totals(eva, "2026-12", at("2026-12-14", time)));
    for (const time of ["12:59", "13:01", "16:01"])
      expect(await rotaAt(time)).toMatchObject({ worked: "0:00", rota: "6:00" });
    await clock(eva, "out", winter("2026-12-14", "16:05"));
    expect(await rotaAt("16:06")).toMatchObject({ worked: "6:05", rota: "0:00" });
  });

  it("counts a night shift while it is worked, also after the day changes", async () => {
    await hire(eva, { from: "2026-12-01", hours: "40" });
    await insertDraftShift(suite.db, {
      personId: eva,
      startsAt: winter("2026-12-31", "22:00"),
      startsOffsetMinutes: 60,
      endsAt: winter("2027-01-01", "07:00"),
      endsOffsetMinutes: 60,
    });
    await publish("2026-12-28");
    await clock(eva, "in", winter("2026-12-31", "22:00"));
    const december = async (time: string) =>
      monthOf(await totals(eva, "2026-12", at("2027-01-01", time)));
    expect(await december("05:30")).toMatchObject({ worked: "0:00", rota: "8:45" });
    expect(await december("06:30")).toMatchObject({ worked: "0:00", rota: "8:45" });
    await close("2026-12");
    expect(await december("06:30")).toMatchObject({ rota: "0:00" });
  });

  it("takes one break from shifts that go on into the next month", async () => {
    await hire(eva, { from: "2026-12-01", hours: "40" });
    for (const [starts, ends] of [
      [winter("2026-12-31", "16:00"), winter("2027-01-01", "00:30")],
      [winter("2027-01-01", "00:30"), winter("2027-01-01", "03:00")],
    ])
      await insertDraftShift(suite.db, {
        personId: eva,
        startsAt: starts,
        startsOffsetMinutes: 60,
        endsAt: ends,
        endsOffsetMinutes: 60,
      });
    await publish("2026-12-28");
    const now = at("2026-12-30");
    expect(monthOf(await totals(eva, "2026-12", now))).toMatchObject({ rota: "8:30" });
    expect(monthOf(await totals(eva, "2027-01", now))).toMatchObject({ rota: "2:15" });
  });

  it("counts a public holiday in leave by the rule of that day, as the year does", async () => {
    const { personId } = await counted({ from: "2026-12-08", to: "2026-12-10", hours: "42" });
    const [profile] = await suite.db.select().from(api.ruleProfileVersions);
    const figures = { ...profile!.figures, publicHolidaysUseLeave: false };
    await suite.db
      .insert(api.ruleProfileVersions)
      .values({ profileId: profile!.profileId, startsOn: "2026-12-09", figures });
    await holiday(personId, "2026-12-08");
    const person = await totals(personId, "2026-12", at("2026-12-10"));
    expect(monthOf(person)).toMatchObject({
      holidays: "0 days 0:00",
      leave: ["holiday 1 days 6:00"],
      difference: "-12:00",
    });
    expect(person.runs[0]!.holidays.taken).toBe(1);
  });

  it("adds up leave across a change of terms, and has the whole year in July too", async () => {
    await hire(eva, { from: "2026-01-01", hours: "40" }, { from: "2026-07-16", hours: "30" });
    await work(eva, "2026-01-01", "8");
    await holiday(eva, "2026-07-10", "2026-07-20");
    const july = await totals(eva, "2026-07", at("2026-07-20"));
    // Six days at 40 hours a week and five at 30.
    expect(monthOf(july)).toMatchObject({ leave: ["holiday 11 days 55:42"] });
    const { contractMinutes } = july.runs[0]!.year;
    const december = await totals(eva, "2026-12", at("2026-12-28"));
    expect(december.runs[0]!.year.contractMinutes).toBe(contractMinutes);
    expect(hm(contractMinutes)).toBe("1718:35");
  });

  it("asks for nothing when public holidays fall inside a month of leave", async () => {
    await hire(eva, {
      from: "2026-12-01",
      hours: "40",
      figures: { publicHolidaysUseLeave: false },
    });
    const leave = { personId: eva, startsOn: "2026-11-20", endsOn: "2027-01-10" };
    await insertAbsence(suite.db, { ...leave, status: "approved" });
    // `createAbsence` refuses a second one over the same days; the database does not.
    await insertAbsence(suite.db, { ...leave, status: "approved" });
    const asked = { ...leave, startsOn: "2026-11-19", status: "requested" };
    await insertAbsence(suite.db, { ...asked, kind: "sick_leave" });
    expect(monthOf(await totals(eva, "2026-12", at("2026-12-01")))).toMatchObject({
      contract: "177:09",
      holidays: "3 days 17:09",
      leave: ["holiday 28 days 160:00"],
      difference: "0:00",
    });
  });

  it("counts public holiday work by the business day at clock-in", async () => {
    await work(eva, "2026-12-24", "3");
    await run(async (tx) => {
      await clock(eva, "in", "2026-12-25T21:00:00.000Z", tx);
      await clock(eva, "out", "2026-12-26T01:30:00.000Z", tx);
      await clock(eva, "in", "2026-12-26T03:00:00.000Z", tx);
      await clock(eva, "out", "2026-12-26T04:00:00.000Z", tx);
    });
    await work(eva, "2027-01-01", "6");
    const december = await totals(eva, "2026-12", at("2027-01-02"));
    expect(december.month.publicHolidayWorkedMinutes).toBe(330);
    expect(december.month.nightWorkedMinutes).toBe(330);
  });

  it("uses the profile at clock-in and deducts only the part of a break inside the night", async () => {
    await hire(eva, {
      from: "2026-12-01",
      hours: "40",
      figures: {
        night: { startMinute: 1380, endMinute: 300, warn: false, extraBasisPoints: null },
      },
    });
    await run(async (tx) => {
      await clock(eva, "in", winter("2026-12-05", "21:00"), tx);
      await clock(eva, "break_start", winter("2026-12-05", "22:50"), tx);
      await clock(eva, "break_end", winter("2026-12-05", "23:15"), tx);
      await clock(eva, "out", winter("2026-12-06", "01:00"), tx);
    });
    const december = await totals(eva, "2026-12", at("2027-01-02"));
    expect(december.month.nightWorkedMinutes).toBe(105);
  });

  it("asks for nothing under a contract whose only day is a public holiday", async () => {
    await hire(eva, { from: "2026-12-25", to: "2026-12-25", hours: "40" });
    expect(monthOf(await totals(eva, "2026-12", at("2026-12-25")))).toMatchObject({
      contract: "5:43",
      holidays: "1 days 5:43",
      difference: "0:00",
    });
  });

  it("counts the selected year across months without a contract", async () => {
    await work(eva, "2025-12-31", "2");
    await work(eva, "2026-11-30", "5:15");
    await work(eva, "2026-12-01", "8");
    await work(eva, "2027-01-01", "1");
    const person = await totals(eva, "2026-12", at("2027-01-02"));
    expect(person.month.workedMinutes).toBe(480);
    expect(person.yearWorkedMinutes).toBe(795);
  });

  it("has no difference without a contract, or with 0 hours a week", async () => {
    await work(eva, "2026-12-01", "8");
    const without = { worked: "8:00", contract: "0:00", without: "8:00", difference: null };
    const person = await totals(eva, "2026-12", at("2026-12-02"));
    expect(person.runs).toEqual([]);
    expect(monthOf(person)).toMatchObject(without);
    await hire(eva, { from: "2026-12-01", hours: "0" });
    expect(monthOf(await totals(eva, "2026-12", at("2026-12-02")))).toMatchObject(without);
  });

  it.each([
    ["30", "40"],
    ["40", "30"],
  ])("counts only full-time months across a July change from %s to %s", async (first, second) => {
    await hire(eva, { from: "2026-01-01", hours: first }, { from: "2026-07-01", hours: second });
    const [person] = await run((tx) =>
      api.readHoursTotals(tx, {
        personIds: [eva],
        month: "2026-12",
        paidYearMonth: "2026-12",
        now: at("2026-12-10"),
        policy: null,
      }),
    );
    expect(person!.runs[0]!.paidYear?.limitMinutes).toBe(2400);
    if (second === "40") {
      expect(person!.runs[0]!.year.mostMinutes).toBe(10920);
      expect(person!.runs[0]!.year.allowanceMinutes).toBe(5460);
    }
  });

  it("keeps the name of full-time hours owed after switching to part time", async () => {
    await hire(eva, { from: "2026-10-01", hours: "40" }, { from: "2026-11-01", hours: "30" });
    await work(eva, "2026-10-01", "174:29");
    await close("2026-10");
    const [person] = await run((tx) =>
      api.readHoursTotals(tx, {
        personIds: [eva],
        month: "2026-11",
        paidYearMonth: "2026-11",
        now: at("2026-11-10"),
        policy: null,
      }),
    );
    expect(person!.runs[0]!.owed.totalMinutes).toBe(240);
    expect(person!.runs[0]!.payrollFullTime).toBe(true);
    expect(person!.runs[0]!.paidYear?.limitMinutes).toBe(400);
  });

  it("counts overdue full-time excess against the paid limit without adding it to the payroll file", async () => {
    await hire(eva, {
      from: "2026-08-03",
      to: "2026-08-09",
      hours: "40",
      extra: "time_off",
      figures: { allowanceEnabled: false, maxPaidYearMinutes: 4800 },
    });
    await work(eva, "2026-08-03", "44");
    const [person] = await run((tx) =>
      api.readHoursTotals(tx, {
        personIds: [eva],
        month: "2026-08",
        paidYearMonth: "2026-08",
        now: at("2027-01-01"),
        policy: null,
      }),
    );
    const first = person!.runs[0]!;
    expect(first.owed.totalMinutes).toBe(240);
    expect(first.payroll.extra.fullTimeMinutes).toBe(0);
    expect(first.paidYear?.minutes).toBe(240);
    expect(first.paidYear?.limitMinutes).toBe(90);
    const [later] = await run((tx) =>
      api.readHoursTotals(tx, {
        personIds: [eva],
        month: "2026-08",
        paidYearMonth: "2027-01",
        now: at("2027-01-01"),
        policy: null,
      }),
    );
    expect(later!.runs[0]!.paidYear).toBeUndefined();
    expect(first.paidYear?.profile).toMatch(/^Profile /);
    expect(first.owed.forPayroll.entries?.[0]?.overdueYear).toBe(2026);
  });

  it("compares two contracts that touch each on its own", async () => {
    await hire(eva, { from: "2026-12-01", to: "2026-12-07", hours: "40", extra: "paid" });
    await hire(eva, { from: "2026-12-08", to: "2026-12-14", hours: "40", extra: "paid" });
    await work(eva, "2026-12-01", "40");
    const { owed } = (await totals(eva, "2026-12", at("2026-12-20"))).runs[0]!;
    // 40 hours asked, less 6:40 for the public holiday of each week.
    expect(hm(owed.extraByMonth.get("2026-12")!.fullTimeMinutes)).toBe("6:40");
  });

  it("gives a choice made after midnight to the business day before", async () => {
    const employmentId = await hire(eva, { from: "2026-11-01", hours: "40" });
    await suite.db.insert(api.balanceCorrections).values({
      employmentId,
      side: "make_up",
      fromAmount: 0,
      toAmount: mins("3"),
      reason: "Agreed",
      createdAt: winter("2026-12-01", "03:00"),
    });
    expect(owedBy(await totals(eva, "2026-12", at("2026-12-02")))).toMatchObject({
      makeUp: ["3:00 from 2026-11 by 2027-11-30"],
    });
  });

  it("pays hours from before Waitron by the terms of the day counting starts", async () => {
    const extraHours = { kind: "time_off" as const, backMinutesPerHour: 120, months: 4 };
    const employmentId = await hire(
      eva,
      { from: "2026-11-01", hours: "40" },
      { from: "2026-12-01", hours: "30", figures: { extraHours } },
    );
    await suite.db.insert(api.beforeWaitron).values({
      employmentId,
      countFrom: "2026-11-01",
      owedMinutes: mins("2"),
      owedBy: "2027-06-30",
    });
    await suite.db.insert(api.payrollAdditions).values({
      employmentId,
      month: "2026-12-01",
      kind: "hours",
      minutes: mins("2"),
      createdAt: "2026-12-03T10:00:00.000Z",
    });
    const { owed } = (await totals(eva, "2026-12", at("2026-12-04"))).runs[0]!;
    expect(owed.totalMinutes).toBe(0);
    expect(owed.extraByMonth.get("2026-12")).toEqual({
      partTimeMinutes: 0,
      fullTimeMinutes: mins("2"),
    });
  });

  it("gives a choice made after the contract ended the rules of its last day", async () => {
    const extraHours = { kind: "time_off" as const, backMinutesPerHour: 90, months: 4 };
    const ended = { from: "2026-12-01", to: "2026-12-20", hours: "40" };
    const employmentId = await hire(eva, { ...ended, figures: { extraHours } });
    await suite.db.insert(api.balanceCorrections).values({
      employmentId,
      side: "time_off",
      fromAmount: 0,
      toAmount: mins("1:30"),
      reason: "Agreed",
      createdAt: "2026-12-22T10:00:00.000Z",
    });
    expect(owedBy(await totals(eva, "2026-12", at("2026-12-23")))).toMatchObject({
      owed: ["1:30 by null"],
      most: "1:00",
    });
  });

  it("lists who has a contract or hours in it, or was left with hours owed", async () => {
    const [ben, zoe, max, kim] = [
      await seedPerson(suite.db, "Ben"),
      await seedPerson(suite.db, "Zoe"),
      await seedPerson(suite.db, "Max"),
      await seedPerson(suite.db, "Kim"),
    ];
    const none = { figures: { holidayDays: 0 } };
    const november = { from: "2026-11-01", to: "2026-11-30", hours: "40", ...none };
    await hire(eva, november);
    await work(eva, "2026-11-01", "166:46");
    await hire(kim, november);
    await work(kim, "2026-11-01", "100");
    await hire(ben, { from: "2026-12-01", hours: "40" });
    await work(zoe, "2026-12-01", "8");
    await close("2026-11");
    const listed = async (month: string) =>
      (await read(month, at("2027-01-05"))).map(({ personId }) => personId);
    expect(await listed("2026-11")).toEqual([eva, kim].sort());
    expect(await listed("2026-12")).toEqual([eva, ben, zoe].sort());
    expect(await listed("2027-01")).toEqual([eva, ben].sort());
    await close("2026-12");
    expect(await listed("2026-12")).toEqual([ben, zoe].sort());
    const asked = await read("2026-12", at("2027-01-05"), [zoe, max]);
    expect(asked.map(({ personId }) => personId)).toEqual([zoe, max]);
  });
});

const holiday = (personId: string, startsOn: string, endsOn = startsOn) =>
  insertAbsence(suite.db, { personId, startsOn, endsOn, status: "approved" });

describe("the year", () => {
  it("counts automatic payroll against only the part-time Rota year limit", async () => {
    const full = await counted({ from: "2026-01-01", extra: "paid" });
    const part = await counted({ from: "2026-01-01", hours: "20", extra: "paid" });
    await work(full.personId, "2026-02-01", "165");
    await work(part.personId, "2026-02-01", "85");
    await close("2026-02");
    const { people } = await run((tx) => api.readSeasonContracts(tx, 2026, at("2026-03-05"), []));
    expect(people.find((p) => p.personId === part.personId)?.extraMinutes).toBe(300);
    expect(people.find((p) => p.personId === full.personId)?.extraMinutes).toBe(0);
  });
  it.each([
    ["186:40", 400, false],
    ["205", 1500, true],
  ] as const)(
    "clears the shortfall before the Rota year limit at %s",
    async (worked, extraMinutes, past) => {
      const { personId } = await counted({
        from: "2026-01-01",
        figures: { yearToleranceBasisPoints: 100 },
      });
      await work(personId, "2026-01-01", "143:49");
      await work(personId, "2026-02-01", worked);
      await close("2026-01");
      const expected = { ordinaryMinutes: mins("323:49"), extraMinutes };
      expect.soft(await rotaYear("2026-03-05")).toMatchObject(expected);
      await close("2026-02");
      expect.soft(await rotaYear("2026-03-05")).toMatchObject(expected);
      expect((await totals(personId, "2026-02", at("2026-03-05"))).runs[0]!.year.past).toBe(past);
    },
  );

  async function rotaYear(day: string) {
    const { people } = await run((tx) => api.readSeasonContracts(tx, 2026, at(day), []));
    return people[0]!;
  }

  it.each([
    [60, false],
    [80, true],
  ] as const)(
    "with %i hours, warns in Hours when the published rota crosses the limit while Year keeps worked hours",
    async (hours, past) => {
      const { personId } = await counted({
        from: "2026-01-01",
        figures: { yearToleranceBasisPoints: 100 },
      });
      await work(personId, "2026-01-01", "177:49");
      await close("2026-01");
      await work(personId, "2026-02-01", "90");
      const february = () => totals(personId, "2026-02", at("2026-02-15"));

      for (let day = 16; day < 16 + hours / 10; day++) {
        await plan(personId, `2026-02-${day}`, "09:00", "19:15");
      }
      await publish("2026-02-16", "2026-02-23");
      const projected = await february();
      expect(projected.month.rotaMinutes).toBe(mins(String(hours)));
      expect(await rotaYear("2026-02-15")).toMatchObject({
        extraMinutes: mins("14"),
        limitMinutes: mins("18"),
      });
      expect(projected.runs[0]!.year.past).toBe(past);
    },
  );

  it("keeps the same eleven hours and twenty minutes for March before and after February closes", async () => {
    const { personId } = await counted({
      from: "2026-01-01",
      figures: { yearToleranceBasisPoints: 100 },
    });
    await work(personId, "2026-01-01", "143:49");
    await work(personId, "2026-02-01", "186:40");
    await close("2026-01");
    const week = "2026-03-09";
    const left = () =>
      run(async (tx) => {
        const data = await api.readWorkRules(tx, { personIds: [personId] });
        const rules = await api.readWeekRules(tx, week, [personId], at("2026-03-05"), {
          data,
          shifts: [],
        });
        return rules.weekAllowanceMinutes?.[week]?.[personId];
      });
    expect.soft(await left()).toBe(mins("11:20"));
    await close("2026-02");
    expect(await left()).toBe(mins("11:20"));
  });

  it("frees paid allowance in both the Rota year and Hours", async () => {
    const { personId, employmentId } = await counted({
      from: "2026-01-01",
      figures: { yearToleranceBasisPoints: 100, maxPaidYearMinutes: 4800 },
    });
    await work(personId, "2026-01-01", "177:49");
    await work(personId, "2026-02-01", "174");
    await close("2026-01", "2026-02");
    const past = async () =>
      (await totals(personId, "2026-02", at("2026-03-05"))).runs[0]!.year.past;
    expect(await past()).toBe(true);
    expect(await rotaYear("2026-03-05")).toMatchObject({
      extraMinutes: mins("28"),
      limitMinutes: mins("18"),
    });
    await suite.db.insert(api.payrollAdditions).values({
      employmentId,
      month: "2026-02-01",
      kind: "hours",
      minutes: mins("12"),
      createdAt: "2026-02-10T10:00:00.000Z",
    });
    expect
      .soft(await rotaYear("2026-03-05"))
      .toMatchObject({ extraMinutes: mins("16"), ordinaryMinutes: mins("323:49") });
    expect(await past()).toBe(false);
    const rules = await run(async (tx) =>
      api.readWeekRules(tx, "2026-02-09", [personId], at("2026-03-05"), {
        data: await api.readWorkRules(tx, { personIds: [personId] }),
        shifts: [],
      }),
    );
    expect(rules.yearExtra?.[personId]).toEqual({
      weekStart: "2026-02-09",
      months: [],
      usedMinutes: mins("16"),
      limitMinutes: mins("18"),
      paid: { minutes: mins("12"), limitMinutes: mins("80") },
    });
  });

  it("starts the Rota year with known hours and leaves unknown holidays uncounted", async () => {
    const countFrom = "2026-11-01";
    const { personId } = await counted({ from: "2024-01-01" }, { countFrom });
    await work(personId, countFrom, "164:46");
    expect(await rotaYear("2026-12-01")).toMatchObject({
      since: countFrom,
      contractMinutes: mins("321:55"),
      ordinaryMinutes: mins("164:46"),
      holidays: { unknown: 2026, countFrom },
    });
  });

  it("keeps an ended contract in Totals without cancelling the Rota year shortfall", async () => {
    const { personId } = await counted({ from: "2026-06-01" });
    await hire(personId, { from: "2026-03-01", to: "2026-04-30", hours: "40" });
    await work(personId, "2026-03-01", "197:09");
    await work(personId, "2026-04-01", "158:06");
    await work(personId, "2026-06-01", "151:26");
    await close("2026-03", "2026-04", "2026-06");
    const { runs } = await totals(personId, "2026-06", at("2026-07-05"));
    expect(runs.map((r) => r.owed.totalMinutes)).toEqual([-1200, 1200]);
    expect((await rotaYear("2026-07-05")).balance?.totalMinutes).toBe(-1200);
    expect((await rotaYear("2026-05-05")).balance).toBeNull();
  });
  async function yearOf(personId: string, month = "2026-12") {
    const { year } = (await totals(personId, month, at("2026-12-28"))).runs[0]!;
    return {
      since: year.since,
      worked: hm(year.workedMinutes),
      contract: hm(year.contractMinutes),
      difference: hm(year.differenceMinutes),
      before: year.beforeMinutes === null ? null : hm(year.beforeMinutes),
      closed: hm(year.closedMinutes),
      most: hm(year.mostMinutes!),
    };
  }

  it("keeps all 130 hours from 11 April on an agreement of 1800 hours", async () => {
    const { personId } = await counted({
      from: "2026-04-11",
      figures: { fullTimeYearMinutes: 108000 },
    });
    expect((await yearOf(personId)).most).toBe("130:00");
  });

  it("shares the allowance and shortfall by contract dates, including each separate season", async () => {
    const { personId } = await counted({ from: "2026-07-01" });
    await hire(personId, { from: "2026-01-01", to: "2026-03-31", hours: "40" });
    const { runs } = await totals(personId, "2026-12", at("2026-12-28"));
    expect(runs.map(({ year }) => [year.allowanceMinutes, year.mostMinutes])).toEqual([
      [5460, 5460],
      [2700, 2700],
    ]);
  });

  it("gives Diego's 2026, its difference to the month asked for", async () => {
    const { personId } = await counted({ from: "2026-01-01" });
    expect((await yearOf(personId)).most).toBe("182:00");
    await holiday(personId, "2026-07-01", "2026-07-27");
    await holiday(personId, "2026-12-28", "2026-12-30");
    // What each month asks for, with August 8 h over, September 6, November 5 and December 12:20,
    // and October 10 short.
    const worked = ["163:49", "160", "177:09", "158:06", "163:49", "171:26", "22:51"];
    worked.push("178:29", "177:26", "160:29", "169:46", "152:20");
    for (const [index, time] of worked.entries())
      await work(personId, `2026-${String(index + 1).padStart(2, "0")}-01`, time);
    await close("2026-10");
    const december = await yearOf(personId);
    expect(december).toMatchObject({
      contract: "1834:20",
      difference: "21:20",
      closed: "-10:00",
      most: "182:00",
    });
    expect(await yearOf(personId, "2026-11")).toEqual({ ...december, difference: "9:00" });
  });

  it("counts only holidays within the hours shown for the selected year", async () => {
    const before = { countFrom: "2026-11-01", holidayDays: 20 };
    const { personId, employmentId } = await counted({ from: "2026-01-01" }, before);
    await holiday(personId, "2026-12-29", "2026-12-30");
    const selected = async () =>
      (await totals(personId, "2026-12", at("2027-01-04"))).runs[0]!.year;
    expect((await selected()).contractHolidayDays).toBe(2);
    await suite.db.insert(api.beforeWaitron).values({ employmentId, ...before, workedMinutes: 0 });
    expect((await selected()).contractHolidayDays).toBe(22);
  });

  it("warns when part-time work reaches a full month, counting only worked time", async () => {
    const { personId } = await counted({ from: "2026-01-01", hours: "30" });
    await work(personId, "2026-01-01", "177:08");
    await work(personId, "2026-02-01", "160");
    const { people } = await run((tx) => api.readSeasonContracts(tx, 2026, at("2026-12-28"), []));
    expect(people[0]!.fullTimeMonths).toEqual([
      { month: "2026-02", minutes: 9600, fullTimeMinutes: 9600 },
    ]);
  });

  it("has Sofia's hours before 1 November when they are typed, or starts that day", async () => {
    const before = { countFrom: "2026-11-01", holidayDays: 26 };
    const typed = { ...before, workedMinutes: mins("1500") };
    const { personId, employmentId } = await counted({ from: "2026-01-01" }, typed);
    // An hour more than November asks for.
    await work(personId, "2026-11-01", "165:46");
    await work(personId, "2026-12-01", "157:09");
    expect(await yearOf(personId)).toMatchObject({
      since: null,
      contract: "1857:09",
      before: "-35:14",
      difference: "-34:14",
    });
    const { people } = await run((tx) => api.readSeasonContracts(tx, 2026, at("2026-12-28"), []));
    expect(people).toMatchObject([
      { personId, ordinaryMinutes: mins("1821:55"), extraMinutes: 60 },
    ]);
    // Without a number of days, those on record: 14 instead of 26.
    await holiday(personId, "2026-07-01", "2026-07-14");
    const { countFrom, workedMinutes } = typed;
    await suite.db.insert(api.beforeWaitron).values({ employmentId, countFrom, workedMinutes });
    expect(await yearOf(personId)).toMatchObject({ contract: "1925:44" });
    await suite.db.insert(api.beforeWaitron).values({ employmentId, ...before });
    expect(await yearOf(personId)).toMatchObject({
      since: "2026-11-01",
      contract: "321:55",
      before: null,
      difference: "1:00",
    });
  });
});

describe("holidays", () => {
  /** After checking that the lines add up to what is left. */
  async function holidaysOf(personId: string, now: Date, month = now.toISOString().slice(0, 7)) {
    const { holidays } = (await totals(personId, month, now)).runs[0]!;
    const days = [...holidays.cameIn, ...holidays.correctedSince];
    const { forYear, taken, booked, payroll, corrected, left, ...rest } = holidays;
    const cameIn = days.reduce((sum, line) => sum + line.days, 0);
    expect(cameIn + forYear - taken - booked - payroll + corrected).toBe(left);
    return { ...rest, forYear, taken, booked, payroll, corrected, left };
  }
  const correct = (
    employmentId: string,
    from: number,
    to: number,
    createdAt: string,
    holidayYear = 2026,
  ) =>
    suite.db.insert(api.balanceCorrections).values({
      employmentId,
      side: "holidays",
      fromAmount: from,
      toAmount: to,
      holidayYear,
      reason: "Agreed",
      createdAt,
    });
  const of2026 = (days: number) => [{ year: 2026, days }];

  it("keeps December leave and replaces its correction in February after a January first clock-in", async () => {
    const before = { countFrom: "2026-12-30", workedMinutes: 60 };
    const { personId, employmentId } = await counted(
      { from: "2026-01-01" },
      { ...before, holidayDays: 3, createdAt: at("2026-12-30").toISOString() },
    );
    await holiday(personId, "2026-07-01");
    await work(personId, "2027-01-04", "8");
    await correct(employmentId, 27, 28, at("2026-12-31").toISOString());
    const days = () => holidaysOf(personId, at("2027-02-05"));
    expect((await days()).cameIn).toEqual(of2026(28));
    await suite.db
      .insert(api.beforeWaitron)
      .values({ ...before, employmentId, createdAt: at("2027-02-04").toISOString() });
    expect((await days()).cameIn).toEqual(of2026(29));
  });

  it("keeps sick leave and a mistyped old holiday visible without another holiday", async () => {
    const { personId } = await counted({ from: "2026-01-01" });
    const old = await insertAbsence(suite.db, {
      personId,
      startsOn: "0026-12-24",
      endsOn: "0026-12-24",
    });
    const sick = await insertAbsence(suite.db, { personId, kind: "sick_leave" });
    const rows = await run((tx) => api.listPendingAbsences(tx, at("2026-12-01")));
    expect(rows.map((row) => row.id).sort()).toEqual([old, sick].sort());
    expect(rows.find((row) => row.id === old)).not.toHaveProperty("holidayBalances");
  });

  it("previews each request alone, carrying what December would leave into January", async () => {
    const { personId } = await counted({ from: "2026-01-01" });
    await holiday(personId, "2026-07-01", "2026-07-25");
    const request = (startsOn: string, endsOn: string) =>
      insertAbsence(suite.db, { personId, startsOn, endsOn });
    const first = await request("2026-12-21", "2026-12-23");
    const second = await request("2026-12-30", "2027-01-03");
    const distant = await request("9999-12-30", "9999-12-31");
    const long = await request("2025-12-31", "2027-01-01");
    const now = at("2026-12-20");
    const rows = await run((tx) => api.listPendingAbsences(tx, now));
    for (const id of [distant, long]) {
      const row = rows.find((item) => item.id === id);
      expect(row).toMatchObject({ status: "requested" });
      expect(row).not.toHaveProperty("holidayBalances");
    }
    expect(rows.find(({ id }) => id === first)?.holidayBalances).toEqual([{ year: 2026, left: 2 }]);
    expect(rows.find(({ id }) => id === second)?.holidayBalances).toEqual([
      { year: 2026, left: 3 },
      { year: 2027, left: 30 },
    ]);
    expect(await holidaysOf(personId, now)).toMatchObject({ year: 2026, left: 5 });
  });

  it("shows carried days in an excess, leaves an unknown balance blank and follows the public holiday rule", async () => {
    const { personId } = await counted({ from: "2026-01-01" });
    await holiday(personId, "2026-07-01", "2026-07-27");
    const unknown = await counted({ from: "2025-01-01" }, { countFrom: "2026-11-01" });
    const skip = await counted({ from: "2026-01-01", figures: { publicHolidaysUseLeave: false } });
    const request = (personId: string, startsOn = "2026-12-08", endsOn = startsOn) =>
      insertAbsence(suite.db, { personId, startsOn, endsOn });
    const excess = await request(personId, "2027-01-01", "2027-02-03");
    const early = await request(unknown.personId, "2025-12-22", "2025-12-24");
    const missing = await request(unknown.personId);
    const across = await request(unknown.personId, "2026-12-30", "2027-01-03");
    const uncertain = await request(unknown.personId, "2027-01-01", "2027-01-31");
    const exempt = await request(skip.personId);
    const noContract = await request(await seedPerson(suite.db, "Without contract"));
    const rows = await run((tx) => api.listPendingAbsences(tx, at("2026-12-01")));
    const preview = (id: string) => rows.find((row) => row.id === id)!.holidayBalances;
    expect(preview(excess)).toEqual([{ year: 2027, left: -1, allowance: 33, carried: of2026(3) }]);
    expect(preview(early)).toEqual([{ year: 2025, unknown: 2025, countFrom: "2026-11-01" }]);
    expect(preview(missing)).toEqual([{ year: 2026, unknown: 2026, countFrom: "2026-11-01" }]);
    expect(preview(across)).toEqual([
      { year: 2026, unknown: 2026, countFrom: "2026-11-01" },
      { year: 2027, left: 27, unknown: 2026, countFrom: "2026-11-01" },
    ]);
    expect(preview(uncertain)).toEqual([{ year: 2027, unknown: 2026, countFrom: "2026-11-01" }]);
    expect(preview(exempt)).toEqual([{ year: 2026, left: 30 }]);
    expect(preview(noContract)).toBeUndefined();
  });

  it("identifies both balances by contract when a holiday spans a gap in one year", async () => {
    const { personId } = await counted({ from: "2026-01-01", to: "2026-06-30" });
    const employmentId = await hire(personId, { from: "2026-07-03", hours: "40" });
    await suite.db.insert(api.beforeWaitron).values({ employmentId, countFrom: "2026-07-03" });
    await insertAbsence(suite.db, { personId, startsOn: "2026-06-30", endsOn: "2026-07-05" });
    const [row] = await run((tx) => api.listPendingAbsences(tx, at("2026-06-15")));
    expect(row!.holidayBalances).toMatchObject([
      { year: 2026, contract: { startsOn: "2026-01-01", ending: "2026-06-30" } },
      { year: 2026, contract: { startsOn: "2026-07-03", ending: null } },
    ]);
  });

  async function booking(personId: string, startsOn: string, endsOn: string) {
    const absenceId = await holiday(personId, startsOn, endsOn);
    return { absenceId, startsOn, endsOn };
  }

  const preview = (
    personId: string,
    dates: Awaited<ReturnType<typeof booking>>,
    lastDay: string | null,
  ) =>
    run(
      async (tx) =>
        (
          await api.readHoursHistory(tx, {
            month: "2026-12",
            now: at("2026-12-31"),
            policy: null,
            personIds: [personId],
            holidayChange: { ...dates, lastDay },
          })
        ).holidayPreview,
    );

  it("previews a cancellation on a contract starting next year", async () => {
    const { personId } = await counted({ from: "2027-01-01" });
    const dates = await booking(personId, "2027-01-11", "2027-01-13");
    expect(await preview(personId, dates, null)).toMatchObject([
      { year: 2027, days: 3, before: 27, after: 30 },
    ]);
  });

  it("previews a shorter holiday across New Year and a separate January cancellation on 31 December", async () => {
    const { personId } = await counted({
      from: "2026-01-01",
      figures: { publicHolidaysUseLeave: true },
    });
    const across = await booking(personId, "2026-12-30", "2027-01-02");
    const january = await booking(personId, "2027-01-11", "2027-01-13");
    expect(await preview(personId, january, null)).toEqual([
      { year: 2027, from: "2027-01-11", through: "2027-01-13", days: 3, before: 53, after: 56 },
    ]);
    expect(await preview(personId, across, "2026-12-30")).toEqual([
      { year: 2026, from: "2026-12-31", through: "2026-12-31", days: 1, before: 28, after: 29 },
      { year: 2027, from: "2027-01-01", through: "2027-01-02", days: 2, before: 53, after: 56 },
    ]);
    await suite.db
      .update(api.absences)
      .set({ endsOn: "2026-12-30" })
      .where(eq(api.absences.id, across.absenceId));
    expect((await holidaysOf(personId, at("2026-12-31"))).left).toBe(29);
    expect((await holidaysOf(personId, at("2027-01-01"))).left).toBe(56);
  });

  it("returns only days after the opening count", async () => {
    const { personId } = await counted(
      { from: "2026-01-01" },
      { countFrom: "2026-08-05", holidayDays: 4 },
    );
    const dates = await booking(personId, "2026-08-01", "2026-08-10");
    expect(await preview(personId, dates, null)).toMatchObject([
      { before: 20, days: 6, after: 26 },
    ]);
  });

  it("returns no extra day for a public holiday that used no leave", async () => {
    const { personId } = await counted({
      from: "2026-01-01",
      figures: { publicHolidaysUseLeave: false },
    });
    const dates = await booking(personId, "2026-12-24", "2026-12-25");
    expect(await preview(personId, dates, "2026-12-24")).toEqual([
      { year: 2026, from: "2026-12-25", through: "2026-12-25", days: 0, before: 29, after: 29 },
    ]);
  });

  it("keeps an unknown earlier balance unknown when cancelling January leave", async () => {
    const { personId } = await counted({ from: "2026-01-01" }, { countFrom: "2026-11-01" });
    const dates = await booking(personId, "2027-01-11", "2027-01-11");
    expect((await holidaysOf(personId, at("2027-01-01"))).unknown).toBe(2026);
    expect(await preview(personId, dates, null)).toEqual([
      { year: 2027, from: "2027-01-11", through: "2027-01-11", days: 1, before: 29, after: 30 },
    ]);
  });

  it("go into the next year, and are used first", async () => {
    const { personId } = await counted({ from: "2026-01-01" });
    await holiday(personId, "2026-07-01", "2026-07-27");
    await holiday(personId, "2027-01-11");
    const sick = { kind: "sick_leave", startsOn: "2027-01-12", endsOn: "2027-01-13" };
    await insertAbsence(suite.db, { personId, ...sick, status: "approved" });
    expect(await holidaysOf(personId, at("2027-01-20"))).toEqual({
      year: 2027,
      forYear: 30,
      taken: 1,
      booked: 0,
      payroll: 0,
      corrected: 0,
      left: 32,
      earlier: of2026(2),
      unknown: null,
      by: "2027-12-31",
      cameIn: of2026(3),
      correctedSince: [],
    });
    await holiday(personId, "2027-02-01");
    expect(await holidaysOf(personId, at("2027-01-20"))).toMatchObject({
      taken: 1,
      booked: 1,
      left: 31,
      earlier: of2026(1),
      cameIn: of2026(3),
    });
  });

  it.each([
    ["2026-07-25", 3, 0, 30],
    ["2026-08-01", -2, 3, 33],
  ] as const)("corrects the days left after leave through %s", async (until, from, to, left) => {
    const { personId, employmentId } = await counted({ from: "2026-01-01" });
    await holiday(personId, "2026-07-01", until);
    if (from > 0) await holiday(personId, "2027-01-11", "2027-01-12");
    const now = at("2027-02-01");
    const run = (await totals(personId, "2027-02", now)).runs[0]!;
    expect(run.holidayCorrectionDays).toEqual({ 2026: from, 2027: 30 });
    await correct(employmentId, run.holidayCorrectionDays[2026]!, to, now.toISOString());
    expect(await holidaysOf(personId, now)).toMatchObject({
      left,
      earlier: to ? of2026(to) : [],
    });
  });

  it("are not counted again in a third year", async () => {
    const { personId } = await counted({ from: "2026-01-01" });
    await holiday(personId, "2026-07-01", "2026-07-25");
    await holiday(personId, "2027-07-01", "2027-07-05");
    expect(await holidaysOf(personId, at("2028-01-10"))).toMatchObject({
      left: 60,
      earlier: [{ year: 2027, days: 30 }],
      cameIn: [{ year: 2027, days: 30 }],
    });
  });

  it("have nothing from before the year counting starts in, whichever month is asked", async () => {
    const before = { countFrom: "2026-11-01", holidayDays: 20 };
    const { personId } = await counted({ from: "2019-03-01" }, before);
    const now = at("2026-12-10");
    const holidays = await holidaysOf(personId, now);
    expect(holidays).toMatchObject({ forYear: 30, taken: 20, left: 10, earlier: [], cameIn: [] });
    expect(await holidaysOf(personId, now, "2025-12")).toEqual(holidays);
    const { year } = (await totals(personId, "2025-12", now)).runs[0]!;
    expect(year).toMatchObject({ contractMinutes: 0, holidayDays: 0, since: null });
  });

  it("count from more than a year ago", async () => {
    const { personId } = await counted({ from: "2024-06-01" });
    const person = await totals(personId, "2026-12", at("2026-12-10"));
    expect(monthOf(person)).toMatchObject({ holidays: "3 days 20:00" });
    expect(await holidaysOf(personId, at("2026-12-10"))).toMatchObject({
      left: 78,
      cameIn: [
        { year: 2024, days: 18 },
        { year: 2025, days: 30 },
      ],
    });
  });

  it("keep the days of 1 January apart from the corrections made since", async () => {
    const { personId, employmentId } = await counted({ from: "2026-01-01" });
    await holiday(personId, "2026-07-01", "2026-07-28");
    await holiday(personId, "2027-01-11");
    await correct(employmentId, 2, 3, "2026-12-20T10:00:00.000Z");
    // Still 31 December's business day.
    await correct(employmentId, 3, 4, winter("2027-01-01", "03:00"));
    await correct(employmentId, 4, 1, "2027-01-05T10:00:00.000Z");
    expect(await holidaysOf(personId, at("2027-01-20"))).toMatchObject({
      left: 30,
      earlier: [],
      cameIn: of2026(4),
      correctedSince: of2026(-3),
      correctionChanges: [{ id: expect.any(String), days: -3 }],
    });
  });

  it("gain from a correction only what is over the days taken too many", async () => {
    const { personId, employmentId } = await counted({ from: "2026-01-01" });
    await holiday(personId, "2026-07-01", "2026-08-01");
    await correct(employmentId, 0, 3, "2027-01-05T10:00:00.000Z");
    expect(await holidaysOf(personId, at("2027-01-20"))).toMatchObject({
      left: 31,
      cameIn: [],
      correctedSince: of2026(1),
    });
    await correct(employmentId, 1, 3, "2027-01-06T10:00:00.000Z");
    expect(await holidaysOf(personId, at("2027-01-20"))).toMatchObject({
      correctedSince: of2026(3),
      correctionChanges: [{ days: 1 }, { days: 2 }],
    });
  });

  it("are not known until a manager corrects them", async () => {
    const from = { from: "2026-01-01" };
    const { personId, employmentId } = await counted(from, { countFrom: "2026-11-01" });
    const now = at("2027-01-20");
    expect(await holidaysOf(personId, now)).toMatchObject({ unknown: 2026, left: 30, cameIn: [] });
    expect((await totals(personId, "2027-01", now)).runs[0]!.holidayCorrectionDays).toEqual({
      2026: 30,
      2027: 30,
    });
    expect(await holidaysOf(personId, at("2028-01-10"))).toMatchObject({ unknown: 2026, left: 60 });
    await correct(employmentId, 30, 6, "2027-01-05T10:00:00.000Z");
    expect(await holidaysOf(personId, now)).toMatchObject({
      unknown: null,
      left: 36,
      earlier: of2026(6),
      cameIn: of2026(30),
      correctedSince: of2026(-24),
    });
  });

  it("keep a correction until the days typed for before Waitron change", async () => {
    const on = (day: number) => `2026-11-${day}T10:00:00.000Z`;
    const typed = { countFrom: "2026-11-01", holidayDays: 20 };
    const first = { ...typed, createdAt: on(10) };
    const { personId, employmentId } = await counted({ from: "2026-01-01" }, first);
    const days = () => holidaysOf(personId, at("2026-12-10"));
    const save = (row: Partial<typeof api.beforeWaitron.$inferInsert>) =>
      suite.db.insert(api.beforeWaitron).values({ employmentId, ...typed, ...row });
    await correct(employmentId, 10, 12, on(11));
    expect(await days()).toMatchObject({ corrected: 2, left: 12 });
    await save({ workedMinutes: 60, createdAt: on(12) });
    expect(await days()).toMatchObject({ corrected: 2, left: 12 });
    await save({ holidayDays: 22, createdAt: on(13) });
    expect(await days()).toMatchObject({ corrected: 0, left: 8 });
    await correct(employmentId, 8, 9, on(14));
    expect(await days()).toMatchObject({ corrected: 1, left: 9 });
    await save({ holidayDays: 21, createdAt: on(14) });
    expect(await days()).toMatchObject({ corrected: 0, left: 9 });
    await correct(employmentId, 30, 33, on(14), 2027);
    await save({ holidayDays: null, createdAt: on(15) });
    expect(await days()).toMatchObject({ corrected: 0, unknown: 2026 });
    expect(await holidaysOf(personId, at("2027-01-20"))).toMatchObject({ corrected: 3 });
  });

  it("have each stretch's own share when the profile changes, the year the rules of today or, once over, of its last day", async () => {
    const { personId } = await counted({ from: "2026-01-01" });
    const [profile] = await suite.db.select().from(api.ruleProfileVersions);
    const { profileId } = profile!;
    const figures = { ...profile!.figures, holidayDays: 10 };
    const off = { ...figures, yearToleranceBasisPoints: null };
    await suite.db.insert(api.ruleProfileVersions).values([
      { profileId, startsOn: "2026-07-02", figures },
      { profileId, startsOn: "2027-01-01", figures: off },
    ]);
    // 182 days at 30 a year and 183 at 10.
    expect(await holidaysOf(personId, at("2026-12-10"))).toMatchObject({ forYear: 20 });
    const mostIn = async (month: string) =>
      (await totals(personId, month, at("2027-01-20"))).runs[0]!.year.mostMinutes;
    expect(await mostIn("2026-12")).toBeGreaterThan(0);
    expect(await mostIn("2027-01")).toBe(null);
  });

  it("keep somebody who left in an open month while any are left, or not known", async () => {
    const ended = { from: "2026-06-01", to: "2026-12-20" };
    const { personId, employmentId } = await counted(ended);
    await holiday(personId, "2026-07-01", "2026-07-14");
    const none = { figures: { holidayDays: 0 } };
    const unsure = await counted({ ...ended, ...none }, { countFrom: "2026-11-01" });
    const now = at("2027-02-15");
    const listed = async () => (await read("2027-02", now)).map((person) => person.personId);
    expect(await holidaysOf(personId, now)).toMatchObject({ year: 2026, forYear: 17, left: 3 });
    expect(await listed()).toEqual([personId, unsure.personId].sort());

    const paid = {
      employmentId,
      month: "2027-02-01",
      kind: "holidays",
      holidayYear: 2026,
    } as const;
    const removed = { removedAt: "2027-02-10T10:00:00.000Z", removedByPersonId: personId };
    await suite.db.insert(api.payrollAdditions).values({ ...paid, days: 2, ...removed });
    await suite.db.insert(api.payrollAdditions).values({ ...paid, days: 1 });
    expect((await totals(personId, "2027-02", now)).month.payrollDays).toBe(1);
    expect((await totals(personId, "2027-01", now)).month.payrollDays).toBe(0);
    expect(await holidaysOf(personId, now)).toMatchObject({ payroll: 1, left: 2 });
    expect((await totals(personId, "2027-02", now)).runs[0]!.payrollHolidayDays).toBe(1);
    expect((await totals(personId, "2026-12", now)).runs[0]!.payrollHolidayDays).toBe(0);
    await suite.db.insert(api.payrollAdditions).values({ ...paid, days: 2 });
    expect(await holidaysOf(personId, now)).toMatchObject({ payroll: 3, left: 0 });
    expect(await listed()).toEqual([personId, unsure.personId].sort());
    await correct(unsure.employmentId, 0, 0, "2027-02-11T10:00:00.000Z");
    expect(await listed()).toEqual([personId]);
  });

  it("do not keep somebody whose contract ended before counting starts", async () => {
    const eva = await seedPerson(suite.db, "Eva");
    await hire(eva, { from: "2026-01-01", to: "2026-03-31", hours: "40" });
    const ben = await seedPerson(suite.db, "Ben");
    await work(ben, "2026-11-10", "8");
    await hire(ben, { from: "2026-11-10", hours: "40" });
    const listed = async (personIds?: string[]) =>
      (await read("2026-12", at("2026-12-10"), personIds)).map(({ personId }) => personId);
    expect(await listed()).toEqual([ben]);
    expect(await listed([eva])).toEqual([eva]);
  });
});

describe("the hours kept between reads", () => {
  let eva: string;
  const worked = async (tx: Transaction, personId = eva) => {
    const input = { month: "2026-12", now: at("2026-12-20"), policy: null };
    const [person] = await api.readHoursTotals(tx, { ...input, personIds: [personId] });
    return hm(person!.month.workedMinutes);
  };
  beforeEach(async () => {
    eva = await seedPerson(suite.db, "Eva");
    await work(eva, "2026-12-01", "8");
  });
  /** How many clock entries each read of whole people had while `body` ran. */
  async function entriesRead(body: () => Promise<void>): Promise<number[]> {
    const all = StatementSync.prototype.all;
    const sizes: number[] = [];
    const spy = vi.spyOn(StatementSync.prototype, "all").mockImplementation(function (
      this: StatementSync,
      ...args
    ) {
      const rows = Reflect.apply(all, this, args) as ReturnType<typeof all>;
      if (/"event_at".* from "time_entries"/i.test(this.sourceSQL)) sizes.push(rows.length);
      return rows;
    });
    try {
      await body();
    } finally {
      spy.mockRestore();
    }
    return sizes;
  }

  it("reads the two first dates without loading every ordinary shift", async () => {
    const ben = await seedPerson(suite.db, "Ben");
    await work(ben, "2026-12-02", "8");
    await work(eva, "2026-12-03", "8");
    const sizes = await entriesRead(async () => {
      expect(await run((tx) => readFirstClockIns(tx, ben))).toEqual({
        venue: "2026-12-01",
        person: "2026-12-02",
      });
    });
    expect(sizes).toHaveLength(1);
    expect(sizes[0]).toBeLessThanOrEqual(2);
  });

  it("are read again only for the person with a new entry", async () => {
    const ben = await seedPerson(suite.db, "Ben");
    await work(ben, "2026-12-01", "40");
    await run((tx) => worked(tx));
    await work(eva, "2026-12-02", "2");
    const sizes = await entriesRead(async () => {
      expect(await run((tx) => worked(tx))).toBe("10:00");
      expect(await run((tx) => worked(tx, ben))).toBe("40:00");
    });
    expect(sizes).toEqual([4]);
  });

  it("forget an entry that was rolled back when another takes its place", async () => {
    await expect(
      run(async (tx) => {
        await work(eva, "2026-12-02", "5", tx);
        expect(await worked(tx)).toBe("13:00");
        throw new Error("rolled back");
      }),
    ).rejects.toThrow("rolled back");
    await work(eva, "2026-12-02", "3");
    expect(await run((tx) => worked(tx))).toBe("11:00");
  });

  describe("with a paid break", () => {
    const policy = { thresholdMinutes: 360, allowanceMinutes: 15 };
    const hours = async (month: string, paid: typeof policy | null) => {
      const input = { month, now: at("2026-12-20"), personIds: [eva], policy: paid };
      const [person] = await run((tx) => api.readHoursTotals(tx, input));
      return hm(person!.month.workedMinutes);
    };
    beforeEach(() =>
      run(async (tx) => {
        for (const day of ["2026-11-02", "2026-12-02"]) {
          await clock(eva, "in", winter(day, "09:00"), tx);
          await clock(eva, "break_start", winter(day, "12:00"), tx);
          await clock(eva, "break_end", winter(day, "12:15"), tx);
          await clock(eva, "out", winter(day, "17:00"), tx);
        }
      }),
    );

    it("follow it, and the one a closed month had", async () => {
      expect(await hours("2026-12", null)).toBe("15:45");
      expect(await hours("2026-12", policy)).toBe("16:00");
      expect(await hours("2026-11", policy)).toBe("8:00");
      await close("2026-11");
      const sizes = await entriesRead(async () => {
        expect(await hours("2026-11", policy)).toBe("7:45");
        expect(await hours("2026-12", policy)).toBe("16:00");
      });
      expect(sizes).toEqual([10]);
    });

    it("are not read again when a month closes with the same one", async () => {
      expect(await hours("2026-11", policy)).toBe("8:00");
      await closeMonth("2026-11", { paidBreakPolicy: policy });
      const sizes = await entriesRead(async () => {
        expect(await hours("2026-11", policy)).toBe("8:00");
        expect(await hours("2026-12", policy)).toBe("16:00");
      });
      expect(sizes).toEqual([]);
    });

    it("follow a change made after a month closed with the same one", async () => {
      expect(await hours("2026-11", policy)).toBe("8:00");
      await closeMonth("2026-11", { paidBreakPolicy: policy });
      expect(await hours("2026-11", policy)).toBe("8:00");
      expect(await hours("2026-11", null)).toBe("8:00");
      expect(await hours("2026-12", null)).toBe("15:45");
    });
  });

  it("are filled one person at a time, letting other work run between them", async () => {
    const ben = await seedPerson(suite.db, "Ben");
    await work(ben, "2026-12-01", "40");
    const turns: number[] = [];
    let isDone = false;
    const sizes = await entriesRead(async () => {
      const filling = api.prepareWorkedDays(suite.db).then(() => (isDone = true));
      for (let turn = 1; !isDone; turn++) {
        turns.push(turn);
        await setImmediate();
      }
      await filling;
    });
    expect([...sizes].sort((a, b) => a - b)).toEqual([2, 10]);
    expect(turns.length).toBeGreaterThan(2);
    await work(eva, "2026-12-02", "2");
    const later = await entriesRead(async () => {
      expect(await run((tx) => worked(tx))).toBe("10:00");
      expect(await run((tx) => worked(tx, ben))).toBe("40:00");
    });
    expect(later).toEqual([4]);
  });

  describe("while a transaction adds 5 hours, with somebody to read again", () => {
    let ben: string;
    beforeEach(async () => {
      ben = await seedPerson(suite.db, "Ben");
      await run((tx) => worked(tx));
      await work(ben, "2026-12-01", "2");
    });
    /** The answer of `held`, which waits at its read of the entries until `other` has its own. */
    async function beside(held: () => Promise<string>, other: () => Promise<string>) {
      const real = await vi.importActual<typeof import("./record-reads.js")>("./record-reads.js");
      let answer = "";
      vi.mocked(readRecordedEntriesForPeople).mockImplementationOnce(async (...args) => {
        const entries = await real.readRecordedEntriesForPeople(...args);
        answer = await other();
        return entries;
      });
      return { held: await held(), other: answer };
    }
    const added = (body: (inside: () => Promise<string>, tx: Transaction) => Promise<void>) =>
      run(async (tx) => {
        const here = AsyncLocalStorage.snapshot();
        await work(eva, "2026-12-02", "5", tx);
        await body(() => here(() => worked(tx)), tx);
      });

    it("give a read outside it the hours without them", async () => {
      const here = AsyncLocalStorage.snapshot();
      const outside = () => here(() => worked(suite.db));
      await added(async (inside) => {
        expect(await beside(outside, inside)).toEqual({ held: "8:00", other: "13:00" });
      });
    });

    it("give its own read the hours with them", async () => {
      const here = AsyncLocalStorage.snapshot();
      const outside = () => here(() => worked(suite.db));
      await added(async (inside, tx) => {
        expect(await inside()).toBe("13:00");
        await work(ben, "2026-12-02", "1", tx);
        expect(await beside(inside, outside)).toEqual({ held: "13:00", other: "8:00" });
      });
    });
  });

  it("belong to one database", async () => {
    expect(await run((tx) => worked(tx))).toBe("8:00");
    await seedVenue(second.db, { timeZone: "Europe/Madrid", dayCutover: "06:00" });
    for (const table of ["nodes", "persons", "time_entries"]) {
      const rows = suite.db.all<Record<string, string | number | null>>(
        sql`select * from ${sql.identifier(table)}`,
      );
      const moved = rows.map((row) =>
        row.entry_kind === "out" ? { ...row, event_at: winter("2026-12-01", "12:00") } : row,
      );
      await copyRows(second.db, table, moved);
    }
    expect(await withTransaction(second.db, (tx) => worked(tx))).toBe("3:00");
    expect(await run((tx) => worked(tx))).toBe("8:00");
  });
});

it("shows both open months of this year on 2 February", async () => {
  const { personId } = await counted({ from: "2027-01-01" });
  await work(personId, "2027-01-20", "3");
  await work(personId, "2027-02-01", "5");
  const open = async (month: string) => {
    const { year } = (await totals(personId, month, at("2027-02-02"))).runs[0]!;
    expect(year.workedMinutes).toBe(480);
    return year.yearOpenMonths.map((row) => row.month);
  };
  expect(await open("2027-02")).toEqual(["2027-01", "2027-02"]);
  expect(await open("2027-01")).toEqual(["2027-01", "2027-02"]);
});

it.each(["2027-01-04", "2026-12-31"])(
  "keeps December figures in December when the first clock-in is %s",
  async (day) => {
    const { personId } = await counted(
      { from: "2026-01-01", figures: { holidayDays: 30 } },
      { countFrom: "2026-12-30", workedMinutes: 90000, holidayDays: 12 },
    );
    await work(personId, day, "8");
    const forMonth = async (month: string) =>
      (await totals(personId, month, at("2027-01-05"))).runs[0]!;
    const dec = await forMonth("2026-12");
    const jan = await forMonth("2027-01");
    expect(dec.countFrom).toBe(day);
    expect(jan.year.since).toBe(day.startsWith("2027") ? day : null);
    expect.soft(dec.year.workedMinutes).toBe(90000 + (day.startsWith("2026") ? 480 : 0));
    expect.soft(jan.year.workedMinutes).toBe(day.startsWith("2027") ? 480 : 0);
    expect.soft(jan.holidays.taken).toBe(0);
    expect(jan.holidays.cameIn).toEqual([{ year: 2026, days: 18 }]);
  },
);
