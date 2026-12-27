import { type Transaction, printJobs } from "@waitron/db";
import { KITCHEN_SKIPPED, MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { sql } from "drizzle-orm";
import { inIds } from "./in-ids.js";
import { kitchenWork } from "./kitchen-ticket-state.js";

export async function skipFinished(tx: Transaction, ids: string[]) {
  // A bill transfer can replace the reprint link. The saved paper keeps its timestamp.
  const skipped = tx.execute<{ id: string }>(sql`
    with papers as materialized (
      select id, reprint_document as doc from print_jobs
      where ${inIds(printJobs.id, ids)} and resend_of is null
    ), finished as materialized (
      select id from papers p
      where json_extract(doc, '$.builder') = 'kitchen_ticket'
        and json_extract(doc, '$.parts[0].reprintedAt') is null
        and not exists (
          select 1 from kitchen_print_job_lines l
          join working_order_lines on working_order_lines.id = l.working_order_line_id
          join working_orders on working_orders.id = working_order_lines.working_order_id
          join ticket_items on ticket_items.working_order_line_id = l.working_order_line_id
          where l.print_job_id = p.id and ${kitchenWork()}
        )
    )
    update print_jobs set status = 'failed', attempts = ${MAX_DELIVERY_ATTEMPTS},
      next_attempt_at = null, last_error = ${KITCHEN_SKIPPED}
    where id in (
      select id from finished
      union all
      select id from papers p where json_extract(doc, '$.builder') = 'correction_slip'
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
            or (j.last_error is not ${KITCHEN_SKIPPED} and j.id not in (select id from finished))
        )
    ) returning id`);
  return new Set(skipped.rows.map((row) => row.id));
}
