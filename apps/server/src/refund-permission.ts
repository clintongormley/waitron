import type { Transaction } from "@waitron/db";
import {
  authorize,
  holds,
  readPersonAuthority,
  type Authorization,
  type PersonAuthority,
  type PinAttempts,
} from "@waitron/identity";
import type { withCheck } from "./pin-check-ahead.js";

export type RefundOf = {
  /** Where the money goes now. */
  payout: "card" | "cash";
  /** How the payment was made. */
  paidBy: "card" | "cash";
  /** Keyed by hand on the separate card terminal. */
  manual: boolean;
  receivedOnEarlierDay: boolean;
  includesTip?: boolean;
};

export type RefundPermission = "payment.take" | "sale.refund";

export function refundPermission(of: RefundOf): RefundPermission {
  return of.manual ||
    (of.payout === "cash" && (of.paidBy === "card" || of.receivedOnEarlierDay || of.includesTip))
    ? "sale.refund"
    : "payment.take";
}

/** The operator holding the permission `of` needs is authorized as themselves; anyone else only on
 * a holder's override. */
export function authorizeRefund(
  tx: Transaction,
  operator: { sessionId: string; attempts?: PinAttempts },
  override: ReturnType<typeof withCheck> | undefined,
  of: RefundOf,
): Promise<Authorization> {
  return authorize(
    tx,
    { sessionId: operator.sessionId, permission: refundPermission(of), override },
    operator.attempts,
  );
}

/** Whether a person with `authority` may repeat their own refund, to recover a lost answer, with no
 * approver: while they hold `permission`, the one its first request needed, or `payment.take`. */
export function ownRepeatAdmitted(
  authority: PersonAuthority,
  permission: RefundPermission,
): boolean {
  return holds(authority, permission) || holds(authority, "payment.take");
}

export async function admitsOwnRepeat(
  tx: Transaction,
  personId: string,
  permission: RefundPermission,
): Promise<boolean> {
  return ownRepeatAdmitted(await readPersonAuthority(tx, personId), permission);
}

export type RefundNeeds = {
  toCard?: RefundPermission;
  inCash: RefundPermission;
  tipInCash?: RefundPermission;
};

/** How a payment was made, for the right its refund needs: a booking may have paid by any means, so
 * its cash back needs what a card's does. */
export const paidAs = (payment: { method: string; bookingId: string | null }) =>
  payment.method === "cash" && payment.bookingId === null ? "cash" : "card";

/** What each payout of a payment needs; one paid by a guest in cash has no refund to a card. */
export function refundNeedsOf(
  paidBy: "card" | "cash",
  manual: boolean,
  receivedOnEarlierDay: boolean,
  includesTip = false,
): RefundNeeds {
  const of = (payout: "card" | "cash") =>
    refundPermission({ payout, paidBy, manual, receivedOnEarlierDay, includesTip });
  return paidBy === "card" ? { toCard: of("card"), inCash: of("cash") } : { inCash: of("cash") };
}
