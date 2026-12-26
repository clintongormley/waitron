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
