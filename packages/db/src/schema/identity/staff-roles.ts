import { sql } from "drizzle-orm";
import { check, foreignKey, primaryKey, uniqueIndex } from "drizzle-orm/sqlite-core";
import { CALENDAR_COLOURS } from "@waitron/shared";
import {
  enumCheck,
  enumType,
  id,
  json,
  jsonShapeCheck,
  label,
  newId,
  table,
  tsString,
} from "../columns.js";
import { persons } from "./persons.js";

const calendarColour = enumType(CALENDAR_COLOURS);

export const staffRoles = table(
  "staff_roles",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    name: label("name").notNull(),
    colour: calendarColour("colour").notNull().default("grey"),
    worksInDepartmentIds: json<string[]>("works_in_department_ids"),
    worksInStationIds: json<string[]>("works_in_station_ids"),
    hiddenAt: tsString("hidden_at"),
  },
  (t) => [
    uniqueIndex("staff_roles_name_key")
      .on(t.name)
      .where(sql`${t.hiddenAt} is null`),
    check("staff_roles_name_ck", sql`trim(${t.name}) <> ''`),
    check("staff_roles_colour_ck", enumCheck(t.colour)),
    check(
      "staff_roles_works_in_ck",
      sql`case
        when ${t.worksInDepartmentIds} is null then ${t.worksInStationIds} is null
        when ${t.worksInStationIds} is null then 0
        else ${jsonShapeCheck(t.worksInDepartmentIds, "array")}
          and ${jsonShapeCheck(t.worksInStationIds, "array")}
        end`,
    ),
  ],
);

export const personStaffRoles = table(
  "person_staff_roles",
  { personId: id("person_id").notNull(), staffRoleId: id("staff_role_id").notNull() },
  (t) => [
    primaryKey({ columns: [t.personId, t.staffRoleId], name: "person_staff_roles_pk" }),
    foreignKey({
      columns: [t.personId],
      foreignColumns: [persons.id],
      name: "person_staff_roles_person_fk",
    }).onDelete("cascade"),
    foreignKey({
      columns: [t.staffRoleId],
      foreignColumns: [staffRoles.id],
      name: "person_staff_roles_role_fk",
    }).onDelete("cascade"),
  ],
);
