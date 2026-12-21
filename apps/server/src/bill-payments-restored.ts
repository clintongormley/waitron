import { assertTakesTender } from "./device-session.js";
import { withIssuanceTransaction } from "@waitron/core";
import { authorize, authorizeByPin, type PinThrottle } from "@waitron/identity";
import { readJsonBody, requireUuidParam, type Logger } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { Hono } from "hono";
import { billPaymentIsLive } from "./bill-reader-payment.js";
import { restoredCardIds } from "./find-bill-bills.js";
import { PAYMENTS_MANAGE } from "./payments-api-deps.js";
import { parseAttestation } from "./payments-request-fields.js";
import { attestBillPayment } from "./payments-resolution-routes.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { recordRestoredAdvance } from "./receipt-undelivered.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import { overridePinAttempts, parseOverrideField } from "./till-request-fields.js";
import { assertRequestDevice, assertStillSignedIn, requireSession } from "./till-session.js";
import { requireEconomicWrite } from "./trading-admission.js";
import { checkZones } from "./zone-access.js";

export function mountRestoredCard(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
) {
  app.post("/api/working-orders/:id/payments/:paymentId/attest", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      assertTakesTender(session.device, "reader-card");
      const bill = requireUuidParam(c.req.param("id"), "WorkingOrderId");
      const id = requireUuidParam(c.req.param("paymentId"), "BillPaymentId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      const { outcome, note } = parseAttestation(body, ["received", "failed"] as const);
      const override = parseOverrideField(body.override);
      if (!override) throw new AppError("pin.invalid", {});
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const permission = PAYMENTS_MANAGE;
      const credential = await overrideToCheck(
        deps.db,
        { sessionId: session.sessionId, permission },
        override,
        true,
      );
      const answer = await withPinCheckAhead(deps.db, credential, attempts, (checked) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            await assertStillSignedIn(tx, session);
            await authorize(tx, { sessionId: session.sessionId, permission: "payment.take" });
            await checkZones(tx, session, [{ orderId: bill }]);
            const { authorizedBy } = await authorizeByPin(
              tx,
              { permission, override: withCheck(override, checked)! },
              attempts,
            );
            await requireEconomicWrite(tx, deps.cfg, deps.admission);
            await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
            // With no provider row, only the primary owns collection.
            if (
              !deps.isPrimary?.() ||
              billPaymentIsLive(deps.db, id) ||
              !(await restoredCardIds(tx, bill)).includes(id)
            )
              throw new AppError("bill.payment_not_stuck", { paymentId: id });
            const result = await attestBillPayment(
              tx,
              { ...deps, log },
              id,
              authorizedBy,
              outcome,
              note,
            );
            if (result.outcome === "not_charged") return result;
            const advanceSaleId = await recordRestoredAdvance(tx, id, authorizedBy);
            return { ...result, advanceSaleId };
          },
          log,
        ),
      );
      return c.json(answer);
    }),
  );
}
