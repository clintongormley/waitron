import { reopenBill } from "./bill-reopen.js";
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";

/** {@link reopenBill}, holding its receipt's discounts again on the bill, for staff to change or pay. */
export async function reopenBillForStaff(
  ...args: Parameters<typeof reopenBill>
): ReturnType<typeof reopenBill> {
  const [tx, , , billId] = args;
  const reopened = await reopenBill(...args);
  await holdReceiptDiscountsAgain(tx, billId);
  return reopened;
}
