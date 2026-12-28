import { and, eq, isNull, sql, type SQLWrapper } from "drizzle-orm";
import { markIncidentHandled } from "@waitron/core";
import { incidents, type Transaction } from "@waitron/db";
import { jobOrigin } from "@waitron/shared";

const ORIGIN = jobOrigin("payment_check");

/** The payment check's open, unhandled alert of `code` on the ticket `saleId`: the rows
 * `recordIncidentOnce` finds already open, by `incidents_open_dedup`'s own key, for a code whose
 * params name no `foundRefundId`. */
export function openAlert(db: Transaction, code: string, saleId: string | SQLWrapper) {
  return db
    .select({ id: incidents.id, params: incidents.params })
    .from(incidents)
    .where(
      and(
        eq(incidents.source, ORIGIN.source),
        sql`case when ${incidents.deviceId} is null then '' else ${incidents.deviceId} end = ''`,
        eq(incidents.code, code),
        eq(incidents.saleId, saleId),
        isNull(incidents.acknowledgedAt),
      ),
    );
}

export async function handleCorrectionAlerts(
  tx: Transaction,
  correction: { id: string; originalSaleId: string },
  handledAt: Date,
) {
  for (const code of ["invoice_correction.filing_refused", "invoice_correction.unfinished"]) {
    const [alert] = await openAlert(tx, code, correction.originalSaleId);
    if (alert?.params.correctionId === correction.id)
      await markIncidentHandled(tx, { id: alert.id, personId: null, handledAt });
  }
}
