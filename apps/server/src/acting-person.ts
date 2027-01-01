import { workingOrders, type Transaction } from "@waitron/db";
import {
  holds,
  resolveManagementSession,
  type Permission,
  type PersonAuthority,
} from "@waitron/identity";
import { AppError } from "@waitron/shared";
import { eq } from "drizzle-orm";
import { isReopenedIn } from "./reopened-party-guard.js";
import { assertStillSignedIn } from "./till-session.js";
import type { DeviceRequestConfig, TradingContext } from "./trading-context.js";

export type ActingConfig =
  DeviceRequestConfig | (TradingContext & { origin: { source: "dashboard"; deviceId: null } });

export interface ActingPerson {
  personId: string;
  sessionId: string;
}

export async function checkBillActor(tx: Transaction, cfg: ActingConfig, actor: ActingPerson) {
  if (cfg.origin.source === "device") {
    await assertStillSignedIn(tx, { ...actor, deviceId: cfg.origin.deviceId });
    return;
  }
  const { personId, authority } = await resolveManagementSession(tx, actor.sessionId);
  if (personId !== actor.personId) throw new AppError("management_session.required", {});
  return authority;
}

/** {@link checkBillActor} for a payment. The Dashboard has no device to hold what it may take money
 * on, so the person's own right is checked, and a bill never closed is refused. */
export async function checkPayingActor(
  tx: Transaction,
  cfg: ActingConfig,
  workingOrderId: string,
  actor: ActingPerson,
): Promise<void> {
  const dashboard = await checkBillActor(tx, cfg, actor);
  if (dashboard === undefined) return;
  requireDashboardPermission(dashboard, "payment.take");
  await requireDashboardRefundBill(tx, workingOrderId, true);
}

export function requireSettledBill(tx: Transaction, workingOrderId: string) {
  return requireDashboardRefundBill(tx, workingOrderId, false);
}

export async function requireDashboardRefundBill(
  tx: Transaction,
  workingOrderId: string,
  allowReopened: boolean,
) {
  const [bill] = await tx
    .select({ status: workingOrders.status })
    .from(workingOrders)
    .where(eq(workingOrders.id, workingOrderId));
  if (allowReopened && bill?.status === "open" && (await isReopenedIn(tx, null, workingOrderId)))
    return;
  if (bill?.status !== "settled")
    throw new AppError("working_order.not_settled", { workingOrderId });
}

export function requireDashboardPermission(authority: PersonAuthority, permission: Permission) {
  if (!holds(authority, permission))
    throw new AppError("authorization.not_permitted", { permission });
}
