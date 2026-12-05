import { compareDecimal, decimal } from "@waitron/shared";
import type { BillBalance } from "../api/payments-api.js";

export function offersOwnReceipt(
  {
    ownReceiptOffered,
    confirmationLocked,
    balance,
  }: {
    ownReceiptOffered: boolean;
    confirmationLocked: boolean;
    balance: BillBalance | null;
  },
  amount: string,
): boolean {
  return (
    ownReceiptOffered &&
    !confirmationLocked &&
    balance !== null &&
    compareDecimal(decimal(amount), decimal(balance.outstanding)) < 0
  );
}
