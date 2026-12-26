import { formatInvoiceNumber, recordIncidentOnce } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import { AppError, centsToDecimal, jobOrigin, saleId } from "@waitron/shared";
import { sql } from "drizzle-orm";
import type { ReturnRow } from "./handover-return.js";
import "./errors.js";

/** A box corrects an invoice once its refund finishes, from the bill's dishes. A bill this box never
 * held came without them, so nobody corrects it. One handled alert is not raised again. */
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
      and exists (select 1 from payments p join working_orders o on o.id = p.working_order_id
        where p.provider = r.provider and p.payment_ref = r.provider_payment_ref and o.status = 'settled'
          and not exists (select 1 from working_order_lines l where l.working_order_id = o.id))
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
