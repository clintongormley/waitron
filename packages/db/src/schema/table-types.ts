import { sql } from "drizzle-orm";
import { check, unique } from "drizzle-orm/sqlite-core";
import { count, id, label, newId, table } from "./columns.js";
import { departments } from "./venue-service/service.js";

export const tableTypes = table(
  "table_types",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    departmentId: id("department_id")
      .notNull()
      .references(() => departments.id),
    name: label("name").notNull(),
    seats: count("seats").notNull(),
    lostPerSide: count("lost_per_side").notNull(),
  },
  (t) => [
    unique("table_types_name_key").on(t.departmentId, t.name),
    check("table_types_name_ck", sql`trim(${t.name}) <> ''`),
    check("table_types_seats_ck", sql`${t.seats} between 1 and 999`),
    check("table_types_lost_per_side_ck", sql`${t.lostPerSide} between 0 and 99`),
  ],
);
