export * from "@waitron/orders-sales/receipt-money.js";

export function receiptRefundLabel(
  labels: { givenBackInCash: string; refund: string },
  payment: "cash" | "card",
  payout: "cash" | "card" | "outside_waitron",
): string {
  return payment === "card" && payout === "cash" ? labels.givenBackInCash : labels.refund;
}
