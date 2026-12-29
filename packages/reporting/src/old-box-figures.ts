import { sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { Transaction } from "@waitron/db";
import { rawCentsToDecimal } from "@waitron/shared";
import { businessDayWindow } from "./business-day.js";
import { cashMovements } from "./cash-up.js";
import type { DailyCloseInput, OldBoxFigures } from "./types.js";
import { computeVatSummary } from "./vat-summary.js";

/** What of the day's sales and of its money received came from an old box handing its records back
 * that day; undefined when both come to zero. */
export async function computeOldBoxFigures(
  tx: Transaction,
  input: DailyCloseInput,
): Promise<OldBoxFigures | undefined> {
  const window = businessDayWindow(input);
  const [any] = tx.all(sql`select 1 from returned_rows where ${window(sql`returned_at`)} limit 1`);
  if (!any) return undefined;
  const back = (id: SQL) => sql`${id} in (select row_id from returned_rows)`;
  const { grossTotal } = await computeVatSummary(tx, input, back);
  const { rows } = await tx.execute<{ received: string }>(sql`
    select cast(coalesce(sum(m.amount), 0) as text) as received
    from (${cashMovements(input)}) m
    where m.method <> 'deferred' and ${back(sql`coalesce(m.refund_id, m.payment_id)`)}`);
  const received = rawCentsToDecimal(rows[0]!.received);
  if (!Number(grossTotal) && !Number(received)) return undefined;
  return { gross: grossTotal, received };
}
