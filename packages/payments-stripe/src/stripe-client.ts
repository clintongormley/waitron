import type Stripe from "stripe";
import type { StripeClient, StripeRefund } from "./client.js";
import { toMinorUnits } from "./client.js";

function refundOf(refund: Stripe.Refund): StripeRefund {
  return { id: refund.id, status: refund.status ?? "unknown", metadata: refund.metadata ?? {} };
}

/** The SDK's errors carry the HTTP status of Stripe's answer as `statusCode`; a connection error
 * or a timeout carries none. */
function httpStatusOf(error: unknown): number | null {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" ? status : null;
}

export function stripeReaderStopFailure(error: unknown): "refused" | "unknown" {
  const status = httpStatusOf(error);
  const code = (error as { code?: unknown } | null)?.code;
  return status !== null &&
    status >= 400 &&
    status < 500 &&
    status !== 408 &&
    code !== "terminal_reader_timeout"
    ? "refused"
    : "unknown";
}

export function stripeClient(stripe: Stripe): StripeClient {
  return {
    async createPaymentIntent({ amount, currency, idempotencyKey }) {
      const pi = await stripe.paymentIntents.create(
        {
          amount: toMinorUnits(amount),
          currency,
          allowed_payment_method_types: ["card_present"],
          capture_method: "automatic",
        },
        { idempotencyKey },
      );
      return { id: pi.id };
    },
    async processPaymentIntent(readerId, paymentIntentId) {
      await stripe.terminal.readers.processPaymentIntent(readerId, {
        payment_intent: paymentIntentId,
      });
    },
    async readerOutcome(readerId, options) {
      const reader = await stripe.terminal.readers.retrieve(readerId, {}, options);
      const action = "action" in reader ? reader.action : undefined;
      if (action === null) return { status: "in_progress", noAction: true };
      if (action === undefined) return { status: "in_progress" };
      const intent = action.process_payment_intent?.payment_intent;
      if (action.status === "in_progress") {
        return {
          status: "in_progress",
          ...(intent === undefined
            ? {}
            : { activePaymentIntentId: typeof intent === "string" ? intent : intent.id }),
        };
      }
      if (action.status === "succeeded") return { status: "succeeded" };
      let failureCode =
        action.api_error?.decline_code ??
        action.api_error?.code ??
        action.failure_code ??
        undefined;
      if (failureCode === "card_declined" && intent !== undefined) {
        try {
          const pi =
            typeof intent === "string"
              ? await stripe.paymentIntents.retrieve(intent, {}, options)
              : intent;
          failureCode =
            pi.last_payment_error?.decline_code ?? pi.last_payment_error?.code ?? failureCode;
        } catch {
          // A missing detail read must not replace the reader's completed refusal with an exception.
        }
      }
      return { status: "failed", failureCode };
    },
    async cancelReaderAction(readerId, options) {
      await stripe.terminal.readers.cancelAction(readerId, {}, options);
    },
    async retrievePaymentIntent(paymentIntentId, options) {
      const pi = await stripe.paymentIntents.retrieve(paymentIntentId, {}, options);
      return {
        id: pi.id,
        status: pi.status,
        amount: pi.amount,
        amountReceived: pi.amount_received,
        ...(pi.amount_details?.tip?.amount === undefined
          ? {}
          : { tipAmount: pi.amount_details.tip.amount }),
      };
    },
    async cancelPaymentIntent(paymentIntentId) {
      const pi = await stripe.paymentIntents.cancel(paymentIntentId);
      return { status: pi.status };
    },
    async refund({ paymentIntentId, amount, idempotencyKey }) {
      const refund = await stripe.refunds.create(
        { payment_intent: paymentIntentId, ...(amount ? { amount: toMinorUnits(amount) } : {}) },
        { idempotencyKey },
      );
      const status =
        refund.status === "succeeded" || refund.status === "pending" ? refund.status : "failed";
      return { id: refund.id, status };
    },
    async createRefund({ paymentIntentId, amount, idempotencyKey, metadata }) {
      // Count same-key attempts: a closed connection can be retried even with retries disabled.
      // Concurrent same-key calls only make this count more conservative.
      let attempts = 0;
      const count = (event: { idempotency_key?: string }) => {
        if (event.idempotency_key === idempotencyKey) attempts += 1;
      };
      (stripe.on as (name: "request", handler: typeof count) => void)("request", count);
      try {
        const refund = await stripe.refunds.create(
          { payment_intent: paymentIntentId, amount: toMinorUnits(amount), metadata },
          { idempotencyKey, maxNetworkRetries: 0 },
        );
        return { ok: true, refund: refundOf(refund) };
      } catch (error) {
        return { ok: false, httpStatus: httpStatusOf(error), attempts };
      } finally {
        (stripe.off as (name: "request", handler: typeof count) => void)("request", count);
      }
    },
    async listRefunds(paymentIntentId) {
      const refunds: StripeRefund[] = [];
      let startingAfter: string | undefined;
      for (;;) {
        const page = await stripe.refunds.list({
          payment_intent: paymentIntentId,
          limit: 100,
          ...(startingAfter === undefined ? {} : { starting_after: startingAfter }),
        });
        refunds.push(...page.data.map(refundOf));
        if (!page.has_more || page.data.length === 0) return refunds;
        startingAfter = page.data.at(-1)!.id;
      }
    },
  };
}
