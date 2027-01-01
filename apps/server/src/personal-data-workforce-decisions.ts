import type { Database } from "@waitron/db";
import { jsonFile, type PersonalDataPart, type WaitronModule } from "@waitron/module";
import {
  absences,
  attendanceAnswers,
  balanceCorrections,
  beforeWaitron,
  employments,
  employmentTerms,
  payrollAdditions,
  timeOffChoices,
  personLimits,
  rosterVersions,
  ruleProfileVersions,
  shiftSwaps,
} from "@waitron/workforce";
import { and, eq, isNotNull, ne, or, sql } from "drizzle-orm";
import { byTime, readHistory } from "./personal-data-service-actions.js";

const FILE = "workforce-decisions.json";

async function workforceDecisions(db: Database, personId: string) {
  const absenceDecisions = await readHistory(db, absences, (range) =>
    db
      .select({
        id: absences.id,
        status: absences.status,
        at: absences.decidedAt,
        approver: absences.decidedByPersonId,
        changes: absences.changes,
      })
      .from(absences)
      .where(
        and(
          range,
          ne(absences.personId, personId),
          or(
            eq(absences.decidedByPersonId, personId),
            sql`exists (select 1 from json_each(${absences.changes}) where value ->> 'changedByPersonId' = ${personId})`,
          ),
        ),
      )
      .all()
      .flatMap(({ id, status, at, approver, changes }) => {
        const decisions = changes
          .filter((change) => change.changedByPersonId === personId)
          .map((change) => ({
            id,
            outcome: change.lastDay === null ? "cancelled" : "shortened",
            at: change.changedAt,
          }));
        return approver === personId
          ? [{ id, outcome: status === "cancelled" ? "approved" : status, at }, ...decisions]
          : decisions;
      }),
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
  const contractDecisions = (
    table:
      | typeof balanceCorrections
      | typeof beforeWaitron
      | typeof employmentTerms
      | typeof payrollAdditions
      | typeof timeOffChoices,
    actor = table.createdByPersonId,
    at: typeof table.createdAt | typeof payrollAdditions.removedAt = table.createdAt,
  ) =>
    readHistory(db, table, (range) =>
      db
        .select({ id: table.id, at })
        .from(table)
        .innerJoin(employments, eq(employments.id, table.employmentId))
        .where(and(range, eq(actor, personId), ne(employments.personId, personId)))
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
    contractTerms: (await contractDecisions(employmentTerms)).sort(byTime),
    balanceCorrections: (await contractDecisions(balanceCorrections)).sort(byTime),
    beforeWaitron: (await contractDecisions(beforeWaitron)).sort(byTime),
    payrollAdditions: (await contractDecisions(payrollAdditions)).sort(byTime),
    payrollRemovals: (
      await contractDecisions(
        payrollAdditions,
        payrollAdditions.removedByPersonId,
        payrollAdditions.removedAt,
      )
    ).sort(byTime),
    keptAsTimeOff: (await contractDecisions(timeOffChoices)).sort(byTime),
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
