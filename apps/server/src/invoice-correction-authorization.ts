import { withTransaction, type Database, type Transaction } from "@waitron/db";
import {
  authorize,
  type Authorization,
  type Override,
  type PinAttempts,
  type SecretCheck,
} from "@waitron/identity";
import type { DeviceId } from "@waitron/shared";
import { assertTakesTender, type TenderKind } from "./device-session.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import type { RefundPermission } from "./refund-permission.js";
import { checkAccess } from "./tender-refund-authorization.js";
import "./errors.js";

type CorrectionOperator = {
  personId: string;
  sessionId: string;
  deviceId: DeviceId;
  attempts: PinAttempts;
};
type CorrectionPermission = "sale.rectify" | RefundPermission;

/** Runs `body` once the device and zones admit the operator, with an approver's PIN checked ahead
 * of the write lock when the operator lacks any of `need.permissions`. */
export async function withCorrectionAccess<T>(
  db: Database,
  saleId: string,
  override: Override | undefined,
  operator: CorrectionOperator,
  body: (tx: Transaction, checked: SecretCheck | undefined) => Promise<T>,
  need: { permissions: readonly CorrectionPermission[]; tender?: TenderKind },
): Promise<T> {
  let toCheck: Override | undefined;
  for (const permission of need.permissions)
    toCheck ??= await overrideToCheck(db, { sessionId: operator.sessionId, permission }, override);
  return withPinCheckAhead(db, toCheck, operator.attempts, (checked) =>
    withTransaction(db, async (tx) => {
      const device = await checkAccess(tx, operator, saleId);
      assertTakesTender(device, need.tender);
      return body(tx, checked);
    }),
  );
}

export async function withCorrectionAuthorization<T>(
  db: Database,
  saleId: string,
  override: Override | undefined,
  operator: CorrectionOperator,
  body: (
    tx: Transaction,
    authorization: Authorization,
    checked: SecretCheck | undefined,
  ) => Promise<T>,
  need: { permission: CorrectionPermission; tender?: TenderKind } = { permission: "sale.rectify" },
): Promise<T> {
  return withCorrectionAccess(
    db,
    saleId,
    override,
    operator,
    async (tx, checked) => {
      const authorization = await authorize(
        tx,
        {
          sessionId: operator.sessionId,
          permission: need.permission,
          override: withCheck(override, checked),
        },
        operator.attempts,
      );
      return body(tx, authorization, checked);
    },
    { permissions: [need.permission], tender: need.tender },
  );
}
