import type { Hono } from "hono";
import { parseBillEditExpected } from "./bill-editing.js";
import { parseShownInvoice } from "./merge-invoice.js";
import { readRawJsonBody, requireString } from "@waitron/server-kit";
import { decimal } from "@waitron/shared";
import { asObject, receiptChoice, requireBillParam } from "./bill-payments-api.js";
import { findSubmission } from "./bill-payments.js";
import { refundProvidersOf } from "./bill-refunds.js";
import { takeTipPayment } from "./bill-tip-use.js";
import { checkBeforeRefund } from "./counted-refunds.js";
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
      const body = asObject(await readRawJsonBody<unknown>(c));
      const { submissionId, ask } = parseTipUse(body);
      const { personId, sessionId } = session;
      const refundProviderFor = refundProvidersOf({
        simulator: deps.refundSimulator ?? deps.cardProvider,
        pool: deps.pool,
      });
      const refundDeps = { ...saleDepsOf(deps, log), cfg: deps.cfg, refundProviderFor };
      if (!(await findSubmission(deps.db, id, submissionId)).payment)
        await checkBeforeRefund(refundDeps, id);
      return c.json(
        await takeTipPayment(
          { ...saleDepsOf(deps, log), disk: deps.disk, attendance: deps.attendance },
          requestCfg(deps.cfg, session),
          id,
          {
            submissionId,
            ...ask,
            ...receiptChoice(body),
            expectedEdit:
              body.expectedEdit == null ? null : parseBillEditExpected(body.expectedEdit),
            shownInvoice: parseShownInvoice(body.shownInvoice),
            ...(body.receiptLanguage === undefined
              ? {}
              : { receiptLanguage: requireString(body.receiptLanguage, "receiptLanguage") }),
          },
          { personId, sessionId },
        ),
      );
    }),
  );
}
