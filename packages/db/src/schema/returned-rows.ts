import { index } from "drizzle-orm/sqlite-core";
import { id, table, tsString } from "./columns.js";

/** When a sale, void, settlement, payment or refund the old box handed back arrived here: the daily
 * report counts it then, never on its own date. */
export const returnedRows = table(
  "returned_rows",
  { rowId: id("row_id").primaryKey(), returnedAt: tsString("returned_at").notNull() },
  (t) => [index("returned_rows_returned_at_idx").on(t.returnedAt)],
);
