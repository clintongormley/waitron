import { sql } from "drizzle-orm";
import { check, uniqueIndex } from "drizzle-orm/sqlite-core";
import { count, flag, id, json, label, newId, nowIso, table, tsString } from "./columns.js";

export const kitchenCourses = table(
  "kitchen_courses",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    name: label("name").notNull(),
    customerNames: json<Record<string, string>>("customer_names").notNull().default({}),
    starterKey: label("starter_key"),
    displayOrder: count("display_order").notNull().default(0),
    heldUntilFired: flag("held_until_fired").notNull().default(false),
    fireAnyTime: flag("fire_any_time").notNull().default(false),
    warnMinutes: count("warn_minutes").default(10),
    active: flag("active").notNull().default(true),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    check(
      "kitchen_courses_timing_ck",
      sql`${t.fireAnyTime} in (0, 1) and not (${t.heldUntilFired} = 1 and ${t.fireAnyTime} = 1)`,
    ),
    check(
      "kitchen_courses_warn_minutes_ck",
      sql`${t.warnMinutes} is null or (typeof(${t.warnMinutes}) = 'integer' and ${t.warnMinutes} between 0 and 120)`,
    ),
    uniqueIndex("kitchen_courses_name_key")
      .on(t.name)
      .where(sql`${t.active} = 1`),
    uniqueIndex("kitchen_courses_starter_key")
      .on(t.starterKey)
      .where(sql`${t.active} = 1`),
  ],
);
