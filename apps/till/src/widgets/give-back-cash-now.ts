import { decimal, sumDecimals } from "@waitron/shared";
import type { GiveBackWaitReason } from "../api/give-back-types.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import { positive } from "./give-back-draft.js";

export function cashNow(tenders: readonly RefundableTender[], includeCards: boolean) {
  const amounts = [];
  let held: { amount: string; reason: GiveBackWaitReason } | null = null;
  let combined = false;
  const sales = [...new Set(tenders.map((row) => row.saleId))];
  sales: for (const id of sales) {
    const rows = tenders.filter((row) => row.saleId === id);
    for (const row of rows.filter((row) => row.method === "cash"))
      amounts.push(decimal(row.appliedRemaining));
    for (const row of rows.filter((row) => row.method === "card")) {
      if (row.cardOnly) break sales;
      if (row.returned) continue;
      if (row.pendingRefundId !== null || (!includeCards && positive(row.appliedRemaining))) {
        const later = tenders.filter(
          (item) =>
            item.method === "cash" &&
            item.waiting &&
            positive(item.appliedRemaining) &&
            sales.indexOf(item.saleId) > sales.indexOf(id),
        );
        const reason = later[0]?.waiting;
        if (reason)
          held = {
            amount: sumDecimals(later.map((item) => decimal(item.appliedRemaining))),
            reason,
          };
        break sales;
      }
      if (!positive(row.appliedRemaining)) continue;
      if (row.cashInsteadBlocked) {
        const remaining = tenders.slice(tenders.indexOf(row)).filter((item) => !item.returned);
        held = {
          amount: sumDecimals(remaining.map((item) => decimal(item.appliedRemaining))),
          reason: { code: "drawer.no_printer" },
        };
        break sales;
      }
      combined = true;
      amounts.push(decimal(row.appliedRemaining));
    }
    if (rows.some((row) => row.returned)) break;
  }
  return { available: sumDecimals(amounts), held, combined };
}
