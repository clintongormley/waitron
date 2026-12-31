import type { Database } from "@waitron/db";
import { jsonFile, type PersonalDataPart, type WaitronModule } from "@waitron/module";
import {
  absences,
  attendanceAnswers,
  employments,
  employmentTerms,
  personLimits,
  rosterVersions,
  ruleProfileVersions,
  shiftSwaps,
} from "@waitron/workforce";
import { and, eq, isNotNull, ne, sql } from "drizzle-orm";
import { byTime, readHistory } from "./personal-data-service-actions.js";

const FILE = "workforce-decisions.json";

async function workforceDecisions(db: Database, personId: string) {
  const absenceDecisions = await readHistory(db, absences, (range) =>
    db
      .select({ id: absences.id, outcome: absences.status, at: absences.decidedAt })
      .from(absences)
      .where(and(range, eq(absences.decidedByPersonId, personId), ne(absences.personId, personId)))
      .all(),
  );
  const swaps = await readHistory(db, shiftSwaps, (range) =>
    db
      .select({ id: shiftSwaps.id, outcome: shiftSwaps.status, at: shiftSwaps.decidedAt })
      .from(shiftSwaps)
      .where(
        and(
          range,
          eq(shiftSwaps.decidedByPersonId, personId),
          ne(shiftSwaps.requestedByPersonId, personId),
          ne(shiftSwaps.toPersonId, personId),
        ),
      )
      .all(),
  );
  const rotas = await readHistory(db, rosterVersions, (range) =>
    db
      .select({
        id: rosterVersions.id,
        periodStart: rosterVersions.periodStart,
        periodEnd: rosterVersions.periodEnd,
        at: rosterVersions.publishedAt,
      })
      .from(rosterVersions)
      .where(
        and(
          range,
          eq(rosterVersions.publishedByPersonId, personId),
          isNotNull(rosterVersions.publishedAt),
        ),
      )
      .all(),
  );
  const attendance = await readHistory(db, attendanceAnswers, (range) =>
    db
      .select({
        id: attendanceAnswers.id,
        action: sql<string>`case when json_extract(${attendanceAnswers.input}, '$.withdraw') then 'withdraw' else ${attendanceAnswers.action} end`,
        at: attendanceAnswers.createdAt,
      })
      .from(attendanceAnswers)
      .where(
        and(
          range,
          eq(attendanceAnswers.authorizedByPersonId, personId),
          ne(attendanceAnswers.personId, personId),
        ),
      )
      .all(),
  );
  const contractTerms = await readHistory(db, employmentTerms, (range) =>
    db
      .select({ id: employmentTerms.id, at: employmentTerms.createdAt })
      .from(employmentTerms)
      .innerJoin(employments, eq(employments.id, employmentTerms.employmentId))
      .where(
        and(
          range,
          eq(employmentTerms.createdByPersonId, personId),
          ne(employments.personId, personId),
        ),
      )
      .all(),
  );
  const profileVersions = await readHistory(db, ruleProfileVersions, (range) =>
    db
      .select({ id: ruleProfileVersions.id, at: ruleProfileVersions.createdAt })
      .from(ruleProfileVersions)
      .where(and(range, eq(ruleProfileVersions.createdByPersonId, personId)))
      .all(),
  );
  const limits = await readHistory(db, personLimits, (range) =>
    db
      .select({ id: personLimits.id, at: personLimits.createdAt })
      .from(personLimits)
      .where(
        and(
          range,
          eq(personLimits.createdByPersonId, personId),
          ne(personLimits.personId, personId),
        ),
      )
      .all(),
  );

  return {
    absences: absenceDecisions.sort(byTime),
    swaps: swaps.sort(byTime),
    rotas: rotas.sort(byTime),
    attendance: attendance.sort(byTime),
    contractTerms: contractTerms.sort(byTime),
    ruleProfileVersions: profileVersions.sort(byTime),
    personLimits: limits.sort(byTime),
  };
}

export function workforceDecisionsPersonalData(
  modules: readonly WaitronModule[],
  db: Database,
): PersonalDataPart[] {
  if (!modules.some((module) => module.name === "workforce")) return [];
  return [
    {
      owner: "server",
      part: {
        files: [FILE],
        prepare:
          async (_tx, { personId }) =>
          async () => {
            const data = await workforceDecisions(db, personId);
            return Object.values(data).some((rows) => rows.length > 0)
              ? [jsonFile(FILE, data)]
              : [];
          },
      },
    },
  ];
}
