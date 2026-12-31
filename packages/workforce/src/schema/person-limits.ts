import { sql } from "drizzle-orm";
import { check, index } from "drizzle-orm/sqlite-core";
import {
  day,
  enumCheck,
  enumType,
  id,
  json,
  newId,
  nowIso,
  table,
  timeOfDay,
  tsString,
} from "@waitron/db";
import { persons } from "@waitron/identity";
import { LIMIT_KINDS, type LimitValues } from "../person-limits.js";

const limitKind = enumType(LIMIT_KINDS);

/** Days and times a person cannot work or prefers. `parseLimit` checks what is written here. */
export const personLimits = table(
  "person_limits",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    personId: id("person_id")
      .notNull()
      .references(() => persons.id, { onDelete: "restrict" }),
    kind: limitKind("kind").notNull(),
    weekdays: json<LimitValues["weekdays"]>("weekdays").notNull(),
    startsAt: timeOfDay("starts_at"),
    endsAt: timeOfDay("ends_at"),
    fromDate: day("from_date"),
    untilDate: day("until_date"),
    /** This and `created_at` say who last changed the values, and when. */
    createdByPersonId: id("created_by_person_id").references(() => persons.id, {
      onDelete: "restrict",
    }),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    index("person_limits_person_idx").on(t.personId),
    check("person_limits_kind_ck", enumCheck(t.kind)),
    check(
      "person_limits_times_ck",
      sql`case when ${t.startsAt} is null then ${t.endsAt} is null else ${t.endsAt} is not null and ${t.endsAt} <> ${t.startsAt} end`,
    ),
    check("person_limits_dates_ck", sql`${t.untilDate} >= ${t.fromDate}`),
  ],
);
