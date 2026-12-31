import { sql } from "drizzle-orm";
import { check, foreignKey, index } from "drizzle-orm/sqlite-core";
import {
  day,
  enumCheck,
  enumType,
  id,
  json,
  label,
  newId,
  nowIso,
  table,
  tsString,
} from "@waitron/db";
import { persons } from "@waitron/identity";
import type { LeaveChange } from "../absences.js";
import { ABSENCE_KINDS } from "../absence-kinds.js";

export const absenceKind = enumType(ABSENCE_KINDS);

export const absenceStatus = enumType(["requested", "approved", "rejected", "cancelled"]);

export type { AbsenceKind } from "../absence-kinds.js";

export type AbsenceStatus = (typeof absenceStatus.enumValues)[number];

/**
 * A person's planned absence — planning data, not the legal record, so ordinary mutable rows. The
 * range is inclusive on both ends. No constraint refuses two overlapping absences for one person;
 * `createAbsence` (../absences.ts) does.
 */
export const absences = table(
  "absences",
  {
    id: id("id").primaryKey().$defaultFn(newId),
    personId: id("person_id").notNull(),
    kind: absenceKind("absence_kind").notNull(),
    startsOn: day("starts_on").notNull(),
    endsOn: day("ends_on").notNull(),
    status: absenceStatus("status").notNull().default("requested"),
    changes: json<readonly LeaveChange[]>("changes").notNull().default([]),
    note: label("note"),
    decidedByPersonId: id("decided_by_person_id"),
    declineReason: label("decline_reason"),
    decidedAt: tsString("decided_at"),
    createdAt: tsString("created_at").notNull().$defaultFn(nowIso),
  },
  (t) => [
    foreignKey({
      columns: [t.personId],
      foreignColumns: [persons.id],
      name: "absences_person_fk",
    }).onDelete("restrict"),
    foreignKey({
      columns: [t.decidedByPersonId],
      foreignColumns: [persons.id],
      name: "absences_decided_by_person_fk",
    }).onDelete("restrict"),
    // Serves `createAbsence`'s overlap check.
    index("absences_person_idx").on(t.personId, t.startsOn),
    check("absences_range_ck", sql`${t.endsOn} >= ${t.startsOn}`),
    check("absences_absence_kind_ck", enumCheck(t.kind)),
    check("absences_status_ck", enumCheck(t.status)),
  ],
);
