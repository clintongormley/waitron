import { withTransaction } from "@waitron/db";
import { listActivePersonsWithPermission } from "@waitron/identity";
import type { Hono } from "hono";
import type { Logger } from "./logger.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { run } from "./till-api-errors.js";
import { requireSession } from "./till-session.js";

export function mountTillAuthorizers(app: Hono, deps: TillApiDeps, log: Logger): void {
  for (const [route, permission] of [
    ["/api/refund-authorizers", "sale.refund"],
    ["/api/unpaid-departure-authorizers", "sale.void"],
    ["/api/service-day/authorizers", "venue.configure"],
  ] as const) {
    app.get(route, (c) =>
      run(c, log, async () => {
        await requireSession(deps, c);
        return c.json(
          await withTransaction(deps.db, (tx) => listActivePersonsWithPermission(tx, permission)),
        );
      }),
    );
  }
}
