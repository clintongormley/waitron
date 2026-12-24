import { reopenBill } from "../bill-reopen.js";
import { holdReceiptDiscountsAgain } from "../split-after-print-discounts.js";

/** Reopens a closed bill in place and holds its receipt's discounts again, as the till's Reopen
 * route does. */
export async function reopenBillAsTill(...args: Parameters<typeof reopenBill>): Promise<void> {
  const [tx, , , billId] = args;
  await reopenBill(...args);
  await holdReceiptDiscountsAgain(tx, billId);
}
