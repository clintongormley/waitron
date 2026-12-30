import type { Hono } from "hono";
import { readWaitingCustomers, withIssuanceTransaction } from "@waitron/core";
import { withTransaction, type Transaction } from "@waitron/db";
import type { PinThrottle } from "@waitron/identity";
import { readRawJsonBody, requireBodyUuid, requireEnum } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { asObject } from "./bill-payments-api.js";
import { reopenBill } from "./bill-reopen.js";
import {
  closeAndDeliverReopenedBill,
  closeAndPrintReopenedBill,
  closeReopenedBill,
  emailClosedBill,
  ownSaleOf,
  type ReopenCloseHow,
} from "./bill-reopen-close.js";
import { requireRevisionOf } from "./bill-reopen-state.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { readEmailNow } from "./corrective-delivery.js";
import { assertMayReopenPrinted } from "./device-session.js";
import { requestEmailDelivery } from "./invoice-delivery-actions.js";
import type { Logger } from "./logger.js";
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { billDocumentsOf, readBillTicket } from "./receipt-version.js";
import { deviceMayPrintReceipts } from "./receipt-print.js";
import { readClosingCorrection } from "./refund-receipt-way.js";
import { requestCfg } from "./request-config.js";
import type { TillApiDeps } from "./till-api-deps.js";
import type { Run } from "./till-api-errors.js";
import { readClosingCorrection } from "./refund-receipt-way.js";
import { readBillReopening, readBillsOffTable } from "./reopened-bill-read.js";
import { readTillPartyBills } from "./till-party-bills.js";
import {
  overridePinAttempts,
  parseOverrideField,
  requireRecipient,
  requireRevision,
  requireUuidId,
} from "./till-request-fields.js";
import {
  assertRequestDevice,
  maySeeCorrectionAddress,
  requireSession,
  withSessionRead,
} from "./till-session.js";
import { holdReceiptDiscountsAgain } from "./split-after-print-discounts.js";
import { readClosedCounterOrder, readHeldOrder } from "./working-order-held-read.js";
import { checkZones } from "./zone-access.js";
import "./errors.js";

/** Reopen a closed bill, and close a reopened one. Each answers the bill as {@link readBill} reads it,
 * except that a Counter order, once closed, is read sent or paid. A close with Print also answers
 * `invoice` and, when it filed one, `correction`, as a payment that closes the bill does; its `way`
 * is `listed` when it was not printed. */
export function mountBillReopenApi(
  app: Hono,
  deps: TillApiDeps,
  log: Logger,
  run: Run,
  pinThrottle: PinThrottle,
): void {
  app.get("/api/working-orders/:id/reopening", (c) =>
    run(c, log, async () => {
      const answer = await withSessionRead(deps, c, async (tx, session) => {
        await authorize(tx, { sessionId: session.sessionId, permission: "payment.take" });
        await assertRequestDevice(deps, c, session);
        assertMayReopenPrinted(session.device, { stopsDishes: false });
        const cfg = requestCfg(deps.cfg, session);
        const id = requireUuidId(c.req.param("id"), "working_order.not_found").toLowerCase();
        await checkZones(tx, session, [{ orderId: id }]);
        const bill = await readBillReopening(tx, deps, cfg, log, id);
        if (
          !bill.reopened &&
          bill.closedAt &&
          bill.receipt &&
          (await maySeeCorrectionAddress(deps, c, session))
        ) {
          const correction = await readClosingCorrection(tx, id);
          if (correction?.saleId === bill.receipt.saleId) return { ...bill, correction };
        }
        return bill;
      });
      return c.json(answer);
    }),
  );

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
          await holdReceiptDiscountsAgain(tx, id);
          // Read before the commit, so an answer that cannot be read leaves the bill closed.
          const bill = await readBill(tx, cfg, id, partyId);
          return (await readBillsOffTable(tx, [id])).has(id) ? { ...bill, atTable: false } : bill;
        }),
      );
      return c.json(answer);
    }),
  );

  app.post("/api/working-orders/:id/close-reopened", (c) =>
    run(c, log, async () => {
      const session = await requireSession(deps, c, { permission: "payment.take" });
      await assertRequestDevice(deps, c, session);
      assertMayReopenPrinted(session.device, { stopsDishes: false });
      const requested = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_found").toLowerCase();
      const body = asObject(await readRawJsonBody<unknown>(c));
      const how = CLOSE_HOW[requireEnum(body.how, "how", ["unchanged", "print", "email"])];
      // Like Print the bill, the close takes no printer from the request.
      if (body.printerId !== undefined)
        throw new AppError("management.request_invalid", { field: "printerId" });
      const expectedRevision = requireRevision(body.expectedRevision, "expectedRevision");
      const email =
        how === "emailed"
          ? {
              recipient: requireRecipient(body.recipient),
              requestKey: requireBodyUuid(body.requestKey, "requestKey"),
            }
          : undefined;
      const answer = await withIssuanceTransaction(
        deps.db,
        async (tx) => {
          await checkZones(tx, session, [{ orderId: id }]);
          const bill = await requireRevisionOf(tx, id, expectedRevision);
          // As Print the bill does: closing would strand dishes still being entered.
          await refuseOtherEditor(tx, id, session.personId);
          await assertBillHasNoUnsent(tx, id);
          const { deviceId } = requested.origin;
          const cfg = {
            ...requested,
            printsNothing: !(await deviceMayPrintReceipts(tx, deviceId)),
          };
          const answered = () =>
            bill.partyId === null
              ? readClosedCounterOrder(tx, id)
              : readBill(tx, cfg, id, bill.partyId);
          if (how === "printed") {
            await closeAndPrintReopenedBill(tx, deps, cfg, id, session.personId);
            const correction = await readClosingCorrection(tx, id);
            return {
              ...(await answered()),
              invoice: await readBillTicket(deps.backend, tx, cfg, id),
              ...(correction && { correction }),
            };
          }
          if (email !== undefined && (await readWaitingCustomers(tx, [id])).has(id)) {
            if (!(await readEmailNow(tx, deps, await ownSaleOf(tx, id))).emailAvailable)
              throw new AppError("invoice_delivery.email_unavailable", {});
            const pressed = { ...cfg, receiptWay: { billId: id, email: email.recipient } };
            await closeAndDeliverReopenedBill(tx, deps, pressed, id, session.personId, () => how);
            return answered();
          }
          const { correctiveSaleId } = await closeReopenedBill(tx, deps, cfg, id, how, {
            personId: session.personId,
          });
          if (email !== undefined) {
            const { owedEarlier } = await billDocumentsOf(
              tx,
              id,
              await ownSaleOf(tx, id),
              email.requestKey,
            );
            const request = {
              ...email,
              personId: session.personId,
              transport: async () => (await deps.invoiceEmailAvailable?.(tx)) === true,
            };
            await emailClosedBill(tx, id, correctiveSaleId, request);
            await deliverOwedEarlier(tx, owedEarlier, session.personId, (saleId) =>
              requestEmailDelivery(tx, saleId, request),
            );
          }
          return answered();
        },
        log,
      );
      return c.json(answer);
    }),
  );

  /** The bill `id` as the till reads it next: a table's as `GET /api/parties/:id/bills` does, a
   * Counter order's as `GET /api/working-orders/:id` does. */
  async function readBill(
    tx: Transaction,
    cfg: ReturnType<typeof requestCfg>,
    id: string,
    partyId: string | null,
  ) {
    if (partyId === null) return readHeldOrder(tx, id);
    const bills = await readTillPartyBills(tx, deps, cfg, log, partyId);
    return bills.find((bill) => bill.workingOrderId === id)!;
  }
}

const CLOSE_HOW = {
  unchanged: "unchanged",
  print: "printed",
  email: "emailed",
} as const satisfies Record<string, ReopenCloseHow>;
