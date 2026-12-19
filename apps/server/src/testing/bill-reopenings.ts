import { sql } from "drizzle-orm";
import type { Database } from "@waitron/db";

/** Each reopening of the bill `billId`, oldest first: how it closed and what it filed. */
export const reopeningsOf = (db: Database, billId: string) =>
  db.all<{ closedHow: string | null; correctiveSaleId: string | null }>(
    sql`select closed_how as closedHow, corrective_sale_id as correctiveSaleId
      from bill_reopenings where working_order_id = ${billId} order by rowid`,
  );
