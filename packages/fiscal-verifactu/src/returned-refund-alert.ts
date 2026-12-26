import { formatInvoiceNumber, recordIncidentOnce } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import { AppError, centsToDecimal, jobOrigin, saleId } from "@waitron/shared";
import { sql } from "drizzle-orm";
import type { ReturnRow } from "./handover-return.js";
import "./errors.js";

/** The old box corrects an invoice only once its refund finishes. This box does it instead when its
 * copy holds the bill still reopened, or the give-back; otherwise nobody does. One handled alert is
 * not raised again. */
export async function raiseRefundsLeftUncorrected(
  tx: Transaction,
  returned: readonly ReturnRow[],
  now: Date,
): Promise<void> {
  const ids = JSON.stringify(returned.map((row) => row.id));
  const rows = tx.all<{ id: string; code: string; number: number; amount: number }>(sql`
    select s.id, i.code, s.invoice_number as number, sum(r.applied_amount) as amount
    from refunds r join sales s on s.id = r.sale_id join invoice_series i on i.id = s.series_id
    where r.id in (select value from json_each(${ids})) and r.state = 'pending' and r.applied_amount > 0
      and not exists (select 1 from invoice_correction_refunds l where l.tender_refund_id = r.id)
      and not exists (select 1 from bill_reopenings b
        where b.working_order_id = s.working_order_id and b.closed_at is null)
      and not exists (select 1 from incidents a
        where a.code = 'bill.returned_refund_uncorrected' and a.sale_id = s.id)
    group by s.id`);
  for (const { id, code, number, amount } of rows)
    await recordIncidentOnce(tx, {
      origin: jobOrigin("handover_return"),
      saleId: saleId(id),
      error: new AppError("bill.returned_refund_uncorrected", {
        invoice: formatInvoiceNumber(code, number),
        amount: centsToDecimal(amount),
      }),
      severity: "warning",
      detectedAt: now,
    });
}
