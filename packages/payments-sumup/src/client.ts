import type { ReaderStatus, RefundRefusalReason, RefundOutcome } from "@waitron/payments";
import { decimal, toScale } from "@waitron/shared";
import type { Decimal } from "@waitron/shared";

/** This adapter's `payments.provider` discriminator. It lives HERE, not in `provider.ts`, so that
 * `reverse.ts` can import it without a cycle: `provider.ts` imports `reverseViaSumUp`, and
 * `reverse.ts` needs the constant, while `client.ts` imports neither. */
export const SUMUP_PROVIDER = "sumup";

/** The `status` values SumUp documents on a transaction (`GET /v2.1/merchants/{mc}/transactions`).
 * `SumUpTransaction.status` is deliberately wider: a value SumUp adds later must reach the adapter as
 * a string it does not recognise, not be silently narrowed away by a type. */
export type SumUpStatus = "SUCCESSFUL" | "CANCELLED" | "FAILED" | "PENDING" | "REFUNDED";

/** One `REFUND` event of a transaction, as SumUp lists it. */
export interface SumUpRefundEvent {
  id: string;
  status: string;
  amount: Decimal;
  /** SumUp's clock, ISO 8601. */
  timestamp: string;
}

export function refundOutcomeOf(status: string): RefundOutcome {
  if (status === "REFUNDED" || status === "SUCCESSFUL") return "completed";
  if (status === "FAILED") return "failed";
  return "pending";
}

export function transactionCode(value: unknown) {
  return typeof value === "string" && /^[A-Z0-9]+$/.test(value) ? { transactionCode: value } : {};
}

export interface SumUpTransaction {
  /** SumUp's transaction id — what the refund endpoint addresses. */
  id: string;
  status: SumUpStatus | (string & {});
  amount: Decimal;
  currency?: string;
  timestamp?: string;
  transactionCode?: string;
  foreignTransactionId?: string;
  /** Card facts SumUp returns on an in-person transaction; absent on some. */
  card?: { last4: string; type: string };
  entryMode?: string;
  authCode?: string | null;
  /** Present when SumUp's answer carried the transaction's events. */
  refundEvents?: SumUpRefundEvent[];
  refundEvidenceInvalid?: boolean;
}

export interface SumUpHistoryItem {
  transaction_id?: string;
  type?: string;
  status?: string;
  amount?: number;
  currency?: string;
  timestamp?: string;
}
export interface SumUpHistoryPage {
  items: SumUpHistoryItem[];
  links?: { rel: string; href: string }[];
}

/** A create call has three outcomes, not two: accepted (the reader will wake), REFUSED by SumUp
 * with a definite 4xx (the reader will not wake — `reason` is the problem title, never the body),
 * or THROWN (network error, timeout: we do not know whether SumUp accepted it). The adapter treats
 * the three differently (T2 `failed` only for the second). */
export type CreateCheckoutOutcome =
  | { accepted: true; checkoutId: string; clientTransactionId: string }
  | { accepted: false; reason: string; affiliateRejected?: boolean };

export type TransactionQuery =
  { clientTransactionId: string } | { foreignTransactionId: string } | { id: string };

export interface SumUpReader {
  id: string;
  status: string;
  device?: { identifier?: string; model?: string };
  created_at?: string;
}

/** The narrow SumUp surface `SumUpCloudProvider` depends on — the calls it makes, not the API. The
 * real impl (`./sumup-client.ts`) maps these onto `fetch`; `FakeSumUp` (`./testing/`) models them
 * deterministically. Amounts cross this seam as exact `Decimal`; the real impl converts at the
 * boundary. `findTransaction` returns null for a 404 — before the reader
 * has started a checkout, SumUp may hold no transaction yet, and the adapter reads null as
 * "still pending", never as an error. */
export interface SumUpClient {
  prepareCollect?(): Promise<void>;
  historyPage(query: string): Promise<SumUpHistoryPage>;
  createCheckout(params: {
    readerId: string;
    amount: Decimal;
    currency: string;
    description: string;
    /** Our reference travels with the affiliate metadata except on the refusal fallback. */
    foreignTransactionId: string;
    omitAffiliate?: boolean;
  }): Promise<CreateCheckoutOutcome>;
  terminateCheckout(readerId: string): Promise<boolean>;
  findTransaction(query: TransactionQuery): Promise<SumUpTransaction | null>;
  refund(params: {
    transactionId: string;
    amount?: Decimal;
  }): Promise<{ status: "accepted" | "refused" }>;
  sendRefund(params: {
    transactionId: string;
    amount: Decimal;
  }): Promise<{ httpStatus: number; reason?: RefundRefusalReason }>;
  /** Every reader paired to the merchant account. */
  listReaders(): Promise<(SumUpReader & { name: string })[]>;
  /** Completes pairing for a reader already showing a pairing code on its screen (Connections →
   * Cloud API on the device). The returned `status` starts `processing` — the device has not yet
   * confirmed — and settles to `paired` moments later; poll `getReader` to observe that. */
  pairReader(params: {
    pairingCode: string;
    name: string;
  }): Promise<{ id: string; status: string }>;
  /** Null for a reader id SumUp does not recognise (never paired, or already removed) — mirrors
   * `findTransaction`'s 404-as-null shape, since a removed reader is an ordinary outcome here, not
   * an error. */
  getReader(readerId: string): Promise<SumUpReader | null>;
  /** The reader's connectivity and device telemetry, mapped from SumUp's status response. */
  readerStatus(readerId: string): Promise<ReaderStatus>;
  /** Unpairs a reader from the merchant account; a reader SumUp no longer knows (404) counts as
   * unpaired. Any other answer but a 2xx, or no answer at all, throws `reader.unpair_failed` with
   * a log-only reason. */
  deleteReader(readerId: string): Promise<void>;
  /** The merchant accounts this API key can act as — the SumUp connect seat's picker. */
  memberships(): Promise<{ merchantCode: string; name: string }[]>;
}

/** Exact major→minor for `total_amount.value` (SumUp wants integer minor units with
 * `minor_unit: 2`). Same construction as payments-stripe's `toMinorUnits`: scale to "NN.MM", drop
 * the point, parse a pure integer string — never a float. */
export function toMinorUnits(amount: Decimal): number {
  return Number(toScale(amount, 2).replace(".", ""));
}

/** SumUp reports `amount` as a JSON number in major units. Round to cents via integer arithmetic
 * on the scaled value so `0.30000000000000004` becomes `"0.30"`, then rebuild the exact decimal. */
export function fromMajorUnits(major: number): Decimal {
  const cents = Math.round(major * 100);
  const sign = cents < 0 ? "-" : "";
  const s = String(Math.abs(cents)).padStart(3, "0");
  return decimal(`${sign}${s.slice(0, -2)}.${s.slice(-2)}`);
}

/**
 * Refusals of `POST /v1.0/merchants/{merchant_code}/payments/{transaction_id}/refunds` that SumUp's
 * OpenAPI file (`RefundTransaction`, read 2026-09-27) documents as the refund not happening: "'400':
 * The refund request is invalid.", "'403': The request is authenticated but not permitted for this
 * operation.", "'404': The requested transaction does not exist or does not belong to the
 * merchant.", "'409': The transaction cannot be refunded due to business constraints." and "'422':
 * The refund could not be processed by the payment processor." None says "not created" in those
 * words. No 401, 429 or 5xx is documented for this operation, so those settle nothing.
 */
export const DOCUMENTED_REFUND_REFUSALS: ReadonlySet<number> = new Set([400, 403, 404, 409, 422]);
