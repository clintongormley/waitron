import type { TillApi } from "../api/client.js";
import type { BillBalance, BillPaymentView } from "../api/payments-api.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import { keepWindowCards, noteCardOutcome, type CardOutcomeMark } from "./presented-reader.js";
import { TABLE_REQUEST_LIMIT_MS } from "./draft-request.js";
import { withinLimit } from "./write-answer.js";

type Marks = Map<string, CardOutcomeMark>;
type Answer = { payment: BillPaymentView; balance: BillBalance };
type BalanceApi = Pick<TillApi, "getBillBalance">;
type Listed = Pick<BillPaymentView, "submissionId" | "state">;

/** How long Find a bill waits for the reads that settle a bill's cards before showing the bill. */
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

/** Reads, side by side, the marked bill `billId` and each bill the box said holds one of its window's
 * cards, but for those in `covered`. A bill not read within `ms` answers undefined. */
function readMarkedBills(
  marks: ReadonlyMap<string, CardOutcomeMark>,
  api: BalanceApi,
  billId: string,
  ms: number,
  { covered = [], stop }: { covered?: readonly (string | undefined)[]; stop?: AbortSignal } = {},
): Promise<BillBalance | undefined>[] {
  const mark = marks.get(billId);
  if (!mark) return [];
  const bills = new Set([billId, ...(mark.windowCards ?? []).map((card) => card.billId ?? billId)]);
  return [...bills]
    .filter((id) => !covered.includes(id))
    .map((id) =>
      withinLimit((signal) => api.getBillBalance(id, { signal }), ms, stop).catch(() => undefined),
    );
}

/** Settles the window's cards marked on `billId`, each bill's as soon as it is read, leaving the bills
 * in `covered` to another read of the caller's. Nothing waits for these reads, so each may take
 * {@link TABLE_REQUEST_LIMIT_MS}; a bill not read by then keeps its cards. Each read answers for
 * itself whether a mark changed, so a slow one does not hold up what another settled. */
export function readWindowCards(
  marks: Marks,
  api: BalanceApi,
  billId: string,
  covered: readonly (string | undefined)[],
): Promise<boolean>[] {
  if (!marks.get(billId)?.windowCards) return [];
  return readMarkedBills(marks, api, billId, TABLE_REQUEST_LIMIT_MS, { covered }).map(
    async (read) => {
      const balance = await read;
      return balance !== undefined && settleWindowCards(marks, balance.payments);
    },
  );
}

/** What the box says of a marked bill's cards before Find a bill shows the bill, for
 * {@link settleFoundCards} to settle: the bill's own balance, undefined when it was not read, and the
 * payments of every bill read within {@link MARKED_BILL_LIMIT_MS}. */
export async function readFoundCards(
  marks: ReadonlyMap<string, CardOutcomeMark>,
  api: BalanceApi,
  billId: string,
  stop?: AbortSignal,
): Promise<{ balance?: BillBalance; payments: BillPaymentView[] }> {
  const read = await Promise.all(
    readMarkedBills(marks, api, billId, MARKED_BILL_LIMIT_MS, { stop }),
  );
  return { balance: read[0], payments: read.flatMap((each) => each?.payments ?? []) };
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

/** Settles Find a bill's cards from `payments`, for a bill whose amount was read after them: Pay's own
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
