import type { Transaction } from "@waitron/db";
import { decimal } from "@waitron/shared";
import type { BookingCollectParams, CollectParams, PaymentResult } from "./provider.js";
import { getPaymentByRef, insertAttempting } from "./store.js";

export async function reserveReaderAttempt(
  tx: Transaction,
  key: { provider: string; paymentRef: string },
  params: CollectParams | BookingCollectParams,
  readerDispatchedAt?: Date,
): Promise<PaymentResult | undefined> {
  if ("bookingId" in params) {
    const { replay, paymentRef } = await params.reserve(tx, key.paymentRef, readerDispatchedAt);
    if (!replay) return;
    const provider = key.provider;
    const row = (await getPaymentByRef(tx, { provider, paymentRef }))!;
    return {
      provider,
      paymentRef,
      state: row.state,
      amount: decimal(row.amount),
      settledAt: row.settledAt === null ? null : new Date(row.settledAt),
    };
  }
  await insertAttempting(tx, {
    ...key,
    readerDispatchedAt,
    origin: params.origin,
    workingOrderId: params.workingOrderId,
    nodeId: params.nodeId,
    amount: params.amount,
    billPaymentId: params.billPaymentId,
    requestedBy: params.requestedBy,
    deviceProfileId: params.deviceProfileId,
    readerId: params.readerId,
  });
}
