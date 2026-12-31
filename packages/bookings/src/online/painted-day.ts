import { departments, readVenueClock, type Transaction } from "@waitron/db";
import type { BusinessDayClock } from "@waitron/shared";
import { serviceDayContext } from "@waitron/venue-service";
import { and, eq } from "drizzle-orm";
import type { PaintedDay } from "./arrival-times.js";
import { resolveBookingPaint } from "./paint.js";
import { listProfiles } from "./profiles.js";

export interface DepartmentDay extends PaintedDay {
  businessDay: string;
  clock: BusinessDayClock;
}

/** Null where nothing is painted, and in a deleted department, whose old bookings are still read. */
export async function readPaintedDay(
  tx: Transaction,
  departmentId: string,
  businessDay: string,
): Promise<DepartmentDay | null> {
  const [active] = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(and(eq(departments.id, departmentId), eq(departments.active, true)));
  if (!active) return null;
  const blocks = (await resolveBookingPaint(tx, departmentId, [businessDay])).get(businessDay)!;
  if (blocks.length === 0) return null;
  const profiles = new Map((await listProfiles(tx, departmentId)).map((each) => [each.id, each]));
  const clock = await readVenueClock(tx);
  const { dayCutover, endMinute } = serviceDayContext(clock, businessDay);
  return { blocks, profiles, dayCutover, endMinute, businessDay, clock };
}
