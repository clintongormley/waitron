import type { PartyBill } from "../api/floor-api.js";
import type { BillBalance, BillPaymentResult } from "../api/payments-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import { fill, t } from "../i18n/t.js";
import { billLabel } from "./bill-state.js";

/** The bill a Pay for items answer leaves the table on, when not the bill the Pay window paid from:
 * the reopened bill, which the answer names as the table's bill when the server reopened a printed
 * bill, unless the dishes were {@link keptOnOwnBill}. */
export function billAfterItems(
  paidFrom: string,
  result: Pick<BillPaymentResult, "balance"> & { paidOn?: string; sourceBalance?: BillBalance },
  notCharged: boolean,
): BillBalance | undefined {
  const reopened = result.sourceBalance;
  if (reopened === undefined || reopened.workingOrderId === paidFrom) return undefined;
  const own = result.balance;
  return keptOnOwnBill(own, result.paidOn, notCharged) ? own : reopened;
}

/** The bill the table moved to from `gone` by Pay for items on a printed bill, while the bills
 * read still lists it. */
export function reopenedTo(
  reopened: { from: string; to: string } | undefined,
  gone: string | undefined,
  bills: readonly PartyBill[],
): string | undefined {
  const to = reopened?.from === gone ? reopened?.to : undefined;
  return bills.some((bill) => bill.workingOrderId === to) ? to : undefined;
}

/** The notice once bill `gone` left the screen for `shown`: its receipt cancelled when Pay for items
 * reopened it, else {@link goneNotice}. */
export function noticeAfterGone(
  reopened: { from: string; to: string } | undefined,
  gone: string,
  bills: readonly PartyBill[],
  was: BillRef | undefined,
  shown: BillRef | undefined,
): BillNotice | null {
  if (reopened?.from === gone) return creditedNotice(bills, reopened);
  return shown === undefined ? null : goneNotice(was, shown);
}

/** Whether a card that charged nothing left the chosen dishes on `own`, the bill Pay for items made
 * for them (`paidOn`), still open there because the server could not put them back. */
export function keptOnOwnBill(
  own: BillBalance,
  paidOn: string | undefined,
  notCharged: boolean,
): boolean {
  return notCharged && own.workingOrderId === paidOn && own.status === "open";
}

/** The Pay window `open` moved to the bill `balance` names. That bill has no receipt, and the edit
 * state of the bill it came from would be refused there, so the next preview reads its own; an
 * invoice chosen for items paid from the old bill is not the next guest's. */
export function movedToBill<
  T extends {
    billId: string;
    printed?: boolean;
    balance: BillBalance | null;
    expectedEdit: BillEditExpected | null;
    itemsInvoice?: unknown;
  },
>(open: T, balance: BillBalance): T {
  const moved = {
    ...open,
    billId: balance.workingOrderId,
    printed: false,
    balance,
    expectedEdit: null,
  };
  delete moved.itemsInvoice;
  return moved;
}

type BillRef = Pick<PartyBill, "billNumber" | "billName">;

/** A notice above the table's bill, kept as facts and worded only when drawn, so it follows a
 * change of language: the bill on screen left the table (`gone`, null when it had no number), or
 * Pay for items credited a printed bill's receipt. */
export type BillNotice =
  { kind: "gone"; gone: BillRef | null; shown: BillRef } | { kind: "credited"; shown: BillRef };

const refOf = ({ billNumber, billName }: BillRef): BillRef => ({ billNumber, billName });

export function goneNotice(gone: BillRef | undefined, shown: BillRef): BillNotice {
  return { kind: "gone", gone: gone === undefined ? null : refOf(gone), shown: refOf(shown) };
}

/** The notice on `to`, the bill Pay for items left the table on after crediting a printed bill
 * ({@link billAfterItems}); null while `to` is not listed. */
export function creditedNotice(
  bills: readonly PartyBill[],
  reopen: { to: string },
): BillNotice | null {
  const shown = bills.find((bill) => bill.workingOrderId === reopen.to);
  return shown === undefined ? null : { kind: "credited", shown: refOf(shown) };
}

/** The latest corrective a read of the party's bills shows on bill `billId`. */
export function latestCorrectiveOf(
  bills: readonly PartyBill[] | null,
  billId: string,
): string | null {
  return bills?.find((row) => row.workingOrderId === billId)?.correctives?.at(-1) ?? null;
}

/** `notice` worded in the language shown now. */
export function billNoticeText(notice: BillNotice | null | undefined): string | null {
  if (notice === null || notice === undefined) return null;
  const shown = billLabel(notice.shown);
  if (notice.kind === "gone")
    return notice.gone === null
      ? fill(t("table.bill_gone_unnumbered"), { shown })
      : fill(t("table.bill_gone"), { gone: billLabel(notice.gone), shown });
  return fill(t("table.bill_credited"), { shown });
}

/** The bill to switch to on closing a settlement document: `returnTo` unless it is already shown, or
 * the first of `others` still to pay when the document names none. */
export function billAfterDocument(
  returnTo: string | undefined,
  shownId: string | undefined,
  others: readonly Pick<PartyBill, "workingOrderId">[],
): string | undefined {
  if (returnTo === undefined) return others[0]?.workingOrderId;
  return returnTo === shownId ? undefined : returnTo;
}
