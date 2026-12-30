import { workingOrders, type Transaction } from "@waitron/db";
import { holds, resolveManagementSession, type PersonAuthority } from "@waitron/identity";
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

export function requireDashboardPermission(
  authority: PersonAuthority,
  permission: "payment.take" | "sale.refund",
) {
  if (!holds(authority, permission))
    throw new AppError("authorization.not_permitted", { permission });
}
