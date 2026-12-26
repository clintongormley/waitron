import { decimal, sumDecimals } from "@waitron/shared";
import type { GiveBackWaitReason } from "../api/give-back-types.js";
import type { RefundableTender } from "../api/tender-refund-types.js";
import { positive } from "./give-back-draft.js";

export function cashNow(tenders: readonly RefundableTender[], includeCards: boolean) {
  const plain = plainCash(tenders);
  const amounts = [decimal(plain.now)];
  let tenderId: string | undefined;
  if (includeCards)
    for (const row of tenders) {
      if (row.returned || row.method !== "card" || !positive(row.appliedRemaining)) continue;
      if (row.saleId && (positive(plain.now) || amounts.length > 1 || row.waiting)) continue;
      if (row.pendingRefundId !== null) break;
      if (row.cashInsteadBlocked) {
        plain.held = { amount: row.appliedRemaining, reason: { code: "drawer.no_printer" } };
        break;
      }
      amounts.push(decimal(row.appliedRemaining));
      if (row.saleId) {
        tenderId = row.tenderId;
        break;
      }
    }
  return {
    ...plain,
    available: sumDecimals(amounts),
    tenderId,
    combined: !tenderId && amounts.length > 1,
  };
}

/**
 * The cash one press gives back now, as the box's cash route takes it: each sale's cash in the
 * order `tenders` lists the sales (the bill's own first), up to and including the first sale whose
 * other payments still hold money, since a later sale's cash waits for those. `held` is that later
 * cash, with the reason the first of it waits.
 */
function plainCash(tenders: readonly RefundableTender[]): {
  now: string;
  held: { amount: string; reason: GiveBackWaitReason } | null;
} {
  const sales = [...new Set(tenders.map((row) => row.saleId ?? ""))];
  const cashOf = (rows: readonly RefundableTender[]) =>
    rows.filter((row) => row.method === "cash" && positive(row.appliedRemaining));
  const at = sales.findIndex((sale) =>
    tenders.some(
      (row) =>
        (row.saleId ?? "") === sale && row.method !== "cash" && positive(row.appliedRemaining),
    ),
  );
  const cut = at === -1 ? sales.length : at + 1;
  const inSales = (from: readonly string[]) =>
    cashOf(tenders.filter((row) => from.includes(row.saleId ?? "")));
  const sum = (rows: readonly RefundableTender[]): string =>
    sumDecimals(rows.map((row) => decimal(row.appliedRemaining)));
  const later = inSales(sales.slice(cut));
  const reason = later.find((row) => row.waiting)?.waiting ?? null;
  return {
    now: sum(inSales(sales.slice(0, cut))),
    held: reason === null ? null : { amount: sum(later), reason },
  };
}
