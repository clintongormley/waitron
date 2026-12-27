import { type Transaction, printJobs } from "@waitron/db";
import { sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { inIds } from "./in-ids.js";
import { coveredByReprint, kitchenWork } from "./kitchen-ticket-state.js";

export async function skipFinished(tx: Transaction, ids: string[]) {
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
            select 1 from print_jobs original where original.id = p.resend_of and original.status = 'done'
          )))
        and not exists (
          select 1 from kitchen_print_job_lines l
          join working_order_lines on working_order_lines.id = l.working_order_line_id
          join working_orders on working_orders.id = working_order_lines.working_order_id
          join ticket_items on ticket_items.working_order_line_id = l.working_order_line_id
          where l.print_job_id = coalesce(p.resend_of, p.id) and ${kitchenWork()}
        )
    )
    update print_jobs set status = 'skipped', next_attempt_at = null
    where id in (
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
      union all
      select id from finished
      union all
      select id from papers p where resend_of is null and json_extract(doc, '$.builder') = 'correction_slip'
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
    ) returning id`);
  return new Set(skipped.rows.map((row) => row.id));
}
