import { html, type TemplateResult } from "lit";
import type { PartyBill } from "../api/floor-api.js";
import type { BillBalance, BillPaymentResult } from "../api/payments-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { ItemsInvoice } from "../api/item-payment-types.js";
import { guestMenuWords } from "@waitron/shared";
import { containsList } from "../widgets/party-allergy-steps.js";
import { dishQuantityText } from "../widgets/dish-format.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import { billLabel } from "./bill-state.js";
import { withoutPayInvoices } from "./pay-for-items.js";

/** Pay for items reopened the printed bill `from` as `to`; `customer` when it was a full
 * invoice. */
export interface ItemsReopen {
  from: string;
  to: string;
  customer?: string;
}

/** The reopen of `from` as `to`, naming the customer when `bills` lists `from` as a full
 * invoice. */
export function reopenOf(bills: readonly PartyBill[], from: string, to: string): ItemsReopen {
  const was = bills.find((bill) => bill.workingOrderId === from);
  const customer = was?.invoiceType === "F1" ? was.recipient?.legalName : undefined;
  return customer === undefined ? { from, to } : { from, to, customer };
}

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

/** The notice once bill `gone` left the screen for `shown`: its receipt or invoice cancelled when
 * Pay for items reopened it, paid on the old box when `bills` lists it so, else
 * {@link goneNotice}. */
export function noticeAfterGone(
  reopened: ItemsReopen | undefined,
  gone: string,
  bills: readonly PartyBill[],
  was: BillRef | undefined,
  shown: BillRef | undefined,
): BillNotice | null {
  if (reopened?.from === gone) return creditedNotice(bills, reopened);
  if (shown === undefined) return null;
  const paid = bills.some((bill) => bill.workingOrderId === gone && bill.paidOnOldBox);
  return goneNotice(was, shown, paid ? "paid_on_old_box" : "gone");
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
    itemsInvoice?: ItemsInvoice;
  },
>(open: T, balance: BillBalance): T {
  return {
    ...withoutPayInvoices(open),
    billId: balance.workingOrderId,
    printed: false,
    balance,
    expectedEdit: null,
  };
}

type BillRef = Pick<PartyBill, "billNumber" | "billName">;

/** A notice above the table's bill, kept as facts and worded only when drawn, so it follows a
 * change of language: the bill on screen left the table (`gone`, null when it had no number), or
 * ended as paid on the old box, or Pay for items credited a printed bill's receipt, or its invoice
 * to `customer`. */
export type BillNotice =
  | { kind: "allergy"; dishes: import("../api/orders-api.js").AllergyDishNotice[] }
  | { kind: "unavailable"; dishes: import("../api/orders-api.js").UnavailableDish[] }
  | { kind: GoneKind; gone: BillRef | null; shown: BillRef }
  | { kind: "credited"; shown: BillRef; customer?: string };

const refOf = ({ billNumber, billName }: BillRef): BillRef => ({ billNumber, billName });

type GoneKind = "gone" | "paid_on_old_box";

const GONE_TEXT = {
  gone: { numbered: "table.bill_gone", unnumbered: "table.bill_gone_unnumbered" },
  paid_on_old_box: {
    numbered: "table.bill_paid_on_old_box",
    unnumbered: "table.bill_paid_on_old_box_unnumbered",
  },
} as const;

export function goneNotice(
  gone: BillRef | undefined,
  shown: BillRef,
  kind: GoneKind = "gone",
): BillNotice {
  return { kind, gone: gone === undefined ? null : refOf(gone), shown: refOf(shown) };
}

/** The notice on `to`, the bill Pay for items left the table on after crediting a printed bill
 * ({@link billAfterItems}); null while `to` is not listed. */
export function creditedNotice(
  bills: readonly PartyBill[],
  reopen: Pick<ItemsReopen, "to" | "customer">,
): BillNotice | null {
  const shown = bills.find((bill) => bill.workingOrderId === reopen.to);
  if (shown === undefined) return null;
  const { customer } = reopen;
  return { kind: "credited", shown: refOf(shown), ...(customer === undefined ? {} : { customer }) };
}

/** The latest corrective a read of the party's bills shows on bill `billId`. */
export function latestCorrectiveOf(
  bills: readonly PartyBill[] | null,
  billId: string,
): string | null {
  return bills?.find((row) => row.workingOrderId === billId)?.correctives?.at(-1) ?? null;
}

/** `notice` worded in the language shown now. */
export function billNoticeText(
  notice: BillNotice | null | undefined,
  closed = true,
): string | TemplateResult | null {
  if (notice === null || notice === undefined) return null;
  if (notice.kind === "allergy")
    return html`<strong>${guestMenuWords(currentLocale(), "en").text.unsentTitle}</strong
      >${notice.dishes.map((d) => html`${d.name}<strong data-allergy>${containsList(d.allergens, d.codes)}</strong>`)}`;
  if (notice.kind === "unavailable") {
    const { text } = guestMenuWords(currentLocale(), "en");
    const dishes = notice.dishes;
    const heading =
      dishes.length === 1 &&
      (dishes[0]!.unitName || dishes[0]!.hardwareUnit || dishes[0]!.quantity === 1)
        ? text.unavailableOne
        : text.unavailableMany;
    return html`${closed ? html`<strong>${text.unsentTitle}</strong>` : null}<strong
        >${heading}</strong
      ><br />${dishes.map((dish) => dishQuantityText(dish.name, String(dish.quantity), dish)).join(", ")}`;
  }
  const shown = billLabel(notice.shown);
  if (notice.kind === "credited")
    return notice.customer === undefined
      ? fill(t("table.bill_credited"), { shown })
      : fill(t("table.bill_credited_full"), { customer: notice.customer, shown });
  const text = GONE_TEXT[notice.kind];
  return notice.gone === null
    ? fill(t(text.unnumbered), { shown })
    : fill(t(text.numbered), { gone: billLabel(notice.gone), shown });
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
