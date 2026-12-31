import { and, eq } from "drizzle-orm";
import { readVenueClock, type Transaction } from "@waitron/db";
import { AppError, cutoverForBusinessDay, isUuid } from "@waitron/shared";
import {
  assertDepartment,
  inForceClock,
  isRecord,
  minuteOfServiceDay,
  onlyKeys,
  parseRanges,
  readDayPlan,
  readSeasons,
  readSpecialDayPlan,
  weekdayOf,
} from "@waitron/venue-service";
import { bookingPaintBlocks, bookingPaintDays } from "../schema/booking-paint.js";
import { listProfiles, storeStandardProfile } from "./profiles.js";
import "../errors.js";

import type { BookingBlock, SeasonPaintDay, SpecialPaintDay } from "./paint-types.js";
export type { BookingBlock } from "./paint-types.js";

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6];
const seasonDay = (seasonId: string, weekday: number) => `${seasonId}:${weekday}`;

function invalid(field: string): never {
  throw new AppError("management.request_invalid", { field });
}

/** One day's blocks in order: on quarter hours, inside the business day, none over another. */
export function parseBookingBlocks(value: unknown, field: string, cutover: string): BookingBlock[] {
  return parseRanges(value, field, cutover, invalid, ({ profileId }, at, range) => {
    if (typeof profileId !== "string" || !isUuid(profileId)) invalid(`${at}.profileId`);
    // A changeover off the quarter hour passes parseRanges, and the table refuses it.
    if (Number(range.startsAt.slice(3)) % 15 || Number(range.endsAt.slice(3)) % 15) invalid(field);
    return { profileId: profileId.toLowerCase(), ...range };
  });
}

/** The department's painted days, by date id or `seasonDay`. */
async function readPaint(tx: Transaction, departmentId: string) {
  await assertDepartment(tx, departmentId);
  const rows = await tx
    .select()
    .from(bookingPaintDays)
    .leftJoin(bookingPaintBlocks, eq(bookingPaintBlocks.dayId, bookingPaintDays.id))
    .where(eq(bookingPaintDays.departmentId, departmentId));
  const paint = new Map<string, BookingBlock[]>();
  for (const { booking_paint_days: day, booking_paint_blocks: block } of rows) {
    const key = day.specialDayDateId ?? seasonDay(day.seasonId!, day.weekday!);
    const blocks = paint.get(key) ?? [];
    paint.set(key, blocks);
    if (block === null) continue;
    const [startsAt, endsAt] = [block.startsAt.slice(0, 5), block.endsAt.slice(0, 5)];
    blocks.push({ profileId: block.profileId, startsAt, endsAt });
  }
  return (key: string, cutover: string): BookingBlock[] | undefined => {
    const from = ({ startsAt }: BookingBlock) => minuteOfServiceDay(startsAt, cutover);
    return paint.get(key)?.sort((a, b) => from(a) - from(b));
  };
}

type PaintedDay = { seasonId: string; weekday: number } | { specialDayDateId: string };

/** Replaces each day that `days` names; null blocks leave it without a row. */
async function savePaint(
  tx: Transaction,
  departmentId: string,
  days: unknown,
  key: "weekday" | "dateId",
  read: (value: unknown, field: string) => { day: PaintedDay; cutover: string },
): Promise<void> {
  const profiles = new Set((await listProfiles(tx, departmentId)).map(({ id }) => id));
  if (!Array.isArray(days)) invalid("days");
  const named = new Set<unknown>();
  for (const [index, edit] of (days as unknown[]).entries()) {
    const at = `days.${index}`;
    if (!isRecord(edit)) invalid(at);
    onlyKeys(edit, [key, "blocks"]);
    const { day, cutover } = read(edit[key], `${at}.${key}`);
    if (named.has(edit[key])) invalid(`${at}.${key}`);
    named.add(edit[key]);
    const follows = edit.blocks === null && key === "dateId";
    const blocks = follows ? null : parseBookingBlocks(edit.blocks, `${at}.blocks`, cutover);
    const unknown = blocks?.find(({ profileId }) => !profiles.has(profileId));
    if (unknown !== undefined)
      throw new AppError("booking_profile.not_found", { profileId: unknown.profileId });
    await tx
      .delete(bookingPaintDays)
      .where(
        and(
          eq(bookingPaintDays.departmentId, departmentId),
          ...Object.entries(day).map(([column, value]) =>
            eq(bookingPaintDays[column as "seasonId"], value as string),
          ),
        ),
      );
    if (blocks === null || (blocks.length === 0 && key === "weekday")) continue;
    if (blocks.length > 0) await storeStandardProfile(tx, departmentId);
    const [row] = await tx
      .insert(bookingPaintDays)
      .values({ departmentId, ...day })
      .returning();
    for (const { profileId, startsAt, endsAt } of blocks)
      await tx.insert(bookingPaintBlocks).values({
        dayId: row!.id,
        profileId,
        startsAt: `${startsAt}:00`,
        endsAt: `${endsAt}:00`,
      });
  }
}

/** The day start that a known season's week is painted by. */
async function seasonCutover(tx: Transaction, seasonId: string, at: Date): Promise<string> {
  if (!(await readSeasons(tx)).some(({ id }) => id === seasonId))
    throw new AppError("season.not_found", { seasonId });
  return inForceClock(await readVenueClock(tx), at).dayCutover;
}

async function specialDay(tx: Transaction, specialDayId: string) {
  const found = await readSpecialDayPlan(tx, specialDayId);
  if (found === null) throw new AppError("special_day.not_found", { specialDayId });
  const clock = await readVenueClock(tx);
  return found.dates.map(({ dateId, storedDate: date }) => ({
    dateId,
    date,
    cutover: cutoverForBusinessDay(clock, date),
    season: seasonDay(found.plan.seasonIdOn.get(date)!, weekdayOf(date)),
  }));
}

export async function readSeasonPaint(
  tx: Transaction,
  departmentId: string,
  seasonId: string,
  at: Date,
): Promise<{ days: SeasonPaintDay[] }> {
  const cutover = await seasonCutover(tx, seasonId, at);
  const painted = await readPaint(tx, departmentId);
  return {
    days: WEEKDAYS.map((weekday) => ({
      weekday,
      blocks: painted(seasonDay(seasonId, weekday), cutover) ?? [],
    })),
  };
}

export async function saveSeasonPaint(
  tx: Transaction,
  departmentId: string,
  seasonId: string,
  days: unknown,
  at: Date,
): Promise<void> {
  const cutover = await seasonCutover(tx, seasonId, at);
  await savePaint(tx, departmentId, days, "weekday", (value, field) => {
    const weekday = WEEKDAYS.find((day) => day === value) ?? invalid(field);
    return { day: { seasonId, weekday }, cutover };
  });
}

/** `blocks` null: the date follows its season, whose paint is `seasonBlocks`. */
export async function readSpecialDayPaint(
  tx: Transaction,
  departmentId: string,
  specialDayId: string,
): Promise<{ days: SpecialPaintDay[] }> {
  const dates = await specialDay(tx, specialDayId);
  const painted = await readPaint(tx, departmentId);
  return {
    days: dates.map(({ dateId, date, cutover, season }) => ({
      dateId,
      date,
      blocks: painted(dateId, cutover) ?? null,
      seasonBlocks: painted(season, cutover) ?? [],
    })),
  };
}

/** Null blocks: the date follows its season. An empty list: it takes no online bookings. */
export async function saveSpecialDayPaint(
  tx: Transaction,
  departmentId: string,
  specialDayId: string,
  days: unknown,
): Promise<void> {
  const dates = await specialDay(tx, specialDayId);
  await savePaint(tx, departmentId, days, "dateId", (value, field) => {
    const { dateId, cutover } = dates.find((date) => date.dateId === value) ?? invalid(field);
    return { day: { specialDayDateId: dateId }, cutover };
  });
}

/** Each business day's painted hours: its date's own, also when empty, otherwise its season's. */
export async function resolveBookingPaint(
  tx: Transaction,
  departmentId: string,
  businessDays: readonly string[],
): Promise<Map<string, BookingBlock[]>> {
  const { special, seasonIdOn } = await readDayPlan(tx, businessDays);
  const clock = await readVenueClock(tx);
  const painted = await readPaint(tx, departmentId);
  return new Map(
    businessDays.map((day) => {
      const cutover = cutoverForBusinessDay(clock, day);
      const date = special.get(day);
      const own = date ? painted(date.dateId, cutover) : undefined;
      const season = seasonDay(seasonIdOn.get(day)!, weekdayOf(day));
      return [day, own ?? painted(season, cutover) ?? []];
    }),
  );
}
