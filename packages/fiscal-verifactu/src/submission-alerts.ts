import type { NodeId } from "@waitron/shared";
import { automaticCorrections } from "./refused-correction.js";
import { and, isNotNull, isNull, count, eq, inArray, min, sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import type { AlertSource, OngoingAlert } from "@waitron/module";
import { SAME_CODE_REFUSAL_LIMIT } from "./drain.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";
import { openFilingCasesSummary, recordsBefore } from "./filing-cases.js";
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
          ...(waiting.codigo !== null && { agencyFault: true, codigo: waiting.codigo }),
        },
        severity: ageMs >= SUBMISSION_DELAYED_ERROR_MS ? "error" : "warning",
        since: new Date(waiting.oldest).toISOString(),
      },
    ];
  },
};

/**
 * Reports when submission has stopped (`detenido`), the filing cases no one has resolved yet, and
 * each chain held after a run of refusals with one code (`refusalsRepeated`). A rejected record is
 * not `detenido`, so the stopped alert never counts it. The module contributes this check and
 * {@link fiscalSubmissionDelayedSource} through its alerts seat so generic code never names the
 * fiscal tables.
 */
export const fiscalSubmissionSource: AlertSource = {
  area: "fiscal",
  permission: "fiscal.view",
  async read({ tx }): Promise<readonly OngoingAlert[]> {
    const alerts: OngoingAlert[] = [];

    const stopped = await stoppedSubmissionSummary(tx);
    if (stopped && Number(stopped.n) > 0) {
      // count > 0 means the join matched a registro, whose `fechaHoraHusoGenRegistro` is not null.
      alerts.push({
        key: "fiscal.submission_stopped",
        code: "fiscal.submission_stopped",
        params: { count: Number(stopped.n) },
        severity: "error",
        since: new Date(stopped.oldest!).toISOString(),
        screen: "fiscal-filing",
      });
    }

    const open = await openFilingCasesSummary(tx);
    if (open !== null) {
      const { oldestOpenedAt, ...params } = open;
      alerts.push({
        key: "fiscal.filing_cases_open",
        code: "fiscal.filing_cases_open",
        params,
        severity: "error",
        since: oldestOpenedAt.toISOString(),
        screen: "fiscal-filing",
      });
    }
    alerts.push(...(await refusalsRepeated(tx)));
    return alerts;
  },
};

/**
 * One alert per chain whose earliest `detenido` record has no case of its own and follows at least
 * `SAME_CODE_REFUSAL_LIMIT` `rechazado` records with one code: the hold `haltOpenChainClaims`
 * (./drain.ts) puts on a run of refusals. `count` is the whole run, which one envío can make
 * longer than the limit. Every walk back skips set-aside records (`recordsBefore`), as the hold
 * does.
 *
 * Each walk back names the chain's node, so `verifactu_records_node_secuencia_uq` serves it, and the
 * `materialized` steps compute each chain's walks once rather than once per reference. A run with
 * nothing before it is counted from 0: `verifactu_records_secuencia_ck` keeps every position above it.
 */
async function refusalsRepeated(tx: Transaction): Promise<OngoingAlert[]> {
  const { rows } = await tx.execute<{
    sif_id: string;
    codigo: string;
    opened_at: string;
    run_length: number;
  }>(sql`
    with detenidos as (
      select r.id, r.node_id, r.sif_id, r.secuencia, e.case_opened_at,
        row_number() over (partition by r.sif_id order by r.secuencia) as position
      from verifactu_submissions e
      join verifactu_records r on r.id = e.registro_id
      where e.estado = 'detenido'
    ),
    held as materialized (
      select h.node_id, h.sif_id, h.secuencia, (
        select preceding.id ${recordsBefore("h")}
        order by preceding.secuencia desc
        limit 1
      ) as last_id
      from detenidos h
      where h.position = 1
        and h.case_opened_at is null
    ),
    runs as materialized (
      select held.node_id, held.sif_id, held.secuencia, last_envio.codigo_error as codigo,
        (
          select preceding.secuencia ${recordsBefore("held")}
            and (preceding_envio.estado is not 'rechazado'
              or preceding_envio.codigo_error is not last_envio.codigo_error)
          order by preceding.secuencia desc
          limit 1
        ) as break_secuencia
      from held
      join verifactu_submissions last_envio on last_envio.registro_id = held.last_id
      where last_envio.estado = 'rechazado' and last_envio.codigo_error is not null
        and last_envio.case_opened_at is not null
    )
    select sif_id, codigo, (
      select preceding_envio.case_opened_at ${recordsBefore("runs")}
        and preceding.secuencia > coalesce(runs.break_secuencia, 0)
        and preceding_envio.case_opened_at is not null
      order by preceding.secuencia
      limit 1 offset ${SAME_CODE_REFUSAL_LIMIT - 1}
    ) as opened_at, (
      select count(*) ${recordsBefore("runs")}
        and preceding.secuencia > coalesce(runs.break_secuencia, 0)
    ) as run_length
    from runs
  `);
  return rows
    .filter((row) => Number(row.run_length) >= SAME_CODE_REFUSAL_LIMIT)
    .map((row) => ({
      key: `fiscal.refusals_repeated:${row.sif_id}`,
      code: "fiscal.refusals_repeated",
      params: { codigo: row.codigo, count: Number(row.run_length) },
      severity: "error",
      since: new Date(row.opened_at).toISOString(),
      screen: "fiscal-filing",
    }));
}

async function stoppedSubmissionSummary(tx: Transaction) {
  const [stopped] = await tx
    .select({ n: count(), oldest: min(verifactuRecords.fechaHoraHusoGenRegistro) })
    .from(verifactuSubmissions)
    .innerJoin(verifactuRecords, eq(verifactuRecords.id, verifactuSubmissions.registroId))
    .where(eq(verifactuSubmissions.estado, "detenido"));
  return stopped;
}

export async function needsAttention(tx: Transaction, nodeId: NodeId): Promise<boolean> {
  if ((await stoppedSubmissionSummary(tx)).n > 0) return true;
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
