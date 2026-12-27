import { AppError } from "@waitron/shared";
import { readReturnedBatch } from "./returned-batches.js";
import type { ReturnedOriginals } from "./handover-return.js";

export function fitsRows(batch: ReturnedOriginals) {
  return (
    Object.values(batch).reduce((n, rows) => n + (Array.isArray(rows) ? rows.length : 0), 0) <= 100
  );
}

export function packPayments(unit: ReturnedOriginals) {
  if (fitsRows(unit) || unit.tenders.length < 2) return;
  unit.sales = unit.sales.map((sale) => {
    const rows = unit.tenders.filter((row) => row.sale_id === sale.id);
    return rows.length ? { ...sale, money: JSON.stringify(rows) } : sale;
  });
  unit.tenders = [];
}

export function unpackPayments(batch: ReturnedOriginals): ReturnedOriginals {
  if (!batch.sales.some((sale) => "money" in sale)) return batch;
  const tenders = [...batch.tenders];
  const sales = batch.sales.map(({ money, ...sale }) => {
    if (money !== undefined) {
      const invalid = new AppError("fiscal.return_invalid", { reason: "invalid packed payments" });
      let rows;
      try {
        rows = JSON.parse(String(money));
      } catch {
        throw invalid;
      }
      const packed = readReturnedBatch({ ...batch, tenders: rows }).tenders;
      if (
        packed.some((row) => row.sale_id !== sale.id) ||
        tenders.some((row) => row.sale_id === sale.id)
      )
        throw invalid;
      tenders.push(...packed);
    }
    return sale;
  });
  return { ...batch, sales, tenders };
}
