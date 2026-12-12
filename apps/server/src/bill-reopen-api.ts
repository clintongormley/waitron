import type { Hono } from "hono";
import { withTransaction } from "@waitron/db";
import type { PinThrottle } from "@waitron/identity";
import { readRawJsonBody } from "@waitron/server-kit";
import { asObject } from "./bill-payments-api.js";
import { reopenBill } from "./bill-reopen.js";
import { assertMayReopenPrinted } from "./device-session.js";
import type { Logger } from "./logger.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import { readTillPartyBills } from "./till-party-bills.js";
import {
  overridePinAttempts,
  parseOverrideField,
  requireRevision,
  requireUuidId,
} from "./till-request-fields.js";
import { assertRequestDevice, requireSession } from "./till-session.js";
import { readHeldOrder } from "./working-order-held-read.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

/**
 * Reopen a closed bill. Answers the bill as the till reads it next: a table's as
 * `GET /api/parties/:id/bills` does, a Counter order's as `GET /api/working-orders/:id` does.
 */
export function mountBillReopenApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
): void {
  app.post("/api/working-orders/:id/reopen", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      assertMayReopenPrinted(session.device, { stopsDishes: false });
      const { personId, sessionId } = session;
      const cfg = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_found").toLowerCase();
      const body = asObject(await readRawJsonBody<unknown>(c));
      const expectedRevision = requireRevision(body.expectedRevision, "expectedRevision");
      const approver = parseOverrideField(body.approver, "approver");
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const toCheck = await overrideToCheck(
        deps.db,
        { sessionId, permission: "sale.rectify" },
        approver,
      );
      const answer = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
        withTransaction(deps.db, async (tx) => {
          await checkZones(tx, session, [{ orderId: id }]);
          const { partyId } = await reopenBill(
            tx,
            deps,
            cfg,
            id,
            expectedRevision,
            { personId, sessionId, attempts },
            withCheck(approver, checked),
          );
          // Read before the commit, so an answer that cannot be read leaves the bill closed.
          if (partyId === null) return readHeldOrder(tx, id);
          const bills = await readTillPartyBills(tx, deps, cfg, log, partyId);
          return bills.find((bill) => bill.workingOrderId === id)!;
        }),
      );
      return c.json(answer);
    }),
  );
}
