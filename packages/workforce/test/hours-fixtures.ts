import type { CountryWorkRules, RuleFigures } from "@waitron/country";
import {
  CORE_MIGRATIONS,
  saveVenueFields,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { seedNode, seedVenue } from "@waitron/db/testing/seed.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { jobOrigin } from "@waitron/shared";
import { beforeEach, expect } from "vitest";
import * as api from "../src/index.js";
import { appendChainEntries, seedPerson } from "./fixtures.js";

const migrations = [CORE_MIGRATIONS, api.WORKFORCE_MIGRATIONS];
export const suite = useVenueDb({ migrations });
export const run = <T>(body: (tx: Transaction) => Promise<T>) => withTransaction(suite.db, body);

export let nodeId: string;
/** Madrid has no public holiday in September 2026, one in August, October and November, and three in
 * December. */
beforeEach(async () => {
  await seedVenue(suite.db, { timeZone: "Europe/Madrid", dayCutover: "06:00" });
  await run((tx) => saveVenueFields(tx, { province: "Madrid" }, null));
  nodeId = await seedNode(suite.db);
});

/** "3:30", "-1:24" or "12" as minutes. */
export function mins(time: string): number {
  const [hours, minutes = "0"] = time.replace(/^-/, "").split(":");
  return (time.startsWith("-") ? -1 : 1) * (Number(hours) * 60 + Number(minutes));
}
/** Minutes as "3:30". */
export function hm(minutes: number): string {
  const size = Math.abs(minutes);
  return `${minutes < 0 ? "-" : ""}${Math.floor(size / 60)}:${String(size % 60).padStart(2, "0")}`;
}
/** A time of day in winter in Madrid, as the instant. */
export const winter = (day: string, time: string) =>
  new Date(`${day}T${time}:00+01:00`).toISOString();
export const at = (day: string, time = "13:00") => new Date(winter(day, time));

export interface Terms {
  from: string;
  to?: string;
  hours: string;
  extra?: RuleFigures["extraHours"]["kind"];
  figures?: Partial<RuleFigures>;
}
let profiles = 0;
/** One contract, whose terms change at each further `later` row. */
export async function hire(personId: string, terms: Terms, ...later: Terms[]): Promise<string> {
  const { db } = suite;
  const [contract] = await db
    .insert(api.employments)
    .values({ personId, startDate: terms.from, endDate: terms.to ?? null })
    .returning();
  const employmentId = contract!.id;
  const { profileStart }: CountryWorkRules = await api.readCountryWork(db);
  for (const { from: startsOn, hours, extra = "time_off", figures } of [terms, ...later]) {
    const name = `Profile ${++profiles}`;
    const [profile] = await db
      .insert(api.ruleProfiles)
      .values({ name, nameFolded: name.toLowerCase() })
      .returning();
    const profileId = profile!.id;
    const extraHours = { ...profileStart.extraHours, kind: extra };
    await db.insert(api.ruleProfileVersions).values({
      profileId,
      startsOn: "2026-01-01",
      figures: { ...profileStart, extraHours, ...figures },
    });
    await db.insert(api.employmentTerms).values({
      employmentId,
      startsOn,
      fullTime: mins(hours) >= mins("40"),
      minutesPerWeek: mins(hours),
      profileId,
    });
  }
  return employmentId;
}

export const clock = (
  personId: string,
  entryKind: "in" | "out" | "break_start" | "break_end",
  eventAt: string,
  db: Database | Transaction = suite.db,
) =>
  appendChainEntries(db, nodeId, [
    {
      personId,
      entryKind,
      eventAt,
      eventOffsetMinutes: 60,
      recordedByPersonId: personId,
      extension: {
        authorKind: "worker",
        direction: null,
        missingEntryKind: null,
        respondsToEntryId: null,
        payPeriodClosureId: null,
      },
      origin: jobOrigin("dashboard"),
    },
  ]);
/** Works `time` from `day` on, at most 8 hours a day from 9:00. */
export async function work(
  personId: string,
  day: string,
  time: string,
  tx?: Transaction,
): Promise<void> {
  if (tx === undefined) return run((own) => work(personId, day, time, own));
  const date = new Date(`${day}T08:00:00Z`);
  for (let left = mins(time); left > 0; left -= 480) {
    await clock(personId, "in", date.toISOString(), tx);
    const ends = new Date(date.getTime() + Math.min(left, 480) * 60_000);
    await clock(personId, "out", ends.toISOString(), tx);
    date.setUTCDate(date.getUTCDate() + 1);
  }
}

type Closing = Parameters<typeof api.closePayPeriod>[1];
/** On the 4th of the month after, at 10:00. */
export async function closeMonth(
  month: string,
  how: Partial<Pick<Closing, "afterClose" | "paidBreakPolicy">> = {},
): Promise<void> {
  const period = api.resolvePayPeriod({ frequency: "monthly", anchorDate: null }, `${month}-01`);
  const now = `${period.end.slice(0, 7)}-04T09:00:00.000Z`;
  await closePeriod({ period, now, ...how });
}
export const closePeriod = (
  closing: Pick<Closing, "period" | "now"> &
    Partial<Pick<Closing, "afterClose" | "paidBreakPolicy">>,
) =>
  run((tx) =>
    api.closePayPeriod(tx, {
      nodeId,
      clock: { timeZone: "Europe/Madrid", dayCutover: "06:00", cutoverChanges: [] },
      paidBreakPolicy: null,
      origin: jobOrigin("dashboard"),
      ...closing,
    }),
  );
export async function close(...months: string[]): Promise<void> {
  for (const month of months) await closeMonth(month);
}

export const read = (month: string, now: Date, personIds?: string[]) =>
  run((tx) => api.readHoursTotals(tx, { month, now, personIds, policy: null }));
export async function totals(
  personId: string,
  month: string,
  now: Date,
): Promise<api.PersonTotals> {
  const [person, ...others] = await read(month, now, [personId]);
  expect(others).toEqual([]);
  return person!;
}

export function owedBy({ runs }: api.PersonTotals, index = 0) {
  const { owed } = runs[index]!;
  const { monthEnd, question, forPayroll } = owed;
  return {
    total: hm(owed.totalMinutes),
    owed: owed.owed.map(({ minutes, by }) => `${hm(minutes)} by ${by}`),
    makeUp: owed.makeUp.map(({ minutes, month, by }) => `${hm(minutes)} from ${month} by ${by}`),
    lines: owed.lines.map((line) => `${line.kind} ${hm(line.minutes)}`),
    monthEnd: monthEnd && `${hm(monthEnd.differenceMinutes)} leaves ${hm(monthEnd.totalMinutes)}`,
    question: question && `${hm(question.minutes)} from ${question.months.join(", ")}`,
    start: hm(forPayroll.startMinutes),
    most: hm(forPayroll.mostMinutes),
  };
}

/** Hired and counted from `from`, unless `before` says otherwise. */
export async function counted(
  { from, hours = "40", ...terms }: Partial<Terms> & { from: string },
  before: Partial<typeof api.beforeWaitron.$inferInsert> = {},
  ...later: Terms[]
): Promise<{ personId: string; employmentId: string }> {
  const personId = await seedPerson(suite.db, `Person ${profiles}`);
  const employmentId = await hire(personId, { from, hours, ...terms }, ...later);
  await suite.db.insert(api.beforeWaitron).values({ employmentId, countFrom: from, ...before });
  return { personId, employmentId };
}
