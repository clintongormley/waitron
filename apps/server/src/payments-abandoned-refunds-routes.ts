import type { Transaction } from "@waitron/db";
import { listAbandonedRefundOutcomes } from "@waitron/payments";
import { type Logger, requireManagementSession } from "@waitron/server-kit";
import type { Hono } from "hono";
import type { Permission } from "@waitron/identity";
import { STUCK_REFUND_LIST } from "./payments-api-deps.js";
import { run } from "./payments-api-errors.js";

export function mountPaymentsAbandonedRefundRoutes(
  app: Hono,
  log: Logger,
  gated: <T>(
    sessionId: string,
    fn: (tx: Transaction, personId: string) => Promise<T>,
    permission?: Permission | readonly Permission[],
  ) => Promise<T>,
): void {
  app.get("/management-api/payments/abandoned-refunds", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const rows = await gated(
        sessionId,
        (tx) => listAbandonedRefundOutcomes(tx, "sumup", undefined, false, "orders"),
        STUCK_REFUND_LIST,
      );
      return c.json(
        rows.map((row) => ({
          paymentRef: row.paymentRef,
          workingOrderId: row.workingOrderId,
          externalRef: row.externalRef,
          amount: row.amount,
          claimedAt: row.claimedAt,
          settledAt: row.settledAt,
          outcome: row.outcome,
        })),
      );
    }),
  );
}
