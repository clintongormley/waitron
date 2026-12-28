import type { Hono } from "hono";
import { withIssuanceTransaction } from "@waitron/core";
import { withTransaction } from "@waitron/db";
import { authorize, type PinThrottle } from "@waitron/identity";
import { createErrorBoundary, readRawJsonBody } from "@waitron/server-kit";
import { saleId as brandSaleId } from "@waitron/shared";
import { invalid } from "./bill-allocation.js";
import { asObject } from "./bill-payments-api.js";
import { parseCorrectiveDelivery } from "./corrective-delivery.js";
import {
  changeCustomer,
  readCustomerChange,
  readCustomerChangeOutcome,
  type CustomerChangeDeps,
  type CustomerChangeFiled,
} from "./customer-change.js";
import { uuidOf } from "./invoice-corrections.js";
import { checkedInvoiceRecipient } from "./invoice-selection.js";
import type { Logger } from "./logger.js";
import { isServiceCommandRecorded, runServiceCommand } from "./parties.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { requestCfg } from "./request-config.js";
import { paymentSaleOf } from "./sale-payments.js";
import { overrideOf, pathId } from "./tender-refund-api.js";
import { checkAccess } from "./tender-refund-authorization.js";
import { STATUS } from "./till-api-errors.js";
import type { TillApiDeps } from "./till-api-deps.js";
import { overridePinAttempts } from "./till-request-fields.js";
import { assertRequestDevice, requireSession } from "./till-session.js";
import type { WaitingChange } from "./waiting-customer-change.js";
import { saleDepsOf } from "./working-order-context.js";
import "./errors.js";

/** Change customer's read, and its write, which corrects the same customer's details or reissues
 * the invoice, or on a reopened bill leaves the customer waiting for its close. */
export function mountCustomerChangeApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  pinThrottle: PinThrottle,
): void {
  const changeDeps: CustomerChangeDeps = saleDepsOf(deps, log);
  const run = createErrorBoundary(
    {
      ...STATUS,
      "sale.not_found": 404,
      "customer_change.give_back_open": 409,
      "customer_change.unanswered": 409,
      "invoice_correction.refund_pending": 409,
      "submission.id_reused": 409,
    },
    "customer_change.failed",
  );
  app.get("/api/transactions/:saleId/customer-change", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { passive: true });
      const cfg = requestCfg(deps.cfg, session),
        saleId = brandSaleId(pathId(c.req.param("saleId"), "sale"));
      const result = await withTransaction(deps.db, async (tx) => {
        // The clock first, so a box waiting for its time reads no sale.
        await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
        const contactId = await paymentSaleOf(tx, saleId);
        const device = await checkAccess(tx, session, contactId);
        return readCustomerChange(tx, changeDeps, cfg, device, { saleId, contactId });
      });
      return c.json(result);
    }),
  );
  app.post("/api/transactions/:saleId/customer-change", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c);
      await assertRequestDevice(deps, c, session);
      const cfg = requestCfg(deps.cfg, session),
        saleId = brandSaleId(pathId(c.req.param("saleId"), "sale"));
      const body = asObject(await readRawJsonBody<unknown>(c));
      const submissionId = uuidOf(body.submissionId, "submissionId");
      const recipient = checkedInvoiceRecipient(deps.backend, body.recipient);
      const delivery =
        body.correctiveDelivery === undefined
          ? undefined
          : parseCorrectiveDelivery(body.correctiveDelivery);
      const { latestNumber: shownNumber } = body;
      if (shownNumber !== undefined && typeof shownNumber !== "string")
        throw invalid("latestNumber");
      const override = overrideOf(body);
      const attempts = overridePinAttempts(pinThrottle, session.deviceId);
      const toCheck = await overrideToCheck(
        deps.db,
        { sessionId: session.sessionId, permission: "sale.rectify" },
        override,
      );
      const result = await withPinCheckAhead(deps.db, toCheck, attempts, (checked) =>
        withIssuanceTransaction(
          deps.db,
          async (tx) => {
            // Keyed by the sale, which no working order shares an id with.
            const scope = { kind: "bill", workingOrderId: saleId } as const;
            // A resend of a filed change is answered while the box waits for its time, as a
            // give-back's or a completed refund's resend is; a new one is refused before the sale
            // is read.
            if (!(await isServiceCommandRecorded(tx, scope, submissionId)))
              await deps.backend.refuseUntilRecordable(tx, deps.clock.now());
            const contactId = await paymentSaleOf(tx, saleId);
            const device = await checkAccess(tx, session, contactId);
            const authz = { sessionId: session.sessionId, override: withCheck(override, checked) };
            // Here as well as in core, so that wrong PINs are counted and a resend is checked too.
            await authorize(tx, { ...authz, permission: "sale.rectify" }, attempts);
            const filed = await runServiceCommand<CustomerChangeFiled | WaitingChange>(
              tx,
              scope,
              submissionId,
              "customer_change",
              { saleId, recipient, delivery: delivery ?? null },
              () =>
                changeCustomer(
                  tx,
                  changeDeps,
                  cfg,
                  { saleId, contactId },
                  {
                    recipient,
                    ...(delivery !== undefined && { delivery }),
                    shownReopened: body.reopened === true,
                    ...(shownNumber !== undefined && { shownNumber }),
                  },
                  { device, personId: session.personId, authz },
                ),
            );
            return readCustomerChangeOutcome(tx, changeDeps, cfg, filed);
          },
          log,
        ),
      );
      return c.json(result);
    }),
  );
}
