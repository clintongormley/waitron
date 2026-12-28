import { AppError } from "@waitron/shared";
import "./errors.js";
import type { ReturnedOriginals, ReturnRow } from "./handover-return.js";

export function indexed(rows: ReturnRow[], key: string) {
  const groups = new Map<ReturnRow[string], ReturnRow[]>();
  for (const row of rows) {
    const group = groups.get(row[key]) ?? [];
    group.push(row);
    groups.set(row[key], group);
  }
  return groups;
}

// A customer-change credit on its own looks like a refund until its invoice arrives.
export function* issueGroups({ records, reissues }: ReturnedOriginals) {
  const links = new Map(reissues.map((row) => [row.credit_sale_id, row.invoice_sale_id]));
  for (let i = 0; i < records.length; i++) {
    const record = records[i]!;
    const invoice = links.get(record.sale_id);
    yield invoice && records[i + 1]?.sale_id === invoice ? [record, records[++i]!] : [record];
  }
}

/** A restated version travels with its own record. */
export function parentsOf(sale: ReturnRow | undefined) {
  return [sale?.corrects_sale_id, sale?.credits_sale_id, sale?.repeats_sale_id].filter(
    (id) => id != null,
  );
}

/** The receiver checks the correction reference on insert. */
export function correctionsAfterTargets(records: ReturnRow[]): ReturnRow[] {
  const byId = new Map(records.map((row) => [row.id, row]));
  const lastOfBox = new Map<ReturnRow[string] | undefined, ReturnRow>();
  const before = new Map(
    records.map((row) => {
      const dependencies = [lastOfBox.get(row.node_id), byId.get(row.corrects_registro_id)];
      lastOfBox.set(row.node_id, row);
      return [row, dependencies.filter((dependency) => dependency !== undefined)];
    }),
  );
  const placed = new Set<ReturnRow>();
  const waiting = new Set<ReturnRow>();
  const ordered: ReturnRow[] = [];
  for (const start of records) {
    const stack = placed.has(start) ? [] : [start];
    while (stack.length) {
      const row = stack.at(-1)!;
      waiting.add(row);
      const dependencies = before.get(row)!.filter((dependency) => !placed.has(dependency));
      if (dependencies.some((dependency) => waiting.has(dependency)))
        throw new AppError("fiscal.return_invalid", { reason: "correction cycle" });
      if (dependencies.length) {
        stack.push(dependencies[0]!);
        continue;
      }
      stack.pop();
      waiting.delete(row);
      placed.add(row);
      ordered.push(row);
    }
  }
  return ordered;
}
