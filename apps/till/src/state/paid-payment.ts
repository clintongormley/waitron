import { compareDecimal, decimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { BillPaymentView } from "../api/payments-api.js";
import { shownBills, stillOwed, stillToPay } from "./bill-state.js";
import { moneyPlus } from "./bill-payment.js";

export type PaidPayment = Pick<BillPaymentView, "method" | "change" | "tip"> & {
  amount: string;
  reader?: string;
};

export function paidPayment(payment: BillPaymentView, reader?: string): PaidPayment | null {
  if (payment.state !== "received") return null;
  return {
    amount: moneyPlus(payment.applied, payment.tip),
    method: payment.method,
    change: payment.change,
    tip: payment.tip,
    reader: payment.entry === "reader" ? reader : undefined,
  };
}

export function owesPayment(bill: PartyBill): boolean {
  return stillToPay(bill) && compareDecimal(decimal(stillOwed(bill)), decimal("0")) > 0;
}

export function nextPaidBill(bills: PartyBill[], paidId?: string, returnTo?: string) {
  const owing = shownBills(bills).filter(
    (bill) => bill.workingOrderId !== paidId && owesPayment(bill),
  );
  return owing.find((bill) => bill.workingOrderId === returnTo) ?? owing[0];
}
