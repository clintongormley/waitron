import { sql } from "drizzle-orm";
import type { Transaction } from "@waitron/db";

export function absentInvoiceIds(tx: Transaction, ids: readonly string[]): string[] {
  const held = new Set(
    tx
      .all<{ id: string }>(
        sql`select id from verifactu_records
    where id in (select value from json_each(${JSON.stringify(ids)}))`,
      )
      .map((row) => row.id),
  );
  return ids.filter((id) => !held.has(id));
}

export async function markReturnedInvoices(
  tx: Transaction,
  ids: readonly string[],
  now: Date,
): Promise<void> {
  await tx.execute(sql`insert into returned_invoice_records (record_id, received_at)
    select id, ${now.toISOString()} from verifactu_records
    where id in (select value from json_each(${JSON.stringify(ids)}))`);
}
