import type { printJobs, printers, Transaction } from "@waitron/db";
import { MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { sql } from "drizzle-orm";

export async function readPrinterJobSummaries(
  tx: Transaction,
  kind: typeof printers.$inferSelect.kind,
) {
  const jobKind = kind === "receipt" ? "document" : "a4";
  // Result times are comparable because the writers store the canonical toISOString() spelling.
  const summaries = await tx.execute<{
    printer_id: string;
    pending_jobs: number;
    last_print_at: string | null;
    last_print_agent_id: string | null;
    last_delivery_failure: (typeof printJobs.$inferSelect)["lastDeliveryFailure"];
    last_delivery_failure_at: string | null;
  }>(sql`
    with pending as (
      select printer_id,
        cast(count(*) filter (where status in ('queued', 'printing')
          or (kind = 'document' and status = 'failed' and attempts < ${MAX_DELIVERY_ATTEMPTS})) as int) as pending_jobs
      from print_jobs
      where printer_id in (select id from printers where kind = ${kind} and deleted_at is null)
      group by printer_id
    )
    select pending.printer_id, pending.pending_jobs, printed.delivered_at as last_print_at,
      printed.claimed_by as last_print_agent_id, failed.last_delivery_failure,
      failed.last_delivery_failure_at
    from pending
    left join print_jobs printed on printed.id = (
      select latest.id from print_jobs latest indexed by print_jobs_printer_kind_idx
      where latest.printer_id = pending.printer_id and latest.kind = ${jobKind}
        and latest.delivered_at is not null
      order by latest.delivered_at desc, latest.id desc limit 1
    )
    left join print_jobs failed on failed.id = (
      select latest.id from print_jobs latest indexed by print_jobs_printer_kind_idx
      where latest.printer_id = pending.printer_id and latest.kind = ${jobKind}
        and latest.last_delivery_failure_at is not null
      order by latest.last_delivery_failure_at desc, latest.id desc limit 1
    ) and (printed.id is null or (failed.last_delivery_failure_at, failed.id)
      > (printed.delivered_at, printed.id))`);
  return new Map(
    summaries.rows.map((row) => [
      row.printer_id,
      {
        pendingJobs: row.pending_jobs,
        lastPrintAgentId: row.last_print_agent_id,
        lastPrintAt: row.last_print_at === null ? null : new Date(row.last_print_at).toISOString(),
        lastDeliveryFailure: row.last_delivery_failure,
        lastDeliveryFailureAt: row.last_delivery_failure_at,
      },
    ]),
  );
}
