import type { Hono } from "hono";
import { withTransaction } from "@waitron/db";
import { prepareCloseWithoutPaying } from "./close-without-paying.js";
import type { Logger } from "./logger.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import { requireTabParam } from "./till-request-fields.js";
import { requireSession } from "./till-session.js";
import { checkZones } from "./zone-access.js";

export function mountCloseWithoutPayingApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
): void {
  app.get("/api/bills/:id/close-without-paying", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { action: "take-orders", passive: true });
      const cfg = requestCfg(deps.cfg, session);
      const billId = requireTabParam(c.req.param("id")).toLowerCase();
      const { view } = await withTransaction(deps.db, async (tx) => {
        await checkZones(tx, session, [{ orderId: billId }]);
        return prepareCloseWithoutPaying(tx, deps, cfg, billId, session.personId);
      });
      return c.json(view);
    }),
  );
}
