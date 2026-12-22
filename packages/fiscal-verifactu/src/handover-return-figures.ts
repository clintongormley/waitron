import type { ReturnRow } from "./handover-return.js";

export function refundFigure(row: ReturnRow) {
  return {
    method: String(row.method),
    amount: Number(row.applied_amount),
    tip: Number(row.tip_amount),
    at: String(row.completed_at ?? row.failed_at),
    outcome: row.state === "failed" ? ("failed" as const) : ("completed" as const),
  };
}

export function paymentFigures(side: { tenders: ReturnRow[]; refunds: ReturnRow[] }) {
  return [
    ...side.tenders.map((row) => ({
      method: String(row.method),
      amount: Number(row.amount) - Number(row.tip_amount),
      tip: Number(row.tip_amount),
      at: String(row.settled_at),
      outcome: null,
    })),
    ...side.refunds.map(refundFigure),
  ];
}
