import { getTableColumns, sql } from "drizzle-orm";
import {
  CHECK_VIOLATION,
  FOREIGN_KEY_VIOLATION,
  UNIQUE_VIOLATION,
  isRefusal,
  saleLines,
  withRecoverableWrite,
  type Transaction,
} from "@waitron/db";
import { canonicalize } from "@waitron/membership";
import type { ReturnRow } from "./handover-return.js";

const columns = Object.values(getTableColumns(saleLines));

function valid(row: ReturnRow, sale: ReturnRow) {
  return (
    row &&
    row.sale_id === sale.id &&
    row.corrects_line_id === null &&
    Object.keys(row).length === columns.length &&
    columns.every((column) => {
      const value = row[column.name];
      if (value === null) return !column.notNull;
      return column.getSQLType() === "integer"
        ? Number.isSafeInteger(value)
        : typeof value === "string";
    })
  );
}

export async function storeReturnedLines(
  tx: Transaction,
  sale: ReturnRow,
  insert: (tx: Transaction, table: string, row: ReturnRow) => Promise<void>,
) {
  if (
    sale.credits_sale_id !== null ||
    (sale.corrects_sale_id !== null && sale.replaces_original !== 1)
  )
    return "correction";
  let lines: ReturnRow[];
  try {
    lines = JSON.parse(String(sale.lines));
  } catch {
    return "invalid JSON";
  }
  if (!Array.isArray(lines) || !lines.length || !lines.every((row) => valid(row, sale)))
    return "invalid lines";
  const held = tx.all<ReturnRow>(
    sql`select * from sale_lines where sale_id=${sale.id} order by line_no`,
  );
  if (held.length)
    return canonicalize(held) === canonicalize(lines) ? undefined : "different lines";

  return withRecoverableWrite(
    tx,
    async () => {
      const parents = new Set<ReturnRow[string]>();
      let pending = lines;
      while (pending.length) {
        const next: ReturnRow[] = [];
        for (const row of pending) {
          if (row.parent_line_id !== null && !parents.has(row.parent_line_id)) next.push(row);
          else {
            await insert(tx, "sale_lines", row);
            parents.add(row.id);
          }
        }
        if (next.length === pending.length) throw missingParent;
        pending = next;
      }
    },
    (error) => {
      if (error === missingParent) return "missing parent";
      if (isRefusal(error, FOREIGN_KEY_VIOLATION)) return "missing deposit";
      if (isRefusal(error, CHECK_VIOLATION) || isRefusal(error, UNIQUE_VIOLATION))
        return "invalid lines";
      throw error;
    },
  );
}
const missingParent = new Error("Missing parent line");
