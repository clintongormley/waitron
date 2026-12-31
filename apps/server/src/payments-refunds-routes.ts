import "./errors.js";
import {
  type Transaction,
  refunds as refundRows,
  tenders,
  billPayments,
  workingOrders,
  devices,
  persons,
  sales,
  invoiceSeries,
} from "@waitron/db";
import type { Permission } from "@waitron/identity";
import { payments } from "@waitron/payments";
import {
  type Logger,
  requireManagementSession,
  requireUuidParam,
  readJsonBody,
} from "@waitron/server-kit";
import { centsToDecimal, AppError } from "@waitron/shared";
import { countedSql, week } from "./counted-refunds.js";
import { eq, sql, and, or, gt, isNull } from "drizzle-orm";
import type { Hono } from "hono";
import { refundProvidersOf } from "./bill-refunds.js";
import { paymentOrderLabelFields, withPaymentOrderLabels } from "./current-order-label.js";
import { STUCK_REFUND_LIST, type PaymentsApiDeps } from "./payments-api-deps.js";
import { run } from "./payments-api-errors.js";
import { parseAttestation } from "./payments-request-fields.js";
import {
  tenderRefundIsLive,
  resumeBillCardRefund,
  attestBillCardRefundIn,
  readStuckTenderRefund,
  claimTenderRefund,
  resolveClaimedTenderRefund,
  attestTenderRefundIn,
} from "./tender-refund-sends.js";
import { toTenderRefundView } from "./tender-refunds.js";

const REFUND_DECIDE: Permission = "sale.refund";

export function mountPaymentsRefundRoutes(
  app: Hono,
  deps: PaymentsApiDeps,
  log: Logger,
  gated: <T>(
    sessionId: string,
    fn: (tx: Transaction, personId: string) => Promise<T>,
    permission?: Permission | readonly Permission[],
  ) => Promise<T>,
  pinGated: <T>(
    sessionId: string,
    pin: unknown,
    fn: (tx: Transaction, personId: string) => Promise<T>,
    permission?: Permission,
  ) => Promise<T>,
  refuseUntilRecordable: (tx: Transaction) => Promise<void>,
): void {
  const refundDeps = {
    db: deps.db,
    backend: deps.backend,
    admission: deps.admission,
    cfg: deps.cfg,
    clock: deps.clock,
    attendance: deps.attendance,
    invoiceEmailAvailable: deps.invoiceEmailAvailable,
    refundProviderFor: refundProvidersOf({ simulator: deps.simulator, pool: deps.pool }),
    clockUnconfirmed: deps.clockUnconfirmed,
  };

  app.get("/management-api/payments/bill-refunds", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const rows = await gated(
        sessionId,
        async (tx) => {
          const correctionOpen = sql<number>`${refundRows.counted} = 1 and exists (
            select 1 from invoice_correction_refunds leg
            join invoice_corrections c on c.id = leg.invoice_correction_id
            where leg.tender_refund_id = ${refundRows.id} and c.state = 'open'
              and exists (select 1 from refunds late where late.late_refund_of = ${refundRows.id}
                and late.state = 'completed'))`;
          const cutoff = new Date(deps.clock.now().instant.getTime() - week).toISOString();
          const rows = await tx
            .select({
              refundId: refundRows.id,
              correctionOpen,
              countedBy: persons.displayName,
              countedAt: refundRows.failedAt,
              billPaymentId: billPayments.id,
              workingOrderId: billPayments.workingOrderId,
              orderNumber: workingOrders.orderNumber,
              ...paymentOrderLabelFields,
              source: refundRows.source,
              deviceId: refundRows.deviceId,
              deviceName: devices.label,
              appliedAmount: refundRows.appliedAmount,
              tipAmount: refundRows.tipAmount,
              reason: refundRows.reason,
              requestedAt: refundRows.createdAt,
              sentAt: refundRows.sentAt,
              sendCount: refundRows.sendCount,
              provider: sql<string | null>`coalesce(${payments.provider}, ${refundRows.provider})`,
            })
            .from(refundRows)
            .leftJoin(
              tenders,
              and(
                eq(tenders.id, refundRows.tenderId),
                eq(refundRows.counted, true),
                eq(refundRows.method, "card"),
                eq(refundRows.manual, false),
              ),
            )
            .innerJoin(
              billPayments,
              eq(
                billPayments.id,
                sql`coalesce(${refundRows.billPaymentId}, ${tenders.billPaymentId})`,
              ),
            )
            .innerJoin(workingOrders, eq(workingOrders.id, billPayments.workingOrderId))
            .leftJoin(devices, eq(devices.id, refundRows.deviceId))
            .leftJoin(payments, eq(payments.billPaymentId, billPayments.id))
            .leftJoin(persons, eq(persons.id, refundRows.attestedBy))
            .where(
              or(
                eq(refundRows.state, "pending"),
                correctionOpen,
                and(
                  countedSql,
                  eq(refundRows.counted, true),
                  isNull(refundRows.reviewedBy),
                  gt(refundRows.sentAt, cutoff),
                ),
              ),
            )
            .orderBy(refundRows.createdAt, sql`${refundRows}.rowid`);
          return withPaymentOrderLabels(tx, rows);
        },
        STUCK_REFUND_LIST,
      );
      return c.json(
        rows
          .filter((row) => !tenderRefundIsLive(deps.db, row.refundId))
          .map(({ countedBy, countedAt, correctionOpen, ...row }) => ({
            ...(correctionOpen ? { correctionOpen: true } : {}),
            ...row,
            ...(countedAt && { countedBy, countedAt }),
            appliedAmount: centsToDecimal(row.appliedAmount),
            tipAmount: centsToDecimal(row.tipAmount),
          })),
      );
    }),
  );

  // Looks the refund up at its provider and records what that settles; for a provider whose key
  // is still kept, a refund it has no record of is sent again under the same key. An empty lookup
  // fails only a refund that the copy of a box replaced in an emergency shows unsent.
  app.post("/management-api/payments/bill-refunds/:id/resolve", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireUuidParam(c.req.param("id"), "BillRefundId");
      await gated(sessionId, refuseUntilRecordable, REFUND_DECIDE);
      const resumed = await resumeBillCardRefund(refundDeps, id, "manager");
      if (!resumed.claimed) throw new AppError("bill.refund_not_stuck", { refundId: id });
      if (resumed.refund.state !== "pending") return c.json({ outcome: resumed.refund.state });
      const { lookup } = resumed;
      throw new AppError("bill.refund_outcome_unconfirmed", {
        refundId: id,
        reason:
          resumed.resent || lookup === null || lookup.kind === "match"
            ? "pending"
            : lookup.kind === "none"
              ? "not_found"
              : lookup.kind,
      });
    }),
  );

  // A manager records the outcome the provider confirmed (design §6b): only with a note, and with
  // their own PIN entered again.
  app.post("/management-api/payments/bill-refunds/:id/attest", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireUuidParam(c.req.param("id"), "BillRefundId");
      const { outcome, note, pin } = parseAttestation(
        await readJsonBody<Record<string, unknown>>(c),
        ["completed", "failed"] as const,
      );
      const refund = await pinGated(
        sessionId,
        pin,
        async (tx, personId) => {
          await refuseUntilRecordable(tx);
          return attestBillCardRefundIn(tx, refundDeps, id, outcome, {
            attestedBy: personId,
            note,
          });
        },
        REFUND_DECIDE,
      );
      return c.json({ outcome: refund.state });
    }),
  );
  app.get("/management-api/payments/tender-refunds", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const rows = await gated(
        sessionId,
        (tx) =>
          tx
            .select({
              refund: refundRows,
              workingOrderId: sales.workingOrderId,
              invoiceNumber: sales.invoiceNumber,
              seriesCode: invoiceSeries.code,
            })
            .from(refundRows)
            .innerJoin(sales, eq(sales.id, refundRows.saleId))
            .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
            .where(
              and(
                eq(refundRows.state, "pending"),
                eq(refundRows.method, "card"),
                eq(refundRows.manual, false),
              ),
            )
            .orderBy(refundRows.createdAt, sql`${refundRows}.rowid`),
        STUCK_REFUND_LIST,
      );
      return c.json(
        rows
          .filter(({ refund }) => !tenderRefundIsLive(deps.db, refund.id))
          .map(({ refund, workingOrderId, invoiceNumber, seriesCode }) => ({
            ...toTenderRefundView(refund),
            workingOrderId,
            invoiceNumber: `${seriesCode}/${invoiceNumber}`,
            reason: refund.reason,
            provider: refund.provider,
            providerPaymentRef: refund.providerPaymentRef,
          })),
      );
    }),
  );
  app.post("/management-api/payments/tender-refunds/:id/resolve", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireUuidParam(c.req.param("id"), "TenderRefundId").toLowerCase();
      let release: (() => void) | undefined;
      try {
        await gated(
          sessionId,
          async (tx) => {
            await refuseUntilRecordable(tx);
            await readStuckTenderRefund(tx, deps.db, id);
            release = claimTenderRefund(deps.db, id);
          },
          REFUND_DECIDE,
        );
        const held = release!;
        release = undefined;
        const refund = await resolveClaimedTenderRefund(refundDeps, id, "manager", held);
        if (refund.state === "pending")
          throw new AppError("tender.refund_outcome_unconfirmed", { refundId: id });
        return c.json({ outcome: refund.state });
      } catch (error) {
        release?.();
        throw error;
      }
    }),
  );
  app.post("/management-api/payments/tender-refunds/:id/attest", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireUuidParam(c.req.param("id"), "TenderRefundId").toLowerCase();
      const { outcome, note, pin } = parseAttestation(
        await readJsonBody<Record<string, unknown>>(c),
        ["completed", "failed"] as const,
      );
      const refund = await pinGated(
        sessionId,
        pin,
        async (tx, personId) => {
          await refuseUntilRecordable(tx);
          await readStuckTenderRefund(tx, deps.db, id);
          return attestTenderRefundIn(tx, refundDeps, id, outcome, { attestedBy: personId, note });
        },
        REFUND_DECIDE,
      );
      return c.json({ outcome: refund.state });
    }),
  );
}
