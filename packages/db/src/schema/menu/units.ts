import { sql } from "drizzle-orm";
import { check, unique } from "drizzle-orm/sqlite-core";
import { count, enumCheck, flag, id, json, label, newId, table } from "../columns.js";
import { hardwareUnit } from "../hardware-unit.js";

export const units = table(
  "units",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    seedKey: label("seed_key"),
    staffName: label("staff_name").notNull(),
    staffAbbreviation: label("staff_abbreviation").notNull(),
    name: json<Record<string, string>>("name").notNull(),
    abbreviation: json<Record<string, string>>("abbreviation").notNull(),
    precision: count("precision").notNull(),
    hardwareUnit: hardwareUnit("hardware_unit"),
    // A dish sold in a unit that measures an amount takes no extras.
    measure: flag("measure").notNull().default(false),
  },
  (t) => [
    unique("units_seed_key_key").on(t.seedKey),
    check("units_precision_ck", sql`${t.precision} between 0 and 3`),
    check("units_hardware_unit_ck", enumCheck(t.hardwareUnit)),
  ],
);
