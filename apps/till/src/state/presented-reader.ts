import { wholeBillSendUnanswered, type TillApi } from "../api/client.js";
import type { BillBalance, PayOutcome, TillSaleResult } from "../api/payments-api.js";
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
  | { end: "paid"; ticket: TillSaleResult; warning?: PayOutcome["captureWarning"] }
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

export interface WindowCard {
  id: string;
  cause?: Cause;
  /** The bill the box said holds the card: for chosen dishes, the bill made for them. */
  billId?: string;
}

/** A bill whose card outcome is unknown: Pay's card under `submissionId`, the bill-payment
 * window's cards, or both; each with what the box last said of it. */
export interface CardOutcomeMark {
  submissionId?: string;
  cause?: Cause;
  /** The box answered Pay's Check again without settling the payment. */
  checkedAgain?: true;
  /** What the box last said of a charge: it records Pay's card once its disk or clock is right. */
  recordedLater?: true;
  /** The window's unanswered cards, the last sent first; never empty. */
  windowCards?: readonly WindowCard[];
}

export function missingCharge(checking: boolean, code: unknown, pending?: PayRefusal) {
  return checking && code === "not_received" && pending?.code !== CHARGED_NOT_RECORDED;
}

/** `mark` with only the window's cards `keep` accepts: itself when that is all of them, undefined
 * once it holds no card, Pay's included. */
export function keepWindowCards(
  mark: CardOutcomeMark,
  keep: (card: WindowCard) => boolean,
): CardOutcomeMark | undefined {
  const { windowCards = [], ...rest } = mark;
  const kept = windowCards.filter(keep);
  if (kept.length === windowCards.length) return mark;
  if (kept.length > 0) return { ...rest, windowCards: kept };
  return rest.submissionId === undefined ? undefined : rest;
}

/** `mark` with the window's card `id` as the last sent. `held` is the balance the box answered with;
 * without one, the bill it named before is kept. */
export function markWindow(
  mark: CardOutcomeMark = {},
  id: string,
  cause?: Cause,
  held?: Pick<BillBalance, "workingOrderId">,
): CardOutcomeMark {
  const before = mark.windowCards?.find((card) => card.id === id);
  const others = keepWindowCards(mark, (card) => card.id !== id);
  const card = { id, cause, billId: held?.workingOrderId ?? before?.billId };
  return { ...others, windowCards: [card, ...(others?.windowCards ?? [])] };
}

export function clearMissing(
  marks: Map<string, CardOutcomeMark>,
  id: string,
  submissionId: string,
) {
  const mark = marks.get(id);
  if (mark?.windowCards?.[0]?.id !== submissionId) return;
  const left = keepWindowCards(mark, (card) => card.id !== submissionId);
  // A printed bill reopened by Pay for items shares its mark with the bill it became.
  for (const [billId, each] of marks) {
    if (each !== mark) continue;
    if (left) marks.set(billId, left);
    else marks.delete(billId);
  }
}

/** What Find a bill's window says of a marked bill. When both cards are unanswered, Pay's decides. */
export function unansweredCard(mark: CardOutcomeMark): StringKey {
  const cause = mark.submissionId === undefined ? mark.windowCards?.[0]?.cause : mark.cause;
  if (cause === "pending") return "deferred_close.payment_unconfirmed";
  return cause === "reader" ? "find_bill.reader_unanswered" : "sale.unconfirmed";
}

/** Pay sends a new submission only after the box shows no payment pending on the bill and still
 * owing what Pay showed (`TillApi.pay`'s `owed`), so any answer on Pay clears Pay's part of the
 * mark; the bill-payment window's part (`windowCards`) is left. `pending` with no `submissionId`: the
 * box refused a new one because a payment is pending, which is said of the card Pay marked, if any. */
export function noteCardOutcome(
  marks: Map<string, CardOutcomeMark>,
  billId: string,
  submissionId: string | undefined,
  unanswered: Unanswered | false,
): void {
  const { checkedAgain, recordedLater, ...mark } = marks.get(billId) ?? {};
  if (unanswered === "pending" && submissionId === undefined) {
    if (mark.submissionId === undefined) return;
    submissionId = mark.submissionId;
  }
  const resent = submissionId !== undefined && mark.submissionId === submissionId;
  if (unanswered) {
    const unsettled = unanswered === "pending" || unanswered === "charged";
    const later =
      unanswered === "recorded_later" || (resent && recordedLater && unanswered !== "charged");
    marks.set(billId, {
      ...mark,
      submissionId,
      cause: unanswered === "box" ? undefined : unanswered === "reader" ? "reader" : "pending",
      ...(resent && (checkedAgain || unsettled) ? { checkedAgain: true } : {}),
      ...(later ? { recordedLater: true } : {}),
    });
  } else if (mark.submissionId === undefined) return;
  else if (mark.windowCards)
    marks.set(billId, { ...mark, submissionId: undefined, cause: undefined });
  else marks.delete(billId);
}

/** Pay over a bill, as {@link settleCardMark} needs it. */
export interface MarkedPay {
  /** The same Pay is open and sending nothing. */
  idle(): boolean;
  /** Brings Pay to what the box now says the bill owes, or closes it; false when it could not. */
  reread(balance: BillBalance): Promise<boolean>;
  redraw(): void;
}

/** When Pay opens, gives back every way to pay if the box has ended or released Pay's unconfirmed card: it can
 * record or fail one by itself, or a manager can record its outcome in the dashboard. The card, or
 * another device since, may have changed what the bill owes, so Pay takes that in first. With no
 * answer the mark stays, and Check again still asks the box. */
export async function settleCardMark(
  marks: Map<string, CardOutcomeMark>,
  api: Pick<TillApi, "getBillBalance" | "dropWholeBill">,
  billId: string,
  pay: MarkedPay,
): Promise<void> {
  const submissionId = marks.get(billId)?.submissionId;
  if (submissionId === undefined) return;
  const balance = await api.getBillBalance(billId).catch(() => undefined);
  const payment = balance?.payments.find((sent) => sent.submissionId === submissionId);
  if (!balance || !payment || (payment.state === "pending" && payment.readerChoice !== "replace"))
    return;
  if (!pay.idle() || marks.get(billId)?.submissionId !== submissionId) return;
  if (!(await pay.reread(balance))) return;
  if (marks.get(billId)?.submissionId !== submissionId) return;
  api.dropWholeBill(billId, submissionId);
  noteCardOutcome(marks, billId, submissionId, false);
  pay.redraw();
}

/** Pay's reader card for `billId`, sent by `send` for `owed`, the amount Pay showed, and answered on
 * Pay, for the table's bill and a bill found in Find a bill alike. */
export async function answerReader(
  host: PresentedReaderHost,
  { billId, owed }: { billId: string; owed: string },
  readerMakesSlip: boolean,
  send: (onSubmission: (submissionId: string) => void) => Promise<ReaderAnswer | null>,
): Promise<ReaderEnd> {
  let submissionId: string | undefined;
  let unknown = false;
  let marked = false;
  try {
    const out = await send((id) => (submissionId = id)).then(
      (answer) => {
        host.sendEnded(billId);
        if (!answer) return null;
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
    if (!out || !host.here()) return null;
    if (out.outcome === "partial") {
      host.closePay();
      const slip = readerMakesSlip ? undefined : out.slipPaymentId;
      return {
        end: "partial",
        balance: out.balance,
        ...(slip === undefined ? {} : { slipPaymentId: slip }),
      };
    }
    if (out.outcome === "captured") {
      host.closePay();
      return { end: "paid", ticket: out.ticket, warning: out.captureWarning };
    }
    host.setCaptureWarning(out.captureWarning ?? null);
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
