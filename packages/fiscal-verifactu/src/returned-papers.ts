import { invoiceDeliveries, type Transaction } from "@waitron/db";
import { sql } from "drizzle-orm";
import type { ReturnRow } from "./handover-return.js";

/** Adds to each sale how its paper or email went: `sent`, `unknown` when it may have arrived, or
 * `failed`. One nobody tried to send has it only when `missedReceipts` (apps/server) lists it. */
export function withPapers(tx: Transaction, sales: ReturnRow[]): ReturnRow[] {
  const ids = sql`(select value from json_each(${JSON.stringify(sales.map((sale) => sale.id))}))`;
  const rows = tx.all<ReturnRow>(sql`select id, max(went), json_object('medium', medium,
      'createdAt', at, 'recipient', recipient, 'personId', iif(went, person_id, null),
      'requestKey', iif(went, 'returned:', 'undelivered:') || id, 'status', iif(went = 2, 'sent', iif(went, 'unknown', 'failed'))) as paper
    from (select sale_id as id, medium, recipient, person_id, coalesce(completed_at, expired_at,
        reported_at, created_at) as at, iif(status = 'sent', 2, status in ('sending', 'unknown')) as went
      from invoice_deliveries where sale_id in ${ids} and designation = 'original'
      union all select s.id, 'receipt', null, null, coalesce(j.delivered_at, j.created_at), iif(j.status = 'done', 2,
        j.status = 'printing') from print_jobs j join sales s on s.id = j.sale_id where s.id in ${ids} and j.kind = 'document'
        and (j.receipt_copy = 0 or (j.receipt_copy = 1 and j.status = 'done' and s.counterparty_tax_id is null))
      union all select id, 'receipt', null, null, issued_at, 0 from sales where id in ${ids} and source = 'device'
        and (working_order_id is not null or exists (select 1 from bill_advances
          where advance_sale_id = sales.id))) group by id`);
  const papers = new Map(rows.map((row) => [row.id, row.paper!]));
  return sales.map((sale) => ({ ...sale, paper: papers.get(sale.id) ?? null }));
}

/** `undelivered:` is the key apps/server lists a sale as not delivered by (`UNDELIVERED_KEY`). An
 * email or office print is stored as one only with a person this box holds, which its row needs. */
export async function storePaper(tx: Transaction, paper: typeof invoiceDeliveries.$inferInsert) {
  const { saleId, status, createdAt, requestKey, medium, recipient, personId } = paper;
  const held = tx.all(sql`select 1 from persons where id = ${personId}`).length;
  const way = held ? { medium, recipient, personId } : { medium: "receipt" as const };
  const times = { createdAt, [status === "sent" ? "completedAt" : "reportedAt"]: createdAt };
  const row = { saleId, requestKey, status, ...times, designation: "original" } as const;
  await tx.insert(invoiceDeliveries).values({ ...row, ...way, generation: 1 });
}
