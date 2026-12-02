export * from "@waitron/orders-sales/receipt-money.js";

export function receiptRefundLabel(
  labels: { cash: string; refund: string },
  payment: "cash" | "card",
  payout: "cash" | "card",
): string {
  return payment === "card" && payout === "cash"
    ? `${labels.refund} (${labels.cash})`
    : labels.refund;
}
