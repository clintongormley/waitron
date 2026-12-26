import type { ReaderCheckResult } from "@waitron/payments";
import { decimal } from "@waitron/shared";
import { refundOutcomeOf, type SumUpClient, type SumUpTransaction } from "./client.js";

import { ReaderUnreachableError } from "./sumup-client.js";

const AMOUNT = decimal("1.00");
const CURRENCY = "EUR";
const CHARGE_WAIT_MS = 120_000;
const BALANCE_RETRY_MS = 60_000;
const REFUND_WAIT_MS = 30_000;
const POLL_INTERVAL_MS = 2_000;

async function pause(ms: number, stopping: AbortSignal | undefined): Promise<void> {
  if (stopping?.aborted) return;
  await new Promise<void>((resolve) => {
    const wake = () => {
      clearTimeout(timer);
      stopping?.removeEventListener("abort", wake);
      resolve();
    };
    const timer = setTimeout(wake, ms);
    timer.unref();
    stopping?.addEventListener("abort", wake, { once: true });
  });
}

async function poll<T>(
  waitMs: number,
  read: () => Promise<T | null>,
  stopping: AbortSignal | undefined,
): Promise<T | null> {
  const until = performance.now() + waitMs;
  while (!stopping?.aborted && performance.now() < until) {
    const found = await read();
    if (found !== null) return found;
    await pause(Math.min(POLL_INTERVAL_MS, Math.max(0, until - performance.now())), stopping);
  }
  return null;
}

function refundEvidence(
  transaction: SumUpTransaction | null,
  transactionId: string,
): "empty" | "confirmed" | "unknown" {
  if (transaction?.id !== transactionId || transaction.refundEvidenceInvalid) return "unknown";
  const events = transaction.refundEvents;
  if (transaction.status === "SUCCESSFUL" && events?.length === 0) return "empty";
  const [event] = events ?? [];
  return events?.length === 1 &&
    event?.amount === AMOUNT &&
    refundOutcomeOf(event.status) === "completed"
    ? "confirmed"
    : "unknown";
}

export async function checkReader(
  client: SumUpClient,
  {
    providerRef,
    reference,
    admitMoney,
    onCharged,
    stopping,
  }: {
    providerRef: string;
    reference: string;
    admitMoney: () => Promise<void>;
    onCharged?: () => void;
    stopping?: AbortSignal;
  },
): Promise<ReaderCheckResult> {
  const refused = { charge: "refused", refund: "not_attempted", reference } as const;
  const unknown = { charge: "not_confirmed", refund: "not_attempted", reference } as const;
  const reader = await client.getReader(providerRef).catch((error: unknown) => {
    if (error instanceof ReaderUnreachableError) return error;
    throw error;
  });
  if (reader instanceof ReaderUnreachableError) return { ...refused, cause: "unreachable" };
  if (reader?.id !== providerRef || reader.status !== "paired") return refused;
  await admitMoney();
  if (stopping?.aborted) return refused;
  const checkout = await client
    .createCheckout({
      readerId: providerRef,
      amount: AMOUNT,
      currency: CURRENCY,
      description: "Waitron card reader check",
      foreignTransactionId: reference,
    })
    .catch(() => undefined);
  if (checkout?.accepted === false) return refused;

  const lookup = async (): Promise<SumUpTransaction | null> => {
    const transaction = await client
      .findTransaction({ foreignTransactionId: reference })
      .catch(() => null);
    return transaction?.foreignTransactionId === reference &&
      transaction.currency === CURRENCY &&
      transaction.amount === AMOUNT &&
      typeof transaction.id === "string" &&
      transaction.id !== ""
      ? transaction
      : null;
  };
  const charge = await poll(
    CHARGE_WAIT_MS,
    async () => {
      const transaction = await lookup();
      switch (transaction?.status) {
        case "SUCCESSFUL":
        case "REFUNDED":
        case "FAILED":
        case "CANCELLED":
          return transaction;
        default:
          return null;
      }
    },
    stopping,
  );
  if (charge === null) return unknown;
  if (charge.status === "FAILED" || charge.status === "CANCELLED") return refused;
  onCharged?.();
  const transactionId = charge.id;
  const unconfirmed = {
    charge: "confirmed",
    refund: "not_confirmed",
    reference: transactionId,
    ...(charge.transactionCode ? { transactionCode: charge.transactionCode } : {}),
  } as const;
  const confirmed = { ...unconfirmed, refund: "confirmed" } as const;
  const evidence = refundEvidence(charge, transactionId);
  if (evidence === "confirmed") return confirmed;
  if (evidence !== "empty") return unconfirmed;

  const send = async () => {
    const admitted = await admitMoney().then(
      () => true,
      () => false,
    );
    if (!admitted || stopping?.aborted) return null;
    return client.sendRefund({ transactionId, amount: AMOUNT }).catch(() => undefined);
  };
  const answer = await send();
  if (answer === null) return unconfirmed;
  // Only a named refusal followed by an empty history permits another money movement.
  if (answer?.reason === "provider_balance_unavailable") {
    await pause(BALANCE_RETRY_MS, stopping);
    if (stopping?.aborted) return unconfirmed;
    const freshEvidence = refundEvidence(await lookup(), transactionId);
    if (freshEvidence === "confirmed") return confirmed;
    if (freshEvidence !== "empty") return unconfirmed;
    if ((await send()) === null) return unconfirmed;
  }

  const verified = await poll(
    REFUND_WAIT_MS,
    async () => (refundEvidence(await lookup(), transactionId) === "confirmed" ? confirmed : null),
    stopping,
  );
  return verified ?? unconfirmed;
}
