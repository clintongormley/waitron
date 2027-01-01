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
    select p.id as printer_id,
      (select count(*) from print_jobs
        where printer_id = p.id and status in ('queued', 'printing', 'failed')
          and (status <> 'failed' or (kind = 'document' and attempts < ${MAX_DELIVERY_ATTEMPTS}))) as pending_jobs,
      printed.delivered_at as last_print_at,
      printed.claimed_by as last_print_agent_id, failed.last_delivery_failure,
      failed.last_delivery_failure_at
    from printers p
    left join print_jobs printed on printed.id = (
      select latest.id from print_jobs latest indexed by print_jobs_printer_kind_idx
      where latest.printer_id = p.id and latest.kind = ${jobKind}
        and latest.delivered_at is not null
      order by latest.delivered_at desc, latest.id desc limit 1
    )
    left join print_jobs failed on failed.id = (
      select latest.id from print_jobs latest indexed by print_jobs_printer_kind_idx
      where latest.printer_id = p.id and latest.kind = ${jobKind}
        and latest.last_delivery_failure_at is not null
      order by latest.last_delivery_failure_at desc, latest.id desc limit 1
    ) and (printed.id is null or (failed.last_delivery_failure_at, failed.id)
      > (printed.delivered_at, printed.id))
    where p.kind = ${kind} and p.deleted_at is null
      and exists (select 1 from print_jobs where printer_id = p.id)`);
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
