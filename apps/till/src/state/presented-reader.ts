import { wholeBillSendUnanswered, type TillApi } from "../api/client.js";
import type {
  BillBalance,
  BillPaymentView,
  PayOutcome,
  TillSaleResult,
} from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { PRESENTED_CARD_REFUSALS } from "../till-app-helpers.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import { recoveryRefusalOf } from "../widgets/recovery-refusal.js";
import {
  CHARGED_NOT_RECORDED,
  isPaymentInFlight,
  isPaymentsReceived,
  isRecordedLater,
  refusedBeforeRoute,
} from "./bill-payment.js";
import type { CounterError } from "./counter-error.js";
import { isInvoiceChanged } from "./held-invoice.js";
import { isReaderRefusal, wholeTabErrorOf } from "./sale-refusals.js";

export type ReaderAnswer = PayOutcome & { noPaymentTaken?: true };

/**
 * What is left to do once Pay's reader card is answered: show the paid bill; show the bill read
 * again after a payment for less than it owed (`slipPaymentId` when Waitron prints its slip); read
 * the bill again after an answer saying it changed at the box (`uncharged` when the card just sent
 * was refused for that and so never charged); or say the device no longer holds the reader. Null
 * when Pay already shows the answer, or was left.
 */
export type ReaderEnd =
  | { end: "paid"; ticket: TillSaleResult }
  | { end: "partial"; balance: BillBalance; slipPaymentId?: string }
  | { end: "reread"; uncharged?: true }
  | { end: "reader_lost" }
  | null;

/** What left a card's outcome unknown: the box answered that the reader had not, the box gave no
 * usable answer itself, the box answered only that the payment is still `pending`, or it answered
 * that the card was charged and not recorded: `recorded_later` when it records the card itself once
 * its disk or clock is right, else `charged`. */
type Unanswered = "reader" | "box" | "pending" | "recorded_later" | "charged";
/** The causes a mark keeps, `pending` for a charged card too; with none, the box gave no usable
 * answer. */
type Cause = Extract<Unanswered, "reader" | "pending">;

function unansweredBy(error: unknown): Unanswered {
  if ((error as { code?: unknown } | null)?.code !== CHARGED_NOT_RECORDED) return "box";
  return isRecordedLater(error) ? "recorded_later" : "charged";
}

/** The cause the bill-payment window's unanswered card keeps when the box refuses it. */
export const refusedCause = (error: unknown): Cause | undefined =>
  unansweredBy(error) === "box" ? undefined : "pending";

export interface PresentedReaderHost {
  /** Still on the Pay that sent the card, for its bill. */
  here(): boolean;
  /** Notes how the send ended, answering whether its outcome is unknown. */
  sendEnded(billId: string, error?: unknown): boolean;
  /** The outcome of the card sent under `submissionId` is unknown for `unanswered`, or known
   * (`false`). */
  cardOutcome(
    billId: string,
    submissionId: string | undefined,
    unanswered: Unanswered | false,
  ): void;
  copiedRefused(error: unknown, billId: string): boolean;
  closePay(): void;
  showRefusal(refusal: PayRefusal | null): void;
  refuse(error: CounterError): void;
  setCaptureWarning(warning: NonNullable<PayOutcome["captureWarning"]> | null): void;
}

/** A card from the bill-payment window with no answer, and what the box last said of it. */
interface WindowCard {
  submissionId: string;
  /** It went to the reader; otherwise it was keyed by hand. */
  reader: boolean;
  cause?: Cause;
  /** The box has listed it among the bill's payments, so it holds the card's amount until the card
   * ends. Never taken back: a balance that does not list it may be an older one. */
  listed?: true;
}

/** A bill's cards with no known outcome: Pay's under `submissionId`, with what the box last said of
 * it, and the bill-payment window's, the last sent at the end. */
export interface CardOutcomeMark {
  submissionId?: string;
  cause?: Cause;
  /** The box answered Pay's Check again without settling the payment. */
  checkedAgain?: true;
  /** What the box last said of a charge: it records Pay's card once its disk or clock is right. */
  recordedLater?: true;
  window?: readonly WindowCard[];
}

/** Sets the bill's mark, or clears it when it holds no card. */
export function setMark(
  marks: Map<string, CardOutcomeMark>,
  billId: string,
  { window = [], ...pay }: CardOutcomeMark,
): void {
  if (window.length > 0) marks.set(billId, { ...pay, window });
  else if (pay.submissionId !== undefined) marks.set(billId, pay);
  else marks.delete(billId);
}

/** Whether a reader card on the bill, from Pay or the bill-payment window, has no answer, which
 * greys out Cash and Other card machine on `screen`, so a card that may have been charged is not
 * paid again another way. A card keyed by hand never does. In the window, nor does one of its own
 * that the box has listed: the box holds its amount, so other guests may pay the rest any way
 * (2026-09-26-bill-payments-design.md); Pay stays limited. */
export function readerUnansweredOn(
  mark: CardOutcomeMark | undefined,
  screen: "pay" | "window",
): boolean {
  if (mark?.submissionId !== undefined) return true;
  return (mark?.window ?? []).some((card) => card.reader && (screen === "pay" || !card.listed));
}

const othersIn = (mark: CardOutcomeMark | undefined, submissionId: string) =>
  (mark?.window ?? []).filter((card) => card.submissionId !== submissionId);

export function markWindowCard(
  marks: Map<string, CardOutcomeMark>,
  billId: string,
  card: WindowCard,
): void {
  const mark = marks.get(billId);
  const before = mark?.window?.find((sent) => sent.submissionId === card.submissionId);
  const marked = before?.listed ? { ...card, listed: before.listed } : card;
  setMark(marks, billId, { ...mark, window: [...othersIn(mark, card.submissionId), marked] });
}

/** Takes the bill-payment window's card out of the mark, answering whether the mark held it. */
export function dropWindowCard(
  marks: Map<string, CardOutcomeMark>,
  billId: string,
  submissionId: string,
): boolean {
  const mark = marks.get(billId);
  const window = othersIn(mark, submissionId);
  if (window.length === (mark?.window ?? []).length) return false;
  setMark(marks, billId, { ...mark, window });
  return true;
}

/** What Find a bill's window says of a marked bill: of Pay's card if unanswered, else of the last one
 * the bill-payment window sent. */
export function unansweredCard(mark: CardOutcomeMark): StringKey {
  const cause = (mark.submissionId === undefined ? mark.window?.at(-1) : mark)?.cause;
  if (cause === "pending") return "deferred_close.payment_unconfirmed";
  return cause === "reader" ? "find_bill.reader_unanswered" : "sale.unconfirmed";
}

/** Notes the outcome of Pay's card, known or not. Pay sends a new submission only after the box lists
 * no payment pending on the bill (`TillApi.pay`), so a note about any submission but the one Pay
 * marked, answered or not, ends every earlier card.
 * `pending` with no `submissionId`: the box refused a new one because a payment is pending, which is
 * said of the card Pay marked, if any. */
export function noteCardOutcome(
  marks: Map<string, CardOutcomeMark>,
  billId: string,
  submissionId: string | undefined,
  unanswered: Unanswered | false,
): void {
  const mark = marks.get(billId);
  if (unanswered === "pending" && submissionId === undefined) {
    if (mark?.submissionId === undefined) return;
    submissionId = mark.submissionId;
  }
  const resent = submissionId !== undefined && mark?.submissionId === submissionId;
  const window = resent ? mark?.window : undefined;
  if (!unanswered) return setMark(marks, billId, { window });
  const unsettled = unanswered === "pending" || unanswered === "charged";
  const later =
    unanswered === "recorded_later" || (resent && mark?.recordedLater && unanswered !== "charged");
  setMark(marks, billId, {
    submissionId,
    cause: unanswered === "box" ? undefined : unanswered === "reader" ? "reader" : "pending",
    ...(resent && (mark?.checkedAgain || unsettled) ? { checkedAgain: true } : {}),
    ...(later ? { recordedLater: true } : {}),
    window,
  });
}

/** Pay over a bill, or Find a bill's window on one, as {@link settleCardMark} needs it. */
export interface MarkedPay {
  /** The same one is open and sending nothing. */
  idle(): boolean;
  /** Brings it to what the box now says the bill owes, or closes it; false when it could not. */
  reread(balance: BillBalance): Promise<boolean>;
  redraw(): void;
}

type ListedPayment = Pick<BillPaymentView, "submissionId" | "state">;

/** The mark's cards that the box's `payments` list as ended. */
function endedIn(mark: CardOutcomeMark | undefined, payments: readonly ListedPayment[]): string[] {
  const cards = [mark?.submissionId, ...(mark?.window ?? []).map((card) => card.submissionId)];
  return payments
    .filter((sent) => sent.state !== "pending" && cards.includes(sent.submissionId))
    .map((sent) => sent.submissionId);
}

/** Takes what the box's `payments` say of `billId`'s cards into its mark, answering whether it
 * changed. A card they list as ended goes, and the client then sends a new card on the bill, not
 * Pay's ended one again; any other of the window's cards that they list is marked `listed`. */
export function noteListedPayments(
  marks: Map<string, CardOutcomeMark>,
  api: Pick<TillApi, "dropWholeBill">,
  billId: string,
  payments: readonly ListedPayment[],
): boolean {
  const ended = endedIn(marks.get(billId), payments);
  for (const submissionId of ended) {
    if (marks.get(billId)?.submissionId === submissionId) {
      api.dropWholeBill(billId, submissionId);
      noteCardOutcome(marks, billId, submissionId, false);
    } else dropWindowCard(marks, billId, submissionId);
  }
  const ids = new Set(payments.map((sent) => sent.submissionId));
  const isNew = (card: WindowCard) => !card.listed && ids.has(card.submissionId);
  const mark = marks.get(billId);
  if (!mark?.window?.some(isNew)) return ended.length > 0;
  const window = mark.window.map((card) =>
    isNew(card) ? { ...card, listed: true as const } : card,
  );
  setMark(marks, billId, { ...mark, window });
  return true;
}

/** When Pay or Find a bill's window opens on a marked bill, takes out of the mark each unconfirmed
 * card the box has ended; every way comes back once none is left. The box can record or fail one by
 * itself, or a manager can record its outcome in the dashboard. The card, or another device since,
 * may have changed what the bill owes, so what is open takes that in first. With no answer the mark
 * stays. */
export async function settleCardMark(
  marks: Map<string, CardOutcomeMark>,
  api: Pick<TillApi, "getBillBalance" | "dropWholeBill">,
  billId: string,
  pay: MarkedPay,
): Promise<void> {
  if (!marks.has(billId)) return;
  const balance = await api.getBillBalance(billId).catch(() => undefined);
  if (balance === undefined) return;
  const { payments } = balance;
  const pending = payments.filter((sent) => sent.state === "pending");
  noteListedPayments(marks, api, billId, pending);
  const ended = endedIn(marks.get(billId), payments).length > 0;
  if (!ended || !pay.idle() || !(await pay.reread(balance))) return;
  if (noteListedPayments(marks, api, billId, payments)) pay.redraw();
}

/** Pay's reader card for `billId`, sent by `send` for `owed`, the amount Pay showed, and answered on
 * Pay, for the table's bill and a bill found in Find a bill alike. */
export async function answerReader(
  host: PresentedReaderHost,
  { billId, owed }: { billId: string; owed: string },
  readerMakesSlip: boolean,
  send: (onSubmission: (submissionId: string) => void) => Promise<ReaderAnswer>,
): Promise<ReaderEnd> {
  let submissionId: string | undefined;
  let unknown = false;
  let marked = false;
  try {
    const out = await send((id) => (submissionId = id)).then(
      (answer) => {
        host.sendEnded(billId);
        host.cardOutcome(
          billId,
          submissionId,
          answer.outcome === "timeout" && (answer.pending ? "pending" : "reader"),
        );
        return answer;
      },
      (error: unknown) => {
        unknown = host.sendEnded(billId, error);
        marked =
          wholeBillSendUnanswered(error) &&
          !refusedBeforeRoute(error) &&
          submissionId !== undefined;
        if (marked) host.cardOutcome(billId, submissionId, unansweredBy(error));
        else if (isPaymentInFlight(error)) host.cardOutcome(billId, undefined, "pending");
        throw error;
      },
    );
    if (!host.here()) return null;
    if (out.outcome === "partial") {
      host.closePay();
      const slip = readerMakesSlip ? undefined : out.slipPaymentId;
      return {
        end: "partial",
        balance: out.balance,
        ...(slip === undefined ? {} : { slipPaymentId: slip }),
      };
    }
    host.setCaptureWarning(out.captureWarning ?? null);
    if (out.outcome === "captured") {
      host.closePay();
      return { end: "paid", ticket: out.ticket };
    }
    const owedWas = "owedChanged" in out ? { owedWas: owed } : undefined;
    host.showRefusal(
      out.noPaymentTaken
        ? { code: "payment_failed", text: t("bill_pay.no_payment_taken"), ...owedWas }
        : // Pay with no refusal says, of a card still unresolved, only that it could not be confirmed.
          out.outcome === "timeout" && out.pending
          ? null
          : { code: PRESENTED_CARD_REFUSALS[out.outcome], ...owedWas },
    );
    return owedWas === undefined ? null : { end: "reread" };
  } catch (error) {
    if (!host.here()) return null;
    if (host.copiedRefused(error, billId)) {
      host.closePay();
      return null;
    }
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "reader.not_held") return { end: "reader_lost" };
    const changed = code === "bill.allocation_changed";
    const charged = unansweredBy(error) === "charged" && recoveryRefusalOf(error) === undefined;
    const said = wholeTabErrorOf(error, { manualCard: false });
    host.refuse(
      isReaderRefusal(error)
        ? "card_reader.not_set_up"
        : unknown || (marked && said === "sale.error")
          ? "sale.unconfirmed"
          : charged
            ? "bill_pay.charged_not_recorded"
            : changed
              ? { code }
              : said,
    );
    if (changed && !unknown) return { end: "reread", uncharged: true };
    return changed || isInvoiceChanged(error) || isPaymentsReceived(error)
      ? { end: "reread" }
      : null;
  }
}
