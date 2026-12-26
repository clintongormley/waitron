import { terminalNotice } from "./terminal-refund-notice.js";
import { readRefundDrawers } from "./drawer-close-reminders.js";
import type { Hono } from "hono";
import { and, eq, inArray, or } from "drizzle-orm";
import { DRAWER_QUEUE_WAIT_MS, PRINT_JOB_LEASE_MS } from "@waitron/printing";
import {
  drawerEntries,
  isReceiptPrinter,
  printers,
  printJobs,
  type Transaction,
  billPayments,
  refunds,
  tenders,
  withTransaction,
} from "@waitron/db";
import {
  createErrorBoundary,
  readJsonBody,
  readRawJsonBody,
  requireManagementSession,
  requireUuidParam,
} from "@waitron/server-kit";
import { checkBillActor, requireSettledBill, requireDashboardPermission } from "./acting-person.js";
import { resumeBillCardRefund, resumeTenderRefund } from "./tender-refund-sends.js";
import { refuseUntilRefundable } from "./tender-refund-completion.js";
import { AppError, decimal, jobOrigin } from "@waitron/shared";
import { type BillBalance, readBillBalance } from "./bill-balance.js";
import type { Logger } from "./logger.js";
import type { OrdersApiDeps } from "./orders-api.js";
import { visibleOrderPerson } from "./orders-api-visibility.js";
import { invalid } from "./bill-allocation.js";
import { refundPayment } from "./bill-refunds.js";
import {
  asObject,
  requireBillParam,
  parseRefund,
  optionalMoney,
  submissionIdOf,
} from "./bill-payments-api.js";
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

async function refundDrawers(tx: Transaction, bill: BillBalance, now: number) {
  const ids = bill.payments.flatMap((payment) => payment.refunds.map((refund) => refund.id));
  if (!ids.length) return undefined;
  const rows = await tx
    .select({
      id: drawerEntries.refundId,
      name: printers.name,
      state: printJobs.status,
      created: printJobs.createdAt,
      claimed: printJobs.claimedAt,
      error: printJobs.lastError,
    })
    .from(drawerEntries)
    .innerJoin(printers, and(eq(printers.id, drawerEntries.printerId), isReceiptPrinter()))
    .leftJoin(
      printJobs,
      and(eq(printJobs.id, drawerEntries.refundId), eq(printJobs.kind, "drawer")),
    )
    .where(inArray(drawerEntries.refundId, ids));
  function opening(job: (typeof rows)[number]) {
    if (job.state === "queued") {
      const age = now - Date.parse(job.created!);
      return age >= DRAWER_QUEUE_WAIT_MS || age < -DRAWER_QUEUE_WAIT_MS ? "failed" : "waiting";
    }
    if (job.state === "printing") {
      if (!job.claimed) return "unknown";
      const age = now - Date.parse(job.claimed);
      return age >= PRINT_JOB_LEASE_MS || age < -PRINT_JOB_LEASE_MS ? "unknown" : "waiting";
    }
    if (job.state === "failed" && job.error === "print_job.drawer_outcome_unknown")
      return "unknown";
    return job.state ?? "unknown";
  }
  return new Map(rows.map((row) => [row.id, { name: row.name, opening: opening(row) }]));
}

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
          const byRefund = await refundDrawers(tx, bill, now.getTime());
          return {
            ...bill,
            payments: bill.payments.map((payment) => ({
              ...payment,
              refunds: payment.refunds.map((refund) => ({
                ...refund,
                drawer: byRefund?.get(refund.id),
              })),
            })),
            drawers: await readRefundDrawers(tx),
          };
        }),
      );
    }),
  );

  const money = deps.money;
  if (!money) return;
  app.post("/management-api/orders/:id/payments/:paymentId/refunds", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireBillParam(c.req.param("id").toLowerCase());
      const body = asObject(await readRawJsonBody<unknown>(c));
      const refund = parseRefund(body);
      if (body.drawer !== undefined) {
        if (typeof body.drawer !== "string") throw invalid("drawer");
        const balanceSeen = optionalMoney(body.balanceSeen, "balanceSeen");
        if (balanceSeen === undefined) throw invalid("balanceSeen");
        refund.balanceSeen = balanceSeen;
        refund.drawer = body.drawer;
      }
      if (body.split !== undefined) {
        if (
          body.split !== true ||
          refund.drawer === undefined ||
          refund.manualConfirmed ||
          (refund.keptTip
            ? refund.overpaid || Number(refund.appliedAmount)
            : !refund.overpaid || Number(refund.tipAmount))
        )
          throw invalid("split");
        refund.split = true;
      }
      const personId = await withTransaction(deps.db, (tx) =>
        visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id),
      );
      const cfg = { ...deps.tradingContext, origin: jobOrigin("dashboard") };
      return c.json(
        await refundPayment(
          { ...money, db: deps.db, backend: deps.backend, cfg },
          cfg,
          id,
          c.req.param("paymentId"),
          refund,
          { personId, sessionId },
        ),
      );
    }),
  );

  app.post("/management-api/orders/:id/refunds/:refundId/resolve", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = requireBillParam(c.req.param("id").toLowerCase());
      const refundId = requireUuidParam(c.req.param("refundId"), "BillRefundId").toLowerCase();
      const cfg = { ...deps.tradingContext, origin: jobOrigin("dashboard") };
      const tender = await withTransaction(deps.db, async (tx) => {
        const personId = await visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id);
        const authority = await checkBillActor(tx, cfg, { personId, sessionId });
        await requireSettledBill(tx, id);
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
        return match.tenderId !== null;
      });
      const context = { ...money, db: deps.db, backend: deps.backend, cfg };
      const refund = tender
        ? await resumeTenderRefund(context, refundId, "manager")
        : (await resumeBillCardRefund(context, refundId, "manager")).refund;
      return c.json({ outcome: refund.state });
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
      return c.json(
        await withTransaction(deps.db, async (tx) => {
          const personId = await visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id);
          return keepOverpaidAsTip(
            tx,
            { ...money, db: deps.db, backend: deps.backend, log },
            { ...deps.tradingContext, origin: jobOrigin("dashboard") },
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
