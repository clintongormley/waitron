import { index } from "drizzle-orm/sqlite-core";
import { id, table, tsString } from "./columns.js";

/** When a row the old box handed back arrived here; the daily report counts it then. `rowId` is a
 * sale, void, tender, completed refund or settlement that closed a bill: five tables, so no foreign
 * key. A tender of a payment already held here is marked too, but that payment keeps its own day. */
export const returnedRows = table(
  "returned_rows",
  { rowId: id("row_id").primaryKey(), returnedAt: tsString("returned_at").notNull() },
  (t) => [index("returned_rows_returned_at_idx").on(t.returnedAt)],
);
