import { and, eq, isNull, sql } from "drizzle-orm";
import { markIncidentHandled } from "@waitron/core";
import { incidents, type Transaction } from "@waitron/db";
import { jobOrigin } from "@waitron/shared";
import { findFilingCase } from "./filing-cases.js";

/** Marks handled, by `personId` (null for Waitron itself), the open alerts that say AEAT refused the
 * record `recordId`, or why its case opened. */
export async function handleRefusalAlert(
  tx: Transaction,
  recordId: string,
  personId: string | null,
  handledAt: Date,
) {
  const alerts = await tx
    .select({ id: incidents.id })
    .from(incidents)
    .where(
      and(
        eq(incidents.source, jobOrigin("fiscal_filing").source),
        sql`${incidents.code} in ('fiscal.registro_rechazado', (select case_cause
          from verifactu_submissions where registro_id = ${recordId}))`,
        isNull(incidents.acknowledgedAt),
        sql`${incidents.params} ->> '$.registroId' = ${recordId}`,
      ),
    );
  for (const { id } of alerts) await markIncidentHandled(tx, { id, personId, handledAt });
}

/** Marks a refusal's alert handled only where a refusal opened the record's case, so the alert of
 * the open cases counts it. */
export async function handleCountedRefusal(tx: Transaction, recordId: string, now: Date) {
  if ((await findFilingCase(tx, recordId))?.cause === "fiscal.registro_rechazado")
    await handleRefusalAlert(tx, recordId, null, now);
}
