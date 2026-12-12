import { wholeBillSendUnanswered } from "../api/client.js";
import type { BillBalance, PayOutcome, TillSaleResult } from "../api/payments-api.js";
import type { StringKey } from "../i18n/strings.js";
import { t } from "../i18n/t.js";
import { PRESENTED_CARD_REFUSALS } from "../till-app-helpers.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import { isPaymentsReceived, recordedLater, refusedBeforeRoute } from "./bill-payment.js";
import type { CounterError } from "./counter-error.js";
import { isInvoiceChanged } from "./held-invoice.js";
import { isReaderRefusal, wholeTabErrorOf } from "./sale-refusals.js";

export type ReaderAnswer = PayOutcome & { noPaymentTaken?: true };

/**
 * What is left to do once Pay's reader card is answered: show the paid bill; show the bill read
 * again after a payment for less than it owed (`slipPaymentId` when Waitron prints its slip); read
 * the bill again after a refusal saying it changed at the box; or say the device no longer holds
 * the reader. Null when Pay already shows the answer, or was left.
 */
export type ReaderEnd =
  | { end: "paid"; ticket: TillSaleResult }
  | { end: "partial"; balance: BillBalance; slipPaymentId?: string }
  | { end: "reread" }
  | { end: "reader_lost" }
  | null;

/** What left a card's outcome unknown: the box answered that the reader had not, the box gave no
 * usable answer itself, the box answered only that the payment is still `pending`, or the card was
 * charged and the box records it once its disk or clock is right. */
type Unanswered = "reader" | "box" | "pending" | "recorded_later";
/** The causes a mark keeps; with none, the box gave no usable answer. */
type Cause = Extract<Unanswered, "reader" | "pending">;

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

/** A bill whose card outcome is unknown: Pay's card under `submissionId`, the bill-payment
 * window's card (`fromWindow`), or both; each with what the box last said of it. */
export interface CardOutcomeMark {
  submissionId?: string;
  cause?: Cause;
  /** The box answered Pay's Check again with the payment still pending. */
  checkedAgain?: true;
  /** An answer to Pay's card said the box records it once its disk or clock is right. */
  recordedLater?: true;
  fromWindow?: true;
  windowCause?: Cause;
}

/** What Find a bill's window says of a marked bill. When both cards are unanswered, Pay's decides. */
export function unansweredCard(mark: CardOutcomeMark): StringKey {
  const cause = mark.submissionId === undefined ? mark.windowCause : mark.cause;
  if (cause === "pending") return "deferred_close.payment_unconfirmed";
  return cause === "reader" ? "find_bill.reader_unanswered" : "sale.unconfirmed";
}

/** Pay sends a new submission only after the box shows no payment pending on the bill and still
 * owing what Pay showed (`TillApi.pay`'s `owed`), so any answer on Pay clears Pay's part of the
 * mark; the bill-payment window's part (`fromWindow`) is left. */
export function noteCardOutcome(
  marks: Map<string, CardOutcomeMark>,
  billId: string,
  submissionId: string | undefined,
  unanswered: Unanswered | false,
): void {
  const { checkedAgain, recordedLater, ...mark } = marks.get(billId) ?? {};
  const resent = submissionId !== undefined && mark.submissionId === submissionId;
  if (unanswered)
    marks.set(billId, {
      ...mark,
      submissionId,
      cause: unanswered === "reader" || unanswered === "pending" ? unanswered : undefined,
      ...(resent && (checkedAgain || unanswered === "pending") ? { checkedAgain: true } : {}),
      ...(unanswered === "recorded_later" || (resent && recordedLater)
        ? { recordedLater: true }
        : {}),
    });
  else if (mark.submissionId === undefined) return;
  else if (mark.fromWindow)
    marks.set(billId, { ...mark, submissionId: undefined, cause: undefined });
  else marks.delete(billId);
}

/** Pay's reader card for `billId`, sent by `send` and answered on Pay, for the table's bill and a
 * bill found in Find a bill alike. */
export async function answerReader(
  host: PresentedReaderHost,
  billId: string,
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
        if (marked)
          host.cardOutcome(billId, submissionId, recordedLater(error) ? "recorded_later" : "box");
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
    host.showRefusal(
      out.noPaymentTaken
        ? { code: "payment_failed", text: t("bill_pay.no_payment_taken") }
        : // Pay with no refusal says, of a card still unresolved, only that it could not be confirmed.
          out.outcome === "timeout" && out.pending
          ? null
          : { code: PRESENTED_CARD_REFUSALS[out.outcome] },
    );
    return null;
  } catch (error) {
    if (!host.here()) return null;
    if (host.copiedRefused(error, billId)) {
      host.closePay();
      return null;
    }
    const code = (error as { code?: unknown } | null)?.code;
    if (code === "reader.not_held") return { end: "reader_lost" };
    const changed = code === "bill.allocation_changed";
    const said = wholeTabErrorOf(error, { manualCard: false });
    host.refuse(
      isReaderRefusal(error)
        ? "card_reader.not_set_up"
        : unknown || (marked && said === "sale.error")
          ? "sale.unconfirmed"
          : changed
            ? { code }
            : said,
    );
    return changed || isInvoiceChanged(error) || isPaymentsReceived(error)
      ? { end: "reread" }
      : null;
  }
}
