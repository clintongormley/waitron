import { invoiceDeliveries, type Transaction } from "@waitron/db";
import { sql } from "drizzle-orm";
import type { ReturnRow } from "./handover-return.js";

/** Adds how each sale's paper or email went. `failed` includes a job still waiting, a receipt's still
 * printing and, whatever its age, a sale nobody tried to send that a device made for a bill or an
 * advance (as `missedReceipts` in apps/server). The `max` makes SQLite take the other columns
 * from the row that went furthest, or the latest `failed` one. Ties further on are not ranked by time:
 * `enqueueOriginalReceipt` in apps/server reads the medium to choose original or duplicate. */
export function withPapers(tx: Transaction, sales: ReturnRow[]): ReturnRow[] {
  const ids = sql`(select value from json_each(${JSON.stringify(sales.map((sale) => sale.id))}))`;
  const rows =
    tx.all<ReturnRow>(sql`select id, max(went || iif(went, '', at)), json_object('medium', medium,
      'createdAt', at, 'recipient', recipient, 'personId', iif(went, person_id, null),
      'status', iif(went = 2, 'sent', iif(went, 'unknown', 'failed'))) as paper
    from (select sale_id as id, medium, recipient, person_id, coalesce(completed_at, expired_at,
        reported_at, created_at) as at, iif(status = 'sent', 2, status in ('sending', 'unknown')) as went
      from invoice_deliveries where sale_id in ${ids} and designation = 'original'
      union all select s.id, 'receipt', null, null, coalesce(j.delivered_at, j.created_at), iif(j.status = 'done', 2, 0)
        from print_jobs j join sales s on s.id = j.sale_id where s.id in ${ids} and j.kind = 'document'
        and (j.receipt_copy = 0 or (j.receipt_copy = 1 and j.status = 'done' and s.counterparty_tax_id is null))
      union all select id, 'receipt', null, null, issued_at, 0 from sales where id in ${ids} and source = 'device'
        and (working_order_id is not null or exists (select 1 from bill_advances
          where advance_sale_id = sales.id))) group by id`);
  const papers = new Map(rows.map((row) => [row.id, row.paper!]));
  return sales.map((sale) => ({ ...sale, paper: papers.get(sale.id) ?? null }));
}

export const paperPerson = ({ paper }: ReturnRow) =>
  paper ? (JSON.parse(String(paper)) as { personId: string | null }).personId : null;

/** `undelivered:` is apps/server's `UNDELIVERED_KEY`. An email with no person becomes a receipt. */
export async function storePaper(tx: Transaction, paper: typeof invoiceDeliveries.$inferInsert) {
  const { saleId, status, createdAt, medium, recipient, personId } = paper;
  const requestKey = `${status === "failed" ? "undelivered" : "returned"}:${saleId}`;
  const way = personId ? { medium, recipient, personId } : { medium: "receipt" as const };
  const times = { createdAt, [status === "sent" ? "completedAt" : "reportedAt"]: createdAt };
  const row = { saleId, requestKey, status, ...times, designation: "original" } as const;
  await tx.insert(invoiceDeliveries).values({ ...row, ...way, generation: 1 });
}
