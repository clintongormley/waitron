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

/** Without the days on which nothing is painted. A deleted department, whose old bookings are still
 *  read, has none. */
export async function readPaintedDays(
  tx: Transaction,
  departmentId: string,
  businessDays: readonly string[],
): Promise<Map<string, DepartmentDay>> {
  const [active] = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(and(eq(departments.id, departmentId), eq(departments.active, true)));
  if (!active) return new Map();
  const paint = await resolveBookingPaint(tx, departmentId, businessDays);
  const painted = [...paint].filter(([, blocks]) => blocks.length > 0);
  if (painted.length === 0) return new Map();
  const profiles = new Map((await listProfiles(tx, departmentId)).map((each) => [each.id, each]));
  const clock = await readVenueClock(tx);
  return new Map(
    painted.map(([businessDay, blocks]) => {
      const { dayCutover, endMinute } = serviceDayContext(clock, businessDay);
      return [businessDay, { blocks, profiles, dayCutover, endMinute, businessDay, clock }];
    }),
  );
}

/** Null where nothing is painted. */
export async function readPaintedDay(tx: Transaction, departmentId: string, businessDay: string) {
  return (await readPaintedDays(tx, departmentId, [businessDay])).get(businessDay) ?? null;
}
