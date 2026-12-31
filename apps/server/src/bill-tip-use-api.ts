import type { Hono } from "hono";
import { withTransaction } from "@waitron/db";
import { readRawJsonBody } from "@waitron/server-kit";
import { decimal } from "@waitron/shared";
import { asObject, requireBillParam } from "./bill-payments-api.js";
import { payWithTip } from "./bill-tip-use.js";
import type { Logger } from "./logger.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import { moneyField, submissionIdOf } from "./till-request-fields.js";
import { assertRequestDevice, requireSession } from "./till-session.js";
import { saleDepsOf } from "./working-order-context.js";
import { gateZones } from "./zone-access.js";
import "./errors.js";

/** The body both the till and the Dashboard send, refused field by field. */
export function parseTipUse(raw: unknown) {
  const body = asObject(raw);
  return {
    submissionId: submissionIdOf(body),
    ask: {
      amount: decimal(moneyField(body.amount, "amount")),
      outstanding: decimal(moneyField(body.outstanding, "outstanding")),
    },
  };
}

export function mountBillTipUseApi(app: Hono, deps: TillApiDeps, log: Logger, run: Run): void {
  app.post("/api/working-orders/:id/use-tip", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      const id = requireBillParam(c.req.param("id"));
      await gateZones(deps, session, [{ orderId: id }]);
      const { submissionId, ask } = parseTipUse(await readRawJsonBody<unknown>(c));
      const cfg = requestCfg(deps.cfg, session);
      const { personId, sessionId } = session;
      return c.json(
        await withTransaction(deps.db, (tx) =>
          payWithTip(tx, saleDepsOf(deps, log), cfg, id, submissionId, ask, {
            personId,
            sessionId,
          }),
        ),
      );
    }),
  );
}
