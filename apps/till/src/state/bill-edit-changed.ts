import type { BillEditExpected } from "../api/order-types.js";

/** Whether the app's next copy of an expected edit says something new: it builds a fresh copy at
 * every render. */
export function billEditChanged(
  now: BillEditExpected | null,
  before: BillEditExpected | null | undefined,
): boolean {
  if (now === null || before == null) return now !== before;
  return (
    now.billId !== before.billId ||
    now.editorVersion !== before.editorVersion ||
    now.draftId !== before.draftId ||
    now.draftRevision !== before.draftRevision
  );
}

export function billEditsChanged(
  now: readonly BillEditExpected[],
  before: readonly BillEditExpected[] | undefined,
): boolean {
  return now.length !== before?.length || now.some((edit, at) => billEditChanged(edit, before[at]));
}
