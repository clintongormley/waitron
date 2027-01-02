import { checkBeforeRefund } from "./counted-refunds.js";
import { terminalNotice } from "./terminal-refund-notice.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import type { Context, Hono } from "hono";
import { and, eq, or } from "drizzle-orm";
import { advancePlacesOf, paymentDrawers, refundDrawers } from "./refund-drawers.js";
import type { PersonAuthority } from "@waitron/identity";
import { billPayments, refunds, tenders, withTransaction, type Transaction } from "@waitron/db";
import {
  createErrorBoundary,
  readJsonBody,
  readRawJsonBody,
  requireManagementSession,
  requireUuidParam,
} from "@waitron/server-kit";
import {
  checkBillActor,
  requireDashboardRefundBill,
  requireDashboardPermission,
  type ActingPerson,
} from "./acting-person.js";
import { holdCorrectionFiling } from "./correction-filing-hold.js";
import { fileAfterRefund } from "./invoice-correction-alerts.js";
import { correctionOfLeg } from "./tender-refund-reservation.js";
import { resumeBillCardRefund, resumeTenderRefund } from "./tender-refund-sends.js";
import { refuseUntilRefundable } from "./tender-refund-completion.js";
import { AppError, decimal, jobOrigin } from "@waitron/shared";
import { readBillBalance } from "./bill-balance.js";
import { parseBillEditExpected, readBillEditState } from "./bill-editing.js";
import { diskFullBeforePayment, takeBillPayment } from "./bill-payments.js";
import type { BillPaymentRequest } from "./bill-payment-types.js";
import { closeReopenedOnDashboard, reopenBillForStaff } from "./bill-reopen-actions.js";
import { refuseForDiskStop } from "./disk-full-state.js";
import { mayReopenBill } from "./reopened-bill-read.js";
import { takeTipPayment } from "./bill-tip-use.js";
import { moneyField, requireRevision } from "./till-request-fields.js";
import type { Logger } from "./logger.js";
import type { OrdersApiDeps } from "./orders-api.js";
import { visibleOrderPerson } from "./orders-api-visibility.js";
import { invalid } from "./bill-allocation.js";
import { refundPayment } from "./bill-refunds.js";
import { parseRefund } from "./bill-refund-request.js";
import { asObject, requireBillParam, optionalMoney, submissionIdOf } from "./bill-payments-api.js";
import { keepOverpaidAsTip } from "./bill-overpaid.js";
import { STATUS } from "./till-api-errors.js";

const run = createErrorBoundary(
  {
    ...STATUS,
    "bill.refund_not_found": 404,
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "working_order.not_found": 404,
  },
  "orders.failed",
);

export function mountOrderMoneyApi(app: Hono, deps: OrdersApiDeps, log: Logger): void {
  app.post("/management-api/orders/:id/terminal-refund", (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const bill = requireBillParam(c.req.param("id").toLowerCase());
      const { amount } = asObject(await readRawJsonBody<unknown>(c));
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const person = await visibleOrderPerson(deps.cfg.nodeId, tx, session, bill);
          return terminalNotice(deps.db, tx, person, { bill }, amount);
        }),
      );
    }),
  );
  app.get("/management-api/orders/:id/money", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireBillParam(c.req.param("id").toLowerCase());
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          await visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id);
          const now = new Date();
          const bill = await readBillBalance(tx, id, { dashboard: true, showTimeZone: true, now });
          const bookings = bill.payments.flatMap((payment) =>
            payment.method === "booking_advance" && payment.saleId ? [payment.saleId] : [],
          );
          const places = bookings.length
            ? await advancePlacesOf(tx, bookings, now.getTime())
            : undefined;
          const byRefund = await refundDrawers(
            tx,
            bill.payments.flatMap((payment) => payment.refunds.map((refund) => refund.id)),
            now.getTime(),
          );
          const byPayment = await paymentDrawers(
            tx,
            bill.payments.map((payment) => payment.id),
            now.getTime(),
          );
          return {
            ...bill,
            payments: bill.payments.map((payment) => ({
              ...payment,
              note: payment.saleId && places?.get(payment.saleId)?.note,
              drawer: byPayment.get(payment.id),
              refunds: payment.refunds.map((refund) => ({
                ...refund,
                drawer: byRefund?.get(refund.id),
              })),
            })),
            drawers: await readRefundDrawers(tx),
            mayReopen: await mayReopenBill(tx, id),
            edit: await readBillEditState(tx, id),
          };
        }),
      );
    }),
  );

  const money = deps.money;
  if (!money) return;
  const cfg = { ...deps.tradingContext, origin: jobOrigin("dashboard") };
  const context = { ...money, db: deps.db, backend: deps.backend, log };
  const reopenOrClose = (
    c: Context,
    act: (
      tx: Transaction,
      billId: string,
      expectedRevision: number,
      operator: ActingPerson & { dashboard: PersonAuthority },
    ) => Promise<unknown>,
  ) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireBillParam(c.req.param("id")!.toLowerCase());
      const body = asObject(await readRawJsonBody<unknown>(c));
      const expectedRevision = requireRevision(body.expectedRevision, "expectedRevision");
      if (await diskFullBeforePayment(money)) refuseForDiskStop(log, id);
      await withTransaction(deps.db, async (tx) => {
        const personId = await visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id);
        const dashboard = (await checkBillActor(tx, cfg, { personId, sessionId }))!;
        requireDashboardPermission(dashboard, "payment.take");
        await act(tx, id, expectedRevision, { personId, sessionId, dashboard });
      });
      return c.body(null, 204);
    });
  app.post("/management-api/orders/:id/reopen", (c) =>
    reopenOrClose(c, (tx, id, revision, operator) =>
      reopenBillForStaff(tx, context, cfg, id, revision, operator),
    ),
  );
  app.post("/management-api/orders/:id/close-reopened", (c) =>
    reopenOrClose(c, (tx, id, revision, { personId }) =>
      closeReopenedOnDashboard(tx, context, cfg, id, revision, personId),
    ),
  );
  app.post("/management-api/orders/:id/use-tip", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireBillParam(c.req.param("id").toLowerCase());
      const body = asObject(await readRawJsonBody<unknown>(c));
      const tip = {
        submissionId: submissionIdOf(body),
        amount: decimal(moneyField(body.amount, "amount")),
        outstanding: decimal(moneyField(body.outstanding, "outstanding")),
        expectedEdit: body.expectedEdit == null ? null : parseBillEditExpected(body.expectedEdit),
      };
      const personId = await withTransaction(deps.db, (tx) =>
        visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id),
      );
      return c.json(await takeTipPayment(context, cfg, id, tip, { personId, sessionId }));
    }),
  );
  app.post("/management-api/orders/:id/payments", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireBillParam(c.req.param("id").toLowerCase());
      const body = asObject(await readRawJsonBody<unknown>(c));
      if (body.method !== undefined && body.method !== "cash") throw invalid("method");
      if (body.drawer !== undefined && typeof body.drawer !== "string") throw invalid("drawer");
      const amount = moneyField(body.amount, "amount");
      const cash: BillPaymentRequest = {
        submissionId: submissionIdOf(body),
        kind: "contribution",
        method: "cash",
        amount,
        tendered: amount,
        applied: amount,
        tip: "0.00",
        drawer: body.drawer,
        expectedEdit: body.expectedEdit == null ? null : parseBillEditExpected(body.expectedEdit),
      };
      const personId = await withTransaction(deps.db, (tx) =>
        visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id),
      );
      return c.json(await takeBillPayment(context, cfg, id, cash, { personId, sessionId }));
    }),
  );
  app.post("/management-api/orders/:id/payments/:paymentId/refunds", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireBillParam(c.req.param("id").toLowerCase());
      const body = asObject(await readRawJsonBody<unknown>(c));
      const refund = parseRefund(body);
      if (body.drawer !== undefined || refund.outside) {
        const balanceSeen = optionalMoney(body.balanceSeen, "balanceSeen");
        if (balanceSeen === undefined) throw invalid("balanceSeen");
        refund.balanceSeen = balanceSeen;
      }
      const personId = await withTransaction(deps.db, (tx) =>
        visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id),
      );
      return c.json(
        await refundPayment({ ...context, cfg }, cfg, id, c.req.param("paymentId"), refund, {
          personId,
          sessionId,
        }),
      );
    }),
  );

  app.post("/management-api/orders/:id/refunds/:refundId/resolve", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireBillParam(c.req.param("id").toLowerCase());
      const refundId = requireUuidParam(c.req.param("refundId"), "BillRefundId").toLowerCase();
      const { tender, correctionId } = await withTransaction(deps.db, async (tx) => {
        const personId = await visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id);
        const authority = await checkBillActor(tx, cfg, { personId, sessionId });
        await requireDashboardRefundBill(tx, id, true);
        requireDashboardPermission(authority!, "payment.take");
        const [match] = await tx
          .select({ tenderId: refunds.tenderId })
          .from(refunds)
          .leftJoin(tenders, eq(tenders.id, refunds.tenderId))
          .innerJoin(
            billPayments,
            or(
              eq(billPayments.id, refunds.billPaymentId),
              eq(billPayments.id, tenders.billPaymentId),
            ),
          )
          .where(
            and(
              eq(billPayments.workingOrderId, id),
              eq(refunds.id, refundId),
              eq(refunds.source, "dashboard"),
              eq(refunds.method, "card"),
              eq(refunds.manual, false),
            ),
          );
        if (!match) throw new AppError("bill.refund_not_found", { refundId });
        await refuseUntilRefundable(tx, deps.backend, cfg.nodeId, money.clock.now());
        const tender = match.tenderId !== null;
        return { tender, correctionId: tender ? await correctionOfLeg(tx, refundId) : undefined };
      });
      const refunding = { ...context, cfg };
      const release =
        correctionId === undefined ? undefined : holdCorrectionFiling(deps.db, correctionId);
      try {
        const refund = tender
          ? await resumeTenderRefund(refunding, refundId, "manager")
          : (await resumeBillCardRefund(refunding, refundId, "manager")).refund;
        if (refund.state === "completed" && correctionId !== undefined)
          await fileAfterRefund(refunding, cfg, correctionId, refundId);
        return c.json({ outcome: refund.state });
      } finally {
        release?.();
      }
    }),
  );

  app.post("/management-api/orders/:id/overpaid/keep-as-tip", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireBillParam(c.req.param("id").toLowerCase());
      const body = await readJsonBody<Record<string, unknown>>(c);
      const submissionId = submissionIdOf(body);
      const overpaid = optionalMoney(body.overpaid, "overpaid");
      if (overpaid === undefined) throw invalid("overpaid");
      await withTransaction(deps.db, (tx) =>
        visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id),
      );
      await checkBeforeRefund({ ...context, cfg: deps.tradingContext }, id);
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const personId = await visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id);
          return keepOverpaidAsTip(
            tx,
            context,
            cfg,
            id,
            submissionId,
            { overpaid: decimal(overpaid) },
            { personId, sessionId },
          );
        }),
      );
    }),
  );
}
