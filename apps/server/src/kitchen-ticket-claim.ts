import { type Transaction, printJobs } from "@waitron/db";
import { MAX_DELIVERY_ATTEMPTS, PRINT_JOB_MOVED } from "@waitron/printing";
import { JOBS_WAITING_MS, printedOrResent } from "./print-job-trouble.js";
import { sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { inIds } from "./in-ids.js";
import { coveredByReprint, kitchenWork } from "./kitchen-ticket-state.js";

export async function skipFinished(tx: Transaction, ids: string[]) {
  const warningCutoff = new Date(Date.now() - JOBS_WAITING_MS).toISOString();
  // A bill transfer can replace the reprint link. The saved paper keeps its timestamp.
  const skipped = tx.execute<{ id: string }>(sql`
    with papers as materialized (
      select id, reprint_document as doc, resend_of, status = 'queued' and attempts > 0 as retry
      from print_jobs
      where ${inIds(printJobs.id, ids)}
    ), finished as materialized (
      select id from papers p
      where json_extract(doc, '$.builder') = 'kitchen_ticket'
        and ((resend_of is null and json_extract(doc, '$.parts[0].reprintedAt') is null)
          or (retry and not exists (
            select 1 from print_jobs where print_jobs.id = p.resend_of and ${printedOrResent(printJobs)}
          )))
        and not exists (
          select 1 from kitchen_print_job_lines l
          join working_order_lines on working_order_lines.id = l.working_order_line_id
          join working_orders on working_orders.id = working_order_lines.working_order_id
          join ticket_items on ticket_items.working_order_line_id = l.working_order_line_id
          where l.print_job_id = coalesce(p.resend_of, p.id) and ${kitchenWork()}
        )
    ), replaced as materialized (
      -- A live claim can fail or expire after Reprint queued the replacement.
      select j.id from print_jobs j where ${inIds(alias(printJobs, "j").id, ids)} and j.claimed_at is not null
        and exists (
          select 1 from kitchen_print_job_lines old
          join kitchen_print_job_lines fresh on fresh.working_order_line_id = old.working_order_line_id
          join kitchen_print_jobs link on link.print_job_id = fresh.print_job_id
          join print_jobs copy on copy.id = fresh.print_job_id
          where old.print_job_id = coalesce(j.resend_of, j.id)
            and link.reprint = 1 and copy.rowid > j.rowid
        ) and ${coveredByReprint()}
    )
    update print_jobs set
      status = case when keep_warning then 'failed' else 'skipped' end,
      attempts = case when keep_warning then ${MAX_DELIVERY_ATTEMPTS} else attempts end,
      last_error = case when keep_warning then ${PRINT_JOB_MOVED} else last_error end,
      next_attempt_at = null
    from (
      select id as ended_id, created_at < ${warningCutoff} as keep_warning
      from print_jobs where id in replaced
      union all
      select id, 0 from finished where id not in replaced
      union all
      select id, 0 from papers p where resend_of is null and json_extract(doc, '$.builder') = 'correction_slip'
        and json_array_length(doc, '$.sourceIds') > 0
        and not exists (
          select 1 from json_each(p.doc, '$.changedLines') line
          join working_order_lines on working_order_lines.id = line.value
          join working_orders on working_orders.id = working_order_lines.working_order_id
          join ticket_items on ticket_items.working_order_line_id = line.value
          where ${kitchenWork()}
        )
        and not exists (
          select 1 from json_each(p.doc, '$.sourceIds') source
          left join print_jobs j on j.id = source.value
          where j.id is null or j.claimed_at is not null
            or (j.status <> 'skipped' and j.id not in (select id from finished))
        )
    ) where id = ended_id returning id`);
  return new Set(skipped.rows.map((row) => row.id));
}
