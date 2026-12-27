import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { orderEvents, readVenueClock, type Transaction } from "@waitron/db";
import { businessDayAt, type Decimal } from "@waitron/shared";
import type { StaffUnit } from "./staff-unit-names.js";

/** The day close's line in the history of a bill it closed. */
export const BILL_CLOSED = "bill.closed";

/** Dishes alike in all that is shown of them, taken off a bill by the day close. */
export interface TakenOffDish extends Partial<StaffUnit> {
  name: string;
  variantName: string | null;
  quantity: Decimal;
  /** What they stood at on the bill, paid extras included; null inside a set menu or never sent. */
  total: Decimal | null;
}

/** What one night's close took off a bill. */
export interface TakenOffByBox {
  at: string;
  dishes: TakenOffDish[];
}

/** The ids of the bills the day close closed, or of those it closed `within` a time. */
export const billsClosedByBox = (within?: (at: SQL) => SQL): SQL =>
  sql`select from_order_id from order_events where kind = 'bill.closed'${
    within === undefined ? sql`` : sql` and ${within(sql`at`)}`
  }`;

/** One entry for each night on which a dish came off the bill, oldest first. */
export async function readTakenOffByBox(tx: Transaction, billId: string): Promise<TakenOffByBox[]> {
  const closes = await tx
    .select({ at: orderEvents.at, detail: orderEvents.detail })
    .from(orderEvents)
    .where(and(eq(orderEvents.fromOrderId, billId), eq(orderEvents.kind, BILL_CLOSED)))
    .orderBy(asc(orderEvents.at), sql`${orderEvents}.rowid`);
  if (closes.length === 0) return [];
  const clock = await readVenueClock(tx);
  const nights = new Map<string, TakenOffByBox>();
  for (const { at, detail } of closes) {
    const dishes = detail.takenOff as TakenOffDish[];
    if (dishes.length === 0) continue;
    const day = businessDayAt(clock, new Date(at));
    const night = nights.get(day);
    if (night === undefined) nights.set(day, { at, dishes: [...dishes] });
    else night.dishes.push(...dishes);
  }
  return [...nights.values()];
}
