import type { Hono } from "hono";
import { eq } from "drizzle-orm";
import { readWaitingCustomers, withIssuanceTransaction } from "@waitron/core";
import { withTransaction, workingOrders, type Transaction } from "@waitron/db";
import { authorize, type PinThrottle } from "@waitron/identity";
import { readRawJsonBody, requireBodyUuid, requireEnum } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { refuseOtherEditor } from "./bill-editing.js";
import { asObject } from "./bill-payments-api.js";
import { reopenBill } from "./bill-reopen.js";
import {
  closeAndDeliverReopenedBill,
  closeReopenedBill,
  emailClosedBill,
  ownSaleOf,
  printClosedBill,
  type ReopenCloseHow,
} from "./bill-reopen-close.js";
import { assertBillHasNoUnsent } from "./bill-unsent.js";
import { assertMayReopenPrinted, assertProfileAction } from "./device-session.js";
import { requestEmailDelivery } from "./invoice-delivery-actions.js";
import type { Logger } from "./logger.js";
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import { overrideToCheck, withCheck, withPinCheckAhead } from "./pin-check-ahead.js";
import { enqueueReceiptReprint } from "./receipt-print.js";
import { billCopiesOf, billDocumentsOf, type ReceiptCopy } from "./receipt-version.js";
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

/** Reopen a closed bill, and close a reopened one. Both POSTs answer the bill as {@link readBill} reads
 * it, except that a Counter order, once closed, is read sent or paid, and that `/reopen` adds
 * `atTable: false` for Counter orders and finished tables. */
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
      const cfg = requestCfg(deps.cfg, session);
      const id = requireUuidId(c.req.param("id"), "working_order.not_found").toLowerCase();
      const body = asObject(await readRawJsonBody<unknown>(c));
      const how = CLOSE_HOW[requireEnum(body.how, "how", ["unchanged", "print", "email"])];
      // The close prints on the till's own receipt printer; like Print the bill, it takes no printer
      // from the request.
      if (body.printerId !== undefined)
        throw new AppError("management.request_invalid", { field: "printerId" });
      const expectedRevision = requireRevision(body.expectedRevision, "expectedRevision");
      if (how === "printed") assertProfileAction(session.device, "print-receipt", "receipt");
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
          const answered = () =>
            bill.partyId === null
              ? readClosedCounterOrder(tx, id)
              : readBill(tx, cfg, id, bill.partyId);
          if (how !== "unchanged" && (await readWaitingCustomers(tx, [id])).has(id)) {
            const pressed = { ...cfg, receiptWay: { billId: id, email: email?.recipient ?? null } };
            await closeAndDeliverReopenedBill(tx, deps, pressed, id, session.personId, () => how);
            return answered();
          }
          const { correctiveSaleId } = await closeReopenedBill(tx, deps, cfg, id, how, {
            personId: session.personId,
          });
          if (how === "printed") {
            const { owedEarlier } = await billCopiesOf(
              deps.backend,
              tx,
              cfg,
              id,
              await ownSaleOf(tx, id),
            );
            await printClosedBill(tx, deps, cfg, id, correctiveSaleId, session.personId);
            await deliverOwedEarlier(
              tx,
              owedEarlier,
              session.personId,
              async ({ saleId, readTicket }: ReceiptCopy) =>
                enqueueReceiptReprint(
                  tx,
                  cfg,
                  await readTicket(),
                  saleId,
                  undefined,
                  session.personId,
                ),
            );
          }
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

/** The bill `id`'s party, once its revision is `expectedRevision`. */
async function requireRevisionOf(
  tx: Transaction,
  id: string,
  expectedRevision: number,
): Promise<{ partyId: string | null }> {
  const [bill] = await tx
    .select({ revision: workingOrders.revision, partyId: workingOrders.partyId })
    .from(workingOrders)
    .where(eq(workingOrders.id, id));
  if (bill === undefined) throw new AppError("working_order.not_found", { workingOrderId: id });
  if (bill.revision !== expectedRevision)
    throw new AppError("working_order.out_of_date", {
      workingOrderId: id,
      revision: bill.revision,
    });
  return { partyId: bill.partyId };
}
