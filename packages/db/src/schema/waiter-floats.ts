import { sql } from "drizzle-orm";
import { check, uniqueIndex } from "drizzle-orm/sqlite-core";
import { id, money, newId, table, tsString } from "./columns.js";
import { persons } from "./identity/persons.js";
import { printers } from "./printers.js";

export const waiterFloats = table(
  "waiter_floats",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    personId: id("person_id")
      .notNull()
      .references(() => persons.id, { onDelete: "restrict" }),
    openedAt: tsString("opened_at").notNull(),
    settlementDrawerId: id("settlement_drawer_id").references(() => printers.id, {
      onDelete: "restrict",
    }),
    countedBy: id("counted_by").references(() => persons.id, { onDelete: "restrict" }),
    firstCount: money("first_count"),
    recount: money("recount"),
    expectedAtSettlement: money("expected_at_settlement"),
    settledAt: tsString("settled_at"),
  },
  (t) => [
    uniqueIndex("waiter_floats_open_person_key")
      .on(t.personId)
      .where(sql`${t.settledAt} is null`),
    check(
      "waiter_floats_counts_ck",
      sql`(${t.firstCount} is null or (typeof(${t.firstCount}) = 'integer' and ${t.firstCount} >= 0))
        and (${t.recount} is null or (typeof(${t.recount}) = 'integer' and ${t.recount} >= 0 and ${t.firstCount} is not null))`,
    ),
    check(
      "waiter_floats_settlement_ck",
      sql`(${t.settledAt} is null and ${t.expectedAtSettlement} is null)
        or (${t.settledAt} is not null and ${t.settlementDrawerId} is not null and ${t.firstCount} is not null
          and typeof(${t.expectedAtSettlement}) = 'integer' and ${t.expectedAtSettlement} >= 0)`,
    ),
  ],
);
