import type { Transaction } from "@waitron/db";
import { listAbandonedRefundOutcomes } from "@waitron/payments";
import { type Logger, requireManagementSession } from "@waitron/server-kit";
import type { Hono } from "hono";
import type { Permission } from "@waitron/identity";
import { sql } from "drizzle-orm";
import { LISTED_BILL } from "./orders-list.js";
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
        async (tx) => {
          const outcomes = await listAbandonedRefundOutcomes(
            tx,
            "sumup",
            undefined,
            false,
            "orders",
          );
          if (!outcomes.length) return [];
          const ids = outcomes.map((row) => row.workingOrderId);
          const listed = await tx.execute<{ id: string }>(sql`
            select wo.id from working_orders wo
            where wo.id in (select value from json_each(${JSON.stringify(ids)})) and ${LISTED_BILL}`);
          const visible = new Set(listed.rows.map((row) => row.id));
          return outcomes.map((row) => ({ ...row, hiddenBill: !visible.has(row.workingOrderId) }));
        },
        STUCK_REFUND_LIST,
      );
      return c.json(
        rows.map((row) => ({
          paymentRef: row.paymentRef,
          workingOrderId: row.workingOrderId,
          ...(row.hiddenBill ? { hiddenBill: true } : {}),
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
