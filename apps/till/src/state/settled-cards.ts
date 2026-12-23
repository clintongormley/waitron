import type { TillApi } from "../api/client.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import { TABLE_REQUEST_LIMIT_MS } from "./draft-request.js";
import { noteCardOutcome, type CardOutcomeMark, type WindowCard } from "./presented-reader.js";
import { withinLimit } from "./write-answer.js";

type Marks = Map<string, CardOutcomeMark>;
type Answer = { payment: BillPaymentView; balance: BillBalance };
type Listed = Pick<BillPaymentView, "submissionId" | "state">;

const ENDED: ReadonlySet<string> = new Set(["received", "declined", "failed"]);

const hasEnded = (payments: readonly Listed[], submissionId: string | undefined) =>
  payments.some((sent) => sent.submissionId === submissionId && ENDED.has(sent.state));

/** Takes out of the marks each bill-payment window's card that the box lists, by its own id, as
 * received, declined or failed: a mark dropped sooner would let a guest be charged twice. Every bill
 * is looked at, because a card for chosen dishes is marked on the table's bill and listed on the
 * bill made for them. Pay's whole-bill card stays, for {@link settleCardMark} or
 * {@link settleFoundCards}. Answers whether a mark changed. */
export function settleWindowCards(marks: Marks, payments: readonly Listed[]): boolean {
  let changed = false;
  for (const [billId, mark] of [...marks]) {
    const { windowSubmissionId: id, windowCause: cause, earlierWindows = [], ...rest } = mark;
    if (id === undefined) continue;
    const cards: WindowCard[] = [{ id, cause }, ...earlierWindows];
    const [last, ...earlier] = cards.filter((card) => !hasEnded(payments, card.id));
    if (earlier.length + (last ? 1 : 0) === cards.length) continue;
    changed = true;
    if (last)
      marks.set(billId, {
        ...rest,
        windowSubmissionId: last.id,
        windowCause: last.cause,
        earlierWindows: earlier,
      });
    else if (rest.submissionId === undefined) marks.delete(billId);
    else marks.set(billId, { ...rest, fromWindow: undefined });
  }
  return changed;
}

/** {@link settleWindowCards} for the box's answer to a payment or a check. */
export const settleAnsweredCard = (marks: Marks, { payment, balance }: Answer) =>
  settleWindowCards(marks, [payment, ...balance.payments]);

/** The balance of a bill whose card is unanswered; undefined for any other bill, and when it could not
 * be read. */
export async function readMarkedBill(
  marks: ReadonlyMap<string, CardOutcomeMark>,
  api: Pick<TillApi, "getBillBalance">,
  billId: string,
  stop?: AbortSignal,
): Promise<BillBalance | undefined> {
  if (!marks.has(billId)) return undefined;
  return await withinLimit(
    (signal) => api.getBillBalance(billId, { signal }),
    TABLE_REQUEST_LIMIT_MS,
    stop,
  ).catch(() => undefined);
}

/** Takes in the box's answer to a check of one of the bill-payment window's cards on `billId`. */
export function noteCheckedCard(marks: Marks, billId: string, result: Answer | PayRefusal): void {
  if ("payment" in result) settleAnsweredCard(marks, result);
  const mark = marks.get(billId);
  if (!mark?.fromWindow) return;
  if ("payment" in result) {
    const { state, submissionId } = result.payment;
    if (state === "pending" && submissionId === mark.windowSubmissionId)
      marks.set(billId, { ...mark, windowCause: "pending" });
  } else if (result.code === "unread" && mark.windowCause === "reader")
    marks.set(billId, { ...mark, windowCause: undefined });
}

/** Settles Find a bill's cards from `balance`, for a bill whose amount was read after it: Pay's own
 * card may go too, as the amount shown already counts it, unless Pay is open and settling it. */
export function settleFoundCards(
  marks: Marks,
  api: Pick<TillApi, "dropWholeBill">,
  billId: string,
  { payments }: Pick<BillBalance, "payments">,
  payOpen: boolean,
): void {
  settleWindowCards(marks, payments);
  const submissionId = marks.get(billId)?.submissionId;
  if (submissionId === undefined || payOpen || !hasEnded(payments, submissionId)) return;
  api.dropWholeBill(billId, submissionId);
  noteCardOutcome(marks, billId, submissionId, false);
}
