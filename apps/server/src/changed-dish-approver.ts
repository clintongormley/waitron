import type { Database, Transaction } from "@waitron/db";
import { holds, readPersonAuthority, type PinThrottle } from "@waitron/identity";
import { checkApproverPin, countApproverPin, refusedAsNotPermitted } from "./approver-pin.js";
import { invalid } from "./bill-allocation.js";
import type { ChangedDishDiscountAnswer } from "./bill-discounts-rewrite.js";
import { overrideToCheck } from "./pin-check-ahead.js";
import { parseOverrideField } from "./till-request-fields.js";
import "./errors.js";

const PERMISSION = "adjustment.approve";

const notApproved = refusedAsNotPermitted(PERMISSION);

export type DiscountApprover = { personId: string; pin: string };

/** What a save asks of its discount approver: the answers to changed dishes' questions, and the
 * approver the request names. */
interface ApproverAsk {
  answers: readonly ChangedDishDiscountAnswer[] | undefined;
  approver: DiscountApprover | undefined;
}

/** `discountApprover` from a body, or undefined when it is absent; an explicit null is refused. */
export function parseDiscountApprover(value: unknown): DiscountApprover | undefined {
  if (value === undefined) return undefined;
  if (value === null) throw invalid("discountApprover");
  try {
    return parseOverrideField(value, "discountApprover");
  } catch (error) {
    return notApproved(error);
  }
}

/** The approver to check: only when the answers remove or lower a discount and the person saving
 * may not approve discounts may they need one. Any other approver is dropped unchecked. */
async function approverToCheck(
  db: Database,
  sessionId: string,
  ask: ApproverAsk,
): Promise<DiscountApprover | undefined> {
  if (!(ask.answers ?? []).some(({ choice }) => choice !== "keep")) return undefined;
  return overrideToCheck(db, { sessionId, permission: PERMISSION }, ask.approver);
}

/**
 * The approver's id once their PIN and `adjustment.approve` are checked, in a transaction of its
 * own, before the save's write and before any late-dish PIN check, which would never finish if one
 * ran inside the other for the same person; the save then asks again whether the approver may
 * approve ({@link changedDishApproverId}).
 */
export async function checkChangedDishApprover(
  db: Database,
  session: { sessionId: string; deviceId: string },
  pinThrottle: PinThrottle,
  ask: ApproverAsk,
): Promise<string | undefined> {
  const toCheck = await approverToCheck(db, session.sessionId, ask);
  if (toCheck === undefined) return undefined;
  return checkApproverPin(db, session.deviceId, pinThrottle, toCheck, PERMISSION).catch(
    notApproved,
  );
}

/**
 * For a payment whose submission is already recorded: its retry is answered before any write, so
 * no approver is checked, but a wrong PIN still counts towards the limit.
 */
export async function countRecordedChangedDishApprover(
  db: Database,
  session: { sessionId: string; deviceId: string },
  pinThrottle: PinThrottle,
  ask: ApproverAsk,
): Promise<undefined> {
  const toCheck = await approverToCheck(db, session.sessionId, ask);
  if (toCheck !== undefined) await countApproverPin(db, session.deviceId, pinThrottle, toCheck);
  return undefined;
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
