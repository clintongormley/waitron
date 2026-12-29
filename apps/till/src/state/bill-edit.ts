import type { BillRow } from "../api/find-bill-types.js";
import type { BillEditExpected, BillEditState } from "../api/order-types.js";
import type { BillBalance } from "../api/payments-api.js";

/** The edit state a bill was read with, as a write on that bill expects it. */
export function expectedEditOf({
  billId,
  editorVersion,
  draftId,
  draftRevision,
}: BillEditExpected): BillEditExpected {
  return { billId, editorVersion, draftId, draftRevision };
}

/** What Pay names of a finished bill, from the box's offer to pay it again. */
export const finishedBill = ({ edit, invoice }: NonNullable<BillBalance["payAgain"]>) => ({
  counter: edit === null,
  expectedEdit: edit && expectedEditOf(edit),
  invoice,
});

/** The edit state a bill read gives Counter order `orderId`, which has no party; refused as out of
 * date when the read is of another order, names a party, or carries no edit state of its own. */
export function counterBillEdit(
  bill: { workingOrderId: string; partyId: string | null; edit?: BillEditState | null },
  orderId: string,
): BillEditExpected {
  if (
    bill.workingOrderId !== orderId ||
    bill.partyId !== null ||
    bill.edit == null ||
    bill.edit.billId !== orderId
  )
    throw { code: "draft.out_of_date" };
  return expectedEditOf(bill.edit);
}

/** The edit state a Find bill row was read with, as a write on it expects: null for a bill at no
 * table, undefined for a table bill whose row carried none. */
export function foundBillEdit(row: {
  partyId: string | null;
  edit?: BillEditState | null;
}): BillEditExpected | null | undefined {
  if (row.partyId === null) return null;
  if (row.edit === undefined || row.edit === null) return undefined;
  return expectedEditOf(row.edit);
}

/** A reader holding only part of the debt can leave an issued bill marked unpaid. */
export function owingTableBill(
  row: Pick<BillRow, "partyId" | "orderStatus" | "invoiceNumber" | "state" | "stillOwed">,
): boolean {
  return (
    row.partyId !== null &&
    row.orderStatus === "placed" &&
    row.invoiceNumber !== null &&
    row.stillOwed !== "0.00" &&
    (row.state === "unpaid" || row.state === "part-paid")
  );
}
