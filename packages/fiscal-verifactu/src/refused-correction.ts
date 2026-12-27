import "./errors.js";
import { and, eq, isNull, sql } from "drizzle-orm";
import { markIncidentHandled, recordCorrection, type RecordCorrectionInput } from "@waitron/core";
import { incidents, readLiveSeriesIdTx, sales, type Transaction } from "@waitron/db";
import type { RefusedCorrectionInput, ReissuedCorrection } from "@waitron/fiscal";
import { AppError, jobOrigin, saleId, seriesId, type NodeId } from "@waitron/shared";
import type { VerifactuBackend } from "./backend.js";
import { FUTURE_DATE_REFUSAL } from "./drain.js";
import {
  AUTOMATIC_KEY_PREFIX,
  EVERY_FILING_REFUSED,
  REPEATABLE_CORRECTION,
} from "./filing-cases.js";
import { originalVersion } from "./receipt-and-invoice-held.js";
import { applyCorrectiveInvoice, type InvoiceRemedy } from "./record-remedy-corrective.js";
import type { Entorno } from "./registro-row.js";
import { openSifId } from "./registro-sif.js";
import { refuseReopenedBillOf, reopenedBillOf } from "./reopened-bill-refusal.js";
import { verifactuRecords } from "./schema/verifactu-records.js";
import { verifactuSubmissions } from "./schema/verifactu-submissions.js";

/** Issues again, dated now, a correction AEAT refused for a future date (`1112`). */
export function repeatRemedy(
  backend: VerifactuBackend,
  nodeId: NodeId,
  authz: RecordCorrectionInput["authz"],
): InvoiceRemedy {
  return {
    kind: "repeat-correction",
    action: {},
    admits: ({ filingCase }) => filingCase.codigoError === String(FUTURE_DATE_REFUSAL),
    async issue(tx, { correctsSaleId: repeats, target, clock }) {
      const [refused] = await tx.select().from(sales).where(eq(sales.id, repeats));
      if (refused!.correctsSaleId === null || refused!.replacesOriginal)
        throw new AppError("fiscal.remedy_invalid", { registroId: target.id });
      // A reopened bill's close corrects the version it was reopened from, which a repeat replaces.
      await refuseReopenedBillOf(tx, refused!.correctsSaleId);
      const fullInvoice = refused!.counterpartyTaxId !== null;
      return recordCorrection(tx, backend, {
        origin: jobOrigin("operator_script"),
        operationDescription: target.descripcionOperacion ?? "",
        nodeId,
        seriesId: seriesId(
          await readLiveSeriesIdTx(tx, nodeId, fullInvoice ? "full_corrective" : "corrective"),
        ),
        correctsSaleId: saleId(refused!.correctsSaleId),
        repeats,
        reason: refused!.correctionReason!,
        ...(fullInvoice && { fullInvoice: true as const }),
        total: "0.00",
        lines: [],
        authz,
        clock,
      });
    },
  };
}

/** The refused corrections nobody needs to decide on. Only this installation's, so a box restored
 * from an older copy files none; and never a repeat, so each is issued again by itself once. */
async function dueCorrections(
  tx: Transaction,
  nodeId: NodeId,
  upToPosition: number,
  recordId?: string,
  includeWaiting = false,
) {
  const sifId = await openSifId(tx, nodeId);
  if (sifId === undefined) return [];
  const e = verifactuSubmissions;
  const r = verifactuRecords;
  return tx.all<{ id: string; authorizedBy: string | null }>(sql`
    select ${r.id} as id, ${sales.authorizedBy} as authorizedBy
    from ${e} indexed by verifactu_submissions_drenaje_idx
    cross join ${r} on ${r.id} = ${e.registroId}
    cross join ${sales} on ${sales.id} = ${r.saleId}
    where ${e.estado} = 'rechazado' and ${e.codigoError} = ${String(FUTURE_DATE_REFUSAL)}
      and ${e.caseCause} = 'fiscal.registro_rechazado' and ${e.caseResolvedAt} is null
      and ${r.nodeId} = ${nodeId} and ${r.sifId} = ${sifId} and ${r.secuencia} <= ${upToPosition}
      and ${sales.repeatsSaleId} is null
      and (${sales.authorizedBy} is not null or ${sales.source} = 'business_day_close')
      and ${REPEATABLE_CORRECTION} and ${EVERY_FILING_REFUSED}
      and not exists (
        select 1 from verifactu_records later indexed by verifactu_records_sale_idx
        where later.sale_id = ${r.saleId}
          and (later.corrects_registro_id = ${r.id} or later.tipo_registro = 'anulacion')
      )
      and ${originalVersion(sql`${sales.correctsSaleId}`, includeWaiting)}
      ${includeWaiting ? sql`` : sql`and ${reopenedBillOf(sales.correctsSaleId)} is null`}
      ${recordId === undefined ? sql`` : sql`and ${e.registroId} = ${recordId}`}
    order by ${r.secuencia}
  `);
}

export async function automaticCorrections(tx: Transaction, nodeId: NodeId) {
  const rows = await dueCorrections(tx, nodeId, Number.MAX_SAFE_INTEGER, undefined, true);
  return new Set(rows.map(({ id }) => id));
}

export async function refusedCorrectionsDue(
  tx: Transaction,
  nodeId: NodeId,
  upToPosition: number,
): Promise<string[]> {
  return (await dueCorrections(tx, nodeId, upToPosition)).map(({ id }) => id);
}

/** Marks handled the open alert that says AEAT refused the record `recordId`. */
async function handleRefusalAlert(tx: Transaction, recordId: string, handledAt: Date) {
  const alerts = await tx
    .select({ id: incidents.id })
    .from(incidents)
    .where(
      and(
        eq(incidents.source, jobOrigin("fiscal_filing").source),
        eq(incidents.code, "fiscal.registro_rechazado"),
        isNull(incidents.acknowledgedAt),
        sql`${incidents.params} ->> '$.registroId' = ${recordId}`,
      ),
    );
  for (const { id } of alerts) await markIncidentHandled(tx, { id, personId: null, handledAt });
}

export async function reissueRefusedCorrection(
  tx: Transaction,
  backend: VerifactuBackend,
  { recordId, upToPosition, ...generation }: RefusedCorrectionInput & { environment: Entorno },
): Promise<ReissuedCorrection | null> {
  const [found] = await dueCorrections(tx, generation.nodeId, upToPosition, recordId);
  if (found === undefined) return null;
  let issued: ReissuedCorrection | null = null;
  await applyCorrectiveInvoice(tx, {
    personId: found.authorizedBy,
    generation,
    request: {
      caseRegistroId: recordId,
      registroId: recordId,
      actionKey: AUTOMATIC_KEY_PREFIX + recordId,
      reason: "AEAT refused the correction for a future date; Waitron issued it again by itself.",
    },
    remedy: {
      ...repeatRemedy(backend, generation.nodeId, { asFirstAuthorised: true }),
      afterIssue: async (_tx, { saleId, personId, target }) => {
        await handleRefusalAlert(tx, recordId, generation.clock.now().instant);
        issued = { saleId, replacedSaleId: target.saleId, personId };
      },
    },
  });
  return issued;
}
