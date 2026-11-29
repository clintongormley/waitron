import { type Database, withTransaction } from "@waitron/db";
import { authorizeApproval, authorizeByPin, type PinThrottle } from "@waitron/identity";
import { AppError, isAppError } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { type CustomItemConfirmation, operatorCustomItemConfirmation } from "./custom-item.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { overridePinAttempts, parseOverrideField } from "./till-request-fields.js";
import "./errors.js";

const PERMISSION = "order.custom_item";

/** A request's `customItemApproval`: one approver for every new custom line in it. */
export interface ParsedCustomItemApproval {
  override: { personId: string; pin: string };
}

const notPermitted = () => new AppError("authorization.not_permitted", { permission: PERMISSION });

/**
 * At a send, `pin.invalid` and `pin.throttled` name nobody, and the till reads either as the
 * late-dish PIN's when one is in the same send, so a custom-item PIN is refused as not permitted.
 */
function asNotPermitted(error: unknown): never {
  if (isAppError(error) && (error.code === "pin.invalid" || error.code === "pin.throttled"))
    throw notPermitted();
  throw error;
}

/** `customItemApproval` from a body, or undefined when it is absent; an explicit null is refused. */
export function parseCustomItemApproval(value: unknown): ParsedCustomItemApproval | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw invalid("customItemApproval");
  }
  let override;
  try {
    override = parseOverrideField((value as { override?: unknown }).override);
  } catch (error) {
    asNotPermitted(error);
  }
  if (override === undefined) throw invalid("customItemApproval");
  return { override };
}

/**
 * The approver's id once their PIN and `order.custom_item` are checked, in a transaction of its own,
 * in turn with other override PINs for the same person on this device.
 */
export function checkCustomItemPin(
  db: Database,
  deviceId: string,
  pinThrottle: PinThrottle,
  override: { personId: string; pin: string },
): Promise<string> {
  const attempts = overridePinAttempts(pinThrottle, deviceId);
  return withPinCheckAhead(db, override, attempts, (checked) =>
    withTransaction(db, async (tx) => {
      const approved = await authorizeByPin(
        tx,
        { permission: PERMISSION, override: withCheck(override, checked)! },
        attempts,
      );
      return approved.authorizedBy;
    }),
  );
}

/**
 * The confirmation a send's new custom lines ask for. An operator holding `order.custom_item` needs
 * no PIN. Otherwise the approver's PIN is checked now, before the request's own write and before
 * any late-dish PIN check, which would never finish if one ran inside the other for the same
 * person. The write then asks again whether the approver still holds the permission: the PIN check
 * and the write are two transactions by choice.
 */
export async function checkCustomItemApproval(
  db: Database,
  session: { sessionId: string; personId: string; deviceId: string },
  pinThrottle: PinThrottle,
  parsed: ParsedCustomItemApproval | undefined,
): Promise<CustomItemConfirmation> {
  const toCheck = await overrideToCheck(
    db,
    { sessionId: session.sessionId, permission: PERMISSION },
    parsed?.override,
  );
  if (toCheck === undefined) return operatorCustomItemConfirmation(session.personId);
  const approver = await checkCustomItemPin(db, session.deviceId, pinThrottle, toCheck).catch(
    asNotPermitted,
  );
  return {
    async confirm(tx) {
      await authorizeApproval(tx, { personId: approver, permission: PERMISSION });
      return approver;
    },
  };
}

/**
 * The confirmation for a payment whose submission is already recorded: its retry is answered before
 * any write, so the approver's permission is not asked again, but a wrong PIN still counts towards
 * the limit, as a late dish's does. Asked anyway, it refuses.
 */
export async function recordedCustomItemApproval(
  db: Database,
  session: { sessionId: string; personId: string; deviceId: string },
  pinThrottle: PinThrottle,
  parsed: ParsedCustomItemApproval | undefined,
): Promise<CustomItemConfirmation> {
  const toCheck = await overrideToCheck(
    db,
    { sessionId: session.sessionId, permission: PERMISSION },
    parsed?.override,
  );
  if (toCheck !== undefined) {
    const attempts = overridePinAttempts(pinThrottle, session.deviceId);
    await withPinCheckAhead(db, toCheck, attempts, async (checked) => {
      if (checked?.matches === false)
        attempts.throttle.recordFailure(attempts.slot, toCheck.personId);
    });
  }
  return { confirm: () => Promise.reject(notPermitted()) };
}
