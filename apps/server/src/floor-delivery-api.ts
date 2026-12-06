import { eq, sql } from "drizzle-orm";
import type { Hono } from "hono";
import {
  diningTables,
  needsMoving,
  tableInService,
  withTransaction,
  workingOrders,
  type Transaction,
} from "@waitron/db";
import { readJsonBody, requireBodyUuid } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { foodOnItsWay } from "./delivery-release.js";
import { requireTargetTable } from "./floor-today-api.js";
import { enqueueMovedSlips } from "./kitchen-ticket-moves.js";
import { readSentWork } from "./kitchen-ticket-paper.js";
import type { Logger } from "./logger.js";
import { sendingCfg } from "./made-here.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { run } from "./till-api-errors.js";
import { recheckFireSession } from "./till-order-commands.js";
import { requireSession } from "./till-session.js";
import { checkZones } from "./zone-access.js";

export function mountFloorDeliveryApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  catchUpFloor: (tx: Transaction) => Promise<unknown>,
): void {
  app.post("/api/tables/:id/move-delivery", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders" });
      const sourceId = requireTargetTable(c.req.param("id"), "sourceId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      const orderId = requireBodyUuid(body.orderId, "orderId").toLowerCase();
      const targetId = requireTargetTable(body.targetId, "targetId");
      await withTransaction(deps.db, async (tx) => {
        const current = await recheckFireSession(tx, session);
        await checkZones(tx, current, [{ orderId }, { tableId: sourceId }, { tableId: targetId }]);
        await catchUpFloor(tx);
        const {
          rows: [order],
        } = await tx.execute<{
          zone_id: string;
          delivery_table_id: string | null;
          revision: number;
          on_its_way: number;
        }>(sql`
        select zone_id, delivery_table_id, revision, ${foodOnItsWay()} as on_its_way
        from ${workingOrders} where id = ${orderId} and party_id is null
      `);
        if (order === undefined)
          throw new AppError("working_order.not_found", { workingOrderId: orderId });
        if (order.delivery_table_id !== sourceId || !order.on_its_way)
          throw new AppError("working_order.out_of_date", {
            workingOrderId: orderId,
            revision: order.revision,
          });
        if (sourceId === targetId)
          throw new AppError("management.request_invalid", { field: "targetId" });
        const {
          rows: [target],
        } = await tx.execute<{
          zone_id: string;
          in_service: number;
          taken_off: number;
          needs_clearing_since: string | null;
          needs_moving: number;
        }>(sql`
        select zone_id, ${tableInService(diningTables.id)} as in_service, taken_off,
          needs_clearing_since, ${needsMoving(diningTables.id)} as needs_moving
        from ${diningTables} where id = ${targetId}
      `);
        const table = { tableId: targetId };
        if (target === undefined) throw new AppError("table.not_found", table);
        if (target.zone_id !== order.zone_id) throw new AppError("table.delivery_other_zone", {});
        if (!target.in_service) throw new AppError("table.not_on_today_plan", table);
        if (target.taken_off) throw new AppError("table.taken_off", table);
        if (target.needs_clearing_since !== null) throw new AppError("table.needs_clearing", table);
        if (target.needs_moving) throw new AppError("table.needs_moving", table);
        const before = await readSentWork(tx, orderId);
        await tx
          .update(workingOrders)
          .set({ deliveryTableId: targetId })
          .where(eq(workingOrders.id, orderId));
        await enqueueMovedSlips(
          tx,
          sendingCfg(requestCfg(deps.cfg, current), c, current.device),
          before,
          orderId,
        );
      });
      return c.body(null, 200);
    }),
  );
}
