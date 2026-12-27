import { and, asc, eq, sql, type SQL } from "drizzle-orm";
import { orderEvents, readVenueClock, type Transaction } from "@waitron/db";
import { validatedRangeWindow } from "@waitron/reporting";
import { addDay, businessDayAt, type Decimal } from "@waitron/shared";
import { groupBy } from "./group-by.js";
import type { OrderListFilter } from "./orders-list.js";
import type { StaffUnit } from "./staff-unit-names.js";

/** The day close's line in the history of a bill it closed. */
export const BILL_CLOSED = "bill.closed";

/** Dishes alike in all that is shown of them, taken off a bill by the day close. */
export interface TakenOffDish extends Partial<StaffUnit> {
  name: string;
  variantName: string | null;
  quantity: Decimal;
  /** What they stood at on the bill, paid extras included, before any discount on the whole bill;
   * null inside a set menu, or when only typed in. */
  total: Decimal | null;
}

/** What one night's close took off a bill. */
export interface TakenOffByBox {
  at: string;
  dishes: TakenOffDish[];
}

/** The ids of the bills the day close closed at the end of the business days `dates`. */
export function billsClosedByBox(dates: OrderListFilter["dates"]): SQL {
  const closed = sql`select from_order_id from order_events where kind = 'bill.closed'`;
  if (dates === "any") return closed;
  const { from, to, ...clock } = dates;
  // A day's close runs in the business day after it.
  const run = { fromBusinessDay: addDay(from, 1), toBusinessDay: addDay(to, 1), ...clock };
  return sql`${closed} and ${validatedRangeWindow(run)(sql`at`)}`;
}

/** What keeps only {@link billsClosedByBox} in the Orders list, whenever they were opened. */
export const keptClosedByBox = (dates: OrderListFilter["dates"]) => ({
  dates: "any" as const,
  orderIn: (id: SQL) => sql`${id} in (${billsClosedByBox(dates)})`,
});

/** One entry for each night on which a dish came off the bill, oldest first. */
export async function readTakenOffByBox(tx: Transaction, billId: string): Promise<TakenOffByBox[]> {
  const closes = await tx
    .select({ at: orderEvents.at, detail: orderEvents.detail })
    .from(orderEvents)
    .where(and(eq(orderEvents.fromOrderId, billId), eq(orderEvents.kind, BILL_CLOSED)))
    .orderBy(asc(orderEvents.at), sql`${orderEvents}.rowid`);
  if (closes.length === 0) return [];
  const clock = await readVenueClock(tx);
  const taken = closes
    .map(({ at, detail }) => ({ at, dishes: detail.takenOff as TakenOffDish[] }))
    .filter(({ dishes }) => dishes.length > 0);
  const nights = groupBy(taken, ({ at }) => businessDayAt(clock, new Date(at)));
  return [...nights.values()].map((night) => ({
    at: night[0]!.at,
    dishes: night.flatMap(({ dishes }) => dishes),
  }));
}
