import { check, foreignKey, index } from "drizzle-orm/sqlite-core";
import { adjustments } from "./adjustments/adjustments.js";
import { billReopenings } from "./bill-reopenings.js";
import { flag, id, json, jsonShapeCheck, table, tsString } from "./columns.js";

/**
 * What came off a reopened bill that its receipt had, and how to put it back. `record_id` is the
 * record that took it off, which holds the reason, amount, time and people. Only `put_back_at` is
 * set later, once.
 */
export const reopeningTakeOffs = table(
  "reopening_take_offs",
  {
    recordId: id("record_id").primaryKey(),
    reopeningId: id("reopening_id").notNull(),
    /** What to restore; the server's own shape. */
    before: json<object>("before").notNull(),
    canPutBack: flag("can_put_back").notNull(),
    putBackAt: tsString("put_back_at"),
  },
  (t) => [
    foreignKey({
      columns: [t.recordId],
      foreignColumns: [adjustments.id],
      name: "reopening_take_offs_record_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.reopeningId],
      foreignColumns: [billReopenings.id],
      name: "reopening_take_offs_reopening_fk",
    }).onDelete("restrict"),
    index("reopening_take_offs_reopening_idx").on(t.reopeningId),
    check("reopening_take_offs_before_ck", jsonShapeCheck(t.before, "object")),
  ],
);
