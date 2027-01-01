import type { BillRefundDeps } from "./bill-refunds.js";
import "./errors.js";
import { mountCustomerFindApi, type CustomerFindDeps } from "./customer-find-api.js";
import { mountOrderMoneyApi } from "./order-money-api.js";
import { visibleOrderPerson } from "./orders-api-visibility.js";
import { keptClosedByBox } from "./closed-by-box.js";
import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { and, asc, eq } from "drizzle-orm";
import { addDay, AppError, calendarDateKey, isUuid, isValidEmail } from "@waitron/shared";
import {
  isReceiptPrinter,
  printers,
  receiptReprints,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import type { CustomerBookings } from "@waitron/module";
import { currentBusinessDay } from "@waitron/reporting";
import { authorizeManager, resolveManagementSession, holds } from "@waitron/identity";
import {
  codeOf,
  createErrorBoundary,
  readJsonBody,
  requireBodyUuid,
  requireEnum,
  requireManagementSession,
  requireRange,
} from "@waitron/server-kit";
import { queryFlag, resolveVenueClock } from "./report-api.js";
import {
  DEFAULT_ORDER_PAGE_SIZE,
  FILTER_TEXT_MAX,
  ORDER_STATUS_FILTERS,
  listOrderStaff,
  listOrdersTablePage,
  optionalSearch,
  orderScope,
  type OrderListFilter,
  type OrderTableRequest,
} from "./orders-list.js";
import {
  orderInvoicePrinters,
  readOrderDetail,
  type OrderInvoiceReference,
  type OrderReissue,
} from "./orders-detail.js";
import type { TradingContext } from "./trading-context.js";
import type { DiskFullState } from "./disk-full-state.js";
import type { Logger } from "./logger.js";
import { reprintOrderReceipt } from "./orders-reprint.js";
import { saleOfOrder } from "./orders-sale.js";
import { readInvoiceNumber } from "./stored-order-lines.js";
import { readInvoiceForDownload, recordDownload } from "./orders-invoice-pdf.js";
import { renderInvoicePdf } from "./invoice-pdf.js";
import { assertDeviceCapability } from "./device-session.js";
import { expireInvoiceDeliveryClaims } from "./invoice-delivery.js";
import {
  requestPrintDelivery,
  requestEmailDelivery,
  retryEmailDelivery,
} from "./invoice-delivery-actions.js";
import { deliverOwedEarlier } from "./owed-earlier-documents.js";
import { billDocumentsOf, receiptCopiesOf, type ReceiptCopy } from "./receipt-version.js";

const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "device.forbidden_action": 403,
  "management.request_invalid": 400,
  "working_order.not_found": 404,
  "printer.not_found": 404,
  "invoice_delivery.full_invoice_required": 409,
  "invoice_delivery.active": 409,
  "invoice_delivery.printer_invalid": 409,
  "invoice_delivery.email_unavailable": 409,
  "invoice_delivery.not_found": 404,
  "submission.id_reused": 409,
};
const run = createErrorBoundary(STATUS, "orders.failed");
// A reprint names its printer only in the body's `printerId`.
const runReprint = createErrorBoundary({ ...STATUS, "printer.not_found": 400 }, "orders.failed");

const invalid = (field: string) => new AppError("management.request_invalid", { field });

function optionalText(raw: string | undefined, field: string): string | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (trimmed.length > FILTER_TEXT_MAX) throw invalid(field);
  return trimmed === "" ? undefined : trimmed;
}

/** Each refusal names the query field, so the screen can show it under that control. */
export function parseOrdersQuery(query: (name: string) => string | undefined): {
  dates: "any" | { from: string; to: string } | undefined;
  // `scope` comes from the session, never from the request.
  filter: Omit<OrderListFilter, "dates" | "scope">;
  closedByBox: boolean;
  paging: OrderTableRequest;
} {
  const status = requireEnum(query("status") ?? "all", "status", ORDER_STATUS_FILTERS);
  const from = query("from");
  const to = query("to");
  const anyDate = queryFlag(query("anyDate"), "anyDate");
  if (anyDate && (from !== undefined || to !== undefined)) throw invalid("anyDate");
  const dates = anyDate
    ? "any"
    : from === undefined && to === undefined
      ? undefined
      : requireRange(from, to);
  const staff = query("staff");
  if (staff !== undefined && !isUuid(staff)) throw invalid("staff");
  for (const field of ["limit", "after", "pageSize"])
    if (query(field) !== undefined) throw invalid(field);
  const rawPage = query("page") ?? "0";
  const page = Number(rawPage);
  if (!/^\d+$/.test(rawPage) || !Number.isSafeInteger(page * DEFAULT_ORDER_PAGE_SIZE))
    throw invalid("page");
  const sortKey = requireEnum(query("sortKey") ?? "", "sortKey", [
    "",
    "opened",
    "invoice",
    "total",
  ] as const);
  const sortDirection = requireEnum(query("sortDirection") ?? "descending", "sortDirection", [
    "ascending",
    "descending",
  ] as const);
  const search = optionalSearch(query("q"));
  return {
    dates,
    closedByBox: queryFlag(query("closedByBox"), "closedByBox"),
    paging: { page, sortKey, sortDirection },
    filter: {
      status,
      credited: queryFlag(query("credited"), "credited"),
      staffId: staff?.toLowerCase(),
      table: optionalText(query("table"), "table"),
      search,
      counterLabel: optionalSearch(query("counterLabel"), "counterLabel"),
      limit: DEFAULT_ORDER_PAGE_SIZE,
    },
  };
}

export interface OrdersApiDeps {
  money?: Pick<BillRefundDeps, "admission" | "clock" | "refundProviderFor" | "clockUnconfirmed"> &
    Required<Pick<BillRefundDeps, "invoiceEmailAvailable">> & { disk?: DiskFullState };
  db: Database;
  backend: FiscalBackend;
  cfg: { nodeId: string };
  tradingContext: TradingContext;
  devMode?: boolean;
  deviceChooserEnabled?: boolean;
  /** Whether a mail transport is set up to email invoices. */
  invoiceEmailAvailable: () => Promise<boolean>;
  /** Absent while no enabled module takes bookings. */
  customerBookings?: CustomerBookings;
  /** What Find a customer needs beside the rest; without it that page has no answer here. */
  customerFind?: Pick<CustomerFindDeps, "customerSearch" | "bookingAdvances">;
}

export function mountOrdersApi(app: Hono, deps: OrdersApiDeps, log: Logger): void {
  mountOrderMoneyApi(app, deps, log);
  if (deps.customerFind) mountCustomerFindApi(app, { ...deps, ...deps.customerFind }, log);

  /** For a read: a failed check reads as no mail. */
  const readEmailTransport = (): Promise<boolean> =>
    deps.invoiceEmailAvailable().catch((error: unknown) => {
      log("warn", "invoice_delivery.email_check_failed", { errorCode: codeOf(error) });
      return false;
    });

  /** For a write: the check is over before the write lock is taken, and one that failed throws only
   * where its answer is asked for, so a repeated request is still answered. */
  const settledEmailTransport = async (): Promise<() => Promise<boolean>> => {
    const check = deps.invoiceEmailAvailable();
    await check.catch(() => {});
    return () => check;
  };

  /** The sale {@link saleOfOrder} finds for `id`, once the session's person holds `report.export`. */
  const exportableSale = async (
    tx: Transaction,
    sessionId: string,
    id: string,
  ): Promise<{ saleId: string; workingOrderId: string | null; personId: string }> => {
    const { authorizedBy } = await authorizeManager(tx, {
      managementSessionId: sessionId,
      permission: "report.export",
    });
    return { ...(await saleOfOrder(tx, id)), personId: authorizedBy };
  };

  /** Finished bills outside today's business day require `report.view`. */
  const scoped = <T>(
    sessionId: string,
    fn: (
      tx: Transaction,
      scope: OrderListFilter["scope"],
      clock: Awaited<ReturnType<typeof resolveVenueClock>>,
      authority: Parameters<typeof holds>[0],
    ) => Promise<T>,
  ): Promise<T> =>
    withTransaction(deps.db, async (tx) => {
      const { authority } = await resolveManagementSession(tx, sessionId);
      const clock = await resolveVenueClock(tx, deps.cfg.nodeId);
      return fn(tx, orderScope(authority, clock), clock, authority);
    });

  app.get("/management-api/orders", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const { dates, filter, closedByBox, paging } = parseOrdersQuery((name) => c.req.query(name));
      const answer = await scoped(sessionId, async (tx, scope, clock) => {
        let range: { from: string; to: string } | null = null;
        let window: OrderListFilter["dates"] = "any";
        if (dates !== "any") {
          const today = currentBusinessDay(clock);
          // Tonight's close is still to come.
          const day = closedByBox ? addDay(today, -1) : today;
          range = dates ?? { from: day, to: day };
          window = { ...range, ...clock };
        }
        const kept = closedByBox ? keptClosedByBox(window) : { dates: window };
        const page = await listOrdersTablePage(tx, { ...filter, ...kept, scope }, paging);
        return { ...page, range };
      });
      return c.json({
        rows: answer.rows,
        total: answer.total,
        page: answer.page,
        pageSize: answer.pageSize,
        from: answer.range?.from ?? null,
        to: answer.range?.to ?? null,
      });
    }),
  );

  // Registered before `/:id`, which would otherwise take "staff" as an id.
  app.get("/management-api/orders/staff", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      return c.json({ staff: await scoped(sessionId, (tx) => listOrderStaff(tx)) });
    }),
  );

  app.get("/management-api/orders/printers", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const rows = await scoped(sessionId, (tx) =>
        tx
          .select({ id: printers.id, name: printers.name })
          .from(printers)
          .where(and(isReceiptPrinter(), eq(printers.active, true)))
          .orderBy(asc(printers.name), asc(printers.id)),
      );
      return c.json(rows);
    }),
  );

  app.get("/management-api/orders/:id", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = c.req.param("id").toLowerCase();
      if (!isUuid(id)) throw new AppError("working_order.not_found", { workingOrderId: id });
      const transport = await readEmailTransport();
      return c.json(
        await scoped(sessionId, async (tx, scope, clock, authority) => {
          await expireInvoiceDeliveryClaims(tx);
          const detail = await readOrderDetail(
            tx,
            id,
            scope,
            transport,
            holds(authority, "report.export"),
            holds(authority, "booking.manage") ? deps.customerBookings : undefined,
          );
          const reference = ({ number, saleId, issuedAt }: OrderInvoiceReference) => ({
            number,
            saleId,
            issueDay: calendarDateKey(issuedAt, clock.timeZone),
          });
          const pair = ({ invoice, credit, ...flags }: OrderReissue) => ({
            ...flags,
            invoice: { ...reference(invoice), customer: invoice.customer },
            credit: {
              ...reference(credit),
              replacement: credit.replacement === null ? null : reference(credit.replacement),
            },
          });
          return {
            ...detail,
            timeZone: clock.timeZone,
            invoices: detail.invoices.map((invoice) => ({ ...invoice, ...reference(invoice) })),
            advanceInvoices: detail.advanceInvoices?.map((own) => ({ ...own, ...reference(own) })),
            reissue: detail.reissue === null ? null : pair(detail.reissue),
            otherReissues: detail.otherReissues?.map(pair),
          };
        }),
      );
    }),
  );

  app.post("/management-api/orders/:id/reprint", (c) =>
    runReprint(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = c.req.param("id").toLowerCase();
      if (!isUuid(id)) throw new AppError("working_order.not_found", { workingOrderId: id });
      const body = await readJsonBody<Record<string, unknown>>(c);
      const printerId = requireBodyUuid(body.printerId, "printerId").toLowerCase();
      await assertDeviceCapability(deps, c, "print-receipt", "reprint");
      const queued = await withTransaction(deps.db, async (tx) => {
        const personId = await visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id);
        return reprintOrderReceipt(tx, deps, id, printerId, personId);
      });
      return c.json(queued, 202);
    }),
  );

  app.post("/management-api/orders/:id/invoice-deliveries", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = c.req.param("id").toLowerCase();
      if (!isUuid(id)) throw new AppError("working_order.not_found", { workingOrderId: id });
      const body = await readJsonBody<Record<string, unknown>>(c);
      if (body.medium !== "print" && body.medium !== "email") throw invalid("medium");
      const requestKey = requireBodyUuid(body.requestKey, "requestKey");
      if (body.medium === "email") {
        if (typeof body.recipient !== "string" || !isValidEmail(body.recipient))
          throw invalid("recipient");
        const recipient = body.recipient.trim();
        const transport = await settledEmailTransport();
        const attempt = await withTransaction(deps.db, async (tx) => {
          const { personId, ...sale } = await exportableSale(tx, sessionId, id);
          const email = (saleId: string) =>
            requestEmailDelivery(tx, saleId, {
              requestKey,
              personId,
              recipient,
              transport,
            });
          const { documents, owedEarlier } = await billDocumentsOf(
            tx,
            sale.workingOrderId,
            sale.saleId,
            requestKey,
          );
          const [version, ...corrections] = documents;
          const attempt = await email(version!);
          for (const saleId of corrections) await email(saleId);
          await deliverOwedEarlier(tx, owedEarlier, personId, email);
          return attempt;
        });
        return c.json(attempt);
      }
      const printerId = requireBodyUuid(body.printerId, "printerId").toLowerCase();
      await assertDeviceCapability(deps, c, "print-receipt", "invoice_delivery");
      const attempt = await withTransaction(deps.db, async (tx) => {
        const personId = await visibleOrderPerson(deps.cfg.nodeId, tx, sessionId, id);
        const sale = await saleOfOrder(tx, id);
        const print = ({ saleId, readTicket }: ReceiptCopy) =>
          requestPrintDelivery(
            tx,
            {
              backend: deps.backend,
              cfg: deps.tradingContext,
              onReceiptCopy: async (copy) => {
                await tx.insert(receiptReprints).values({ ...copy, personId });
              },
            },
            { id: saleId, readTicket },
            orderInvoicePrinters(tx),
            { requestKey, personId, printerId },
          );
        const [version, ...corrections] = await receiptCopiesOf(
          deps.backend,
          tx,
          deps.tradingContext,
          sale.workingOrderId,
          sale.saleId,
          requestKey,
        );
        const attempt = await print(version!);
        for (const copy of corrections) await print(copy);
        return { ...attempt, invoiceNumber: await readInvoiceNumber(tx, version!.saleId) };
      });
      return c.json(attempt);
    }),
  );

  app.post("/management-api/orders/:id/invoice-deliveries/:deliveryId/retry", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = c.req.param("id").toLowerCase();
      if (!isUuid(id)) throw new AppError("working_order.not_found", { workingOrderId: id });
      const body = await readJsonBody<Record<string, unknown>>(c);
      const requestKey = requireBodyUuid(body.requestKey, "requestKey");
      const transport = await settledEmailTransport();
      const attempt = await withTransaction(deps.db, async (tx) => {
        const { saleId, personId } = await exportableSale(tx, sessionId, id);
        return retryEmailDelivery(tx, saleId, c.req.param("deliveryId"), {
          requestKey,
          personId,
          transport,
        });
      });
      return c.json(attempt);
    }),
  );

  app.post("/management-api/orders/:id/invoice-pdf", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = c.req.param("id").toLowerCase();
      if (!isUuid(id)) throw new AppError("working_order.not_found", { workingOrderId: id });
      const { saleId, personId, document, fileName } = await withTransaction(
        deps.db,
        async (tx) => {
          const { authorizedBy } = await authorizeManager(tx, {
            managementSessionId: sessionId,
            permission: "report.export",
          });
          return { personId: authorizedBy, ...(await readInvoiceForDownload(tx, deps, id)) };
        },
      );
      const bytes = await renderInvoicePdf(document);
      // Its own transaction: drawing the PDF must not hold the write lock.
      await withTransaction(deps.db, (tx) => recordDownload(tx, saleId, personId));
      return c.body(new Uint8Array(bytes), 200, {
        "content-type": "application/pdf",
        "content-disposition": `attachment; filename="${fileName}"`,
        "cache-control": "no-store",
      });
    }),
  );
}
