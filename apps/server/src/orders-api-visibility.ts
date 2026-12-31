import type { Transaction } from "@waitron/db";
import { holds, resolveManagementSession } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import { requireDashboardPermission } from "./acting-person.js";
import { listOrders, orderScope } from "./orders-list.js";
import { resolveVenueClock } from "./report-api.js";

/** The session's person; without `report.view`, only once their Orders list shows the order. */
export async function visibleOrderPerson(
  nodeId: string,
  tx: Transaction,
  sessionId: string,
  id: string,
  permission?: "payment.take",
): Promise<string> {
  const { personId, authority } = await resolveManagementSession(tx, sessionId);
  if (!holds(authority, "report.view")) {
    const clock = await resolveVenueClock(tx, nodeId);
    const { rows } = await listOrders(tx, {
      status: "all",
      dates: "any",
      credited: false,
      limit: 1,
      ids: [id],
      scope: orderScope(authority, clock),
    });
    if (rows.length === 0) throw new AppError("working_order.not_found", { workingOrderId: id });
  }
  if (permission) requireDashboardPermission(authority, permission);
  return personId;
}
