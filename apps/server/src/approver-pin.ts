import { type Database, type Transaction, withTransaction } from "@waitron/db";
import {
  authorize,
  authorizeByPin,
  type Permission,
  type PinAttempts,
  type PinThrottle,
} from "@waitron/identity";
import { AppError, isAppError } from "@waitron/shared";
import { withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { overridePinAttempts } from "./till-request-fields.js";
import "./errors.js";

/** An approver a request names, with the PIN they typed. */
export type Approver = { personId: string; pin: string };

/**
 * Rethrows `error`, a `pin.invalid` or `pin.throttled` as not permitted: those name nobody, and the
 * till reads either as a late dish's PIN when one is in the same request.
 */
export function refusedAsNotPermitted(permission: Permission | (string & {})) {
  return (error: unknown): never => {
    if (isAppError(error) && (error.code === "pin.invalid" || error.code === "pin.throttled"))
      throw new AppError("authorization.not_permitted", { permission });
    throw error;
  };
}

/**
 * The approver's id once their PIN and `permission` are checked, in a transaction of its own, in
 * turn with other override PINs for the same person on this device.
 */
export function checkApproverPin(
  db: Database,
  deviceId: string,
  pinThrottle: PinThrottle,
  approver: Approver,
  permission: Permission | (string & {}),
): Promise<string> {
  const attempts = overridePinAttempts(pinThrottle, deviceId);
  return withPinCheckAhead(db, approver, attempts, (checked) =>
    withTransaction(db, async (tx) => {
      const approved = await authorizeByPin(
        tx,
        { permission, override: withCheck(approver, checked)! },
        attempts,
      );
      return approved.authorizedBy;
    }),
  );
}

/** The approver whose PIN allowed `asked`, or null when the operator holds the permission themselves. */
export async function approverOf(
  tx: Transaction,
  asked: Parameters<typeof authorize>[1],
  attempts: PinAttempts | undefined,
): Promise<string | null> {
  const { viaOverride, authorizedBy } = await authorize(tx, asked, attempts);
  return viaOverride ? authorizedBy : null;
}

/** Counts a wrong approver's PIN towards the limit, as a late dish's is, checking nothing else. */
export async function countApproverPin(
  db: Database,
  deviceId: string,
  pinThrottle: PinThrottle,
  approver: Approver,
): Promise<void> {
  const attempts = overridePinAttempts(pinThrottle, deviceId);
  await withPinCheckAhead(db, approver, attempts, async (checked) => {
    if (checked?.matches === false)
      attempts.throttle.recordFailure(attempts.slot, approver.personId);
  });
}
