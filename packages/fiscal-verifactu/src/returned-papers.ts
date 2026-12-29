import { invoiceDeliveries, type Transaction } from "@waitron/db";
import { sql } from "drizzle-orm";
import type { ReturnRow } from "./handover-return.js";

/** Adds how each sale's paper or email went. `failed` includes a job still waiting and, whatever its
 * age, a sale nobody tried to send that a device made for a bill or an advance (as `missedReceipts` in
 * apps/server). A failed paper that may have come out carries the reason `timeout`. `max(went)` makes
 * SQLite take the other columns from the row that went furthest. */
export function withPapers(tx: Transaction, sales: ReturnRow[]): ReturnRow[] {
  const ids = sql`(select value from json_each(${JSON.stringify(sales.map((sale) => sale.id))}))`;
  const mayHaveLeftPaper = sql`(j.reprint_document ->> '$.mayHavePrinted' is not null
    or (j.claimed_at is not null and coalesce(j.last_delivery_failure
      not in ('print_job.could_not_connect', 'print_job.connection_refused'), true)))`;
  // A paper that may be out outranks a doubtful email, or the next box would print a second original.
  const rows = tx.all<ReturnRow>(sql`select id, max(went), json_object('medium', medium,
      'createdAt', at, 'recipient', recipient, 'personId', iif(went, person_id, null),
      'status', case when went = 4 then 'sent' when went in (1, 3) then 'unknown' else 'failed' end,
      'failureCode', iif(went = 2, 'timeout', null)) as paper
    from (select sale_id as id, medium, recipient, person_id, coalesce(completed_at, expired_at,
        reported_at, created_at) as at,
        case when status = 'sent' then 4
          when status in ('sending', 'unknown') then iif(medium = 'email', 1, 3)
          when medium <> 'email' and failure_code = 'timeout' then 2 else 0 end as went
      from invoice_deliveries where sale_id in ${ids} and designation = 'original'
      union all select s.id, 'receipt', null, null, coalesce(j.delivered_at, j.created_at),
        case j.status when 'done' then 4 when 'printing' then 3 else iif(${mayHaveLeftPaper}, 2, 0) end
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
  const { saleId, status, failureCode, createdAt, medium, recipient, personId } = paper;
  const requestKey = `${status === "failed" ? "undelivered" : "returned"}:${saleId}`;
  const way = personId ? { medium, recipient, personId } : { medium: "receipt" as const };
  const times = { createdAt, [status === "sent" ? "completedAt" : "reportedAt"]: createdAt };
  const result = { status, failureCode, designation: "original" } as const;
  await tx
    .insert(invoiceDeliveries)
    .values({ saleId, requestKey, ...result, ...times, ...way, generation: 1 });
}
