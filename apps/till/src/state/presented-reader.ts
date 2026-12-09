import { isNetworkFailure } from "../api/client.js";
import type { BillBalance, PayOutcome, TillSaleResult } from "../api/payments-api.js";
import { t } from "../i18n/t.js";
import { PRESENTED_CARD_REFUSALS } from "../till-app-helpers.js";
import type { PayRefusal } from "../widgets/pay-refusal.js";
import { isPaymentsReceived } from "./bill-payment.js";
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

export interface PresentedReaderHost {
  /** Still on the Pay that sent the card, for its bill. */
  here(): boolean;
  /** Notes how the send ended, answering whether its outcome is unknown. */
  sendEnded(billId: string, error?: unknown): boolean;
  /** The card sent under `submissionId` got no answer (`unknown`), or got one. */
  cardOutcome(billId: string, submissionId: string | undefined, unknown: boolean): void;
  copiedRefused(error: unknown, billId: string): boolean;
  closePay(): void;
  showRefusal(refusal: PayRefusal): void;
  refuse(error: CounterError): void;
  setCaptureWarning(warning: NonNullable<PayOutcome["captureWarning"]> | null): void;
}

/** Marks `billId`'s card outcome unknown under `submissionId`. Pay sends a new submission only after
 * the box shows no payment pending on the bill and still owing what Pay showed (`TillApi.pay`'s
 * `owed`), so an answer to any of Pay's sends clears a mark that carries a submission id; a mark
 * without one, from the bill-payment window, is left as it is. */
export function noteCardOutcome(
  marks: Map<string, string | undefined>,
  billId: string,
  submissionId: string | undefined,
  unknown: boolean,
): void {
  if (unknown) marks.set(billId, submissionId);
  else if (marks.get(billId) !== undefined) marks.delete(billId);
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
  try {
    const out = await send((id) => (submissionId = id)).then(
      (answer) => {
        host.sendEnded(billId);
        host.cardOutcome(billId, submissionId, answer.outcome === "timeout");
        return answer;
      },
      (error: unknown) => {
        unknown = host.sendEnded(billId, error);
        if (isNetworkFailure(error) && submissionId !== undefined)
          host.cardOutcome(billId, submissionId, true);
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
    host.refuse(
      isReaderRefusal(error)
        ? "card_reader.not_set_up"
        : unknown
          ? "sale.unconfirmed"
          : changed
            ? { code }
            : wholeTabErrorOf(error, { manualCard: false }),
    );
    return changed || isInvoiceChanged(error) || isPaymentsReceived(error)
      ? { end: "reread" }
      : null;
  }
}
