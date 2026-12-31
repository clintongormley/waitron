import { authorize, authorizeApproval, type PinThrottle } from "@waitron/identity";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { overridePinAttempts, parseOverrideField } from "./till-request-fields.js";
import type { Context, Hono } from "hono";
import { withTransaction } from "@waitron/db";
import { AppError } from "@waitron/shared";
import { readRawJsonBody, requireUuidParam } from "@waitron/server-kit";
import { refundProvidersOf } from "./bill-refunds.js";
import { readTillBill } from "./guest-split.js";
import type { Logger } from "./logger.js";
import { sendingCfg } from "./made-here.js";
import { requestCfg } from "./request-config.js";
import { countRefundIn, checkCountedRefund } from "./tender-refund-sends.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import { assertStillSignedIn, assertRequestDevice, requireSession } from "./till-session.js";
import { assertTakesTender } from "./device-session.js";
import { gateZones } from "./zone-access.js";

export function mountRefundChecks(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  throttle: PinThrottle,
) {
  const check = (c: Context, count: boolean) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertRequestDevice(deps, c, session);
      if (count) assertTakesTender(session.device, "reader-card");
      const id = requireUuidParam(c.req.param("id") ?? "", "WorkingOrderId");
      await gateZones(deps, session, [{ orderId: id }]);
      const refundId = requireUuidParam(c.req.param("refundId") ?? "", "BillRefundId");
      const bill = () =>
        withTransaction(deps.db, (tx) => readTillBill(tx, deps, id, deps.clock.now().instant));
      const before = await bill();
      const refund = before.payments.flatMap((p) => p.refunds).find((r) => r.id === refundId);
      if (!refund) throw new AppError("bill.refund_not_found", { refundId });
      if (refund.state !== "pending") return c.json(before);
      const permission = "sale.refund";
      const { sessionId } = session;
      const auth = { sessionId, permission };
      const attempts = overridePinAttempts(throttle, session.deviceId);
      const override = count
        ? parseOverrideField((await readRawJsonBody<{ override?: unknown }>(c))?.override)
        : undefined;
      const toCheck = await overrideToCheck(deps.db, auth, override);
      const approval = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
        withTransaction(deps.db, async (tx) => {
          await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
          if (count)
            return authorize(tx, { ...auth, override: withCheck(override, checked) }, attempts);
        }),
      );
      if (
        count &&
        (!refund.sentAt || deps.clock.now().instant.getTime() - Date.parse(refund.sentAt) < 60000)
      )
        return c.json(before);
      const providerDeps = {
        ...deps,
        cfg: sendingCfg(requestCfg(deps.cfg, session), c, session.device),
        refundProviderFor: refundProvidersOf({
          simulator: deps.refundSimulator ?? deps.cardProvider,
          pool: deps.pool,
        }),
      };
      // The provider wait stays outside the write transaction. A different till may finish first.
      const result = await checkCountedRefund(providerDeps, refundId);
      const kind = result?.silent ? "silent" : result?.lookup?.kind;
      if (approval && (kind === "silent" || kind === "none" || kind === "unreachable")) {
        await withTransaction(deps.db, async (tx) => {
          await assertStillSignedIn(tx, session);
          await authorizeApproval(tx, { personId: approval.authorizedBy, permission });
          await countRefundIn(tx, providerDeps, refundId, approval.authorizedBy, kind);
        });
      }
      return c.json(await bill());
    });
  app.post("/api/working-orders/:id/refunds/:refundId/check", (c) => check(c, false));
  app.post("/api/working-orders/:id/refunds/:refundId/count", (c) => check(c, true));
}
