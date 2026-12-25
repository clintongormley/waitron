import type { KeyRing } from "@waitron/credentials";
import type { Transaction } from "@waitron/db";
import { payments } from "@waitron/payments";
import { eq } from "drizzle-orm";
import { resolveVisit } from "./guest-visit.js";

export type PaymentVisit = { ring: KeyRing; pass: string; language: string | undefined };

export class GuestPaymentRefusal extends Error {
  constructor(
    readonly status: 401 | 409 | 410,
    readonly code: string,
    readonly params: Record<string, string> = {},
  ) {
    super(code);
  }
}

export async function payingPhone(tx: Transaction, visit: PaymentVisit, now: Date, billId: string) {
  const resolved = await resolveVisit(tx, visit.ring, visit.pass, now.getTime(), billId);
  if (resolved.error) {
    if (resolved.status === 400) throw new GuestPaymentRefusal(401, "pass.invalid");
    throw new GuestPaymentRefusal(resolved.status, resolved.error);
  }
  if (resolved.billId !== billId) throw new GuestPaymentRefusal(409, "bill.closed", { billId });
  return resolved.phoneId;
}

export async function paymentInProgress(tx: Transaction, id: string) {
  const [saved] = await tx
    .select({ paymentId: payments.paymentRef })
    .from(payments)
    .where(eq(payments.billPaymentId, id));
  throw new GuestPaymentRefusal(409, "payment.in_progress", saved!);
}
