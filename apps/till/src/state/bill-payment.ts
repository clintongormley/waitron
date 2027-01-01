import { moneyPlus, overpaidOf } from "@waitron/ui";
export { moneyPlus, paymentTotal, paidOnBill, cancelledRefundAmount } from "@waitron/ui";
import { t } from "../i18n/t.js";
import { billUnsentOf } from "./bill-unsent.js";
export { typedAmount, typedMoney, TYPED_WHOLE_DIGITS } from "@waitron/ui";
import {
  MONEY_SCALE,
  compareDecimal,
  divideDecimal,
  decimal,
  isZeroDecimal,
  subtractDecimal,
  sumDecimals,
  toScale,
  type BillSetMenuState,
  type PendingDiscountView,
} from "@waitron/shared";
import { isNetworkFailure } from "../api/client.js";
import type {
  OutsideCardDetails,
  AllocationPreview,
  BillBalance,
  BillPaymentAsk,
  BillPaymentRequest,
  BillPaymentView,
  BillRefundRequest,
  RefundReceiptChoice,
  ShownInvoice,
} from "../api/payments-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import type { ItemsInvoice } from "../api/item-payment-types.js";
import { NO_BOX_ANSWERING } from "../api/server-router.js";
import type { StringKey } from "../i18n/strings.js";
import { moreThanOneWholeUnit, tabLineGross, withExtras } from "./adjust-target.js";
import { heldLinesOwed } from "./discounted-whole.js";
import { storedExtraLabel, trimQuantity } from "../widgets/dish-format.js";
import { savedDishChoices } from "../widgets/option-snapshot.js";
import type { PayLine, PayRefusal } from "../widgets/bill-pay-dialog.js";
import type { ItemsPart } from "./pay-for-items.js";
import { isListed } from "./sent-panel.js";
import { apartInSetMenus, tabLineHeldDiscountIds, tabLinePortionKey } from "./portion-groups.js";
import { discountsOf } from "./discount-check-words.js";

/** What the operator chose to pay. A pick with no `units` is the whole line. An equal share names
 * only how many people are still to pay: the server works out the share and the preview shows it. */
export type PayChoice =
  | { kind: "whole" }
  | {
      kind: "items";
      picks: { lineNo: number; lineId: string; units?: number }[];
      invoice?: ItemsInvoice;
    }
  | { kind: "contribution"; amount: string }
  | { kind: "share"; shareOf: number };

export const BILL_PAY_WAYS = [
  { way: "contribution", label: "bill_pay.way_contribution" },
  { way: "share", label: "bill_pay.way_share" },
  { way: "items", label: "bill_pay.way_items" },
  { way: "whole", label: "bill_pay.way_whole" },
] as const satisfies readonly { way: PayChoice["kind"]; label: StringKey }[];

/** A payment's state, as its row names it. */
export const PAYMENT_STATES: Record<BillPaymentView["state"], StringKey> = {
  received: "bill_pay.state_received",
  pending: "bill_pay.state_pending",
  failed: "bill_pay.state_failed",
  declined: "bill_pay.state_declined",
};

/** How it is paid. `addedTip` is what a card is charged above what is due; cash carries no tip. */
export type PayMethod =
  { method: "cash"; tendered: string } | { method: "card"; addedTip?: string };

/** The ask for a payment; chosen items are asked for as the whole of the bill they are paid on. */
export function paymentAsk(
  choice: PayChoice,
  pay: PayMethod,
  expectedEdit: BillEditExpected | null = null,
): BillPaymentAsk {
  const ask: BillPaymentAsk =
    choice.kind === "contribution"
      ? { kind: "contribution", amount: choice.amount, method: pay.method, expectedEdit }
      : {
          kind: "share",
          shareOf: choice.kind === "share" ? choice.shareOf : 1,
          method: pay.method,
          expectedEdit,
        };
  if (pay.method === "cash") ask.tendered = pay.tendered;
  else if (pay.addedTip !== undefined) ask.addedTip = pay.addedTip;
  return ask;
}

/** How a card is charged: on a terminal the till does not drive, or on a reader. */
export type CardEntry =
  | ({ entry: "manual"; externalRef?: string; otherCardMachineId?: string } & OutsideCardDetails)
  | {
      entry: "reader";
      readerId?: string;
      simulationOutcome?: "captured" | "declined" | "attempting";
    };

/** A payment as confirmed, before it has a submission id; `items` when it goes to Pay for items. */
/** `shownInvoice` is named at the press, by the sender, as Pay drew it. */
export type Confirmation = Omit<BillPaymentRequest, "submissionId" | "shownInvoice"> & {
  useTip?: import("../widgets/bill-pay-confirmation.js").PayRequest["useTip"];
  items?: ItemsPart;
  shownInvoice?: ShownInvoice;
};

/**
 * The payment the operator confirmed: the ask with the allocation they were shown, which the server
 * takes only while it still holds.
 */
export function confirmationOf(
  ask: BillPaymentAsk,
  shown: AllocationPreview,
  card?: CardEntry,
): Confirmation {
  return { ...ask, applied: shown.applied, tip: shown.tip, ...card };
}

/** A request as sent: its body with a submission id, keyed by its body and what it is about. */
interface Sent<Body> {
  key: string;
  request: Body & { submissionId: string };
  unconfirmed?: boolean;
}

/** A confirmation as sent, keyed by its bill and its body. */
export type Submission<C extends Confirmation = Confirmation> = Sent<C> & { billId: string };

/** The request for `body`, keyed by `key`. Its submission id is the one `unanswered` was sent with
 * when that has the same key, and fresh otherwise. */
function sentAs<Body extends object>(
  key: string,
  body: Body,
  unanswered: Sent<Body> | null,
  mint: () => string,
): Sent<Body> {
  const submissionId =
    unanswered !== null && unanswered.key === key ? unanswered.request.submissionId : mint();
  return { key, request: { ...body, submissionId } };
}

export function submissionFor<C extends Confirmation>(
  billId: string,
  confirmation: C,
  unanswered: Submission<C> | null,
  mint: () => string = () => crypto.randomUUID(),
): Submission<C> {
  const payment: Partial<Confirmation> = { ...confirmation };
  delete payment.expectedEdit;
  delete payment.items;
  const key = JSON.stringify(
    confirmation.items === undefined
      ? [billId, payment]
      : [billId, payment, confirmation.items.picks],
  );
  if (unanswered?.billId === billId && unanswered.unconfirmed === true) return unanswered;
  if (unanswered?.billId !== billId || unanswered.key !== key)
    return { key, billId, request: structuredClone({ ...confirmation, submissionId: mint() }) };
  return unanswered;
}

/** `submission.id_reused`: the id belongs to another request. The rest can be raised at the
 * payment's start, after it is recorded under the id, which `takeReaderBillPayment` then fails
 * (`REFUSED_START`, `apps/server/src/bill-reader-payment.ts`), so sending the id again would only answer
 * that failure. */
const FRESH_ID_AFTER: ReadonlySet<string> = new Set([
  "submission.id_reused",
  "device.profile_changed",
  "reader.not_held",
  "reader.payment_in_progress",
]);

/** The box refuses a card machine while reading the request, which refuses every send of the same
 * body, or after its submission lookup found no payment, inside the transaction the refusal undoes
 * (`takeBillPaymentWithin`, apps/server/src/bill-payments.ts): either way nothing is recorded under
 * the id. */
export function cardMachineRefused(error: unknown): boolean {
  const { code, field } = (error ?? {}) as { code?: unknown; field?: unknown };
  return code === "management.request_invalid" && field === "otherCardMachineId";
}

export function cardRefusal(outcome: string, cancelled: boolean, owedWas?: string): PayRefusal {
  if (cancelled) return { code: "payment_failed", text: t("bill_pay.no_payment_taken") };
  const code =
    outcome === "network_unavailable"
      ? "card_network"
      : outcome === "failed"
        ? "payment_failed"
        : "declined";
  return { code, ...(owedWas && { owedWas }) };
}

export function paymentNotRecorded(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return (
    code === "draft.out_of_date" ||
    code === "draft.taken_over" ||
    code === "bill.unsent_dishes" ||
    code === "bill.allocation_changed" ||
    code === "working_order.not_open" ||
    code === "bill.nothing_outstanding" ||
    code === "party.out_of_date" ||
    code === "invoice.choice_changed" ||
    cardMachineRefused(error)
  );
}

/** A box handing over answers `handover.stepping_down` before any route runs, and the till gives
 * `NO_BOX_ANSWERING` itself without sending anything, so neither says what an earlier send under
 * the same submission id did. */
export function refusedBeforeRoute(error: unknown): boolean {
  const code = (error as { code?: unknown } | null | undefined)?.code;
  return code === "handover.stepping_down" || code === NO_BOX_ANSWERING;
}

/** `earlierUnanswered`: an earlier attempt of the same send got no answer, so it may have been
 * recorded under the same submission id. */
export function unansweredAfter<S extends { unconfirmed?: boolean }>(
  sent: S,
  error?: unknown,
  earlierUnanswered = false,
): S | null {
  if (error === undefined) return null;
  const code = (error as { code?: unknown }).code;
  if (typeof code === "string" && FRESH_ID_AFTER.has(code)) return null;
  if (!("billId" in sent) && code === "drawer.assignment_changed") return null;
  if ("billId" in sent && paymentNotRecorded(error)) return null;
  return mayHaveSaved(error, earlierUnanswered) ? { ...sent, unconfirmed: true } : sent;
}

export function mayHaveSaved(error: unknown, earlierUnanswered: boolean): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (refusedBeforeRoute(error)) return earlierUnanswered;
  // Raised only after the route's submission lookup found no payment, inside a transaction it
  // undoes: nothing is recorded under this id.
  if (code === "menu.reset_required") return false;
  const status = (error as { status?: unknown } | null)?.status;
  return (
    isNetworkFailure(error) ||
    typeof code !== "string" ||
    code === "server.internal" ||
    (typeof status === "number" && status >= 500)
  );
}

/** Whether `turn` is still the latest send on the bill: an answer to a send a newer one replaced
 * changes nothing. */
export function isLatestSend(
  turns: ReadonlyMap<string, number>,
  billId: string,
  turn: number,
): boolean {
  return turns.get(billId) === turn;
}

export interface DialogRefusal {
  code: string;
  text?: string;
  field?: string;
  recoveryUrl?: string;
  invoiceNumber?: string;
  applied?: string;
  /** The label of the bill it names, when that is not the one on screen. */
  billLabel?: string | undefined;
}

export const REASON_MAX = 500;

/** The box found the cash handed over too little for the payment. */
export function cashShort(refusal: PayRefusal | null | undefined): boolean {
  return refusal?.code === "management.request_invalid" && refusal.field === "tendered";
}

/**
 * A refused request as the dialogs show it: its code, or `server.internal` when it carries none,
 * with the field it names, for a tip the venue does not take the most a card can be charged, and
 * the permission an `authorization.not_permitted` names.
 * A request that `changes` the bill and got no answer is `network`, as it may have been made.
 */
export function refusalOf(error: unknown, changes = true): PayRefusal {
  if (changes && isNetworkFailure(error)) return { code: "network" };
  const refused = error as {
    code?: unknown;
    field?: unknown;
    applied?: unknown;
    chargeable?: unknown;
    permission?: unknown;
    action?: unknown;
    clockAt?: unknown;
    offsetMinutes?: unknown;
    reason?: unknown;
    recoveryUrl?: unknown;
    invoiceNumber?: unknown;
    finalNotFullyPaid?: unknown;
    reopenBill?: unknown;
    provider?: unknown;
    money?: unknown;
    advances?: unknown;
    mealTotal?: unknown;
    dishName?: unknown;
    workingOrderId?: unknown;
  };
  const unsent = billUnsentOf(error);
  const discounts = discountsOf(error);
  return {
    code: typeof refused.code === "string" ? refused.code : "server.internal",
    ...(unsent === undefined ? {} : { unsent }),
    ...(typeof refused.field === "string" ? { field: refused.field } : {}),
    ...(refused.code === "bill.refund_exceeds_payment" && typeof refused.applied === "string"
      ? { applied: refused.applied }
      : {}),
    ...(typeof refused.chargeable === "string" ? { chargeable: refused.chargeable } : {}),
    ...(typeof refused.permission === "string" ? { permission: refused.permission } : {}),
    ...(typeof refused.action === "string" ? { action: refused.action } : {}),
    ...(typeof refused.clockAt === "string" ? { clockAt: refused.clockAt } : {}),
    ...(typeof refused.offsetMinutes === "number" ? { offsetMinutes: refused.offsetMinutes } : {}),
    ...(typeof refused.reason === "string" ? { reason: refused.reason } : {}),
    ...(typeof refused.recoveryUrl === "string" ? { recoveryUrl: refused.recoveryUrl } : {}),
    ...(typeof refused.invoiceNumber === "string" ? { invoiceNumber: refused.invoiceNumber } : {}),
    ...(refused.finalNotFullyPaid === true ? { finalNotFullyPaid: true as const } : {}),
    ...(refused.reopenBill === true ? { reopenBill: true as const } : {}),
    ...(typeof refused.provider === "string" ? { provider: refused.provider } : {}),
    ...(typeof refused.money === "string" ? { money: refused.money } : {}),
    ...(typeof refused.advances === "string" ? { advances: refused.advances } : {}),
    ...(typeof refused.mealTotal === "string" ? { mealTotal: refused.mealTotal } : {}),
    ...(typeof refused.dishName === "string" ? { dishName: refused.dishName } : {}),
    ...(typeof refused.workingOrderId === "string"
      ? { workingOrderId: refused.workingOrderId }
      : {}),
    ...(discounts === null ? {} : { discounts }),
  };
}

export const CHARGED_NOT_RECORDED = "sale.charged_not_recorded";
const RECORDED_LATER: ReadonlySet<unknown> = new Set([
  "disk_full",
  "clock_unusable",
  "clock_unconfirmed",
]);

/** Whether the refusal is of a card payment the box records by itself once its disk or clock is put
 * right, so nobody records its outcome by hand. */
export function isRecordedLater(refusal: unknown): boolean {
  const { code, reason } = (refusal ?? {}) as { code?: unknown; reason?: unknown };
  return code === CHARGED_NOT_RECORDED && RECORDED_LATER.has(reason);
}

/** `refusal` of a payment the box answered Check again for without settling it. */
export function afterCheckAgain(refusal: PayRefusal): PayRefusal {
  return refusal.recoveryUrl !== undefined || isRecordedLater(refusal)
    ? refusal
    : { ...refusal, checkedAgain: true };
}

/** What a charged card, or a full disk, has a payment say: a known charge stays over a refusal that
 * says nothing of it, and a later answer on the charge itself replaces the one before. */
export function chargedRefusal(earlier: PayRefusal | undefined, error: unknown): PayRefusal {
  const refusal = refusalOf(error, true);
  if (earlier === undefined) return refusal;
  if (refusal.code === CHARGED_NOT_RECORDED) return afterCheckAgain(refusal);
  return earlier.code === CHARGED_NOT_RECORDED ? earlier : refusal;
}

export function isPaymentInFlight(error: unknown): boolean {
  return (error as { code?: unknown } | undefined)?.code === "order.payment_in_flight";
}

export function isTakePaymentRefusal(error: unknown): boolean {
  const refused = error as { code?: unknown; permission?: unknown } | undefined;
  return refused?.code === "authorization.not_permitted" && refused.permission === "payment.take";
}

/** A refund as confirmed: without its submission id, without the approver's PIN, which is never
 * kept, and without the receipt choice, since the resend key is made of this. */
export type RefundAsk = Omit<BillRefundRequest, "submissionId" | "override" | "receipt">;

export type RefundReceiptAnswer = RefundReceiptChoice | "none";

/** What the refund window sends the app. */
export type RefundPress = RefundAsk & { receipt?: RefundReceiptAnswer };

export type RefundSubmission = Sent<RefundAsk>;

/** As {@link submissionFor}, for a refund of one payment of the bill. */
export function refundSubmissionFor(
  billId: string,
  paymentId: string,
  ask: RefundAsk,
  unanswered: RefundSubmission | null,
  mint: () => string = () => crypto.randomUUID(),
): RefundSubmission {
  return sentAs(JSON.stringify([billId, paymentId, ask]), ask, unanswered, mint);
}

/** What is left to give back of a payment: of a booking's, what the box says. */
export function refundableOf(payment: BillPaymentView): { applied: string; tip: string } {
  if (payment.method === "booking_advance")
    return payment.refundable ?? { applied: "0.00", tip: "0.00" };
  return leftOf(payment);
}

/** {@link refundableOf} on a reopened bill not overpaid: only the tip, when the payment has one and
 * the bill's receipt took the payment's own receipt off. */
export function refundableOnReopened(payment: BillPaymentView): ReturnType<typeof leftOf> {
  const left = refundableOf(payment);
  return payment.takenOffBy && !isZeroDecimal(decimal(left.tip))
    ? { ...left, applied: "0.00" }
    : left;
}

/** The window gives back only an issued bill's excess; a cancelled one waiting for its money gives
 * each payment back whole, its tip included. */
export function issuedRefund(balance: BillBalance | null): boolean {
  return (
    balance !== null &&
    balance.cancelled !== true &&
    (balance.saleId !== undefined || balance.dayClosed === true)
  );
}

/** All that is left of a payment to refund, its tip included. */
export function allLeft(payment: BillPaymentView, of = refundableOf): string {
  const left = of(payment);
  return moneyPlus(left.applied, left.tip);
}

/** The most Refund offers of a payment: on an overpaid bill, no more than the excess the box says it
 * can give back; on any other open bill, {@link refundableOnReopened}; otherwise all that is left. */
export function mostToRefund(payment: BillPaymentView, balance: BillBalance): string {
  const excess = overpaidOf(balance);
  if (excess === null && balance.status === "open") return allLeft(payment, refundableOnReopened);
  const whole = allLeft(payment);
  if (excess === null || balance.cancelled) return whole;
  const tip = decimal(issuedRefund(balance) ? refundableOf(payment).tip : "0.00");
  return [whole, payment.refundableWithoutOwing ?? whole]
    .map((amount) => toScale(subtractDecimal(decimal(amount), tip), MONEY_SCALE))
    .reduce(
      (least, amount) => (compareDecimal(decimal(amount), decimal(least)) < 0 ? amount : least),
      excess,
    );
}

/** What a payment still pays of its bill: what it took less its completed refunds, or, for one
 * that paid an advance, what the server says is left of it less what plain refunds gave back. */
export function leftOf(payment: BillPaymentView): { applied: string; tip: string } {
  if (payment.left !== undefined && payment.tipLeft !== undefined)
    return {
      applied: toScale(
        subtractDecimal(decimal(payment.left), decimal(payment.givenBack ?? "0")),
        MONEY_SCALE,
      ),
      tip: payment.tipLeft,
    };
  const done = payment.refunds.filter((refund) => refund.state === "completed");
  const less = (amount: string, refunded: string[]) =>
    toScale(
      subtractDecimal(decimal(amount), sumDecimals(refunded.map((each) => decimal(each)))),
      MONEY_SCALE,
    );
  return {
    applied: less(
      payment.applied,
      done.map((refund) => refund.appliedAmount),
    ),
    tip: less(
      payment.tip,
      done.map((refund) => refund.tipAmount),
    ),
  };
}

/** A refund is offered of a received payment of an open, sent or presented bill, or with `closed`
 * of a settled one, with something left to give back, while none of its refunds is still waiting
 * for the card provider. The balance does not say whether a sent bill's invoice is issued; the
 * server refuses that refund. */
export function refundOffered(
  payment: BillPaymentView,
  status: BillBalance["status"],
  { closed = false }: { closed?: boolean } = {},
): boolean {
  if (status !== "open" && status !== "placed" && !(closed && status === "settled")) return false;
  if (payment.state !== "received") return false;
  if (payment.refunds.some((refund) => refund.state === "pending")) return false;
  const left = refundableOf(payment);
  return compareDecimal(moneyPlus(left.applied, left.tip), decimal("0")) > 0;
}

/** The bill's dishes, each total including its extras. Given `setMenus`, leaves out a set-menu dish
 * that adds nothing. */
export function payLines(
  lines: readonly TabLine[],
  name: (line: TabLine) => string,
  setMenus: BillSetMenuState | undefined,
  keyOf = (line: TabLine) => tabLinePortionKey(line, lines),
): PayLine[] {
  const inSetMenu = new Set(setMenus?.dishes.map(({ lineId }) => lineId));
  return lines
    .filter((line) => (line.parentLineNo ?? null) === null)
    .flatMap((line) => {
      const extras = lines.filter((row) => row.parentLineNo === line.lineNo);
      const total = toScale(sumDecimals([line, ...extras].map(tabLineGross)), MONEY_SCALE);
      if (inSetMenu.has(line.id) && compareDecimal(decimal(total), decimal("0")) === 0) return [];
      const portionKey = keyOf(line);
      const extraNames = extras.flatMap((extra) => {
        const label = name(extra);
        return label === "" ? [] : storedExtraLabel({ ...extra, name: label }, line.quantity);
      });
      const description = savedDishChoices(line.optionSnapshots, extraNames);
      return {
        lineNo: line.lineNo,
        lineId: line.id,
        name: name(line),
        ...(description.length === 0 ? {} : { description }),
        quantity: trimQuantity(line.quantity),
        ...(line.unitName === undefined ? {} : { unitName: line.unitName }),
        ...(line.hardwareUnit === undefined ? {} : { hardwareUnit: line.hardwareUnit }),
        total,
        ...(portionKey === null ? {} : { portionKey }),
        unitTotal:
          extras.length === 0 && moreThanOneWholeUnit(line)
            ? divideDecimal(total, decimal(line.quantity), MONEY_SCALE)
            : null,
      };
    });
}

/** The Pay window's rows: the dishes to refund, or the dishes to pay for told apart by the
 * discounts each holds. */
export function payWindowRows(
  refunding: boolean,
  lines: readonly TabLine[],
  setMenus: BillSetMenuState | undefined,
  discounts: readonly PendingDiscountView[],
): PayLine[] {
  const name = (line: TabLine) => line.name ?? "";
  return refunding
    ? payLines(lines, name, setMenus)
    : itemsPayLines(lines, name, setMenus, discounts);
}

/** The bill's rows that {@link isListed} keeps, covered set-menu dishes too. Each set-menu dish is
 * tagged with its menu's row and kept apart from its look-alikes. */
export function setMenuPayLines(
  lines: readonly TabLine[],
  name: (line: TabLine) => string,
  setMenus: BillSetMenuState | undefined,
  keyOf = (line: TabLine) => tabLinePortionKey(line, lines),
): PayLine[] {
  const rows = payLines(lines, name, undefined, apartInSetMenus(setMenus, keyOf));
  const rowOf = new Map(rows.map((row) => [row.lineId, row]));
  const menuOf = new Map<string, NonNullable<PayLine["setMenu"]>>();
  for (const { lineId, setMenuLineId } of setMenus?.dishes ?? []) {
    const menu = rowOf.get(setMenuLineId);
    if (menu !== undefined) menuOf.set(lineId, setMenuOfRow(menu));
  }
  const inSetMenu = new Set(setMenus?.dishes.map(({ lineId }) => lineId));
  const lineOf = new Map(lines.map((line) => [line.id, line]));
  return rows
    .filter(({ lineId, total }) => isListed(lineOf.get(lineId)!, decimal(total), inSetMenu))
    .map((row) => {
      const setMenu = menuOf.get(row.lineId);
      return setMenu === undefined ? row : { ...row, setMenu };
    });
}

export const setMenuOfRow = ({
  lineId,
  name,
  total,
  quantity,
}: PayLine): NonNullable<PayLine["setMenu"]> => ({ lineId, name, total, quantity });

/** The rows of Pay, Items. A dish that is not {@link isListed} is not one, or picking every other
 * dish would not count as the whole bill. */
export function itemsPayLines(
  lines: readonly TabLine[],
  name: (line: TabLine) => string,
  setMenus: BillSetMenuState | undefined,
  discounts: readonly PendingDiscountView[],
): PayLine[] {
  const owedOn = new Map(
    lines
      .filter((line) => (line.parentLineNo ?? null) === null)
      .map((dish) => [dish.id, heldLinesOwed(withExtras([dish], lines), discounts)]),
  );
  // A portion with nothing left on it stands apart, so a part pick never sends it alone.
  const heldKey = (line: TabLine) =>
    tabLinePortionKey(line, lines, [
      tabLineHeldDiscountIds(line, lines, discounts),
      compareDecimal(owedOn.get(line.id)!, decimal("0")) === 0,
    ]);
  const menus = new Set(setMenus?.setMenus.map(({ lineId }) => lineId));
  return withOwed(
    setMenuPayLines(lines, name, setMenus, heldKey).filter(({ lineId }) => !menus.has(lineId)),
  );

  function withOwed(rows: PayLine[]): PayLine[] {
    return rows.map((row) => {
      const owed = owedOn.get(row.lineId)!;
      return compareDecimal(owed, decimal(row.total)) === 0 ? row : { ...row, owed };
    });
  }
}

/** Refusals about the money already on a bill: after one, the party's bills and the shown bill's
 * payments are read again, so the screen shows what the bill now holds. */
const BILL_MONEY_REFUSALS = new Set([
  "bill.payments_received",
  "bill.received_exceeds_total",
  "bill.refund_in_progress",
  "order.payment_in_flight",
  "working_order.not_open",
]);

export function isBillMoneyRefusal(error: unknown): boolean {
  const code = (error as { code?: unknown } | undefined)?.code;
  return typeof code === "string" && BILL_MONEY_REFUSALS.has(code);
}

export function isPaymentsReceived(error: unknown): boolean {
  return (error as { code?: string } | undefined)?.code === "bill.payments_received";
}

// Until the first dish, the booking pays for the next order. Only Finish table
// treats the entire unused payment as money to give back.
export function finishBalance(balance: BillBalance): BillBalance {
  if (
    balance.status !== "open" ||
    balance.saleId ||
    balance.cancelled ||
    balance.total !== "0.00" ||
    balance.received === "0.00" ||
    balance.reserved !== "0.00" ||
    overpaidOf(balance) !== null
  )
    return balance;
  const shares = balance.payments.flatMap((payment) => {
    if (payment.method !== "booking_advance" || payment.state !== "received") return [];
    const amount = refundableOf(payment).applied;
    return amount === "0.00" ? [] : [{ paymentId: payment.id, amount }];
  });
  const maximum = shares.reduce((total, part) => moneyPlus(total, part.amount), "0.00");
  if (maximum !== balance.received) return balance;
  const offer = { maximum, available: true, reason: null, shares };
  return {
    ...balance,
    overpaid: maximum,
    refundDestinations: {
      keptTip: balance.refundDestinations?.keptTip ?? [],
      overpaid: [
        { ...offer, method: "cash" },
        { ...offer, method: "outside_waitron" },
      ],
    },
  };
}
