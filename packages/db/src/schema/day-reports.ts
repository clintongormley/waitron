import { table, tsString } from "./columns.js";

/** When each business day's report was written: at the first look after `end_at`, the day's end, that
 * left nothing to close, or the first an hour or more after it. A day the box slept through has no row
 * of its own; the next row covers it. */
export const dayReports = table("day_reports", {
  endAt: tsString("end_at").primaryKey(),
  writtenAt: tsString("written_at").notNull(),
});
