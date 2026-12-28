import { table, tsString } from "./columns.js";

/** When each business day's report was written: once the box had looked at every bill after `end_at`,
 * the day's end, or an hour after it. A day the box slept through has no row of its own. */
export const dayReports = table("day_reports", {
  endAt: tsString("end_at").primaryKey(),
  writtenAt: tsString("written_at").notNull(),
});
