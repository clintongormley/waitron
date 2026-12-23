import type { TillApi } from "../api/client.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import { keepWindowCards, noteCardOutcome, type CardOutcomeMark } from "./presented-reader.js";
import { withinLimit } from "./write-answer.js";

type Marks = Map<string, CardOutcomeMark>;
type Answer = { payment: BillPaymentView; balance: BillBalance };
type BalanceApi = Pick<TillApi, "getBillBalance">;
type Listed = Pick<BillPaymentView, "submissionId" | "state">;

/** How long a read made only to settle a card's mark may hold up the bill it is made for. */
const MARKED_BILL_LIMIT_MS = 3_000;

const ENDED: ReadonlySet<string> = new Set(["received", "declined", "failed"]);

const hasEnded = (payments: readonly Listed[], submissionId: string | undefined) =>
  payments.some((sent) => sent.submissionId === submissionId && ENDED.has(sent.state));

/** Takes out of the marks each bill-payment window's card that the box lists, by its own id, as
 * received, declined or failed: a mark dropped sooner could let a guest be charged twice. Every bill
 * is looked at, because a card for chosen dishes is marked on the table's bill and listed on the
 * bill made for them. Pay's whole-bill card stays, for {@link settleCardMark} or
 * {@link settleFoundCards}. Answers whether a mark changed. */
export function settleWindowCards(marks: Marks, payments: readonly Listed[]): boolean {
  let changed = false;
  for (const [billId, mark] of [...marks]) {
    const left = keepWindowCards(mark, (card) => !hasEnded(payments, card.id));
    if (left === mark) continue;
    changed = true;
    if (left) marks.set(billId, left);
    else marks.delete(billId);
  }
  return changed;
}

/** {@link settleWindowCards} for the box's answer to a payment or a check. */
export const settleAnsweredCard = (marks: Marks, { payment, balance }: Answer) =>
  settleWindowCards(marks, [payment, ...balance.payments]);

const readBalance = (api: BalanceApi, billId: string, stop?: AbortSignal) =>
  withinLimit((signal) => api.getBillBalance(billId, { signal }), MARKED_BILL_LIMIT_MS, stop).catch(
    () => undefined,
  );

/** Settles the window's cards marked on `billId` from the balance of that bill and of each bill the
 * box said holds one, but for the bills in `covered`, which the caller leaves to another read. A bill
 * not read within {@link MARKED_BILL_LIMIT_MS} keeps its cards. Answers whether a mark changed. */
export async function readWindowCards(
  marks: Marks,
  api: BalanceApi,
  billId: string,
  covered: readonly (string | undefined)[],
): Promise<boolean> {
  const cards = marks.get(billId)?.windowCards ?? [];
  const bills = new Set(cards.flatMap((card) => [billId, card.billId ?? billId]));
  const settled = await Promise.all(
    [...bills].map(async (id) => {
      if (covered.includes(id)) return false;
      const balance = await readBalance(api, id);
      return balance !== undefined && settleWindowCards(marks, balance.payments);
    }),
  );
  return settled.includes(true);
}

/** The balance of a bill whose card is unanswered; undefined for any other bill, and when it could not
 * be read within {@link MARKED_BILL_LIMIT_MS}. */
export async function readMarkedBill(
  marks: ReadonlyMap<string, CardOutcomeMark>,
  api: BalanceApi,
  billId: string,
  stop?: AbortSignal,
): Promise<BillBalance | undefined> {
  return marks.has(billId) ? await readBalance(api, billId, stop) : undefined;
}

/** Takes in the box's answer to a check of one of the bill-payment window's cards on `billId`. */
export function noteCheckedCard(marks: Marks, billId: string, result: Answer | PayRefusal): void {
  if ("payment" in result) settleAnsweredCard(marks, result);
  const mark = marks.get(billId);
  const [last, ...earlier] = mark?.windowCards ?? [];
  if (!last) return;
  const say = (cause?: "pending") =>
    marks.set(billId, { ...mark, windowCards: [{ ...last, cause }, ...earlier] });
  if ("payment" in result) {
    const { state, submissionId } = result.payment;
    if (state === "pending" && submissionId === last.id) say("pending");
  } else if (result.code === "unread" && last.cause === "reader") say();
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
