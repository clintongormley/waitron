import { and, eq, type SQL } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { standingDeparture, unpaidDepartures } from "@waitron/db";

/** Joins or picks the one departure that still leaves the bill `billId` unpaid. */
export const standingDepartureOf = (billId: SQLiteColumn | string): SQL =>
  and(eq(unpaidDepartures.workingOrderId, billId), standingDeparture(unpaidDepartures))!;
