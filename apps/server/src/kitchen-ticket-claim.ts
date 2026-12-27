import { type Transaction, withRecoverableWrite, printJobs as jobs } from "@waitron/db";
import { claimPrintJobs, KITCHEN_SKIPPED, MAX_DELIVERY_ATTEMPTS } from "@waitron/printing";
import { sql } from "drizzle-orm";
import { kitchenWork } from "./kitchen-ticket-state.js";
import type { SavedCorrection } from "./kitchen-ticket-document.js";

async function obsolete(tx: Transaction, id: string) {
  const [link] = (
    await tx.execute<{ correction_slip: number; reprint_document: string | null }>(sql`
    select k.correction_slip, j.reprint_document from kitchen_print_jobs k
    join print_jobs j on j.id = k.print_job_id
    where j.id = ${id} and not k.reprint and j.resend_of is null limit 1`)
  ).rows;
  if (!link) return false;
  if (link.correction_slip) {
    const slip: SavedCorrection | null = JSON.parse(link.reprint_document ?? "null");
    const ids = slip?.sourceIds;
    if (!ids?.length) return false;
    const unseen = await tx.execute(sql`
      select id from print_jobs where id in (select value from json_each(${JSON.stringify(ids)}))
      and last_error = ${KITCHEN_SKIPPED} and claimed_at is null`);
    return unseen.rows.length === ids.length;
  }
  const live = await tx.execute(sql`
    select 1 from kitchen_print_job_lines l
    join working_order_lines on working_order_lines.id = l.working_order_line_id
    join working_orders on working_orders.id = working_order_lines.working_order_id
    join ticket_items on ticket_items.working_order_line_id = l.working_order_line_id
    where l.print_job_id = ${id} and ${kitchenWork()} limit 1`);
  return !live.rows.length;
}

class Skip extends Error {}

export async function claimCurrentJobs(...args: Parameters<typeof claimPrintJobs>) {
  const [tx] = args;
  for (;;) {
    // Roll back only this claim so a previous handout still counts even without a report.
    const result = await withRecoverableWrite(
      tx,
      async () => {
        const batch = await claimPrintJobs(...args);
        if (batch[0] && (await obsolete(tx, batch[0].id))) throw new Skip(batch[0].id);
        return batch;
      },
      (error) => {
        if (error instanceof Skip) return error.message;
        throw error;
      },
    );
    if (typeof result !== "string") return result;
    await tx.execute(sql`update ${jobs} set status = 'failed', attempts = ${MAX_DELIVERY_ATTEMPTS},
      next_attempt_at = null, last_error = ${KITCHEN_SKIPPED} where id = ${result}`);
  }
}
