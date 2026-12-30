import { compareDecimal, decimal } from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import { payOf, shownBills, stillOwed, stillToPay } from "./bill-state.js";
import { moneyPlus } from "./bill-payment.js";

export type PaidPayment = Pick<BillPaymentView, "method" | "change" | "tip"> & {
  amount: string;
  balance?: BillBalance;
  reader?: string;
};

export function paidPayment(
  payment: BillPaymentView,
  reader?: string,
  balance?: BillBalance,
): PaidPayment | null {
  if (payment.state !== "received") return null;
  return {
    balance,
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

/** The first owing bill with an amount to pay, else the first whose waiting cards take all of it. */
export function nextPaidBill(bills: PartyBill[], paidId?: string) {
  const owed = shownBills(bills).filter(
    (bill) => bill.workingOrderId !== paidId && owesPayment(bill),
  );
  return owed.find((bill) => payOf(bill) !== null) ?? owed[0];
}
