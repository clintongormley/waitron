import { formatInvoiceNumber, recordIncidentOnce } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import { AppError, centsToDecimal, jobOrigin, saleId } from "@waitron/shared";
import { sql } from "drizzle-orm";
import type { ReturnRow } from "./handover-return.js";
import "./errors.js";

/** The old box corrects an invoice only once its refund finishes. This box does it instead when its
 * copy holds the bill still reopened, or the give-back; otherwise staff here must. */
export async function raiseRefundsLeftUncorrected(
  tx: Transaction,
  returned: readonly ReturnRow[],
  now: Date,
): Promise<void> {
  const ids = JSON.stringify(returned.map((row) => row.id));
  type Row = { id: string; code: string; number: number; receipt: number; amount: number };
  const rows = tx.all<Row>(sql`
    select s.id, i.code, s.invoice_number as number, s.counterparty_tax_id is null as receipt,
      sum(r.applied_amount) as amount
    from refunds r join sales s on s.id = r.sale_id join invoice_series i on i.id = s.series_id
    where r.id in (select value from json_each(${ids})) and r.state = 'pending' and r.applied_amount > 0
      and not exists (select 1 from invoice_correction_refunds l where l.tender_refund_id = r.id)
      and not exists (select 1 from bill_reopenings b
        where b.working_order_id = s.working_order_id and b.closed_at is null)
      and not exists (select 1 from incidents a
        where a.code = 'bill.returned_refund_uncorrected' and a.sale_id = s.id)
    group by s.id`);
  for (const { id, code, number, receipt, amount } of rows) {
    const invoice = formatInvoiceNumber(code, number);
    const params = { invoice, amount: centsToDecimal(amount), receipt: Boolean(receipt) };
    const error = new AppError("bill.returned_refund_uncorrected", params);
    const alert = { origin: jobOrigin("handover_return"), saleId: saleId(id), error };
    await recordIncidentOnce(tx, { ...alert, severity: "warning", detectedAt: now });
  }
}
