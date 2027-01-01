import { createHash } from "node:crypto";
import { and, asc, gte, inArray, lte } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { rosterVersions, shifts } from "@waitron/workforce";
import { addDays, offsetMinutes, serviceMinuteInstant } from "@waitron/venue-service";
import { areaKey, type RotaShift } from "./slots.js";

export const mondayOf = (date: string): string =>
  addDays(date, -((new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7));

type ShiftRow = Omit<typeof shifts.$inferSelect, "id" | "rosterVersionId"> & { shiftId: string };
export function rotaShift(
  row: Pick<ShiftRow, Exclude<keyof RotaShift, "area"> | "departmentId" | "stationId">,
): RotaShift {
  const area =
    row.departmentId !== null
      ? { kind: "department" as const, id: row.departmentId }
      : row.stationId !== null
        ? { kind: "station" as const, id: row.stationId }
        : null;
  return {
    shiftId: row.shiftId,
    personId: row.personId,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    startsOffsetMinutes: row.startsOffsetMinutes,
    endsOffsetMinutes: row.endsOffsetMinutes,
    area,
    setupMinutes: row.setupMinutes,
    cleanupMinutes: row.cleanupMinutes,
    ...(row.setupNote !== null && { setupNote: row.setupNote }),
    ...(row.cleanupNote !== null && { cleanupNote: row.cleanupNote }),
    staffRoleId: row.staffRoleId,
  };
}

/** A digest of what the shift window edits; a field added there belongs here too. */
export const shiftRevision = (shift: RotaShift): string =>
  createHash("sha256")
    .update(
      JSON.stringify([
        shift.personId,
        shift.area && areaKey(shift.area),
        shift.staffRoleId,
        shift.startsAt,
        shift.startsOffsetMinutes,
        shift.endsAt,
        shift.endsOffsetMinutes,
        shift.setupMinutes,
        shift.cleanupMinutes,
        shift.setupNote,
        shift.cleanupNote,
      ]),
    )
    .digest("hex");

export async function readRotaRows(
  tx: Transaction,
  first: string,
  last: string,
  preferPublished?: string,
) {
  const versions = await tx
    .select()
    .from(rosterVersions)
    .where(
      and(
        gte(rosterVersions.periodStart, first),
        lte(rosterVersions.periodStart, last),
        inArray(rosterVersions.status, ["draft", "published"]),
      ),
    );
  const selected = new Map<string, (typeof versions)[number]>();
  for (const version of versions) {
    if (
      !selected.has(version.periodStart) ||
      version.status === (version.periodStart === preferPublished ? "published" : "draft")
    )
      selected.set(version.periodStart, version);
  }
  const ids = [...selected.values()].map((v) => v.id);
  const rows = await tx
    .select({
      shiftId: shifts.id,
      personId: shifts.personId,
      startsAt: shifts.startsAt,
      endsAt: shifts.endsAt,
      startsOffsetMinutes: shifts.startsOffsetMinutes,
      endsOffsetMinutes: shifts.endsOffsetMinutes,
      setupMinutes: shifts.setupMinutes,
      cleanupMinutes: shifts.cleanupMinutes,
      setupNote: shifts.setupNote,
      cleanupNote: shifts.cleanupNote,
      versionId: shifts.rosterVersionId,
      departmentId: shifts.departmentId,
      stationId: shifts.stationId,
      staffRoleId: shifts.staffRoleId,
    })
    .from(shifts)
    .where(inArray(shifts.rosterVersionId, ids))
    .orderBy(asc(shifts.startsAt), asc(shifts.id));
  const byWeek = new Map<string, RotaShift[]>();
  for (const row of rows) {
    const week = versions.find((v) => v.id === row.versionId)!.periodStart;
    const list = byWeek.get(week) ?? [];
    list.push(rotaShift(row));
    byWeek.set(week, list);
  }
  return { versions, selected, byWeek };
}

// Fill uses the first occurrence of a repeated hour, as times() does.
export function serviceMinuteClock(timeZone: string, businessDay: string, cutover: string) {
  const before = new Date(Date.parse(businessDay) - 86_400_000);
  const after = Date.parse(businessDay) + 2 * 86_400_000;
  if (offsetMinutes(before.getTime(), timeZone) === offsetMinutes(after, timeZone))
    return undefined;
  return (wall: number) =>
    serviceMinuteInstant(timeZone, businessDay, cutover, wall, before).getTime() / 60_000;
}
