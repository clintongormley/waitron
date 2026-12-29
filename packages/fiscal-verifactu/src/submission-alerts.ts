import type { NodeId } from "@waitron/shared";
import { automaticCorrections } from "./refused-correction.js";
import { and, isNotNull, isNull, count, eq, inArray, min } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { openFilingCasesSummary } from "./filing-cases.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import "./errors.js";

// A fiscal record's clock starts when it is generated; the count and the age come from the oldest
// record still waiting to reach AEAT, so a growing backlog surfaces as one alert, not one per record.
export const SUBMISSION_DELAYED_WARN_MS = 4 * 60 * 60 * 1000;
export const SUBMISSION_DELAYED_ERROR_MS = 24 * 60 * 60 * 1000;

/**
 * Warns when records have waited past {@link SUBMISSION_DELAYED_WARN_MS} to reach AEAT, with a
 * stronger alert past {@link SUBMISSION_DELAYED_ERROR_MS}.
 */
export const fiscalSubmissionDelayedSource: AlertSource = {
  area: "fiscal",
  permission: "fiscal.view",
  filingOnly: true,
  async read({ tx, now }): Promise<readonly OngoingAlert[]> {
    const [waiting] = await tx
      .select({
        oldest: min(verifactuRecords.fechaHoraHusoGenRegistro),
        n: count(),
        // SQLite reads a column beside a lone `min` from the row that holds the minimum.
        codigo: verifactuSubmissions.codigoError,
      })
      .from(verifactuSubmissions)
      .innerJoin(verifactuRecords, eq(verifactuRecords.id, verifactuSubmissions.registroId))
      .where(inArray(verifactuSubmissions.estado, ["pendiente", "enviando"]));
    if (!waiting?.oldest) return [];
    const ageMs = now.getTime() - new Date(waiting.oldest).getTime();
    if (ageMs < SUBMISSION_DELAYED_WARN_MS) return [];
    return [
      {
        key: "fiscal.submission_delayed",
        code: "fiscal.submission_delayed",
        params: {
          count: Number(waiting.n),
          hours: Math.floor(ageMs / 3_600_000),
          ...(waiting.codigo !== null && { faulted: true, codigo: waiting.codigo }),
        },
        severity: ageMs >= SUBMISSION_DELAYED_ERROR_MS ? "error" : "warning",
        since: new Date(waiting.oldest).toISOString(),
      },
    ];
  },
};

/**
 * Reports the filing cases no one has resolved yet. The module contributes this check and
 * {@link fiscalSubmissionDelayedSource} through its alerts seat so generic code never names the
 * fiscal tables.
 */
export const fiscalSubmissionSource: AlertSource = {
  area: "fiscal",
  permission: "fiscal.view",
  async read({ tx }): Promise<readonly OngoingAlert[]> {
    const open = await openFilingCasesSummary(tx);
    if (open === null) return [];
    const { oldestOpenedAt, ...params } = open;
    return [
      {
        key: "fiscal.filing_cases_open",
        code: "fiscal.filing_cases_open",
        params,
        severity: "error",
        since: oldestOpenedAt.toISOString(),
        screen: "fiscal-filing",
      },
    ];
  },
};

export async function needsAttention(tx: Transaction, nodeId: NodeId): Promise<boolean> {
  const cases = verifactuSubmissions;
  const refused = await tx
    .select({ id: cases.registroId })
    .from(cases)
    .where(
      and(
        eq(cases.estado, "rechazado"),
        isNotNull(cases.caseOpenedAt),
        isNull(cases.caseResolvedAt),
      ),
    );
  if (!refused.length) return false;
  const automatic = await automaticCorrections(tx, nodeId);
  return refused.some(({ id }) => !automatic.has(id));
}
