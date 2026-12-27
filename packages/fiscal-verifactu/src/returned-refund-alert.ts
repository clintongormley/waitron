import { formatInvoiceNumber, recordIncidentOnce } from "@waitron/core";
import type { Transaction } from "@waitron/db";
import { AppError, centsToDecimal, jobOrigin, saleId } from "@waitron/shared";
import { sql } from "drizzle-orm";
import type { ReturnedOriginals, ReturnRow } from "./handover-return.js";
import "./errors.js";

/** Tells staff of each invoice whose returned refund still waits and which this box will not correct
 * by itself. The box does so only when its copy holds the bill still reopened, or the give-back. */
export async function raiseRefundsLeftUncorrected(
  tx: Transaction,
  returned: readonly ReturnRow[],
  now: Date,
): Promise<void> {
  const ids = JSON.stringify(returned.map((row) => row.id));
  type Row = Record<"id" | "code" | "orderId", string> &
    Record<"number" | "receipt" | "amount", number>;
  const rows = tx.all<Row>(sql`
    select s.id, i.code, s.invoice_number as number, s.counterparty_tax_id is null as receipt,
      sum(r.applied_amount) as amount, coalesce(s.working_order_id, s.id) as orderId
    from refunds r join sales s on s.id = r.sale_id join invoice_series i on i.id = s.series_id
    where r.id in (select value from json_each(${ids})) and r.state = 'pending' and r.applied_amount > 0
      and not exists (select 1 from invoice_correction_refunds l where l.tender_refund_id = r.id)
      and not exists (select 1 from bill_reopenings b
        where b.working_order_id = s.working_order_id and b.closed_at is null)
      and not exists (select 1 from incidents a
        where a.code = 'bill.returned_refund_uncorrected' and a.sale_id = s.id)
    group by s.id`);
  for (const { id, code, number, receipt, amount, orderId } of rows) {
    const invoice = formatInvoiceNumber(code, number);
    const params = { invoice, amount: centsToDecimal(amount), receipt: Boolean(receipt), orderId };
    const error = new AppError("bill.returned_refund_uncorrected", params);
    const alert = { origin: jobOrigin("handover_return"), saleId: saleId(id), error };
    await recordIncidentOnce(tx, { ...alert, severity: "warning", detectedAt: now });
  }
}

export function alreadySetAside(tx: Transaction, sale: ReturnRow) {
  return (
    tx.all(sql`select 1 from incidents
    where code = 'bill.returned_payment_conflict' and sale_id = ${sale.id}
    union all select 1 from handover_payment_differences
    where difference_key = 'payment' and sale_id = ${sale.id}`).length > 0
  );
}

export function returnedBill(tx: Transaction, sale: ReturnRow) {
  const [series] = tx.all<{ code: string }>(
    sql`select code from invoice_series where id = ${sale.series_id}`,
  );
  return {
    document: sale.counterparty_tax_id === null ? "receipt" : "invoice",
    invoice: formatInvoiceNumber(series!.code, Number(sale.invoice_number)),
  } as const;
}

export async function reportConflict(
  tx: Transaction,
  sale: ReturnRow,
  incoming: Pick<ReturnedOriginals, "refunds" | "tenders">,
  now: Date,
  matches: (tx: Transaction, table: string, row: ReturnRow) => boolean,
) {
  const total = (state: string) =>
    incoming.refunds
      .filter((r) => r.state === state && (state === "pending" || !matches(tx, "refunds", r)))
      .reduce((n, r) => n + Number(r.applied_amount) + Number(r.tip_amount), 0);
  const pending = total("pending");
  const finished = total("completed");
  if (!Number.isSafeInteger(pending) || pending <= 0) return false;
  const taken = incoming.tenders
    .filter((r) => !matches(tx, "tenders", r))
    .reduce((n, r) => n + Number(r.amount), 0);
  const error = new AppError("bill.returned_payment_conflict", {
    ...returnedBill(tx, sale),
    old: taken ? "payment" : "refund",
    orderId: String(sale.working_order_id ?? sale.id),
    taken: centsToDecimal(taken),
    pending: centsToDecimal(pending),
    finished: centsToDecimal(finished),
    hasFinished: finished > 0,
  });
  const alert = { origin: jobOrigin("handover_return"), saleId: saleId(String(sale.id)), error };
  await recordIncidentOnce(tx, { ...alert, severity: "warning", detectedAt: now });
  return true;
}
