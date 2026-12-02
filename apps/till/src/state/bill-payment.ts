import { billUnsentOf } from "./bill-unsent.js";
import { parseDecimalInput } from "@waitron/ui";
import {
  MONEY_SCALE,
  addDecimal,
  compareDecimal,
  divideDecimal,
  decimal,
  subtractDecimal,
  sumDecimals,
  toScale,
  type BillSetMenuState,
  type Decimal,
  type Dining,
} from "@waitron/shared";
import { isNetworkFailure, type TillApi } from "../api/client.js";
import type {
  OutsideCardDetails,
  AllocationPreview,
  BillBalance,
  BillPaymentAsk,
  BillPaymentRequest,
  BillPaymentView,
  BillRefundRequest,
  ShownInvoice,
  TillSaleResult,
} from "../api/payments-api.js";
import type { TabLine } from "../api/kitchen-api.js";
import type { BillEditExpected } from "../api/order-types.js";
import { NO_BOX_ANSWERING } from "../api/server-router.js";
import type { StringKey } from "../i18n/strings.js";
import { moreThanOneWholeUnit, tabLineGross } from "./adjust-target.js";
import { trimQuantity } from "../widgets/dish-format.js";
import type { PayLine, PayRefusal } from "../widgets/bill-pay-dialog.js";
import type { ItemsPart } from "./pay-for-items.js";
import { tabLinePortionKey } from "./portion-groups.js";
import { discountsOf } from "./discount-check-words.js";
import type { WholePayment } from "./till-app-types.js";
import { diag } from "../diagnostics.js";

export function sendWholePayment(
  api: TillApi,
  billId: string,
  payment: WholePayment,
  dining: () => Dining,
): Promise<TillSaleResult> {
  if (payment.closeZeroOnReader)
    return api.closeZeroBillOnReader(billId, {
      expectedEdit: payment.expectedEdit,
      dining: payment.dining ?? dining(),
      shownInvoice: payment.shownInvoice,
    });
  if (!payment.presented)
    return api.recordSale(
      [],
      payment.tender,
      billId,
      undefined,
      undefined,
      undefined,
      undefined,
      payment.expectedEdit,
      payment.dining ?? dining(),
      payment.shownInvoice,
    );
  return api.collectOrder(
    billId,
    payment.tender,
    undefined,
    payment.expectedEdit,
    payment.shownInvoice,
  );
}

export function printOwedReceipt(api: TillApi, billId: string): Promise<void> {
  return api.printReceipt(billId, { ifOwed: true }).catch((error: unknown) => {
    const code = (error as { code?: unknown } | null | undefined)?.code;
    diag.record(
      "warn",
      "receipt.owed_request_failed",
      typeof code === "string"
        ? { code }
        : { errorType: error instanceof Error ? error.name : "Unknown" },
    );
  });
}

/** What the operator chose to pay. A pick with no `units` is the whole line. An equal share names
 * only how many people are still to pay: the server works out the share and the preview shows it. */
export type PayChoice =
  | { kind: "whole" }
  | { kind: "items"; picks: { lineNo: number; lineId: string; units?: number }[] }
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

/** The most whole digits a typed amount takes. */
export const TYPED_WHOLE_DIGITS = 9;
const TYPED_AMOUNT = new RegExp(`^\\d{1,${TYPED_WHOLE_DIGITS}}(\\.\\d{1,2})?$`);

export function typedAmount(value: string): string | null {
  const typed = parseDecimalInput(value);
  return typed !== null && TYPED_AMOUNT.test(typed) ? typed.replace(/^0+(?=\d)/, "") : null;
}

/** A typed amount at the money scale, so two spellings of one amount compare equal; null when it
 * is not an amount. */
export function typedMoney(value: string): Decimal | null {
  const amount = typedAmount(value);
  return amount === null ? null : toScale(decimal(amount), MONEY_SCALE);
}

/** Two amounts added, at the money scale. */
export function moneyPlus(a: string, b: string): Decimal {
  return toScale(addDecimal(decimal(a), decimal(b)), MONEY_SCALE);
}

/** How it is paid. `addedTip` is, for cash, the part of the change left as a tip and, for a card,
 * what is charged above what is due. */
export type PayMethod =
  { method: "cash"; tendered: string; addedTip?: string } | { method: "card"; addedTip?: string };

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
  if (pay.addedTip !== undefined) ask.addedTip = pay.addedTip;
  return ask;
}

/** How a card is charged: on a terminal the till does not drive, or on a reader. */
export type CardEntry =
  | ({ entry: "manual"; externalRef?: string } & OutsideCardDetails)
  | {
      entry: "reader";
      readerId?: string;
      simulationOutcome?: "captured" | "declined" | "attempting";
    };

/** A payment as confirmed, before it has a submission id; `items` when it goes to Pay for items. */
/** `shownInvoice` is named at the press, by the sender, as Pay drew it. */
export type Confirmation = Omit<BillPaymentRequest, "submissionId" | "shownInvoice"> & {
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

export function paymentNotRecorded(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  return (
    code === "draft.out_of_date" ||
    code === "draft.taken_over" ||
    code === "bill.unsent_dishes" ||
    code === "bill.allocation_changed" ||
    code === "party.out_of_date" ||
    code === "invoice.choice_changed"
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
  if ("billId" in sent && paymentNotRecorded(error)) return null;
  return isNetworkFailure(error) ||
    ("billId" in sent
      ? billPaymentUnconfirmed(error, earlierUnanswered)
      : earlierUnanswered && refusedBeforeRoute(error))
    ? { ...sent, unconfirmed: true }
    : sent;
}

function billPaymentUnconfirmed(error: unknown, earlierUnanswered: boolean): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if ((typeof code === "string" && FRESH_ID_AFTER.has(code)) || paymentNotRecorded(error))
    return false;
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
  field?: string;
  recoveryUrl?: string;
  invoiceNumber?: string;
}

/** The longest reason a refund or an unpaid departure is sent with. */
export const REASON_MAX = 500;

/** The box found the cash handed over, or the tip left from it, too little for the payment. */
export function cashShort(refusal: PayRefusal | null | undefined): boolean {
  return (
    refusal?.code === "management.request_invalid" &&
    (refusal.field === "tendered" || refusal.field === "addedTip")
  );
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
    chargeable?: unknown;
    permission?: unknown;
    action?: unknown;
    clockAt?: unknown;
    offsetMinutes?: unknown;
    reason?: unknown;
    recoveryUrl?: unknown;
    invoiceNumber?: unknown;
    finalMoneyLeft?: unknown;
    finalNotFullyPaid?: unknown;
    reopenBill?: unknown;
    moneyLeft?: unknown;
    advanceInvoiceNumbers?: unknown;
    advances?: unknown;
    dishName?: unknown;
    dishNames?: unknown;
  };
  const unsent = billUnsentOf(error);
  const discounts = discountsOf(error);
  return {
    code: typeof refused.code === "string" ? refused.code : "server.internal",
    ...(unsent === undefined ? {} : { unsent }),
    ...(typeof refused.field === "string" ? { field: refused.field } : {}),
    ...(typeof refused.chargeable === "string" ? { chargeable: refused.chargeable } : {}),
    ...(typeof refused.permission === "string" ? { permission: refused.permission } : {}),
    ...(typeof refused.action === "string" ? { action: refused.action } : {}),
    ...(typeof refused.clockAt === "string" ? { clockAt: refused.clockAt } : {}),
    ...(typeof refused.offsetMinutes === "number" ? { offsetMinutes: refused.offsetMinutes } : {}),
    ...(typeof refused.reason === "string" ? { reason: refused.reason } : {}),
    ...(typeof refused.recoveryUrl === "string" ? { recoveryUrl: refused.recoveryUrl } : {}),
    ...(typeof refused.invoiceNumber === "string" ? { invoiceNumber: refused.invoiceNumber } : {}),
    ...(typeof refused.finalMoneyLeft === "string"
      ? { finalMoneyLeft: refused.finalMoneyLeft }
      : {}),
    ...(refused.finalNotFullyPaid === true ? { finalNotFullyPaid: true as const } : {}),
    ...(refused.reopenBill === true ? { reopenBill: true as const } : {}),
    ...(typeof refused.moneyLeft === "string" ? { moneyLeft: refused.moneyLeft } : {}),
    ...(Array.isArray(refused.advanceInvoiceNumbers)
      ? {
          advanceInvoiceNumbers: refused.advanceInvoiceNumbers.filter(
            (number): number is string => typeof number === "string",
          ),
        }
      : {}),
    ...(typeof refused.advances === "string" ? { advances: refused.advances } : {}),
    ...(typeof refused.dishName === "string" ? { dishName: refused.dishName } : {}),
    ...(Array.isArray(refused.dishNames)
      ? {
          dishNames: refused.dishNames.filter((name): name is string => typeof name === "string"),
        }
      : {}),
    ...(discounts === null ? {} : { discounts }),
  };
}

export function isPaymentInFlight(error: unknown): boolean {
  return (error as { code?: unknown } | undefined)?.code === "order.payment_in_flight";
}

export function isTakePaymentRefusal(error: unknown): boolean {
  const refused = error as { code?: unknown; permission?: unknown } | undefined;
  return refused?.code === "authorization.not_permitted" && refused.permission === "payment.take";
}

/** A refund as confirmed: without its submission id, and without the approver's PIN, which is
 * never kept. */
export type RefundAsk = Omit<BillRefundRequest, "submissionId" | "override">;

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

/** What is left to give back of a payment: what it took less its completed refunds, or, for one
 * that paid an advance, what the server says is left of it less what plain refunds gave back. */
export function refundableOf(payment: BillPaymentView): { applied: string; tip: string } {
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

/** A refund is offered of a received payment of an open, sent or presented bill with something
 * left to give back, while none of its refunds is still waiting for the card provider. The balance
 * does not say whether a sent bill's invoice is issued; the server refuses that refund. */
export function refundOffered(payment: BillPaymentView, status: BillBalance["status"]): boolean {
  if ((status !== "open" && status !== "placed") || payment.state !== "received") return false;
  if (payment.refunds.some((refund) => refund.state === "pending")) return false;
  const left = refundableOf(payment);
  return compareDecimal(moneyPlus(left.applied, left.tip), decimal("0")) > 0;
}

export type RefundChoice = "excess" | { advanceAmount: string };

export function refundPaymentOffered(
  payment: BillPaymentView,
  balance: BillBalance,
  choice?: RefundChoice,
): boolean {
  if (typeof choice === "object" && !payment.hasTicket) return false;
  if (choice === "excess" && balance.dayClosed && payment.hasTicket) return false;
  return refundOffered(payment, balance.status);
}

/** The bill's dishes as an item payment offers them, each with its extras, which are paid with it.
 * A dish is paid a unit at a time only when its unit has no decimal places, it has several, and it
 * has no extras.
 * A set-menu dish whose amount, extras included, is 0.00 is left out (owner, 2026-11-21); its set
 * menu is listed as a line of its own. */
export function payLines(
  lines: readonly TabLine[],
  name: (line: TabLine) => string,
  setMenus: BillSetMenuState | undefined,
): PayLine[] {
  const inSetMenu = new Set(setMenus?.dishes.map(({ lineId }) => lineId));
  return lines
    .filter((line) => (line.parentLineNo ?? null) === null)
    .flatMap((line) => {
      const extras = lines.filter((row) => row.parentLineNo === line.lineNo);
      const total = toScale(sumDecimals([line, ...extras].map(tabLineGross)), MONEY_SCALE);
      if (inSetMenu.has(line.id) && compareDecimal(decimal(total), decimal("0")) === 0) return [];
      const portionKey = tabLinePortionKey(line, lines);
      return {
        lineNo: line.lineNo,
        lineId: line.id,
        name: name(line),
        quantity: trimQuantity(line.quantity),
        total,
        ...(portionKey === null ? {} : { portionKey }),
        unitTotal:
          extras.length === 0 && moreThanOneWholeUnit(line)
            ? divideDecimal(total, decimal(line.quantity), MONEY_SCALE)
            : null,
      };
    });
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
