import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

/**
 * A shift's local wall date as `YYYY-MM-DD` — its stored UTC instant moved by its own wall offset —
 * as text, for a condition that is not built with drizzle.
 *
 * An unparseable `starts_at` gives NULL, not an error, so that row drops silently out of any window
 * built on this. A query using it must name the table `shifts` without an alias.
 */
export const SHIFT_LOCAL_DATE =
  "date(shifts.starts_at, shifts.starts_offset_minutes || ' minutes')";

/** {@link SHIFT_LOCAL_DATE} for a drizzle query. */
export const shiftLocalDate: SQL = sql.raw(SHIFT_LOCAL_DATE);
