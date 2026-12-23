import type { Hono } from "hono";
import { withTransaction } from "@waitron/db";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import { AppError, decimal, isUuid, jobOrigin } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import type { Logger } from "./logger.js";
import type { OrdersApiDeps } from "./orders-api.js";
import { visibleOrderPerson } from "./orders-api-visibility.js";
import { invalid } from "./bill-allocation.js";
import { optionalMoney, submissionIdOf } from "./bill-payments-api.js";
import { keepOverpaidAsTip } from "./bill-overpaid.js";
import { STATUS } from "./till-api-errors.js";

const run = createErrorBoundary(
  {
    ...STATUS,
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "working_order.not_found": 404,
  },
  "orders.failed",
);

export function mountOrderMoneyApi(app: Hono, deps: OrdersApiDeps, log: Logger): void {
  app.get("/management-api/orders/:id/money", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = c.req.param("id").toLowerCase();
      if (!isUuid(id)) throw new AppError("working_order.not_found", { workingOrderId: id });
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          await visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id);
          return readBillBalance(tx, id, { showTimeZone: true, now: new Date() });
        }),
      );
    }),
  );

  const money = deps.money;
  if (!money) return;
  app.post("/management-api/orders/:id/overpaid/keep-as-tip", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = c.req.param("id").toLowerCase();
      if (!isUuid(id)) throw new AppError("working_order.not_found", { workingOrderId: id });
      const body = await readJsonBody<Record<string, unknown>>(c);
      const submissionId = submissionIdOf(body);
      const overpaid = optionalMoney(body.overpaid, "overpaid");
      if (overpaid === undefined) throw invalid("overpaid");
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const personId = await visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id);
          return keepOverpaidAsTip(
            tx,
            { ...money, db: deps.db, backend: deps.backend, log },
            { ...deps.tradingContext, origin: jobOrigin("dashboard") },
            id,
            submissionId,
            { overpaid: decimal(overpaid) },
            { personId, sessionId },
          );
        }),
      );
    }),
  );
}
