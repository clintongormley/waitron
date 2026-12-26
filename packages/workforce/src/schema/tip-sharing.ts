import { timeEntries } from "./time-entries.js";
import { day, departments, enumCheck, enumType, id, json, table } from "@waitron/db";
import { persons } from "@waitron/identity";
import { sql } from "drizzle-orm";
import { check, primaryKey } from "drizzle-orm/sqlite-core";

export const tipMethod = enumType(["hours", "equal", "own"]);

export const tipRules = table(
  "tip_rules",
  {
    departmentId: id("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "restrict" }),
    from: day("starts_on").notNull(),
    method: tipMethod("method").notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.departmentId, t.from], name: "tip_rules_pk" }),
    check("tip_rules_method_ck", enumCheck(t.method)),
  ],
);

export const tipMembers = table(
  "tip_members",
  {
    departmentId: id("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "restrict" }),
    personId: id("person_id")
      .notNull()
      .references(() => persons.id, { onDelete: "restrict" }),
    from: day("starts_on").notNull(),
    until: day("ends_before"),
  },
  (t) => [
    primaryKey({ columns: [t.departmentId, t.personId, t.from], name: "tip_members_pk" }),
    check("tip_members_range_ck", sql`${t.until} is null or ${t.until} > ${t.from}`),
  ],
);

export const tipOpenings = table(
  "tip_openings",
  {
    departmentId: id("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "restrict" }),
    businessDay: day("business_day").notNull(),
    // Null means no timetable. An empty array means closed all day.
    ranges: json<{ start: number; end: number }[]>("ranges"),
  },
  (t) => [primaryKey({ columns: [t.businessDay, t.departmentId], name: "tip_openings_pk" })],
);

export const tipAssignments = table("tip_assignments", {
  entryId: id("entry_id")
    .primaryKey()
    .references(() => timeEntries.id, { onDelete: "restrict" }),
  changes: json<
    {
      at: number;
      departments: string[] | null;
      chosen?: boolean;
      by: string;
      recordedAt: string;
    }[]
  >("changes").notNull(),
});
