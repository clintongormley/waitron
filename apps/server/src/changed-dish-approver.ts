import { type Database, type Transaction, withTransaction } from "@waitron/db";
import {
  holds,
  readPersonAuthority,
  verifyThrottledCredential,
  type PinThrottle,
} from "@waitron/identity";
import { invalid } from "./bill-allocation.js";
import type { ChangedDishDiscountAnswer } from "./bill-discounts-rewrite.js";
import { withPinCheckAhead } from "./pin-check-ahead.js";
import { overridePinAttempts, parseDrawerOverride } from "./till-request-fields.js";
import "./errors.js";

const PERMISSION = "adjustment.approve";

/**
 * The person a save's `discountApprover` names, once their PIN is checked, when the
 * save's answers to changed dishes' questions remove or lower a discount and the person saving may
 * not approve discounts: only then may the answers need an approver. Any other approver is
 * dropped unchecked. The PIN is checked in a transaction of its own, in turn with other override
 * PINs for the same person on this device, before the save's write and before any late-dish PIN
 * check, which would never finish if one ran inside the other for the same person; the save then
 * asks again whether the approver may approve ({@link changedDishApproverId}).
 */
export async function checkChangedDishApprover(
  db: Database,
  session: { personId: string; deviceId: string },
  pinThrottle: PinThrottle,
  ask: { answers: readonly ChangedDishDiscountAnswer[] | undefined; approver: unknown },
): Promise<string | undefined> {
  const raw = ask.approver;
  if (raw != null && (typeof raw !== "object" || Array.isArray(raw))) {
    throw invalid("discountApprover");
  }
  const parsed = parseDrawerOverride(raw as { personId?: unknown; pin?: unknown } | undefined);
  if (
    parsed === undefined ||
    !(ask.answers ?? []).some(({ choice }) => choice !== "keep") ||
    holds(await readPersonAuthority(db, session.personId), PERMISSION)
  )
    return undefined;
  const attempts = overridePinAttempts(pinThrottle, session.deviceId);
  return withPinCheckAhead(db, parsed, attempts, (checked) =>
    withTransaction(db, async (tx) => {
      await verifyThrottledCredential(tx, parsed.personId, parsed.pin, attempts, checked);
      return parsed.personId;
    }),
  );
}

/** `approverId` when they may approve discounts; null when no approver was named or the one named
 * may not, so the save is refused as it would be without one. */
export async function changedDishApproverId(
  tx: Transaction,
  approverId: string | undefined,
): Promise<string | null> {
  if (approverId === undefined) return null;
  return holds(await readPersonAuthority(tx, approverId), PERMISSION) ? approverId : null;
}
