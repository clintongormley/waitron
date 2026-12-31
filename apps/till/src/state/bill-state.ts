import { overpaidOf, reservedOf } from "@waitron/ui";
export { overpaidOf, refundableOverpaid, reservedOf } from "@waitron/ui";
import type { HeldOrder } from "../api/orders-api.js";
import {
  MONEY_SCALE,
  QUANTITY_SCALE,
  addDecimal,
  compareDecimal,
  decimal,
  isZeroDecimal,
  subtractDecimal,
  sumDecimals,
  toScale,
  type Decimal,
} from "@waitron/shared";
import type { PartyBill } from "../api/floor-api.js";
import type { MealEndUnservedDish } from "../api/meal-end-types.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import type { DeviceEquipment } from "../api/device-session-api.js";
import { ownInvoicePrinter, savedElsewhere } from "./invoice-printer-here.js";
import { fill, t } from "../i18n/t.js";
import type { BillPaying } from "./table-pay-quote.js";

export type RefundRight = NonNullable<BillPaymentView["refundNeeds"]>["inCash"];

/** The right the box says this refund of `payment` needs: to its card, or in cash when
 * `cashInstead` or the payment was cash; undefined when the box names none. It names none for a
 * booking's payment, whose cash back always needs what a card's does. */
export function refundNeed(
  payment: Pick<BillPaymentView, "method" | "refundNeeds">,
  cashInstead: boolean,
  includesTip = false,
  outside = false,
): RefundRight | undefined {
  if (outside || payment.method === "booking_advance") return "sale.refund";
  if (includesTip && payment.method === "cash" && payment.refundNeeds?.tipInCash)
    return payment.refundNeeds.tipInCash;
  return payment.refundNeeds?.[payment.method === "card" && !cashInstead ? "toCard" : "inCash"];
}

/** The refund right a refusal names, when it names one. */
export function refusedRight(error: unknown): RefundRight | undefined {
  const { permission } = error as { permission?: unknown };
  return permission === "payment.take" || permission === "sale.refund" ? permission : undefined;
}

/** Whether `permissions` lack {@link refundNeed}'s right. False when the box names none. */
export function refundNeedsApproval(
  payment: Pick<BillPaymentView, "method" | "refundNeeds">,
  cashInstead: boolean,
  permissions: readonly string[],
  includesTip = false,
): boolean {
  const needed = refundNeed(payment, cashInstead, includesTip);
  return needed !== undefined && !permissions.includes(needed);
}

const refundWaits = (balance: BillBalance | null) =>
  !!balance?.payments.some(({ refunds }) => refunds.some(({ state }) => state === "pending"));

/** A card payment or a refund of the bill has no answer yet. */
export function moneyMoves(balance: BillBalance | null): boolean {
  return (
    balance !== null &&
    (reservedOf(balance) !== null ||
      refundWaits(balance) ||
      balance.payments.some(({ state }) => state === "pending"))
  );
}

/** What Pay offers on a reopened bill's own screen: what is outstanding, else what the bill's cards
 * hold once the box lets staff choose about one that never answered. Null with neither, or while a
 * refund has no answer. */
export function payOfferedAmount(balance: BillBalance): string | null {
  const { outstanding, payments } = balance;
  if (refundWaits(balance)) return null;
  if (compareDecimal(decimal(outstanding), decimal("0")) > 0) return outstanding;
  return payments.some(({ state, canChoose }) => state === "pending" && canChoose)
    ? reservedOf(balance)
    : null;
}

/** Open or placed; unlike `stillToPay`, counts an open bill with nothing outstanding. */
export function owing(bill: Pick<PartyBill, "status">): boolean {
  return bill.status === "open" || bill.status === "placed";
}

/** Whether the table screen reads the bill's balance when its Pay window is not open. */
export function readsBalance(
  bill: Pick<PartyBill, "hasPayments" | "bookingPaymentWaiting"> | undefined,
): boolean {
  return bill?.hasPayments === true || bill?.bookingPaymentWaiting === true;
}

/** A closed bill that still owes money, not one left unpaid. */
export function settledOwes(
  bill: Pick<PartyBill, "status" | "outstanding" | "leftUnpaid">,
): boolean {
  return (
    bill.status === "settled" &&
    !bill.leftUnpaid &&
    compareDecimal(decimal(bill.outstanding), decimal("0")) > 0
  );
}

/** {@link settledOwes}, not closed as a deferred payment, which the customer pays outside Waitron. */
export function closedToPay(
  bill: Pick<PartyBill, "status" | "outstanding" | "leftUnpaid" | "deferred">,
): boolean {
  return settledOwes(bill) && !bill.deferred;
}

/** A closed bill Pay can take money on, once its balance shows no refund waiting. Where that read
 * failed, the box refuses the payment itself. A card still waiting does not stop it: staff may
 * choose another way to pay from Pay. */
export function closedOwes(
  bill: PartyBill | undefined,
  balance: BillBalance | null,
  balanceFailed: boolean,
): boolean {
  return (
    bill !== undefined &&
    closedToPay(bill) &&
    (balance === null ? balanceFailed || !readsBalance(bill) : !refundWaits(balance))
  );
}

/** Open, or sent from a Counter with no receipt yet: `issued` names the receipt it has. */
export function awaitsReceipt(status: PartyBill["status"], issued: string | undefined): boolean {
  return status === "open" || (status === "placed" && issued === undefined);
}

/** All a listed bill is overpaid, its advances' part too, or null: what a screen shows, while
 * Refund offers {@link refundableOverpaid} and Keep as tip the amount the box allows. */
export function wholeOverpaidOf(bill: Pick<PartyBill, "overpaid" | "wholeOverpaid">) {
  return bill.wholeOverpaid ?? overpaidOf(bill);
}

/** The bill Finish table's refusal names: an open or placed one owing money or waiting for a card
 * first, then one paid over its total, closed or not, then a closed one {@link closedToPay}, then an
 * open bill (or {@link awaitsReceipt}) with nothing left to pay: Finish does not wait for one with
 * no dish (`billOwes`, apps/server/src/party-close.ts); within each, a bill other than `shownId`
 * first, as the bill on screen is charged below. */
export function finishBlocker(
  bills: readonly PartyBill[],
  shownId: string | undefined,
): PartyBill | undefined {
  const unpaid = bills.filter(
    (bill) => !bill.leftUnpaid && (owing(bill) || overpaidOf(bill) !== null || closedToPay(bill)),
  );
  const nothingToPay = (bill: PartyBill) =>
    awaitsReceipt(bill.status, bill.invoiceNumber) &&
    isZeroDecimal(decimal(bill.outstanding)) &&
    reservedOf(bill) === null;
  for (const tier of [
    unpaid.filter((bill) => owing(bill) && overpaidOf(bill) === null && !nothingToPay(bill)),
    unpaid.filter((bill) => overpaidOf(bill) !== null),
    unpaid.filter(closedToPay),
    unpaid.filter(nothingToPay),
  ]) {
    const found = tier.find((bill) => bill.workingOrderId !== shownId) ?? tier[0];
    if (found !== undefined) return found;
  }
  return undefined;
}

/** As Print the bill decides on the server: only a full invoice going to A4 or by email prints no
 * receipt, and a printed choice another device saved goes to A4 only on this device's own A4
 * invoice printer. */
function needsReceiptPaper(
  bill: Pick<PartyBill, "invoiceType" | "invoiceDelivery">,
  equipment: DeviceEquipment | null,
): boolean {
  const delivery = bill.invoiceDelivery;
  if (bill.invoiceType !== "F1" || delivery === undefined) return true;
  if (delivery.medium === "email") return false;
  if (savedElsewhere(delivery, equipment?.deviceId))
    return ownInvoicePrinter(equipment)?.kind !== "a4";
  return delivery.medium !== "a4";
}

/**
 * Print the bill is offered for a bill with no ticket that still owes and was not left unpaid, with
 * no payment awaiting its answer, to a person who may take payment, on a device that may print
 * what the bill needs, and with dishes on it; the server's other refusals are said when it is
 * pressed. `dishes` is the count of the bill's sent dishes when the till has read them; for a bill it
 * has not read, the bills read's total stands in, so an open bill off screen at 0.00 is not offered,
 * given away or empty. A reopened bill has Close instead.
 */
export function printBillOffered(
  bill: Pick<
    PartyBill,
    | "status"
    | "invoiceNumber"
    | "leftUnpaid"
    | "total"
    | "invoiceType"
    | "invoiceDelivery"
    | "reopened"
  >,
  equipment: DeviceEquipment | null,
  seen: {
    dishes: number | undefined;
    paymentUnanswered: boolean;
    printsReceipts: boolean;
    takesPayment: boolean;
  },
): boolean {
  if (!seen.takesPayment || seen.paymentUnanswered || bill.reopened) return false;
  if (!seen.printsReceipts && needsReceiptPaper(bill, equipment)) return false;
  if (bill.invoiceNumber !== undefined || bill.leftUnpaid === true || !owing(bill)) return false;
  return seen.dishes === undefined
    ? bill.status === "placed" || compareDecimal(decimal(bill.total), decimal("0")) !== 0
    : seen.dishes > 0;
}

/**
 * A bill the table cannot finish without paying, or, open or placed, giving back or keeping what
 * it was paid over its total. A closed one counts by {@link closedToPay}; the others as near the
 * server's `billOwes` as the wire allows: the bills read sends no line count, so an open bill whose
 * lines total zero reads as not owing, and the server's refusal of Finish table handles it.
 */
export function stillToPay(
  bill: Pick<
    PartyBill,
    "status" | "outstanding" | "leftUnpaid" | "overpaid" | "invoiceNumber" | "deferred"
  >,
): boolean {
  return (
    !bill.leftUnpaid &&
    (closedToPay(bill) ||
      (bill.status === "placed" && bill.invoiceNumber !== undefined) ||
      (awaitsReceipt(bill.status, bill.invoiceNumber) &&
        (compareDecimal(decimal(bill.outstanding), decimal("0")) !== 0 ||
          overpaidOf(bill) !== null)))
  );
}

/** What a bill still owes: the box's own figure where it sends one (an open or placed bill with a
 * filed sale), else its outstanding. */
export function stillOwed(bill: Pick<PartyBill, "outstanding" | "stillOwed">): string {
  return bill.stillOwed ?? bill.outstanding;
}

/** A reopened bill with money left to pay or give back. */
export function reopenedUnsettled(
  bill: Pick<PartyBill, "reopened" | "outstanding" | "stillOwed" | "overpaid">,
): boolean {
  return (
    bill.reopened === true &&
    (!isZeroDecimal(decimal(amountToPay(stillOwed(bill)))) || overpaidOf(bill) !== null)
  );
}

/** What a bill has received: its total less what it still owes. */
export function receivedOf(bill: { total: string; outstanding: string }): Decimal {
  return subtractDecimal(decimal(bill.total), decimal(bill.outstanding));
}

/** What an amount owed leaves to pay, zero when it is below zero: the held list gives an order paid
 * over its total a negative outstanding, and the party bills read a negative `stillOwed` to a bill
 * whose payments kept more than its amount due. */
export function amountToPay(outstanding: string): string {
  return compareDecimal(decimal(outstanding), decimal("0")) < 0
    ? toScale(decimal("0"), MONEY_SCALE)
    : outstanding;
}

/** What `bill` leaves to pay beside the money its waiting cards hold, never below zero, its
 * `unsentAmount` counted when it carries one. */
export function leftToPay(
  bill: Pick<PartyBill, "outstanding" | "stillOwed" | "unsentAmount" | "reserved">,
): string {
  const owed = addDecimal(decimal(stillOwed(bill)), decimal(bill.unsentAmount ?? "0"));
  const left = subtractDecimal(owed, decimal(bill.reserved ?? "0"));
  return amountToPay(toScale(left, MONEY_SCALE));
}

/** {@link leftToPay} as a person sees it: `null`, for no amount, when waiting cards take all of it.
 * An overpaid bill keeps one, since the bill list words the overpayment only beside it. */
export function payOf(bill: PartyBill): string | null {
  const left = leftToPay(bill);
  const taken = reservedOf(bill) !== null && isZeroDecimal(decimal(left));
  return taken && overpaidOf(bill) === null ? null : left;
}

/**
 * An open bill holding a payment, which the single payment refuses (`bill.payments_received`), so
 * the rest is taken as a bill payment. A held-list row has no `status`: the list holds open orders
 * only.
 */
export function paidInPart(bill: { status?: PartyBill["status"]; hasPayments: boolean }): boolean {
  return bill.hasPayments && (bill.status === undefined || bill.status === "open");
}

/** A table's bill holding an issued receipt, not one closed or already reopened, which can be paid
 * in parts as it is. */
export function issuedTableBill(
  open: Pick<BillPaying, "surface" | "printed" | "billId">,
  bills: readonly Pick<PartyBill, "workingOrderId" | "status" | "receiptAvailable" | "reopened">[],
): boolean {
  return (
    open.surface === "table" &&
    open.printed === true &&
    bills.some(
      (bill) =>
        bill.workingOrderId === open.billId &&
        bill.status !== "settled" &&
        bill.receiptAvailable &&
        !bill.reopened,
    )
  );
}

/** An open bill with nothing on it: a zero total, no dish sent or waiting to send, and nothing paid.
 * A reopened one still has its receipt to correct. */
export function emptyOpenBill(bill: PartyBill, sentLines: number, draftLines: number): boolean {
  return (
    bill.status === "open" &&
    !bill.reopened &&
    !bill.hasPayments &&
    isZeroDecimal(decimal(bill.total)) &&
    sentLines === 0 &&
    draftLines === 0
  );
}

/** Whether these payments hold money as the server reads them (`billsHoldingMoney` in
 * apps/server/src/bill-payment-rows.ts): a pending payment, or a received one whose money and tip its
 * completed refunds have not all given back. */
export function paymentsHoldMoney(
  payments: readonly Pick<BillPaymentView, "state" | "applied" | "tip" | "refunds">[],
): boolean {
  return payments.some((payment) => {
    if (payment.state === "pending") return true;
    if (payment.state !== "received") return false;
    const given = payment.refunds
      .filter((refund) => refund.state === "completed")
      .flatMap((refund) => [decimal(refund.appliedAmount), decimal(refund.tipAmount)]);
    const kept = subtractDecimal(
      addDecimal(decimal(payment.applied), decimal(payment.tip)),
      sumDecimals(given),
    );
    return compareDecimal(kept, decimal("0")) > 0;
  });
}

export function mayHoldOnlyTip(bill: PartyBill): boolean {
  return (
    !!bill.holdsMoney &&
    awaitsReceipt(bill.status, bill.invoiceNumber) &&
    !bill.cancelled &&
    isZeroDecimal(decimal(bill.total)) &&
    isZeroDecimal(decimal(bill.outstanding)) &&
    reservedOf(bill) === null &&
    overpaidOf(bill) === null
  );
}

export function tipOrFullyRefunded(balance: BillBalance | null | undefined): boolean {
  return (
    !!balance &&
    isZeroDecimal(decimal(balance.total)) &&
    isZeroDecimal(decimal(balance.received)) &&
    (compareDecimal(decimal(balance.tips), decimal("0")) > 0 ||
      (balance.payments.some((p) => p.state === "received") &&
        !paymentsHoldMoney(balance.payments))) &&
    !balance.payments.some((p) => p.state === "pending")
  );
}

export function canCloseRefundedZeroBill(bill: PartyBill, balance: BillBalance | null): boolean {
  if (
    !awaitsReceipt(bill.status, bill.invoiceNumber) ||
    !bill.hasPayments ||
    !isZeroDecimal(decimal(bill.total)) ||
    !isZeroDecimal(decimal(bill.outstanding))
  )
    return false;
  if (balance?.workingOrderId !== bill.workingOrderId) return bill.holdsMoney !== true;
  return (
    awaitsReceipt(balance.status, balance.saleId) &&
    isZeroDecimal(decimal(balance.total)) &&
    isZeroDecimal(decimal(balance.outstanding)) &&
    (!paymentsHoldMoney(balance.payments) || tipOrFullyRefunded(balance)) &&
    !balance.payments.some((payment) =>
      payment.refunds.some((refund) => refund.state === "pending"),
    )
  );
}

export function mayClosePaid(bill: PartyBill, balance: BillBalance | null): boolean {
  return (
    awaitsReceipt(bill.status, bill.invoiceNumber) &&
    !bill.cancelled &&
    (!bill.hasPayments ||
      !isZeroDecimal(decimal(bill.total)) ||
      canCloseRefundedZeroBill(bill, balance)) &&
    !refundWaits(balance)
  );
}

/** {@link mayClosePaid}, with dishes, none in a basket, and nothing to pay, give back or wait for: Finish
 * table closes it. `balance` is undefined until read, or when that failed. */
export function paidOpenBill(
  bill: PartyBill,
  balance: BillBalance | undefined,
  { dishes, unsent }: { dishes: boolean; unsent: boolean },
): boolean {
  return (
    dishes &&
    !unsent &&
    mayClosePaid(bill, balance ?? null) &&
    [bill, balance ?? bill].every(
      (read) =>
        overpaidOf(read) === null &&
        reservedOf(read) === null &&
        isZeroDecimal(decimal(leftToPay(read))),
    )
  );
}

/**
 * The bills a party's screen lists: abandoned ones are left out, as nobody pays them. The rest go
 * by the number each holds at its table, then id; a bill stored with no number, a fault in Waitron,
 * goes last.
 */
export function shownBills(bills: readonly PartyBill[]): PartyBill[] {
  return bills
    .filter((bill) => bill.status !== "abandoned")
    .sort(
      (a, b) =>
        (a.billNumber ?? Infinity) - (b.billNumber ?? Infinity) ||
        a.workingOrderId.localeCompare(b.workingOrderId),
    );
}

/**
 * The bill to show of `bills`, the party's bills as last read: `kept`, the bill on screen, while it
 * is still shown; else the lowest-numbered open or placed bill not left unpaid; else the
 * lowest-numbered closed one still owing (not a deferred one); else the lowest-numbered shown bill;
 * none when no bill is shown. Abandoned bills are never chosen.
 */
export function billToShow(
  kept: string | undefined,
  bills: readonly PartyBill[],
): string | undefined {
  const shown = shownBills(bills);
  return (
    shown.find((bill) => bill.workingOrderId === kept) ??
    shown.find((bill) => !bill.leftUnpaid && owing(bill)) ??
    shown.find(closedToPay) ??
    shown[0]
  )?.workingOrderId;
}

/** "Bill 2", or "Bill" for a bill stored with no number. */
export function billNumberLabel(bill: Pick<PartyBill, "billNumber">): string {
  return bill.billNumber === null
    ? t("floor.unsent_bill_unnumbered")
    : fill(t("floor.unsent_bill"), { n: String(bill.billNumber) });
}

/** A bill's short label: "Bill 2", or "Bill 2 · Clint" when it has a name; "Bill" for a bill stored
 * with no number. */
export function billLabel(bill: Pick<PartyBill, "billNumber" | "billName">): string {
  const label = billNumberLabel(bill);
  return bill.billName === null ? label : `${label} · ${bill.billName}`;
}

/** The bill's name as Pay shows it: the Counter's name on its Pay panel, none off a table, and
 * null for a table's bill no longer in its list. */
export function payBillName(
  open: Pick<BillPaying, "counterPayPanel" | "surface" | "billId">,
  bills: readonly PartyBill[],
  counterName: () => string,
): string | null {
  if (open.counterPayPanel) return counterName();
  if (open.surface !== "table") return "";
  const bill = bills.find((row) => row.workingOrderId === open.billId);
  return bill === undefined ? null : billLabel(bill);
}

/** A bill's label as a menu that writes it lowercase inside a sentence reads it: Spanish's
 * "la cuenta 2". */
export function billLabelInText(label: string): string {
  return label.charAt(0).toLocaleLowerCase() + label.slice(1);
}

/** A bill's name under the party's display name: its stored number, and its own name if it has one. */
export function billName(
  partyName: string,
  bill: Pick<PartyBill, "billNumber" | "billName">,
): string {
  const key =
    bill.billNumber === null
      ? bill.billName === null
        ? "table.bill_of_unnumbered"
        : "table.bill_of_unnumbered_named"
      : bill.billName === null
        ? "table.bill_of"
        : "table.bill_of_named";
  return fill(t(key), {
    party: partyName,
    n: String(bill.billNumber),
    name: bill.billName ?? "",
  });
}

export const billsSeen = (bills: readonly PartyBill[]): string =>
  JSON.stringify(
    bills.map((bill) => [
      bill.workingOrderId,
      bill.revision,
      bill.status,
      bill.outstanding,
      bill.hasPayments,
    ]),
  );

export const outstandingAmountsSeen = (bills: readonly PartyBill[]): string =>
  JSON.stringify(
    bills
      .filter((bill) => !bill.leftUnpaid && !isZeroDecimal(decimal(bill.outstanding)))
      .map((bill) => [bill.workingOrderId, bill.outstanding])
      .sort(),
  );

export function storedInvoiceOf(
  orderId: string,
  { invoiceType, recipient, invoiceDelivery, invoiced }: HeldOrder,
): { orderId: string } & Pick<
  HeldOrder,
  "invoiceType" | "recipient" | "invoiceDelivery" | "invoiced"
> {
  return { orderId, invoiceType, recipient, invoiceDelivery, invoiced };
}

/** An issued invoice keeps its collection controls. */
export function counterPaymentWindow(
  id: string,
  waiting: readonly { id: string; invoiceNumber?: string }[],
  stored: ReturnType<typeof storedInvoiceOf> | undefined,
  collecting: boolean,
): boolean {
  const row = waiting.find((order) => order.id === id);
  if (row !== undefined) return row.invoiceNumber === undefined;
  return collecting && !(stored?.orderId === id && stored.invoiced === true);
}

/** A different starting revision leaves the old list unable to describe what remains. */
export function unservedAfterServe(
  unserved: readonly MealEndUnservedDish[],
  items: readonly { lineId: string; quantity: string }[],
  listedRevision: number | undefined,
  sentRevision: number,
): MealEndUnservedDish[] {
  if (listedRevision !== sentRevision) return [];
  return unserved.flatMap((dish) => {
    const left = items
      .filter((item) => item.lineId === dish.lineId)
      .reduce(
        (rest, item) => subtractDecimal(rest, decimal(item.quantity)),
        decimal(dish.quantity),
      );
    return compareDecimal(left, decimal("0")) > 0
      ? [{ ...dish, quantity: toScale(left, QUANTITY_SCALE) }]
      : [];
  });
}
